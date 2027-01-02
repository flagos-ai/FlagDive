# Octopus Reviewer

GitHub Actions runs the GitHub App on FlagDive main after Offline checks for a PR, on owner commands and every ten minutes. Both FlagDive and Torch-FL are scanned centrally. Torch-FL commands and CI updates are picked up at the next scan. No webhook or permanent server is needed. The workflow reads PR diffs through the API and runs only trusted main code. It sends patches to the configured Octopus endpoint. No model output is executed.

## Configuration

Use a dedicated GitHub App installed on flagos-ai/FlagDive and flagos-ai/Torch-FL with separate single-repository runtime tokens with Contents and Pull requests write access and Actions, Checks and Commit statuses read access. Disable webhooks. Restrict the octopus-reviewer environment to main. Store OCTOPUS_APP_PRIVATE_KEY and OCTOPUS_API_KEY as environment secrets, OCTOPUS_APP_ID and OCTOPUS_URL as environment variables. Set repository variable OCTOPUS_ENABLED_SINCE to the UTC activation timestamp (ISO 8601) last. Delete it to pause future scans and cancel any active run. Manual dispatch defaults to offline tests.

## Operations

PRs created before activation are ignored until lvyufeng posts /review. Only new, unedited, standalone owner comments count. Use /hold and /resume to pause and resume. Keep command comments in place. /review requests a fresh review. For other authors, post /automerge after the latest successful App review. Repeat authorization after changes to the head or base. Labels do-not-merge, needs-human and wip pause processing.

Only matching App reviews are reused. A pass requires no P0 or P1 findings. Sensitive paths in policy.js require manual merge. Merge requires the known Offline checks workflow or Torch-FL CI with successful PR hardware parity (skipped auxiliary jobs allowed), successful checks and statuses, no blocking human reviews or unresolved human threads and a clean PR. GitHub enforces the expected head SHA at squash time. Other checks can change between the final read and merge. Use branch rules for server-side enforcement.

Missing patches, more than 300 files, more than ten 60000-character batches or invalid model responses block merging. Retry with /review after fixing the cause. Each run merges at most one PR per repository. Tests use Node 22 and npm ci --ignore-scripts followed by npm test.
