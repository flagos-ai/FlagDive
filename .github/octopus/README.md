# Octopus Reviewer

GitHub Actions runs the GitHub App on FlagDive main after Offline checks for a PR, on owner commands and twice hourly. No webhook or permanent server is needed. The workflow reads PR diffs through the API and runs only trusted main code. It sends patches to the configured Octopus endpoint. No model output is executed.

## Configuration

Use a dedicated GitHub App installed only on flagos-ai/FlagDive with Contents and Pull requests write access and Actions, Checks and Commit statuses read access. Disable webhooks. Restrict the octopus-reviewer environment to main. Store OCTOPUS_APP_PRIVATE_KEY and OCTOPUS_API_KEY as environment secrets, OCTOPUS_APP_ID and OCTOPUS_URL as environment variables. Set repository variable OCTOPUS_ENABLED_SINCE to the UTC activation timestamp (ISO 8601) last. Delete it to pause future scans and cancel any active run. Manual dispatch defaults to offline tests.

## Operations

PRs created before activation are ignored until lvyufeng posts /review. Only new, unedited, standalone owner comments count. Use /hold and /resume to pause and resume. Keep command comments in place. /review requests a fresh review. For other authors, post /automerge after the latest successful App review. Repeat authorization after changes to the head or base. Labels do-not-merge, needs-human and wip pause processing.

Only matching App reviews are reused. A pass requires no P0 or P1 findings. Sensitive paths in policy.js require manual merge. Merge requires the known Offline checks workflow, successful checks and statuses, no blocking human reviews or unresolved human threads and a clean PR. GitHub enforces the expected head SHA at squash time. Other checks can change between the final read and merge. Use branch rules for server-side enforcement.

Missing patches, more than 300 files, more than forty 16000-character batches or invalid model responses block merging. Empty responses get two retries. Truncated batches split up to three levels, with a 60-call limit per PR and a 32768-token output budget per call. Incomplete reviews remain blocked and retry on scans after 30 minutes. Use /review for an immediate retry. Each run merges at most one PR. Tests use Node 22 and npm ci --ignore-scripts followed by npm test.
