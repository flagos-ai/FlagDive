# Innata-0-Understanding on the E4 camera pairs

We replayed the 28 [archived requests](rua-pairs.csv) from [camera grounding](rua.md#camera-grounding). All 14 JPEGs matched their SHA-256 digests. Each image has two target colors. Every trial started in a fresh world with the same calibrated controller, including the 51 mm lead on the moving belt. No local centering was applied to either raw prediction.

| Transfer to A | MiniCPM-o 5.5 archived raw | Innata-0 raw | MiniCPM-o + RGB centering |
| --- | ---: | ---: | ---: |
| Development, stopped | 2/6 | 6/6 | 6/6 |
| Development, moving | 0/6 | 6/6 | 6/6 |
| Holdout, stopped | 2/8 | 8/8 | 8/8 |
| Holdout, moving | 0/8 | 8/8 | 8/8 |
| Total | 4/28 | 28/28 | 28/28 |

Median Euclidean distance to the archived RGB centroid in 1024 × 512 image pixels fell from 38.83 to 3.28. The centroid is a proxy. Physical success requires the requested lift, retained grip and verified settlement in A.

The Day 0 server used one H100 80 GB, BF16, native CUDA, Transformers 4.57.6 and SDPA. The image's torch_fl extension failed its artifact check, so this run disabled backend autoload and supplied the missing Click dependency. The model received a single JPEG and a greedy JSON request. MiniCPM-o used the original realtime tool protocol. This compares two integrations with different output instructions. It does not isolate model weights. The first local HTTP request took 4,176 ms and the remaining 27 had a median of 449 ms. These times exclude rendering and remote transport. Physics paused during inference. Test continuous motion before adopting this predictor for live sorting.

A [second pass](rua-innata-repeat.jsonl) reproduced 25 of 28 points exactly and succeeded on all 28 transfers. Its median request took 445.5 ms. The same scenes were reused.

## Reproduction

Use the [pinned E4 checkout and camera environment](rua.md#run-or-replay). From the repository root, export inputs and replay the [recorded responses](rua-innata.jsonl).

```sh
node scripts/rua/innata.mjs --python experiments/rua/vision/env/bin/python
node scripts/rua/innata.mjs --predictions docs/rua-innata.jsonl > experiments/rua/innata/results.jsonl
```

For fresh predictions, mount the exported images directory as /work/images on the Day 0 server, set its media root to that directory and run the following in the same network namespace. Copy the output back and pass its path to --predictions. The client uses only Python's standard library.

```sh
python scripts/rua/innata.py /work/images > predictions.jsonl
```

See the [continuous conveyor comparison](rua-innata-live.md) for live inference with three belt speeds.
