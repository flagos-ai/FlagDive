# Live speech with MiniCPM-o visual execution

## Real transfer trials, 2027-01-01 CST

This is D, an adapted pairing on an isolated Linux X11 desktop. The speech
input is the same Mandarin WAV set as the earlier [desktop](DESKTOP.md)
and [Live + Agent-Venus](JOINED.md) studies. The official Live GUI preset
runs in preview mode. No user microphone or physical playback is involved.
There is no reference answer in the handoff. The GUI voice stream returned
no speech packets, so audible onset, interruption and barge-in latency are
unmeasured here. MiniCPM-o's response audio was discarded.

| Arm | First correct write | Exact file | Strict | First effect | Correct save | Finish event |
|---|---:|---:|---:|---:|---:|---:|
| A, earlier | 4/5 | 4/5 | 1/5 | 3909/4883 | 6389/7229 (4) | 8889/8889 (1) |
| B, earlier | 4/5 | 4/5 | 2/5 | 3900/4884 | 7211/18375 (4) | 8914/14908 (3) |
| C-X GUI, earlier | 5/5 | 5/5 | 5/5 | 6365/7478 | 9657/10835 | 11095/14555 |
| [D, busy rejection](hybrid.csv) | 5/5 | 5/5 | 0/5 | 4313/4316 | 5584/5610 | none |
| [D, finish barrier](hybrid-fenced.csv) | 4/5 | 4/5 | 4/5 | 4314/4315 | 5289/5578 (4) | 6299/6942 |

Times are nearest-rank P50/P95 in milliseconds from the end of the source
WAV. Numbers in parentheses are event counts below five. A finish can be
wrong. Every D row is an independent first attempt in a new document. No
retry or document reuse. The two D blocks were sequential and sampled
independently, so the one-item accuracy difference is inconclusive.
The earlier rows use [desktop scores](desk-original.csv) and
[GUI scores](joined-gui.csv) from different runs, model paths and clocks.
Use them for orientation only. The short samples do not establish a ranking.

In all ten D trials, Live's official Bridge and LiveWire agreed on one
delegation. The median/P95 handoff was 2485/2486 ms initially and 2483/2486
ms with the barrier. MiniCPM-o received exactly this goal via negotiated
input_text, plus silent 16 kHz PCM and 10 Hz X11 frames. It selected the
window, transcribed the requested row, chose the text and proposed finish.
The private scope offers a focus toggle, whole-document replace and save,
and read-only finish via Pi. This measures a constrained cross-app task.

- Initially, finish followed the write call by 0.05–0.77 ms in all five
  trials. The busy path retired it. Despite five exact files, the voice
  deadline expired at 35 s from input start and cut off each visual session.
  The camera therefore failed the clean-drain criterion in all five.
- The opt-in barrier retains only a read-only finish from the same
  delegation during an active write. It waits up to 2.4 s for settlement,
  hash verification and the matching applied receipt, then checks a newer
  frame and re-reads the editor. A changed window or digest vetoes finish.
  No mutation is queued. Each of the five finish proposals was released.
  All 260 frames and all 15 applied receipts were accounted for. No
  post-cutoff writes were observed. This was not an interruption trial.
- The fifth trial is a false finish. The switch note already had the final
  two characters transposed. The write and the file agreed with that note.
  Destination checks cannot catch an earlier source-reading mistake.
  Require independent source evidence before any spoken claim of correctness.

## Reproduce

Use separate idle devices and the locked files in [DEPLOYMENT](DEPLOYMENT.md).
Prepare the desktop as in [MULTITURN](MULTITURN.md) with the same transfer
source.json, and install the actor files from [JOINED](JOINED.md) plus
live_socket.py and finish-barrier.cjs. The pinned Pi and Realtime files
remain unchanged. Use a fresh AB_DIRECTORY. Both services use isolated
network namespaces and the shared private hfenv directory. Start the
Omni service as in [the parser audit](FC-AUDIT.md) without compatibility
normalization. Start Live only after Omni has reserved its two idle devices.

```sh
unset LAB_JOIN LAB_SPLIT
bash start_live.sh web >"$AB_DIRECTORY/live.log" 2>&1 &
# Wait for both startup markers and verify separate GPU admission.
bash hybrid-run.sh
FD_FINISH_BARRIER=yes bash hybrid-run.sh
```

The second command reuses the same private socket. Use desk-report.py on
each finished folder (hybrid-d1 through hybrid-d5 and fenced-d1 through
fenced-d5), redirecting one JSON object per file outside the actor. Run
`node hybrid-score.cjs <five files>` locally, separately per block. Verify
the original PCM hash, one unchanged goal digest, timing, Pi receipts,
device hash, terminal state and saved bytes. The voice and camera drain
indicators are distinct. A transport exit status alone does not count.

Three dedicated H100s were allocated during both blocks. One service-side
snapshot showed 70251, 10065 and 29075 MiB used respectively, not peaks.
The two measured windows including document setup took 198 and 94 seconds
(approximately 0.165 and 0.078 allocated GPU-hours excluding warmup).
Both service logs had zero matches for MiniMax, Bison or GLiDE. Network
isolation and the hard-wired local endpoints excluded external inference.
No GUI-Owl was used. Billing data was unavailable.
