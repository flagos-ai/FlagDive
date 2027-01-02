# Octopus Reviewer V2

FlagDive runs a dedicated GitHub App in Actions. Only trusted main code is checked out. No PR code or artifacts are executed. The reviewer sends patches, limited nearby source and references from changed files to the configured Octopus endpoint. Reviews and notices are in English.

## Setup

Install the App only on flagos-ai/FlagDive. Grant Contents and Pull requests write access plus Actions, Checks and Commit statuses read access. Disable webhooks. Restrict the octopus-reviewer environment to main.

- Environment secrets are OCTOPUS_APP_PRIVATE_KEY, OCTOPUS_API_KEY and OCTOPUS_STATE_KEY. Generate the latter as an independent random 32-byte value encoded in hex. Rotating it invalidates batch checkpoints.
- Environment variables are OCTOPUS_APP_ID and OCTOPUS_URL.
- Set repository variable OCTOPUS_ENABLED_SINCE to a UTC ISO timestamp after setup. Delete the variable to pause future scans and cancel active runs separately. Manual dispatch defaults to offline tests. The model smoke test uses synthetic data and cannot post reviews or merge.
- Run npm ci --ignore-scripts and npm test under Node 22 in this directory.

## Commands and authorization

Only new, unedited, standalone comments by lvyufeng count. Keep command comments in place.

| Command | Effect |
| --- | --- |
| /review | Request incremental review. Also opts a pre-activation PR into automation. |
| /review full | Recompute all batches. |
| /review retry | Reuse successful batches and retry missing results immediately. |
| /hold | Pause and clear prior authorization. |
| /resume | Resume processing without granting authorization. |
| /automerge | Authorize another author's current commit after its successful review. Repeat after a new review. |

Labels do-not-merge, needs-human and wip pause processing. Sensitive files in policy.js always require manual merge. Exact V1 reviews remain historical and cannot authorize V2 merges. Use /review to migrate an unchanged V1 PR.

## Execution

The read-only planner matches a completed Offline checks run by head repository, branch and SHA, including fork PRs with empty workflow_run.pull_requests. Commands select one PR. Scheduled scans catch missed events. Separate PR concurrency groups keep manual verification independent. Each matrix runs up to three PRs concurrently. Each PR processes up to three batches at once. New CI or owner events can supersede old work on that PR.

Reviewers use up to 40 batches of 16000 characters plus up to 6000 characters of context. A bounded lookup reads up to 24 changed source blobs at their exact IDs. P0/P1 candidates go through another model call using the same model and a separate verification prompt. Uncertain findings block. A rejected or pre-existing claim can only be cleared after explicit complete coverage. Incomplete responses never authorize merge. Empty and malformed responses get up to two retries. Truncation and large timed-out requests split a patch up to three levels. Start no further calls after 60 requests, 240000 reported completion tokens or 28 minutes per PR. In-flight calls can exceed the token threshold.

A single App status comment tracks batch reuse and finding counts. Its signed, compressed metadata is public, contains review results and fingerprints, and is scoped to this PR. Oversized or invalid checkpoints trigger recomputation. Successful batches with identical prompt, model, patch and context can be reused on a forward update with unchanged base. Base changes, divergent history and common interface files force a fresh scan. A failure pauses merge and can retry after 30 minutes. Unchanged inline findings are suppressed. Only added lines receive inline comments. Other findings remain in the review summary. A missing fingerprint means no longer reported, not necessarily fixed.

The serialized merge job rechecks the latest App review, head, base, labels, authorization, human reviews, unresolved threads, commit statuses and the designated workflow's logic check. Each run merges at most one PR. A failed matrix delays merges until the next scan. GitHub enforces the expected head SHA at squash time. Other checks can change between the last read and merge. Use server-side branch rules for stronger enforcement. The Actions concurrency queue serializes workers and does not test a speculative merge commit.
