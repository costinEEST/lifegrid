import { cp, mkdir, rm } from "node:fs/promises";

const outputDirectory = new URL("../dist/", import.meta.url);
const projectRoot = new URL("../", import.meta.url);

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });

for (const path of ["index.html", "manifest.json", "sw.js", "css", "js"]) {
  await cp(new URL(path, projectRoot), new URL(path, outputDirectory), {
    recursive: true
  });
}

console.log("Built static assets in dist/");
