import { App } from "@octokit/app";
import { processRepo } from "./worker.js";
import { repo } from "./policy.js";
import { review } from "./review.js";

async function main() {
  const {
    GITHUB_REPOSITORY,
    GITHUB_REF,
    APP_ID,
    APP_PRIVATE_KEY,
    OCTOPUS_API_KEY,
    ENABLED_SINCE,
    PHASE,
    PR_NUMBERS,
    REVIEW_STATE_KEY,
  } = process.env;
  if (GITHUB_REPOSITORY !== repo || GITHUB_REF !== "refs/heads/main")
    throw Error("Unexpected target");
  if (
    !APP_ID ||
    !APP_PRIVATE_KEY ||
    !["review", "merge"].includes(PHASE) ||
    (PHASE === "review" && (!OCTOPUS_API_KEY || !REVIEW_STATE_KEY)) ||
    !Number.isFinite(Date.parse(ENABLED_SINCE))
  )
    throw Error("Incomplete configuration");
  const numbers = JSON.parse(PR_NUMBERS);
  if (
    !Array.isArray(numbers) ||
    !numbers.length ||
    numbers.some((n) => !Number.isSafeInteger(n) || n <= 0)
  )
    throw Error("No valid PR target");
  const app = new App({ appId: APP_ID, privateKey: APP_PRIVATE_KEY });
  const { data: install } = await app.octokit.request(
    "GET /repos/" + repo + "/installation",
  );
  if (
    install.repository_selection !== "selected" ||
    install.account.login !== "flagos-ai" ||
    !install.app_slug
  )
    throw Error("Unexpected installation");
  const gh = await app.getInstallationOctokit(install.id);
  const { data: scope } = await gh.request("GET /installation/repositories");
  if (scope.total_count !== 1 || scope.repositories[0].id !== 1517757071)
    throw Error("Install only on FlagDive");
  await processRepo({
    gh,
    install,
    since: new Date(ENABLED_SINCE).toISOString().replace(/\.\d+Z/, "Z"),
    review,
    key: OCTOPUS_API_KEY,
    numbers,
    phase: PHASE,
    stateKey: REVIEW_STATE_KEY,
  });
}
main().catch((e) => {
  console.error("Octopus Reviewer failed", e.status || e.name);
  process.exitCode = 1;
});
