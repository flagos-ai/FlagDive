import { App } from "@octokit/app";
import { processRepo } from "./worker.js";
import { scopedClient } from "./scope.js";
import { repo, dive, torch } from "./policy.js";
import { review } from "./review.js";

async function main() {
  const {
    GITHUB_REPOSITORY,
    GITHUB_REF,
    APP_ID,
    APP_PRIVATE_KEY,
    OCTOPUS_API_KEY,
    ENABLED_SINCE,
  } = process.env;
  if (GITHUB_REPOSITORY !== repo || GITHUB_REF !== "refs/heads/main")
    throw Error("Unexpected target");
  if (
    !APP_ID ||
    !APP_PRIVATE_KEY ||
    !OCTOPUS_API_KEY ||
    !Number.isFinite(Date.parse(ENABLED_SINCE))
  )
    throw Error("Incomplete configuration");
  const app = new App({ appId: APP_ID, privateKey: APP_PRIVATE_KEY });
  let failed = false;
  for (const target of [dive, torch]) {
    try {
      const { gh, install } = await scopedClient(app, target);
      try {
        await processRepo({
          gh,
          install,
          target,
          since: new Date(ENABLED_SINCE).toISOString().replace(/\.\d+Z/, "Z"),
          review,
          key: OCTOPUS_API_KEY,
        });
      } finally {
        await gh.request("DELETE /installation/token");
      }
    } catch (error) {
      failed = true;
      console.error(target.repo, error.status || error.name);
    }
  }
  if (failed) process.exitCode = 1;
}
main().catch((e) => {
  console.error("Octopus Reviewer failed", e.status || e.name);
  process.exitCode = 1;
});
