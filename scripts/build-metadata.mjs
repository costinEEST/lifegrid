export function createBuildMetadata({ suppliedCommit, gitCommit, dirty = false, now = Date.now() }) {
  const commit = suppliedCommit?.trim() || gitCommit?.trim() || "development";
  const shortCommit = commit === "development" ? "dev" : `${commit.slice(0, 7)}${dirty && !suppliedCommit ? "-dirty" : ""}`;
  return {
    cacheVersion: suppliedCommit ? shortCommit : `${shortCommit}-${now}`,
    commit,
    repositoryUrl: "https://github.com/costinEEST/lifegrid",
    shortCommit
  };
}
