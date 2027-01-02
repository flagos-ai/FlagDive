# FlagDive PR review

[Octopus Reviewer v2.3.0](https://github.com/lvyufeng/octopus-reviewer/tree/v2.3.0) runs through [the FlagDive workflow](../workflows/octopus-reviewer.yml). Keep repository policy in [octopus.yml](../octopus.yml) and credentials in the octopus-reviewer environment. The GitHub App installation must cover FlagDive alone.

The owner can comment `/review` to request a review or `/hold` to pause merging. Other authors' PRs require owner authorization with `/automerge`. Sensitive paths require manual handling.

When upgrading, pin all four Action references to the same tested commit. On main, dispatch with test_model enabled to test a synthetic patch without writing to PRs.

For a read-only model replay, set replay_pr to the PR number. The panel appears only in the Actions summary.

The fastFirstPass setting requests non-thinking mode for the initial pass. Blocking findings still receive independent verification. Set fastFirstPass to false to restore the standard request strategy.

A complete independent review can mark an uncertain P1 as advisory. Confirmed P1, uncertain or confirmed P0 and incomplete results still pause merging. The review worker retries timed-out work once within its original limits.

The replay job summary previews the compact review, inline comments and status with word counts. No preview is posted to the PR.
