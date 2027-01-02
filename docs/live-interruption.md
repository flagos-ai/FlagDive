# Keynote foreground probes during a background edit

Opt-in experiment for #10. The default replay path is unchanged. The only remote decision maker is MiniCPM-o 5.5. Use the existing window-scoped Keynote setup, local speech binary, Pi dependencies and a private Realtime gateway. Do not run alongside another desktop controller. Start with no open Keynote documents.

## Protocol

Use three 16 kHz mono PCM16 WAV files with matching reference texts (initial request and two title revisions). The initial request asks the model to plan and write six slides. Inject revisions after native insert readbacks 1 and 3. Both retain the body and continue the plan. The second requests export. A fourth WAV asks about progress after readback 4. No text reference for that probe. Only the replay feeder sees the cue point. The local speech classifier receives incremental recognition results, never the clip ID, expected page or script. It handles a narrow class of Mandarin progress questions, not open-ended dialogue.

```sh
node scripts/keynote-live.cjs --out "$TRIAL/run" --plan-pages 6 --reopen \
  --wav "$INPUT/0.wav" --first-text "$(cat "$INPUT/0.txt")" \
  --interrupt "$INPUT/1.wav" --after-page 1 --revision-text "$(cat "$INPUT/1.txt")" \
  --interrupt "$INPUT/2.wav" --after-page 3 --revision-text "$(cat "$INPUT/2.txt")" \
  --side-after 4 --side-wav "$QUESTION"
python3 -B scripts/score-resume.py "$TRIAL/run" --pages 6 \
  --expect-title "1=$TITLE1" --expect-title "3=$TITLE3"
```

Omit both side flags for the baseline. Use fresh directories and the normal bridge counter snapshots in run.before and run.after. Without them the M4 check fails closed. Keep recordings, text, logs and documents private. After scoring, close only the test document before repeating.

## Boundaries

The optional path binds a native batch to a shared Pi writer. Individual edits have native receipts. A speech onset immediately holds admission for the next write. Already dispatched Apple events may settle. After silence allow time for delayed ASR revisions. Clear read-only questions surface the verified count locally in the floating bar. Unknown speech invalidates the old turn. Revisions use the existing Keynote plan, readback and fresh MiniCPM tool call. The next generation can receive buffered speech from the hold. A model never receives a fabricated user answer. The local title constraints reject changes to unrequested content.

Report admission separately from semantic retirement. The scorer checks original plan provenance, exact retained content, one document, no stale writes, native reopen and editable PPTX. A probe not reached supplies no false-interruption observation. A temporary admission hold is expected. An interruption means retiring the generation before the next insert. Report actual continuation independently of document success.

## Real desktop replay, January 2, 2027

Mac mini, native Keynote, real restricted window video via WebRTC, standard 51277 gateway route, 1000 ms units, target 10 Hz. Final median frame event rate 9.89 Hz including masked frames. Reused three synthetic recordings with matching text. Added five local synthetic questions because the original set contained no progress question. No microphone, playback, extra decision model or M4 request. No spoken answer or echo cancellation measured.

| Cohort | Verified / attempted | False retirements / probes reached | Pages at exit, in order |
|---|---:|---:|---|
| Original double correction | 5/5 | N/A | 6,6,6,6,6 |
| Extra progress tool and immediate ASR classification (discarded) | 0/5 | 1/1 | 0,4,1,0,1 |
| Original tool surface and bounded local ASR tail | 3/5 | 0/3 | 0,6,6,1,6 |

Two earlier setup failures (unsupported schema and a recognizer restart failure) never reached the probe. The discarded cohort had two initial planning failures, two first-revision failures and one progress question classified on a partial transcript. The replacement changes multiple factors. These small sequential samples do not isolate a causal effect.

| Final trial | Elapsed ms | Question end to local report / next insert request ms | Outcome |
|---|---:|---:|---|
| 1 | 54269 | — | Prefixed malformed plan rejected |
| 2 | 82914 | 598 / 1396 | Verified |
| 3 | 80212 | 603 / 1507 | Verified |
| 4 | 68004 | — | Body included in title field, rejected |
| 5 | 87686 | 601 / 1470 | Verified |

Median / nearest-rank P95 in ms. Missing milestones are excluded from latency only.

| Interval | Baseline (n) | Final (n) |
|---|---:|---:|
| Onset to write hold | — | 20.5 / 23 (10) |
| Onset to old generation retirement | 19.5 / 24 (10) | 982 / 1004 (7) |
| Revision clip end to title readback | 4256.5 / 7983 (10) | 5207 / 9925 (6) |
| Revision clip end to next insert request | 6195 / 9726 (10) | 7017.5 / 11630 (6) |
| Successful start to result | 80421 / 83129 (5) | 82914 / 87686 (3) |

No new edit, save or export requests during the ten final holds. Zero stale writes. All three delivered probes reported the confirmed count and continued in the same generation. These results cover neither unrelated questions nor arbitrary microphone interruptions. Keep #10 in progress. Prioritize reliable structured edits and reducing revision delay before expanding the scope.
