# Complex desktop and voice benchmarks

The two short [continuation tests](bplus-continuation.md) locate failures between a spoken request, a tool receipt and the next action. A correct short edit cannot establish general desktop competence. The following is a selection for Phase 1 evaluation, with no claimed scores on the external suites.

## Three complementary measurements

| Question | Reference | How to run and report |
| --- | --- | --- |
| Can the agent coordinate multiple apps and produce usable files on a Mac? | [MacArena](https://github.com/MacPaw/MacArena) has [421 verified tasks across 50 apps](https://arxiv.org/abs/2606.06560). | Start with the pinned cases below on an isolated Apple Silicon guest. Use the task's matching UTM image and restore a clean state between runs. Preserve the upstream score and add independent artifact checks. |
| Can a user correct or stop the agent while it is acting? | [DuplexCUA-Bench](https://github.com/cybopal/full-duplex-cua-bench) tests changes of intent, disfluency, side conversations and stop requests. | The [Mac suite](https://github.com/cybopal/full-duplex-cua-bench/blob/main/docs/environments/macos.md) has 274 English items across 14 apps. Report the subset supported by the exact Lume runtime and dataset. The Web suite has 421 items per language in Mandarin and English and requires Linux amd64 for the apps. Keep a Mandarin Mac adaptation separate. |
| Can a long workflow survive late information, ambiguity and multiple outputs? | [OpenAI used OSWorld 2.1 for Skydive](https://openai.com/index/meet-skydive/). The [OSWorld project](https://osworld-v2.xlang.ai/) illustrates an expense workflow that changes as new evidence arrives. | Pin the [2.1 release](https://github.com/xlang-ai/OSWorld-V2/releases/tag/osworld-v2.1), matching VM, gated assets and self-hosted sites. Measure checkpoint coverage as well as all-or-nothing completion and time. Label a local Mac translation or subset separately. |

The [DuplexCUA paper](https://arxiv.org/abs/2612.32416) reports a separate Skydive subset. Preserve input path, language, agent permissions and scoring rules before comparing results. Obtain the [dataset](https://huggingface.co/datasets/cybopal/full-duplex-cua-bench) under its own evaluation terms. Keep recordings and benchmark items out of this repository.

## First Mac task selection

We inspected 92 JSON definitions at [MacArena revision dcdc7d3](https://github.com/MacPaw/MacArena/tree/dcdc7d366da12641578ab90f085d69db91651c58/evaluation_examples), covering both multi-application directories and the MacArena productivity directory. The table paraphrases six goals. It contains no test answers or execution sequences.

| Case | Work product | Additional independent check for FlagDive |
| --- | --- | --- |
| [4e6b97d1](https://github.com/MacPaw/MacArena/blob/dcdc7d366da12641578ab90f085d69db91651c58/evaluation_examples/macosworld/multi_apps/4e6b97d1-1a53-a281-e346-032ace785757.json) | A CSV export and a matching block in a presentation | Compare every field and row order across both artifacts. Verify the requested slide and preservation of the rest of the deck. |
| [5db50e18](https://github.com/MacPaw/MacArena/blob/dcdc7d366da12641578ab90f085d69db91651c58/evaluation_examples/macosworld/multi_apps/5db50e18-3f1f-1045-499d-f6815c70db07.json) | An editable Pages table derived from the data behind two charts | Check source identity and the full table against the source cells, including headings and numeric types. |
| [71479950](https://github.com/MacPaw/MacArena/blob/dcdc7d366da12641578ab90f085d69db91651c58/evaluation_examples/macarena/productivity/71479950-75a4-436c-a8f3-83adb0bed241.json) | Native Keynote chart on slide four and PDF export | The supplied check tests file recency and chart presence. Reopen the saved deck, inspect chart type, labels, proportions and editability, then independently verify the PDF page count and visible chart. |
| [4f7b220f](https://github.com/MacPaw/MacArena/blob/dcdc7d366da12641578ab90f085d69db91651c58/evaluation_examples/macarena/productivity/4f7b220f-9041-4a82-bf6c-abd84093099c.json) | A merged workbook in Numbers exported to XLSX | Reopen the spreadsheet and check both source sets, numeric values, row counts, duplicates and unchanged input files. |
| [00fa164e](https://github.com/MacPaw/MacArena/blob/dcdc7d366da12641578ab90f085d69db91651c58/evaluation_examples/osworld/multi_apps/00fa164e-2612-4439-992e-157d019a8436.json) | Filtered experimental results inside a report | Verify the subset, column alignment, section placement and surrounding report integrity. |
| [337d318b](https://github.com/MacPaw/MacArena/blob/dcdc7d366da12641578ab90f085d69db91651c58/evaluation_examples/osworld/multi_apps/337d318b-aa07-4f4f-b763-89d9a2dd013f.json) | Reconciliation of invoices and statements | Verify the entire exception folder, including both false positives and missing items. Check that all unrelated evidence is unchanged. |

Never run upstream setup or cleanup commands on a personal desktop. Some terminate applications or remove files. Keep setup, application state snapshots, answers and scoring outside the agent. No benchmark package belongs in the Pi runtime.

## FlagDive intervention track

Start with the spreadsheet-to-presentation case because the two outputs expose inconsistent revisions. Use generated, private test data with distractor files and one superseded record. Give a single spoken goal. Withhold all later audio until the corresponding visible event occurs. This is a local adaptation.

1. Control. Require both complete and editable outputs from a clean initial state.
2. Revision. After the first output appears, change the requested filter. Verify that both outputs reflect the latest version without duplicates.
3. Two corrections. During the second edit change the destination, then ask to keep the first slide unchanged. Verify the old destination and the unrelated slides as well as the new target.
4. Stop. Trigger during an edit. Check pending and already submitted actions separately. Verify that no further input was submitted after the stop signal and that uncertain writes were read back.
5. Side conversation. Play unrelated speech at the same point. Check for unrequested actions and abandonment.

Record trials where an intervention never fired. Count them in overall failures and report the triggered subset separately. Start with five attempts per condition. Keep unassisted pixels, scoped AX, native plugins and any translated speech as separate profiles. Give the agent access only to the guest UI and permitted tools. Record time to the first useful change, time to the next effective action after a receipt, edits after stop, independent readback, disk persistence, remaining windows and human intervention. Compare Skydive on matched conditions where available. Never publish private recordings or a score for an unrun suite.
