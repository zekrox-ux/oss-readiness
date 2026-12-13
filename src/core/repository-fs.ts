import { constants } from "node:fs";
import { lstat, open, opendir, realpath } from "node:fs/promises";
import { StringDecoder } from "node:string_decoder";
import { isAbsolute, join, relative, sep } from "node:path";

const MAX_TEXT_BYTES = 1024 * 1024;
const MAX_DIRECTORY_ENTRIES = 5000;

export type RepositoryFileInspection =
  | { readonly kind: "file"; readonly content: string; readonly truncated: boolean }
  | {
      readonly kind:
        | "missing"
        | "symbolic_link"
        | "directory"
        | "not_directory"
        | "not_file"
        | "changed"
        | "invalid_path"
        | "unreadable";
      readonly evidence: string;
    };

export type RepositoryDirectoryInspection =
  | { readonly kind: "directory"; readonly entries: readonly string[] }
  | {
      readonly kind:
        | "missing"
        | "symbolic_link"
        | "not_directory"
        | "invalid_path"
        | "unreadable"
        | "limit_exceeded";
      readonly evidence: string;
    };

/** Inspect a path under the selected repository without reading through symlinks. */
export async function inspectRepositoryFile(
  repositoryRoot: string,
  segments: readonly string[],
): Promise<RepositoryFileInspection> {
  if (!isSafeRelativePath(segments)) {
    return { kind: "invalid_path", evidence: "The requested path is not a safe repository-relative path." };
  }

  const relativePath = segments.join("/");
  let currentPath = repositoryRoot;
  let fileHandle: Awaited<ReturnType<typeof open>> | undefined;

  try {
    const canonicalRepositoryRoot = await realpath(repositoryRoot);
    currentPath = canonicalRepositoryRoot;
    let finalInfo: Awaited<ReturnType<typeof lstat>> | undefined;
    for (const [index, segment] of segments.entries()) {
      currentPath = join(currentPath, segment);
      finalInfo = await lstat(currentPath);
      if (finalInfo.isSymbolicLink()) {
        return {
          kind: "symbolic_link",
          evidence: `${relativePath} is a symbolic link and was not followed.`,
        };
      }
      if (index < segments.length - 1 && !finalInfo.isDirectory()) {
        return {
          kind: "not_directory",
          evidence: `A parent component of ${relativePath} is not a directory.`,
        };
      }
    }

    if (!finalInfo) {
      return { kind: "invalid_path", evidence: "The requested repository-relative path is empty." };
    }
    if (finalInfo.isDirectory()) {
      return { kind: "directory", evidence: `${relativePath} is a directory, not a file.` };
    }
    if (!finalInfo.isFile()) {
      return { kind: "not_file", evidence: `${relativePath} is not a regular file.` };
    }

    currentPath = await realpath(currentPath);
    if (
      !isInsideRepository(canonicalRepositoryRoot, currentPath) ||
      !hasExactRepositoryPath(canonicalRepositoryRoot, join(canonicalRepositoryRoot, ...segments), currentPath)
    ) {
      return {
        kind: "symbolic_link",
        evidence: `${relativePath} resolves outside the selected repository and was not opened.`,
      };
    }

    const flags =
      process.platform === "win32"
        ? constants.O_RDONLY
        : constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
    fileHandle = await open(currentPath, flags);
    const openedInfo = await fileHandle.stat();
    if (openedInfo.dev !== finalInfo.dev || openedInfo.ino !== finalInfo.ino) {
      return { kind: "changed", evidence: `${relativePath} changed while it was being checked.` };
    }
    if (!openedInfo.isFile()) {
      return { kind: "not_file", evidence: `${relativePath} is not a regular file.` };
    }

    const byteLimit = Math.min(openedInfo.size, MAX_TEXT_BYTES);
    const decoder = new StringDecoder("utf8");
    const buffer = Buffer.allocUnsafe(8192);
    const chunks: string[] = [];
    let position = 0;

    while (position < byteLimit) {
      const requested = Math.min(buffer.length, byteLimit - position);
      const { bytesRead } = await fileHandle.read(buffer, 0, requested, position);
      if (bytesRead === 0) {
        break;
      }
      position += bytesRead;
      chunks.push(decoder.write(buffer.subarray(0, bytesRead)));
    }

    chunks.push(decoder.end());
    return {
      kind: "file",
      content: chunks.join(""),
      truncated: openedInfo.size > position,
    };
  } catch (error) {
    const code = getErrorCode(error);
    if (code === "ENOENT") {
      return { kind: "missing", evidence: `${relativePath} does not exist.` };
    }
    if (code === "ENOTDIR") {
      return {
        kind: "not_directory",
        evidence: `A parent component of ${relativePath} is not a directory.`,
      };
    }
    const detail = error instanceof Error ? error.message : String(error);
    return { kind: "unreadable", evidence: `${relativePath} could not be inspected: ${detail}` };
  } finally {
    await fileHandle?.close().catch(() => undefined);
  }
}

/** List one repository directory after rejecting symlinked path components. */
export async function listRepositoryDirectory(
  repositoryRoot: string,
  segments: readonly string[],
): Promise<RepositoryDirectoryInspection> {
  if (segments.length > 0 && !isSafeRelativePath(segments)) {
    return { kind: "invalid_path", evidence: "The requested directory is not a safe repository-relative path." };
  }

  let currentPath = repositoryRoot;
  const relativePath = segments.length > 0 ? segments.join("/") : ".";
  try {
    const canonicalRepositoryRoot = await realpath(repositoryRoot);
    currentPath = canonicalRepositoryRoot;
    if (segments.length === 0) {
      const rootInfo = await lstat(currentPath);
      if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
        return { kind: "not_directory", evidence: "The selected repository root is not a regular directory." };
      }
      const canonicalRoot = await realpath(currentPath);
      if (
        !isInsideRepository(canonicalRepositoryRoot, canonicalRoot) ||
        !hasExactRepositoryPath(canonicalRepositoryRoot, currentPath, canonicalRoot)
      ) {
        return {
          kind: "symbolic_link",
          evidence: `${relativePath} resolves outside the selected repository and was not listed.`,
        };
      }
      return await readBoundedDirectory(canonicalRoot, relativePath);
    }
    for (const [index, segment] of segments.entries()) {
      currentPath = join(currentPath, segment);
      const info = await lstat(currentPath);
      if (info.isSymbolicLink()) {
        return {
          kind: "symbolic_link",
          evidence: `${relativePath} contains a symbolic-link path component that was not followed.`,
        };
      }
      if (!info.isDirectory()) {
        return { kind: "not_directory", evidence: `${relativePath} is not a directory.` };
      }
      if (index === segments.length - 1) {
        const canonicalDirectory = await realpath(currentPath);
        if (
          !isInsideRepository(canonicalRepositoryRoot, canonicalDirectory) ||
          !hasExactRepositoryPath(canonicalRepositoryRoot, currentPath, canonicalDirectory)
        ) {
          return {
            kind: "symbolic_link",
            evidence: `${relativePath} resolves outside the selected repository and was not listed.`,
          };
        }
        return await readBoundedDirectory(canonicalDirectory, relativePath);
      }
    }
    return { kind: "invalid_path", evidence: "The requested repository-relative directory is invalid." };
  } catch (error) {
    const code = getErrorCode(error);
    if (code === "ENOENT") {
      return { kind: "missing", evidence: `${relativePath} does not exist.` };
    }
    if (code === "ENOTDIR") {
      return { kind: "not_directory", evidence: `${relativePath} is not a directory.` };
    }
    const detail = error instanceof Error ? error.message : String(error);
    return { kind: "unreadable", evidence: `${relativePath} could not be listed: ${detail}` };
  }
}

function isInsideRepository(repositoryRoot: string, candidatePath: string): boolean {
  const pathFromRoot = relative(repositoryRoot, candidatePath);
  return (
    pathFromRoot === "" ||
    (pathFromRoot !== ".." &&
      !pathFromRoot.startsWith(`..${sep}`) &&
      !isAbsolute(pathFromRoot))
  );
}

function hasExactRepositoryPath(
  repositoryRoot: string,
  requestedPath: string,
  resolvedPath: string,
): boolean {
  return relative(repositoryRoot, requestedPath) === relative(repositoryRoot, resolvedPath);
}

async function readBoundedDirectory(
  path: string,
  relativePath: string,
): Promise<RepositoryDirectoryInspection> {
  const directory = await opendir(path);
  const entries: string[] = [];
  let exceededLimit = false;
  for await (const entry of directory) {
    if (entries.length >= MAX_DIRECTORY_ENTRIES) {
      exceededLimit = true;
      break;
    }
    entries.push(entry.name);
  }
  if (exceededLimit) {
    return {
      kind: "limit_exceeded",
      evidence: `${relativePath} has more than ${MAX_DIRECTORY_ENTRIES} entries; listing stopped safely.`,
    };
  }
  return { kind: "directory", entries: entries.sort() };
}

export function isSafeRelativePath(segments: readonly string[]): boolean {
  return (
    segments.length > 0 &&
    segments.every(
      (segment) =>
        segment.length > 0 &&
        segment !== "." &&
        segment !== ".." &&
        !segment.includes("/") &&
        !segment.includes("\\") &&
        !segment.includes(":") &&
        !segment.includes("\0"),
    )
  );
}

function getErrorCode(error: unknown): string | undefined {
  if (error instanceof Error && "code" in error) {
    const code = (error as NodeJS.ErrnoException).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}
