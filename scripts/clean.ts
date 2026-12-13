import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const packageJson = JSON.parse(await readFile(join(projectRoot, "package.json"), "utf8")) as {
  name?: unknown;
};

if (packageJson.name !== "oss-readiness") {
  throw new Error("Refusing to clean build output outside the OSS Readiness project.");
}

await rm(join(projectRoot, "dist"), { recursive: true, force: true });
