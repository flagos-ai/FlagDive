# Complex desktop and voice benchmarks

See the [isolated Linux desktop protocol](../scripts/x11/README.md) for the separate pixel-only diagnostic on an Xorg console.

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

### Spoken markup and missing actions after a receipt

The [SGLang Omni cookbook](https://github.com/sgl-project/sglang-omni/blob/6ff01b8f756e34da33e74de2cdecec22909bb355/docs/cookbook/minicpm_o_5_5.md#fc-session-and-tool-flow) describes separate speech and non-spoken slots. Its [sampler tests](https://github.com/sgl-project/sglang-omni/blob/6ff01b8f756e34da33e74de2cdecec22909bb355/tests/unit_test/minicpm_o/test_fc_duplex.py#L114-L147) cover masking special tool tokens in speech. Ordinary text spelling a function tag is insufficient to establish that a valid control block was generated. Our LAN handshake accepted automatic tools and a 10-frame stack. It rejected mandatory tool choice, prompt overrides and a per-session FC sampling override. It reported no text injection or proactive output. We cannot assume this deployment uses the documented sampler revision or prompt.

[Channel counts](../bench/reconcile/channels.csv) distinguish the following outcomes.

- **Spoken markup**. r24 delivered a function-shaped string via the audio transcript event. The only two completed outputs were messages. There was no formal call or client argument failure. The RTC relay forwards the server's JSON. The earlier trace did not attach a response ID to each transcript fragment, so it cannot assign that fragment to one of the two overlapping messages. This localizes the symptom upstream of Pi. Determining whether the model used the wrong slot, the service parsed an incomplete block, or a server adapter routed it incorrectly requires the deployed slot and parser records.
- **Message after a read**. r23 acknowledged both inputs. The next completed response spoke the correct result and contained no function call. Confirmation of a tool output does not force another call. r21 and later runs also show that messages and calls can coexist in one response. Speech alone cannot be a completion or stall signal.
- **A call at shutdown**. In r34 the read receipt arrived at 28,847 ms, a later message finished at 46,420 ms and another formal call arrived at 46,792 ms, 372 ms later. The client had chosen the idle stop. The call arrived about 243 ms after the scheduled end boundary. The old generic rejection did not record the precise failing predicate. A timing regression reproduced early termination and a separate test verifies that no call can execute after draining. We cannot establish the arguments or validity of the missed call.
- **Content errors**. r33 submitted literal backslash-n separators in a single-line field. r35 omitted two pairs. Both drafts reflected the model's submitted text. No output was silently corrected. Extra and missing pair counts are blank for an unparseable draft.

The scoped client now correlates transcript fragments by response ID, quarantines suspected tool tags from the text output and logs only a marker for the suppressed portion. It never converts a message to a call. Replaying the r24 fragment locally at all 68 two-part split points produced zero dispatches and no tag text. This test covered the text boundary only. It did not mute, inspect or change synthesized audio. A successful read leaves the remaining action explicit in the receipt. A matching completed message can keep the connection open for four media units, bounded by 23 idle units and the original session deadline. Other responses cannot refresh that interval. A stopped or uncertain operation is never resubmitted.

The audit counts formal wire events separately from parsed local calls and applied results. A post-ack stall requires a new message-only completion after an acknowledged read with no subsequent formal delivery. Cells without sufficient correlation metadata are blank. Mixed responses contain both a transcript and a formal call under the same ID. These counts are diagnostic. Only the independent file check determines success.

#### Matched follow-up

The reference is the last full explicit-target arm with one recording, r21–r25. The newer groups repeat its materials in the same order. Each uses a fresh document, one session and no replay. No matching or answer from an earlier attempt entered the model. r32–r41 retain explicit target selection. r42–r46 test `--boundWrite` separately. The latter supplies a single preauthorized destination, never the body. Pi still verifies the destination, and the runner checks it against the independent file evidence.

| Arm | Formal write submitted to macOS | After-read message stall | Exact file | First window change | Input posted |
| --- | ---: | ---: | ---: | ---: | ---: |
| r21–r25, ac251d5 | 3/5 | 1/5 | 3/5 | 2.35 s (4) | 11.06 s (3) |
| r32–r36, 7715006 | 4/5 | 0/5 | 2/5 | 2.76 s (5) | 10.08 s (4) |
| r37–r41, 11c2de1 | 3/5 | 2/5 | 3/5 | 2.98 s (5) | 11.65 s (3) |
| r42–r46, b1ce9aa bound | 4/5 | 0/5 | 3/5 | 2.84 s (5) | 7.76 s (4) |

Times are means from speech end for the attempts reaching each event. The bound arm includes an incorrect write in the input-posted time. On its three exact files, mean time to input was 7.62 s. Between the last source acknowledgment and the write request, mean observed gaps were 4.277 s (3), 2.701 s (4), 4.284 s (3) and 0.484 s (4) in table order. These are event arrival gaps on the client. Calls and acknowledgments can be delivered together. This does not measure inference duration.

r37 and r40 ended with messages after read acknowledgments. r40 exercised the new guard twice but still stalled. r39 passed the r34 material before the extra wait was needed. r43 wrote literal backslash-n separators. r44 received no new response after its last read acknowledgment. Only an earlier mixed response closed. The separate `post_ack_no_new_response` column distinguishes this from a new message-only response. There was no successful live rescue attributable to the guard.

The 15 newer attempts had zero observed transcript-markup events, zero M4 or ranker requests, zero stale or late submissions, intact input artifacts and verified window cleanup. r34 remains a failed stream despite full frame acceptance. Mean delivered rates by new arm were 9.997, 9.994 and 9.992 Hz. The explicit-target and bound arms each passed 3/5. Keep binding opt-in. The small sequential batches cannot establish a change in markup frequency or general task reliability.

### B+ draft review and renewed decisions

Build c226ffc uses `--boundWrite --checkDraft --recover`. This is a combined experiment with a shorter paired read receipt, a single pinned destination, independent local readback checks and bounded recovery. The decision model receives the same Mandarin recording and scoped 10 Hz video plus AX. No reference answer or transcription is supplied to MiniCPM-o. Each run gets fresh windows and an empty document. This compares sequential batches on five matched inputs. It cannot isolate individual effects.

[Draft review evidence](../bench/reconcile/draft-review.csv) separates live attempts from retrospective checks. For the latter we passed the original recording through the local macOS recognizer and reviewed the two observed AX tables and editable draft readback. Of r6–r46, 30 had all three usable observations and a matching foreground readback. The verifier detected four count errors, three key or order errors and two separator errors. None of 21 exact drafts was flagged. These are familiar data, with repeated materials. No desktop actions or new model decisions were made in this diagnostic.

The recognizer did not resolve the exact requested column. An in-session pass therefore checks group membership, order, pair count, separators and consistency with one observed value column. A valid but incorrect choice of column can escape this check. The independent post-session judge still requires the precise corrected values and exact file bytes.

| Matched arm | First exact file | Final exact file | Post-read stalls | Mean ACK to type request | Mean end of speech to posted input | Exact bytes within 20 s of posting |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Default r37–r41 | 3/5 | 3/5 | 2/5 | 4.284 s (3) | 11.65 s (3) | 3/5 |
| Bound r42–r46 | 3/5 | 3/5 | 1/5 | 0.484 s (4) | 7.76 s (4) | 3/5 |
| Checked r47–r51 | 5/5 | 5/5 | 0/5 | 1.975 s (5) | 10.35 s (5) | 0/5 |

Every new attempt wrote once. No replay or revision was triggered. The observed gain of two exact files cannot be attributed to a recovery action or generalized beyond this sample. The 19 formal calls had 19 consumed receipts. There were no stale actions, late submissions, transcript markup, M4 requests or ranker requests. All five window cleanups passed. Delivery averaged 9.999 Hz with 1,650/1,650 accepted slots, including 110 masked slots.

Event gaps include co-delivery. The median ACK-to-request gap was 14 ms with an 8.920 s outlier during narration on r48. Median speech-end to posted input was 7.37 s. The older means exclude attempts that never posted. Native input and file persistence remain separate. TextEdit autosave was observed 32.85–34.37 s after input on the new runs. All five files matched before cleanup and again afterward, but none met the 20 s window. The reason for the slower autosave is unresolved.

### Active save on 20 random statements

[Protocol](../bench/reconcile/README.md#checked-drafts-with-active-native-saving) · [Individual trials](../bench/reconcile/active-save.csv) · [Four tuning attempts](../bench/reconcile/save-tuning.csv)

Build 7788080 ran 20 previously unseen pairs fixed before validation. All attempts used the same 19.501 s synthetic Mandarin recording, isolated Finder, Safari and TextEdit windows, scoped live H.264 video, AX, paired-table assistance and local speech constraints. MiniCPM-o 5.5 provided the decisions and Pi dispatched the tools. The host handled verification and the Save command. This is a single repeated instruction with randomized inputs. Neither general desktop reliability nor live microphone performance can be inferred.

| Outcome | One difference | Three differences | Overall |
| --- | ---: | ---: | ---: |
| First proposal correct and persisted without retry | 13/13 | 6/7 | 19/20 |
| Exact file before cleanup and at rescore | 13/13 | 7/7 | 20/20 |
| Native save verified and persisted within 20 s | 13/13 | 7/7 | 20/20 |

r75 first proposed line escapes, rejected before posting. A new call used the correct separators but the wrong order. An independent AX review requested a revision. A fresh formal call arrived 901 ms after that ACK, rewrote the same editor once and passed review. Only the corrected text was actively saved. No trial replayed audio. As in the earlier sample, local recognition did not resolve the exact value-column name. The independent offline judge required the precise requested amounts.

| Client interval | Mean | Median | P95 | Maximum |
| --- | ---: | ---: | ---: | ---: |
| Comparison ACK to first write request | 1.205 s | 0.475 s | 4.043 s | 7.134 s |
| Speech end to first posted input | 8.588 s | 7.756 s | 11.292 s | 14.441 s |
| Last posted input to disk confirmation | 0.511 s | 0.504 s | 0.654 s | 0.704 s |
| Speech end to disk confirmation | 9.235 s | 8.293 s | 13.725 s | 14.933 s |

P95 uses nearest rank. Event gaps include co-delivery, with nine requests arriving within 1 ms of the ACK. Three attempts had transcript output between the ACK and the first write request, including the slowest r74. Earlier r47–r51 had a 1.975 s mean and 8.920 s maximum ACK gap, with a 0.014 s median. The new mean and maximum were lower but the median increased. Different materials, sample sizes and prompt changes preclude a causal estimate. The prior sample had 0/5 files on disk within 20 s and relied on automatic saves.

All 82 tool calls received acknowledgments. The transport accepted 6,290/6,290 slots at a mean 9.997 Hz, including 441 masked and 87 held slots. No stale or late actions, transcript tool markup, M4 requests or auxiliary decision requests were observed. Cleanup and original input integrity checks passed in all 20 sessions.

Separate tuning runs used two other inputs. On dffc184 r52 succeeded after one original recording replay. r53 received a correct revision but lost Safari visibility during revalidation and stopped with an incomplete stream. On 5e68bbb r54 rejected a multiline call with a generic refusal. r55 wrote an extra column with incorrect separators and stalled after review. These failures motivated the pinned background check, current raw observation and precise preflight feedback. All four remain outside the fixed-build validation set.

#### Separate correction controls

[Control attempts](../bench/reconcile/repair-controls.csv) used isolated fresh windows on build 7788080. A test-only adapter kept the original wire event, changed a copy of the first parseable pair list before Pi, and left all later proposals untouched. No answer key was provided. The standard scorer excludes every control session. Correction credit required a bad initial native readback, acknowledgment of the failed review, a fresh call from MiniCPM-o, exactly one correct replacement, a confirmed native save, and exact independent checks before and after teardown.

All three injected errors were detected and repaired. The first valid repair request followed its receipt by 898 ms for an omission, 2,987 ms for a duplicate and 897 ms for a reversed sequence. These are three individual controls on the same three-row material as r56. They do not estimate a population recovery rate.

In two additional control attempts the first proposal was unsuitable for the intended perturbation. In negative77 a multiline proposal was rejected and the model recovered naturally. In negative78 a single pair could not be reversed. The model omitted two pairs, then proposed spaces between pairs. That correction was refused and the draft stayed wrong. Both skipped injections are included in the control CSV. The dedicated failure message for rejected revisions was added after this batch.

Two follow-up attempts on 43fea6b targeted a missing pair followed by a bad delimiter in the revision. In negative81 the omission was detected, but no repair call arrived. The incorrect draft remained and no active save ran. In negative82 the adapter also substituted spaces between pairs in the first repair proposal. The guard refused it before posting, described the separator and kept the existing draft. The next formal call arrived 2,905 ms after the original mismatch ACK and corrected the file. Both attempts used the same input as negative76. This later build has only the two follow-up trials and regression tests, not a second 20-case evaluation.

## Stressing the tail and the second refusal

[Matched tail inputs](../bench/reconcile/ack-tail.csv) reuse the five largest comparison-ACK to first type gaps in the previous twenty runs, in descending order. All comparisons use identical source rows and audio for each case. Selection on the slow baseline favors regression to the mean. These trials probe mechanisms, not population latency. All use scoped desktop video, Pi, local speech constraints, paired data, a bound editor and checked commit. No M4 or secondary decision model. The ACK gap is a client inter-event interval. Calls can arrive in the same inference unit as the ACK.

| Arm | Correct final files | First raw proposal exact | Median / max ACK to type | Median / max speech end to confirmed disk |
| --- | ---: | ---: | ---: | ---: |
| r, 7788080, original replay enabled, unused | 5/5 | 5/5 | 4.010 / 7.134 s (5) | 11.666 / 14.933 s (5) |
| tail, 94b6c7b, short recorded reminder | 4/5 | 4/5 | 2.178 / 10.167 s (5) | 8.806 / 16.034 s (4) |
| fast, 1b60487 computer path, terse comparison and checked formatting, no audio recovery | 4/5 | 2/5 | 0.936 / 3.103 s (4) | 8.683 / 10.880 s (4) |
| guard, 1b60487 computer path, same with one allowed goal replay | 5/5 | 4/5 | 0.937 / 26.201 s (5) | 8.791 / 33.900 s (5) |
| brief, b335fef computer path, short optional cue, no replay | 5/5 | 4/5 | 0.018 / 4.044 s (5) | 7.996 / 11.774 s (5) |

In guard63 the only proposal arrived after replaying the entire instruction. Only three of five guard trials had an exact raw proposal without replay. In brief59 the client joined the correct pairs. No brief trial reached the cue trigger. The lower median in this sample cannot be attributed to the reminder. The 1–18 ms gaps in three brief trials indicate tightly grouped events and tell us little about inference time. Use end-of-speech to disk as the user-facing measure. The separate arms are repeated runs on the same selected cases, with variable model behavior.

Times condition on reaching the event. The reminder was sent in tail74 and tail56. In tail56 the model submitted all the requested numbers with escaped row breaks. Pi refused the input, the model narrated completion, and the file stayed empty. Keep the reminder off by default. In fast56 and fast59 the editor received the same digits and order with corrected separators. In fast63 all receipts were consumed but the model made no write request. A timeout is a failure even with an intact stream.

[Injected controls](../bench/reconcile/ack-controls.csv) are excluded from task success. Run the same three-discrepancy material in fresh sessions, remove the final pair from a copy of the first well-formed CSV proposal before Pi, then replace between-pair separators in the first well-formed repair with spaces. Preserve the original wire arguments. Require a new formal call after the mismatch ACK, native readback and one exact active save. No user goal, row or value is supplied by the fault injector.

- negative83–87 at 94b6c7b all made a fresh proposal. Four of five passed after a second refusal. The fifth stopped after the second ACK despite a complete reminder. The four successful replacement calls arrived 2.927–3.032 s after the initial mismatch ACK.
- negative91–95 used the 1b60487 computer path. Four of five triggered both defects. All four made a fresh proposal, received local delimiter assistance, passed readback at 1.524–1.622 s and saved once. negative91 used escaped row breaks on the initial proposal, so the injector skipped it. That file was exact after formatting but contributes no repair success. This addresses a redundant rejection when the cells are already complete. It cannot infer missing values or force an absent model decision.

## Multi-output reports and inventory decisions

[Per-attempt evidence](../bench/reconcile/workflows.csv) and [reproduction commands](../bench/reconcile/README.md). Local synthetic macOS tasks inspired by multi-output and interruptible computer-use benchmarks. There are no official VM scores here. All trials use Mandarin PCM injection, no transcript in the prompt, MiniCPM-o 5.5, scoped SCStream video over WebRTC at a 10 Hz target, AX observations and Pi. Neither a separate decision service nor M4 took part. This measures an assisted workflow. The first window is Finder. Inputs are local, generated independently of the controller. Each trial gets a fresh folder and a fresh document. No voice replay or retry of the same session.

The model requests the TextEdit change. The host saves only a matching echo of its proposal, including a semantically wrong one. The independent judge reconstructs the result from the source fixtures, checks exact bytes before cleanup and grades the stream. A successful save alone is insufficient. In particular, `speech_to_save_ms` is the first speech end to the draft save, even for a wrong value. A revision trial can have an initial proposal blocked during speech. `first_proposal_exact` compares the very first proposed text to the final target, including blocked calls.

### Report and mid-task change

An observed Safari table contains two approved and four pending orders in random order. Write approved IDs and amounts in source order, then create a one-slide report with the same values. In the change condition, inject a second recording only after the Safari receipt. It changes the filter to pending. Writes are rejected through the new utterance and a one-second guard. The model must make fresh calls to write and to export. This tests a change before the first edit, without undoing committed work. Normal and interrupted trials alternate, with independent random rows.

Keynote is an explicit native plugin. The model supplies the title and body. The local tool pins the AX document, PID and SCWindow, reads the page back, saves, exports, reopens and closes the original. The offline scorer rechecks editable PPTX shapes against the input. Keynote itself is masked on the remote track. The two reopen latencies count only completely verified reports. Both include native execution and verification. The first clock starts at the end of the original utterance, the other at the end of the revision.

Earlier diagnostics p2–p4 had exact drafts and reached the export tool. Nested pixel capture failed before slide insertion in all three. They are retained separately. The new native guard (dd95dd5) uses local window metadata and page readback instead of a concurrent screenshot. Each failed blank was checked against its trial identity and unchanged state before closing. The cleanup field covers the scoped Finder, Safari and TextEdit fixtures. It does not prove a Keynote export.

| Native guard | Task | Exact draft on disk | Full verified output | End of most recent speech to reopen on successes |
| --- | --- | ---: | ---: | --- |
| dd95dd5 | Report p5–p8 | 3/4 | 2/4 | 15.036 and 14.178 s |
| dd95dd5 | Change u2–u4 | 3/3 | 2/3 | 15.209 and 14.044 s |
| 18a030c | Report p9 | 1/1 | 0/1 | No export request |
| 18a030c | Change u5–u6 | 2/2 | 2/2 | 15.122 and 15.378 s |

The guard changed during the run. These are diagnostics split by build. The samples cannot establish a benefit from interruption. All five change trials delivered the second recording before the first write. No earlier proposal was posted. The scorer requires the saved draft, PPTX and reopened slide together.

- p6 focused TextEdit first and stopped after the receipt. It never read Safari. p9 read Safari and saved the right numbers, then finished speaking without calling the export tool.
- u4 failed in native inspection before the first insertion. The evidence does not identify the cause. p8 reached the window deadline. With the blank still open, the focused test window and an existing Keynote window had the same dimensions and x origins two points apart. The old three-point tolerance made both candidates eligible. The old binary returned ambiguous. The new metadata check found one exact match twice and rejected an unfocused document path. The check itself did not edit either document. Both failed test blanks were closed after ID, path, slide count, empty content and modified-state checks.
- In the two subsequent change trials, the turn guard rejected a premature proposal and a later call completed the revised work. The corrected inspection path did not run in p9 because the model did not request it.

### Two-source inventory

Open the file in Finder, read four minimum quantities and compare them with six shuffled Safari inventory rows. Exclude frozen, unmatched and sufficiently stocked items. Compute shortages and write pairs in increasing ID order. For each index all three arms use byte-matched source contents, web table and voice. Only the host judge knows the answer. No controller computes a difference, chooses rows, orders the result or supplies output digits. The two assisted arms expose generic row alignment and can join complete numeric pairs under an explicit spoken comma constraint.

- stock1–5 used ordinary observations and active save. Zero of five passed. One proposal had correct cells with line breaks and was rejected. Two saved drafts failed the independent check for order or inclusion. One trial never proposed a write. In stock3 the model emitted formal arguments after the session started draining. The acknowledged read was at 29.627 s and the late call at 47.548 s. This is a client timing failure. b335fef adds up to two additional inference units only for a recent active response under a stable read. There is no retry of a posted write.
- row1–5 used both full observations and aligned rows. Zero of five passed. Four stopped after reading the two sources. One saved a frozen item. The duplicate representation adds context without evidence of a benefit here.
- join1–5 used the compact receipt from bad339c on the 18a030c build. It includes each aligned cell once and both source orders. Five made a write and saved once. Three first proposals and files were exact, without formatting repair. Their speech-end to confirmed save times were 22.892, 7.932 and 17.921 s in trial order. The other two files both included a frozen item even though the receipt contained its status. One correct write on join3 followed an extended wait for an active response. Neither the prompt nor timing change in isolation has been shown to cause the gain.

The compact arm received 1,860/1,860 frames at 9.996–10.001 Hz, including 109 masked frames. These are transport counters, not decision frequency. Across all 28 workflow rows, including the three earlier diagnostics, the bridge counter deltas, separate decision requests, stale and late desktop submissions were zero. All scoped fixture cleanups passed. Do not pool the different guard or receipt versions as one success rate. The high-level API, scoped desktops and synthetic inputs limit generalization to unfamiliar graphical applications.
