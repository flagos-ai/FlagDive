# E4 conveyor with hidden speed changes

Can the arm intercept a parcel without knowing the future belt speed? This extends the [constant-speed experiment](rua-innata-live.md) with three timing disturbances. The [trial log](rua-adaptive.jsonl) contains the first attempts, model points, image digests, local crop decisions, simulated observation windows and independent transfer judgments.

## Results

| Arm | E1 changes | E2 stop and restart | E5 jitter | Verified | Successful transfer P50 / P95 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| A · MiniCPM-o + RGB | 6/10 | 9/10 | 8/10 | 23/30 | 7351 / 8412 |
| B · Innata + RGB | 6/10 | 10/10 | 8/10 | 24/30 | 7661.5 / 8571 |
| C · Innata + fixed lead | 6/10 | 9/10 | 6/10 | 21/30 | 7163 / 7922 |
| D · Innata + early estimate | 9/10 | 0/10 | 8/10 | 17/30 | 7852 / 9421 |
| E · Innata + confirmation | 10/10 | 8/10 | 8/10 | 26/30 | 8002 / 9191 |

All 150 first attempts received a model point. There were no retries or wrong-color lifts. The table uses median and nearest-rank P95 over successful transfers only. The mix of successful scenes differs. E delivered two more parcels than B overall and took longer on the median successful trial. The margin on five layouts does not justify a default change.

- **E1.** A and B each refused four discontinuous tracks. C missed four lifts. D missed one transfer. Updating velocity after staging gave E ten verified deliveries.
- **E2.** D estimated 0–23 mm/s while the belt was stopped or restarting. It missed every transfer. E recovered eight. On seed 206 the last sample arrived 90 ms after the blue restart and 210 ms before the red restart. Its estimates were 20 and 0 mm/s respectively against an eventual 60 mm/s. B delivered all ten with a fixed 30 mm/s prior and fresh observations. A and C each lost retention once even though the parcel settled in A. A fixed prior can work for these schedules. A late change after confirmation remains an open problem.
- **E5.** The 2300 and 2600 ms added delays expired the initial track in all arms. C also expired twice during staging because it kept using the original point. No controller refreshed a target after expiry. Response age before the injected delay had a median of 900 ms for A and 1070 ms for Innata across all three experiments. Median server-local Innata HTTP time was 457 ms. These are different transport paths.

## Protocol

Each batch starts five fresh E4 worlds. They share one overhead JPEG. A gets a fresh MiniCPM-o realtime session. B–E share a single Innata-0-Understanding prediction from the same image. No controller receives the disturbance schedule, actual belt speed, item coordinates or judge results. The simulator applies the changes in 10 ms ticks during inference, staging and grasping. The target remains the originally requested parcel. The judge checks lift, retention through opening and settlement in A.

| Arm | Initial point | Motion estimate | Final approach |
| --- | --- | --- | --- |
| A | MiniCPM-o 5.5 | 30 mm/s prior | RGB refresh before and after staging |
| B | Innata-0 | 30 mm/s prior | Same tracker as A |
| C | Innata-0 | 30 mm/s prior | Extrapolate the raw point with no local centering |
| D | Innata-0 | Two RGB observations 300 ms apart before staging | Extrapolate the second point through staging |
| E | Innata-0 | Same as D | Measure another pair after staging and update the intercept |

All controllers add 1.7 seconds of travel to contact. The velocity estimator uses projected horizontal displacement divided by elapsed capture time, bounded to 0–100 mm/s. It rejects large vertical changes and implausible motion. The 3 s target expiry is separate from the 200 ms robot-state guard. The RGB routine assumes isolated saturated objects on a gray background. D and E use the same initial centering as B but a different continuity check. Comparisons with B include this difference. D versus E tests the extra observation pair and its timing cost.

Five seeds outside the Phase 2 set (201, 203, 204, 205, 206) run in order with 1800 to 2120 warmup ticks in steps of 80, then 50 ticks at 30 mm/s with the arm clear. For each seed, request blue then red. For each color, run E1, E2 and E5 in order. This gives ten trials per controller and disturbance on five initial images. Results are paired and correlated. The [fixture](../scripts/rua/adaptive.mjs) fixes the entire schedule before inference.

- **E1 — speed changes.** Switch from 30 mm/s at 400 ms and again at 1100 ms to distinct seeded rates drawn from 10, 20, 50, 60, 70, 80 and 90 mm/s. The generator seed is 20270102.
- **E2 — stop and restart.** Stop at 400 ms. Restart at 60 mm/s at 1300, 1430, …, 2470 ms in trial order.
- **E5 — response jitter.** Hold 30 mm/s. After receiving the point, delay delivery by 0, 850, 300, 2300, 1200, 600, 1800, 100, 1500 and 2600 ms respectively. The first camera view continues aging. This simulates a delayed response, not dropped frames.

## Reproduction

Use the [pinned MiniSkydive checkout](rua.md#reproduce-the-diagnostic), Node 22 and npm dependencies. The first command replays recorded model and RGB decisions in fresh physics worlds. The second renders the camera views again and checks each initial JPEG digest and RGB centroid using the [original camera environment](rua.md#run-or-replay). Both print a per-arm summary. Neither command contacts a model server.

```sh
node scripts/rua/replay-adaptive.mjs
node scripts/rua/replay-adaptive.mjs --render --python experiments/rua/vision/env/bin/python
```

For fresh trials, follow the [Phase 2 server and adapter instructions](rua-innata-live.md#reproduce). The runner waits for the MiniCPM-o endpoint to be idle before starting the clocks. The experiment used its 200 ms deployment on two H100s, and a single H100 with the Day 0 BF16 native CUDA Innata server. A remote relay sent JSON to the bundled adapter in the server environment. Transport and rendering costs are included in point age. The runner writes each completed batch to stdout including refusals and misses.

```sh
node scripts/rua/adaptive-live.mjs --python experiments/rua/vision/env/bin/python \
  --adapter scripts/rua/innata-adapter.py > adaptive.jsonl
node scripts/rua/replay-adaptive.mjs --file adaptive.jsonl
```
