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

## First local pilots

[Run the local fixtures](../bench/reconcile/README.md) or inspect [the sanitized attempts](../bench/reconcile/trials.csv). These use Mandarin TTS injected once, scoped window video at 10 Hz, AX, Pi Core and MiniCPM-o 5.5. No transcript, microphone, replay or decision model. All attempts had zero M4 counter delta. This is not an official benchmark run.

| Local reconciliation | Both statements seen | Typed and persisted as proposed | Exact final answer | First visible change | Time to type |
| --- | ---: | ---: | ---: | ---: | ---: |
| r1–r5, aad8228 | 5/5 | 0/5 | 0/5 | 2.77 s (5) | no writes |
| r6–r10, 288dabb | 4/5 | 4/5 | 1/5 | 2.54 s (4) | 12.74 s (4) |

Times are means from the end of the first recording, conditional on reaching each event. The sets ran sequentially with fresh inputs. The small samples do not establish a speedup. The correct trial missed the 20 s disk deadline. TextEdit autosaved the exact bytes about 33 s after input, before cleanup. No explicit save action was issued. The original sources remained intact, no late desktop inputs were logged and the targeted cleanup found no remaining fixture windows.

- r1 stalled after both inputs. r2–r5 issued incorrect values and the pre-write source check failed while Stage Manager showed thumbnail-size windows. This also interrupted the stream. A separate read-only probe reproduced that visibility failure. No rejected write was replayed.
- r6, r7, r9 and r10 restored the pinned sibling, checked the unchanged source again, then checked the destination before posting. Two included an extra row, one omitted rows and one was exact. r8 issued no tool call. A successful tool receipt alone would have overstated task completion.
- p1 was a separate development build of the two-output profile, before the final callback drain fix. The draft matched and persisted. The model separately requested the correct one-slide export. A system prompt interrupted the Keynote transition, the captured window could not be verified, and no presentation was credited. No revision was sent. The subsequent blank-window check only verified startup, pinning and cleanup. The export and revision tracks remain unvalidated.

## Matched local reconciliation

Use [per-run metrics](../bench/reconcile/trials.csv) and the [paired audit](../bench/reconcile/paired.csv) together. The new arms reuse the two synthetic tables and audio bytes of r6–r10 in the same order. Each attempt starts a new session with fresh names and an empty document. The agent gets neither earlier events nor answers. The comparator checks identical input text, row order, amendment and WAV digest offline. These are successive small development runs with reused data, not a randomized trial or a held-out estimate.

| B+ arm | Both inputs read | Exact final file | Exact without any input refusal | Mean first change | Mean first input |
| --- | ---: | ---: | ---: | ---: | ---: |
| r6–r10, 288dabb | 4/5 | 1/5 | 1/5 | 2.54 s (4) | 12.74 s (4) |
| r11–r15, eee539e | 4/5 | 4/5 | 1/5 | 2.32 s (5) | 13.47 s (5) |
| r16–r20, 06a08ae | 5/5 | 2/5 | 2/5 | 2.78 s (5) | 12.26 s (3) |
| r21–r25, ac251d5 | 4/5 | 3/5 | 3/5 | 2.35 s (4) | 11.06 s (3) |

- The first change combined an action-first reminder and a local read-only comparison of already observed AX data. No ablation isolates either effect. The host aligns both columns, applies explicit corrections and groups all IDs by equality. The model decides whether to open the inputs, which rows and columns to select and what text to submit. This is assisted B+, not raw AX or pure vision.
- r11, r12 and r15 recovered with fresh calls after an early open was refused. r14 passed without a refusal. In r13 the model skipped the source after a refusal, switched to the browser and copied all five values. The folder listing counted as a visited window, so the controller suggested writing without mentioning that the body was missing.
- 06a08ae removed the warm-up read and distinguished a folder visit from reading the file. No premature call reached the client on these five runs. r16 and r18 passed, including the input that failed in r8 and r13. r19 chose the right pairs but misordered them and described them as sorted. r17 and r20 stopped after the last observation was acknowledged. r20 spoke the correct result but issued no write. The server reported a message without a corresponding new function call. The trace cannot identify what happened before server parsing.
- ac251d5 puts the available next action and destination after the paired observation. All three submitted writes were exact. r23 spoke the correct result but never requested a write. After the last receipt, the returned message ended about 9.6 s later, only ~3.3 s before session closure. r24 emitted function-like syntax in the assistant transcript, with zero formal tool events. The client correctly ignored it. Neither failure proves whether the backend discarded any candidate calls.
- `inputs_ack_to_type_ms` measures the later of the two read acknowledgments to the first write request, when both exist. This averaged 5.68 s (4) in the reference and 4.28 s (3) with ac251d5. Missing requests are failures and have no latency. Do not treat the difference as a controlled speedup.
- In the audit, `match` names the reference input, `comparison` counts structured views and `called_after_speech` counts calls after the speech marker. Extra and missing pairs are set differences on nonempty drafts. Exact correctness also requires ordering, formatting, unmodified sources, original input evidence and the independently rescored file. `clean_pass` additionally excludes any input refusal. A refusal can be a correct safety decision. A replay always disqualifies a clean pass. Audio replay was disabled for every arm in the table above.
- `short_disk` requires the early check after blur. `within_20s` uses the separate deadline relative to typing. `observed_disk_ms` measures typing to the successful pre-close check for correct files. It is an upper bound, not a filesystem event timestamp. TextEdit handles persistence. Do not attribute autosave variation to the model.

### Separate opt-in recovery experiment

r26–r30 at 1eb60f5 used the same five input pairs with one optional original-audio replay in the same session. The scorer groups this policy separately even if no replay occurred. Two of five passed before replay, with no further passes after replay. All five read both sources. Four wrote, of which two chose the correct pairs but got the order wrong. First visible change averaged 3.21 s (5), time to input 9.14 s (4). Order matters for exact success.

r30 exposed a scheduling race. Narration was still recent when 13 idle units had elapsed since the last receipt. Replay started at 43,532 ms. A correct formal write arrived 276 ms later, during replay. It was refused. A fresh focus call after replay failed the AX visibility check and the stream ended incomplete. No write reached the document. The timing does not establish that replay prompted the call. Do not count it as a success.

2ceedb8 adds a bounded quiet interval to unranked B+. At the old threshold, r30 had only two quiet units. The controller now allows five quiet units, with an 18-unit absolute idle cap and the existing session deadline. Transcript text only affects the timing. It never supplies an action or arguments. A regression test delivers a fresh formal call during the extra interval. Another test covers continuous narration.

r31 is a single targeted retest of r30 with the new guard and the same recovery policy. The fresh call arrived before the threshold. The exact file passed without replay. Neither the grace interval nor recovery was exercised live in r31. Keep this attempt separate from both five-run arms. All r6–r31 attempts had unchanged input artifacts, zero M4 counter delta, zero decision-model requests, no logged stale or late submissions and verified cleanup of the fixture windows.
