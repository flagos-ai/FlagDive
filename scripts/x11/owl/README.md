# Optional point localization on the isolated X11 seat

This experiment changes one argument in the existing Pi tool set. MiniCPM-o still decides when to click and what to click. It supplies a short description in `click(target)` instead of estimating `click(point)`. Only a validated native click can request a location. The locator has no desktop access, plan, action history, task transcript, or continuous stream. Keep these trials separate from unaided group C. There is no dependency change in the Node runtime.

## Optional source JPEG transfer

For a capture provider with cached **original JPEG bytes** and their SHA-256
digest, add `--source-jpeg` to the point worker at startup. The operator
and controller must also support this mode. Use a single configuration for
the entire comparison. The default worker and the isolated X11 snapshot
provider continue to use PNG.

The first request uses PNG. A successful reply can advertise
`X-FlagDive-Source-JPEG: sha256` for the next lookup on that client.
The browser operator can then send the original cached image without a
second screenshot or another lossy encoding. The client and server check
the original digest. The model still sees a single RGB image and a target
description. The client logs the encoding and base64 length. A missing
capability leaves the next lookup on PNG. A failed lookup never replays
the request. Providers that transform or resize the source keep PNG.
Target stability, age, input and cancellation checks are unchanged.

To measure only serialization, encoding and decoding, from the repository
root with Pillow installed run
`PYTHONPATH=. python3 -B tests/locator_formats.py`. Two warmup images
precede 40 paired synthetic sources. The format order rotates within each
density group. Decoded RGB must match for every pair. On a local Mac the
40 PNG request bodies totaled 12,962,516 bytes and the original JPEG
requests totaled 3,378,232 bytes. Local processing P50/P95 was 14.98/20.08 ms
and 1.39/1.75 ms respectively. The probe excludes network transfer, the
Node controller, inference and live input. Actual savings depend on the
image and the codec builds. There is no click accuracy claim.

## Run a private locator

Use only an authorized disposable display with the [X11 isolation requirements](../README.md). The locator sees one full-resolution PNG per accepted request, which may differ from the resized 10 Hz video. The HTTP worker binds to loopback, assumes a trusted, private host and has no authentication of its own. Use a private tunnel to each explicitly approved server. Never expose this endpoint publicly. Keep all raw images, speech, task material and logs out of source control.

The worker reads the system prompt as data from the pinned [MIT MobileAgent implementation](https://github.com/X-PLUG/MobileAgent/blob/89f32f36745ec3cb2d5b9ad85d617060d4343c41/Mobile-Agent-v3.5/grounding_and_kb/eval_grounding_benchmarks.py). It checks the file hash before extracting the literal. The image comes before the target in the user turn. The Qwen3-VL processor handles the native image. Greedy decoding uses a 96-token cap. The offline benchmark's permissive free-text regex is intentionally excluded. Only a single structured pointer prediction with two integer coordinates in 0–1000 is usable. Any other output yields no location. The model can still point at the wrong object or hallucinate an absent one.

The GPU environment used PyTorch 2.14.1+cu130, Transformers 5.19.0, torchvision 0.29.1 and Pillow 12.3.0. Use separate idle devices and prefetch the two verified, local-only weight directories. The model revisions are [2B Instruct](https://huggingface.co/mPLUG/GUI-Owl-1.5-2B-Instruct/tree/528ceaec795bbfbe6103bd79e03db849feadfb24) and [4B Instruct](https://huggingface.co/mPLUG/GUI-Owl-1.5-4B-Instruct/tree/3f061c2c562cc860c42bf32542a70e07a7ff4840). No upstream Python is imported from the benchmark or model repository.

Run one process per device, with CUDA visibility configured by the operator.

```sh
python scripts/x11/owl/server.py 2b /models/GUI-Owl-1.5-2B-Instruct /src/eval_grounding_benchmarks.py
python scripts/x11/owl/server.py 4b /models/GUI-Owl-1.5-4B-Instruct /src/eval_grounding_benchmarks.py
```

Forward the loopback ports 51279 and 51280 respectively. Reinstall the current surface.py on the isolated guest while idle. The additional fixed relay command is `--snapshot isolated`. A capture requires the same grant and window stamp. The locator response must echo the image identity and size variant. Pi checks cancellation, generation, focus and media freshness again. The guest compares the current pixel digest with the captured one immediately before input and still enforces its 500 ms video check. A blinking UI can cause conservative refusals. No stale point is retried automatically.

## Optional SGLang worker for 4B

See the [paired engine comparison](engines.md) for timing, failures and raw trial data.

The [focus recovery follow-up](focus.md) compares the same materials with separate budgets for ordinary and focus receipts.

The [execution stability comparison](stability.md) includes post-switch keyboard focus checks, bounded video jitter and independent verification of task closure.

The [receipt and closure follow-up](closure.md) separates model speech, verified effects, native finish requests and final media drain.

The [recovery study](recovery.md) compares normal sessions and paired delayed-return and input-refusal probes. It measures renewed decisions separately from verified task completion.

Use the same pinned weights and benchmark file in a separate GPU process. This path was tested with SGLang 1.0.0 on an H100. Other versions may use different Engine arguments. No SGLang package is required on the desktop.

```sh
python scripts/x11/owl/server.py 4b /models/GUI-Owl-1.5-4B-Instruct /src/eval_grounding_benchmarks.py --sglang
```

The worker runs offline, limits concurrency to one request, disables radix and VLM image caching, and warms up on a synthetic image before listening. Allow time for weight loading and GPU compilation. Forward loopback port 51282 privately. Use the same guest, speech, material and clock as the 4B control below, with a new output directory.

```sh
FLAGDIVE_X11_PROFILE=omni FLAGDIVE_X11_GROUNDING=1 FLAGDIVE_X11_UNIT_MS=1000 \
  FLAGDIVE_X11_OWL=4b-sglang scripts/x11/run.sh pick "$WAV" "$OUT/g4-sglang"
```

The profile selects only the locator. MiniCPM-o continues to make all action decisions. A failed location cannot switch engines, run a cached click or bypass focus and freshness checks. The original `4b` profile still uses Transformers on 51280. Leave `FLAGDIVE_X11_OWL` unset for unaided vision.

## Paired evaluation

Set FD_GUEST as in the parent guide. Use distinct fresh output directories. The wrapper writes the guest trial ID after revocation so that the next arm can reuse only its randomized material. Do not pass any target to the model other than the recorded speech.

```sh
export FLAGDIVE_X11_PROFILE=omni FLAGDIVE_X11_GROUNDING=1
unset FLAGDIVE_X11_OWL FD_PAIR_FROM
scripts/x11/run.sh pick "$WAV" "$OUT/c"
export FD_PAIR_FROM="$(cat "$OUT/c/trial-id")"
FLAGDIVE_X11_OWL=2b scripts/x11/run.sh pick "$WAV" "$OUT/g2"
FLAGDIVE_X11_OWL=4b scripts/x11/run.sh pick "$WAV" "$OUT/g4"
```

Repeat with copy and its own WAV. Always report no-click trials. For the original 1024 × 768 layout, independently score the first posted point against the requested row for pick and the editable area for copy. Measure exact selection or bytes, verified closure, and explicit finish separately. Locator timings exclude the subsequent guest input. A model can also choose Alt+Tab, which needs no location.

## Isolating frame stacking

With the controller RTC Python dependencies and a local 51278 forward, run `python scripts/x11/owl/stack_probe.py circle.wav` or append a list of isolated initial PNGs after the matching WAV. Each fresh conversation uses the same tool descriptions, instructions, audio clock and static JPEG, with either one image or ten identical images per one-second unit. No input is dispatched. It runs faster than wall time. Unit indexes and frame counts are diagnostic, not interactive latency measurements. The page test uses resized PNGs without H.264, a moving desktop or the live gateway.

For the [speech-end recovery and cadence comparison](speech-end.md), both clocks use GUI-Owl 4B and share the same authority checks.

## Paired 10 Hz desktop results

[Thirty trial records](trials.csv) from a24d575 cover five selections in Chromium and five transfers of a visible code to Mousepad per arm. The earlier unaided C run provides the control. G2 and G4 alternate on the same materials, WAVs and desktop layout. All three use 1000 ms units on the same receipt-enabled endpoint. The user task is prerecorded Mandarin without a transcript. There is no AX, DOM, OCR, action planner, M4 traffic or manual intervention within a scored run. The executor checks the foreground and authorizes writes only in the granted editor.

| Arm | First posted hit / trials | Hit / trials with clicks | Selection | Transfer | Verified total | First submit | Save submit on successful transfers |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| C | 3/10 | 3/10 | 0/5 | 4/5 | 4/10 | 2.103 s | 7.110 s |
| G2 | 7/10 | 7/7 | 3/5 | 3/5 | 6/10 | 2.500 s | 3.873 s |
| G4 | 10/10 | 10/10 | 5/5 | 5/5 | 10/10 | 2.519 s | 3.900 s |

Times are medians from speech end. First submit counts an input only if it was posted. The independent judge verifies the selected row from final pixels, or a posted edit and save followed by exact file contents. Save submit measures the command, excluding disk-check delay. For a selection, goal_ms is the first on-target click in a successful run. A hit on transfer means the first click landed in the editor, including any later task failure. Empty cells indicate missing events. Coordinates are read back in display pixels. The controller never gets the judge's geometry.

- At 9.99–10.01 decoded FPS, C, G2 and G4 consumed 44/44, 27/27 and 30/30 tool results. G2 returned 8/9 points inside the intended region. One landed on window chrome and was denied. A second guard refusal, a call during speech, and a transfer that stalled after focus account for the other three G2 failures. One G2 trial and one control ended with an error and count as failures.
- Per-location median model / snapshot-to-response times were 798 / 1299 ms for G2 and 978 / 1426 ms for G4. The latter includes the private network and snapshot. Neither includes subsequent pointer dispatch. The successful transfers can include several native calls emitted together before an acknowledgment. They do not prove receipt-dependent reasoning.
- Four earlier control setup failures before full speech, a missing gateway configuration during locator setup and a disconnected gateway before any audio on one G2 attempt were excluded. The latter was restarted on the same material with separate logs. All completed speech trials count. The two locator arms change the click schema and receive a new full-size screenshot. These small paired results cannot isolate model size, establish performance on unseen applications or imply a change to the default C path.
