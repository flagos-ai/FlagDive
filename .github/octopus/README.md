# FlagDive PR review

[Octopus Reviewer v2.1.0](https://github.com/lvyufeng/octopus-reviewer/tree/v2.1.0) runs through [the FlagDive workflow](../workflows/octopus-reviewer.yml). Keep repository policy in [octopus.yml](../octopus.yml) and credentials in the octopus-reviewer environment. The GitHub App installation must cover FlagDive alone.

The owner can comment `/review` to request a review or `/hold` to pause merging. Other authors' PRs require owner authorization with `/automerge`. Sensitive paths require manual handling.

When upgrading, pin all four Action references to the same tested commit. On main, dispatch with both verify_only and test_model enabled to test a synthetic patch without writing to PRs.
