# Agent-Venus multimodal cache and continuation

## Failure path

In the [saved-prefix experiment](PREFIX.md) one Serial and two Route
first attempts returned HTTP 500 on a read-only visual query. The
client fetched a newer view and retried the inference once. All three
recovered. No accepted Pi operation was replayed.

We read the executable vLLM 0.36.0 installation from the isolated
Venus environment. The experiment pins the [wheel set](venus-wheels.json).
The paths below are relative to its vllm package.

* `config/multimodal.py:388–400` defaults the multimodal processor
  cache to 4 GiB with mirrored LRU caching. In
  `multimodal/cache/base.py:33–50` the frontend (P0) keeps a shadow
  of engine (P1) entries. On a presumed hit the frontend can omit
  the payload. Updates in different orders can make the two sides
  disagree. The receiver at `multimodal/cache/lru.py:150–169` raises
  MultiModalCacheMissError when both the payload and entry are absent.
* `v1/engine/core.py:2477–2508` logs the missing hashes, reports
  FinishReason.ERROR and passes them to the frontend.
  `v1/engine/async_llm.py:940–950` queues invalidation of those hashes.
  The engine labels the condition retryable. The actual chat access
  log returned 500. We did not infer this cause from the status alone.
* `engine/arg_utils.py:1555` exposes the upstream option
  `--mm-processor-cache-gb`. At zero, `multimodal/cache/factories.py:32`
  selects no processor cache. The default serving policy stays intact.
  The experiment explicitly opts out of this cache and keeps KV prefix
  caching, TP2, decode graphs, weights, quantization, parser and all
  generation settings unchanged.

The [private log checker](cache-service.py) verifies identical logged
non-default arguments after removing just the zero processor budget.
It counts matching engine warning and server error IDs, followed by
a 500 on the next completion access line. The access line itself has
no request identifier. This identifies the observed failure path.
It cannot tell us which particular earlier request caused the drift.

## Protocol

The default block is the existing [25 attempts](PREFIX.md). The
second block ran the same recorded voice tasks on newly initialized
isolated services, using the same devices, camera sampling, launcher
order, model pins, actor versions and independent verification. The
[offline judge](cache-pairs.cjs) requires matching PCM hashes and
sample counts, matching recorded actor options and distinct task IDs.
It keeps missing, delayed, retried and failed outcomes visible in the
per-attempt data. The trial inputs here all reached the same number
of clips. Task text, reference files and judge remain outside the actor.

Serial, Parallel, Late and Stop use the actor from `1b6fe97`. Route
first uses the corresponding separate project from `e6a0172`. The
cache switch is at `66e4a04`. Stop uses a cancellation after pause,
Late pauses after line three. The other arms pause after line one.
Only the first Serial trial in each service lifetime is cold. The
service blocks were sequential, not interleaved. No human, actual
microphone or physical speaker is measured.

## Matched outcomes

The [service counters](cache-service.csv) cover the matched blocks only.
The default profile returned 163 successes out of 166 completions.
All three HTTP 500s were adjacent to matched cache failures.
The zero-budget profile returned 163 out of 163, with zero logged
misses. Both profiles reached the same 25 final documents, with
matching opening delegations and control labels in all 25 pairs.
First pass counts strict passes without a logged recovery retry.
It still permits speculative drafts to be discarded before dispatch.

Each row contains five attempts per profile. All values in the last
three columns are nearest-rank P50 / P95 in milliseconds from the end
of the explicit continuation to the next verified save. At five
attempts P95 is the maximum. The paired delta is off minus default
for each index, summarized after pairing.

| Block | First default → off | Strict default → off | Default | Off | Paired delta |
| --- | --- | --- | --- | --- | --- |
| [Serial](cache-off/saved-serial.csv) | 4 → 5 | 5 → 5 | 1487 / 2455 | 1487 / 2361 | −2 / 49 |
| [Parallel](cache-off/saved-parallel.csv) | 5 → 5 | 5 → 5 | 1789 / 1803 | 1714 / 1806 | −82 / 97 |
| [Late](cache-off/saved-late.csv) | 5 → 5 | 5 → 5 | 1656 / 1962 | 1733 / 1785 | 2 / 223 |
| [Stop](cache-off/saved-stop.csv) | 5 → 5 | 5 → 5 | — | — | — |
| [Route first](cache-off/saved-lead.csv) | 3 → 5 | 5 → 5 | 1601 / 1692 | 1560 / 1690 | −132 / 369 |

* Across the [25 pairs](cache-pairs.csv), first pass rose from
  22/25 to 25/25. Both had 20/20 continuations and 5/5 cancellations
  after recovery. Cancel retained exactly one line. The end of the
  cancellation clip to cutoff took 1359 / 1369 and 1345 / 1432 ms.
* Across the 20 continuations, next save took 1656 / 1962 and
  1644 / 1806 ms respectively. The paired delta was −7 / 223 ms.
  Time to verified finish was 3068 / 3402 and 3115 / 3415 ms.
  The number of lines left differs between Late and the other blocks.
* Across all 25, opening end to first audio packet was 923 / 1036
  and 926 / 1040 ms. First verified save was 3328 / 4073 and
  3329 / 4301 ms. Input to the local pause fence was 40 / 41 ms in
  both profiles. The software sink went quiet in 61 / 62 ms for
  the 24 active interruptions in each profile.
* Each profile had 85 saved lines and 20 finishes across 105 distinct
  Pi submissions. Neither showed a stale submission, late write,
  stale verified receipt, out-of-scope dispatch or false finish.
  All 1533 and 1536 input chunks respectively were accepted and
  returned. The judge rejected 445 altered traces per profile.

Keep the upstream switch available for deployments exhibiting this
specific failure. The small sequential blocks support a reduction in
retries here. They do not establish a general latency improvement.
Keep Serial as the reference and leave the service default unchanged.

## New control probes

These two later blocks use the same running services with the processor
cache still off, the five Serial openings, and the actor at `d0bb897`.
They are separate stress tests without a matched default-cache arm.
Each uses independent synthetic Mandarin clips and a new disposable
Mousepad desktop per trial. No trials were replayed. The control
lane must close before a decision can be routed to Venus.

* [Unseen wording](cache-off/saved-variant.csv) changes both control
  phrases for each index. Pause was verified 4/5 times. Indices 1
  and 2 failed protocol validation on continuation. Index 5 reached
  the endpoint drain limit during pause and never received the third
  clip. Indices 3 and 4 passed strictly on first attempt, 2/5.
  Among those two, continuation end to next save was 1418 / 1865 ms.
  The other three retained only the first line.
* [Assent during pause](cache-off/saved-aside.csv) injects an
  acknowledgment 1200 ms after pause classification. A second pause
  fence schedules an explicit continuation 1200 ms later. The actor
  holds a supported assent without granting work. Strict scoring
  requires evidence for an actual assent, a fresh explicit work
  grant, a new observation and all readbacks. No trial dispatched
  work between the assent clip and the explicit continuation, or
  after the assent if the continuation never played.
* Only indices 2 and 4 passed the assent test, 2/5 on first attempt.
  Their next saves took 1672 / 1727 ms. Index 1 also finished the
  right document after the fourth clip, but routed the assent as
  another pause. Its three later saves and finish account for all
  four `outside` entries under the strict trace contract. They
  occurred after explicit continuation. Index 3 reached the drain
  limit and index 5 failed protocol validation on the assent.
  Neither triggered the fourth clip. Both retained one line.

All 265 and 312 chunks respectively returned at the transport layer.
Counts alone do not prove valid control decoding. No stale effects,
stale submissions, stale verified receipts or false finishes were
observed. The judge rejected 80 mutated passing traces. Investigate
control closure and loss of spoken intent before further speculative
planning. A protocol rejection cannot authorize a write. This study
does not distinguish model token errors from decoder or transport
errors inside that category.

## Reproduction and resources

Follow [the saved-prefix setup](PREFIX.md) and the pinned environment
in [deployment](DEPLOYMENT.md). Use a fresh private join directory
per service block. For the second block set `LAB_SPLIT=yes`,
`FD_GRAPH=decode` and `FD_VENUS_MM=off` on the isolated
`start_live.sh venus` launcher. Keep the actor versions and order
above. Save both service logs at the end of their 25 attempts.
Run `python3 -B cache-service.py DEFAULT_LOG OFF_LOG` on those
snapshots to regenerate [the counts](cache-service.csv).

For the two later probes render the alternate control manifest with
`node fixtures.cjs --variants` in this directory. Stage only the
numbered WAVs under the private desk's `variants/variant-0N/` folders.
Run `bash rows-run.sh saved-variant` then `bash rows-run.sh saved-aside`
using the separate project copy. Collect and verify the five reports
per arm in order as in the saved-prefix setup. Keep the original
private reports under the default directory and the new reports in
its `cache-off` subdirectory. The paired timing summary only requires
the published CSV. Raw checks require the private recordings and logs.

```bash
cd benchmarks/llada-live
set -eo pipefail
python3 -B cache-compare.py cache-pairs.csv
d=../../.build/live
arms=(saved-serial saved-parallel saved-late saved-stop saved-lead saved-variant saved-aside)
for arm in "${arms[@]}"; do
  node prefix-score.cjs "$arm" "$d/cache-off/ps1-all-$arm.log" | cmp - "cache-off/$arm.csv"
done
node prefix-audit.cjs "$d/cache-off" "${arms[@]}"
node cache-pairs.cjs "$d" "$d/cache-off" | cmp - cache-pairs.csv
```

The new service lifetime covered 35 trials, 210 successful Venus
requests and zero HTTP 500 responses or logged cache misses. Both
containers had no IPv4 routes and used a private socket. No M4,
Bison, GLiDE, GUI-Owl or MiniCPM-o requests were observed. Just
before shutdown, two H100s showed 78,673 MiB each for Venus and one
showed 29,909 MiB for Live. Monitor ages including startup were 1284
and 1026 seconds respectively, about 1.00 aggregate GPU hour. No
price was available. Both services were removed and all three cards
returned to zero allocated memory.
