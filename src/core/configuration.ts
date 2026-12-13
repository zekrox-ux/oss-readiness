import { realpath, stat } from "node:fs/promises";
import { resolve } from "node:path";

export class RepositoryPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RepositoryPathError";
  }
}

/** Resolve the user-selected target to an absolute, existing directory. */
export async function resolveRepositoryRoot(repositoryPath: string): Promise<string> {
  const requestedPath = resolve(repositoryPath || ".");

  try {
    const canonicalPath = await realpath(requestedPath);
    const info = await stat(canonicalPath);
    if (!info.isDirectory()) {
      throw new RepositoryPathError(`Not a directory: ${requestedPath}`);
    }
    return canonicalPath;
  } catch (error) {
    if (error instanceof RepositoryPathError) {
      throw error;
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new RepositoryPathError(`Cannot access repository directory ${requestedPath}: ${detail}`);
  }
}
