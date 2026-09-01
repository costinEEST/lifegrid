import { execFile } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { createBuildMetadata } from "./build-metadata.mjs";

const outputDirectory = new URL("../dist/", import.meta.url);
const projectRoot = new URL("../", import.meta.url);
const executeFile = promisify(execFile);

async function gitOutput(args, fallback = "") {
  try {
    return (await executeFile("git", args, { cwd: projectRoot })).stdout.trim();
  } catch {
    return fallback;
  }
}

const suppliedCommit = process.env.LIFEGRID_BUILD_SHA?.trim();
const gitCommit = suppliedCommit ? "" : await gitOutput(["rev-parse", "HEAD"], "development");
const dirty = !suppliedCommit && Boolean(await gitOutput(["status", "--porcelain"]));
const { cacheVersion, commit, repositoryUrl, shortCommit } = createBuildMetadata({ suppliedCommit, gitCommit, dirty });

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });

for (const path of ["index.html", "manifest.json", "sw.js", "css", "js"]) {
  await cp(new URL(path, projectRoot), new URL(path, outputDirectory), {
    recursive: true
  });
}

await writeFile(new URL("js/build-info.js", outputDirectory), `export const BUILD_INFO = Object.freeze(${JSON.stringify({
  commit,
  shortCommit,
  repositoryUrl
}, null, 2)});\n`);

const serviceWorkerUrl = new URL("sw.js", outputDirectory);
const serviceWorker = await readFile(serviceWorkerUrl, "utf8");
await writeFile(serviceWorkerUrl, serviceWorker.replace("__LIFEGRID_BUILD_VERSION__", cacheVersion));

console.log(`Built static assets in dist/ for ${shortCommit}`);
