# Innata-0 on a continuously moving E4 belt

Does the [paused-camera result](rua-innata.md) carry over when simulation time advances during inference? A single Innata point plus known belt speed delivered 17 of 18 parcels. Using the same points without compensation delivered none. With local RGB tracking enabled, this small run gives no clear reason to switch models.

## First attempts

Each column has six requests per arm. The judge requires the requested item to lift, stay held through opening and settle in A. Full [trial log](rua-innata-live.jsonl) and [connection retries](rua-innata-recovery.jsonl) are separate.

| Arm | 30 mm/s | 60 mm/s | 90 mm/s | Total |
| --- | ---: | ---: | ---: | ---: |
| A · MiniCPM-o + RGB tracking + compensation | 4/6 | 4/6 | 3/6 | 11/18 |
| B · Innata + RGB tracking + compensation | 5/6 | 6/6 | 3/6 | 14/18 |
| C · Innata point + compensation | 5/6 | 6/6 | 6/6 | 17/18 |
| D · Innata point alone | 0/6 | 0/6 | 0/6 | 0/18 |

Five A connections received HTTP 503 before model input. Waiting for the service to go idle and repeating only those connections added four successes and one retention failure. Counting the first actual prediction for each target gives A **15/18** (6, 6, 3). No completed prediction was retried.

The first Innata batch waited for the transport bridge to start. The shared observation was 3,270 ms old when the response arrived, past the 3,000 ms limit. B, C and D each record this one shared expiry. The server-side HTTP request took 470 ms. In the other 17 batches D never lifted a parcel. At 90 mm/s both tracked controllers lost retention on the same three targets after connection recovery, despite the target settling in A. No wrong-color lift was observed. The clear starting pose does not test occlusion robustness.

## Timing

P50 uses the median and P95 uses nearest rank. At these sample sizes P95 is the maximum. All timings below are in milliseconds and refer to first attempts. Point age includes rendering, transport and inference. Completion includes motion and verification for successful transfers only. Final age is the age of the target observation used for the final approach on successful transfers.

| Arm | Point age P50 / P95 (n) | Completion P50 / P95 (n) | Final age P50 |
| --- | ---: | ---: | ---: |
| A | 830 / 1040 (13) | 7122 / 7951 (11) | 80 |
| B | 1105 / 3270 (18) | 7402 / 8733 (14) | 80 |
| C | 1105 / 3270 (18) | 6812 / 8481 (17) | 1610 |
| D | 1105 / 3270 (18) | — (0) | — |

The Innata server-local HTTP median was 465 ms. The measured path included a remote command relay and file handoff. MiniCPM-o used a persistent tunnel and a fresh realtime session. These timings compare deployments. After connection recovery the median raw point distance from the first RGB centroid was 37.74 pixels for A and 2.40 for B at 1024 × 512. That centroid is a proxy for target position.

## Protocol and limits

- Use the pinned [E4 controller and clock](rua.md#real-time-conveyor). Prepare seeds 101, 105 and 110 with the arm clear for 1800, 1950 and 2100 ticks respectively plus 50 ticks at 30 mm/s. Switch the commanded speed at the first view. For each seed run blue then red, each at 30, 60 and 90 mm/s in order. Three distinct initial images are reused. These 18 batches are correlated.
- Each batch runs four fresh worlds concurrently. All share the initial JPEG. A uses MiniCPM-o 5.5 on two H100s with 200 ms media units. B–D share one H100 BF16 native CUDA Innata-0-Understanding response from the [Day 0 client](../scripts/rua/innata.py). The model inputs contain only the image and pointing instruction. A preliminary launch against a service with incompatible cadence was stopped and excluded before restarting the full matrix.
- A and B center the initial crop and reacquire twice. C and D use the original raw point for staging and grasping, with fresh robot state at dispatch. A–C extrapolate by nominal speed times observation age and add a 1.7 s intercept lead. D disables both. These single-view controls are limited to simulation. All arms keep Pi checks, pickup bounds, the target expiry and the independent judge.
- C changes both centering and refresh timing relative to B. Its result cannot isolate the effect of removing the RGB detector. The known speed, fixed camera and few layouts favor extrapolation. Test variable speed, occlusion and additional layouts before changing the default controller.

## Reproduce

For physics replay use the [pinned checkout](rua.md#reproduce-the-diagnostic) and npm dependencies. The replay checks batch identity, shared predictions and recorded physical outcomes using stored centroids and timestamps. It does not re-run inference or RGB detection.

```sh
node scripts/rua/replay-innata.mjs --recovery docs/rua-innata-recovery.jsonl
```

For new trials use the [camera environment](rua.md#run-or-replay) and the 200 ms MiniCPM-o service on loopback port 51281. The adapter executable reads one JSON object with jpeg (base64) and color from stdin and returns the Day 0 client's JSON line. For a remote H100, forward stdin and stdout to the adapter in the server environment. The bundled adapter expects a writable directory under the server media root with the same filesystem view and user, and a loopback server on INNATA_PORT (default 8000).

```sh
export INNATA_MEDIA_ROOT=/work/images
py=experiments/rua/vision/env/bin/python
node scripts/rua/innata-live.mjs --python "$py" --adapter scripts/rua/innata-adapter.py > live.jsonl
node scripts/rua/innata-live.mjs --python "$py" --recover live.jsonl > recovery.jsonl
```

See the [hidden-speed experiments](rua-adaptive.md) for speed changes, stop and restart, and delayed responses.
