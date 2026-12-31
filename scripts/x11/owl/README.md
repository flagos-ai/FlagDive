# Optional point localization on the isolated X11 seat

This experiment changes one argument in the existing Pi tool set. MiniCPM-o still decides when to click and what to click. It supplies a short description in `click(target)` instead of estimating `click(point)`. Only a validated native click can request a location. The locator has no desktop access, plan, action history, task transcript, or continuous stream. Keep these trials separate from unaided group C. There is no dependency change in the Node runtime.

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
