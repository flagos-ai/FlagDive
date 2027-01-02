# Focus review and the next input

Related to [#6](https://github.com/flagos-ai/FlagDive/issues/6) and
[#17](https://github.com/flagos-ai/FlagDive/issues/17). Keep this
experimental. A screen change, a role estimate and a correct saved file
are three different observations.

## What the controller changes

A first typing proposal is withheld. The controller settles its receipt
and closes the actor before a separate read-only MiniCPM-o 5.5 inspection.
Two connection probes on the existing patched endpoint failed to open
an overlapping inspector while an actor call was pending. In each probe
the original connection still drained cleanly. This is a deployment
observation. It does not establish a universal model or server limit.

The `resume` arm reopens with the intended field category after a live
view check. In `scoped`, only when the intended and observed roles
agree on an unchanged screen does the new session receive a subset of
the existing grant for a single step. It can propose text anew, wait
to return to the full controls or fail if permitted. A fresh check
precedes submission. The previous draft and call ID do not cross
sessions. Pi validates the new arguments. Input still needs the same
purpose, focus, grant, write fence and operator checks. The scoped
session drains its result before normal controls return on a matched
view. A focus conflict never enables the scoped route. Nothing enables
this option by default.

A later regression test reproduced a late snapshot reopening an ended
scoped session. The controller now fences restoration at finish and
rejects overlapping reads while controls are being restored. The new
fence has deterministic transport tests. The live rows below predate it.

## File outcomes

The [trial rows](focus-scope.csv) use the real Chromium and Mousepad
X11 seat, Chinese text goal, restricted actions, four screenshot slices,
silent 1000 ms units and an eight-step ceiling described in the
[controller setup](cold-recovery.md#reproduction). There is no AX, OCR,
DOM, GUI locator, M4, extra decision model, clipboard transfer or task
script. The fixture supplies no solution to the actor. After revocation
the file judge reads the actual bytes. It requires the five requested
digits with at most one trailing LF. These tests are outside the
Arena, OSWorld and continuous voice scores.

| Ordinary patched FC with receipts | resume | scoped |
| --- | ---: | ---: |
| Correct files | 0/20 | 0/20 |
| Trials reaching a review | 4/20 | 6/20 |
| Agreement at review | 0/27 | 0/34 |
| Restricted decisions opened | 0 | 0 |
| Inputs classified as typing | 0 | 0 |
| Withheld premature finishes (trials) | 12 | 11 |
| Clipboard denials | 36 | 36 |
| Wire calls / applied / retired | 322 / 261 / 61 | 352 / 282 / 70 |
| First accepted input ms P50 / P95 | 860.5 / 952 | 862 / 934 |
| First observed change ms P50 / P95 | 5195 / 5350 (4) | 5095 / 5345 (6) |
| Elapsed ms P50 / P95 | 3022 / 26118 | 3094.5 / 26137 |

Fresh materials, paired initial image digests. Order was ten resume,
twenty scoped, remaining ten resume. Neither arm accepted DONE.
No activation means these numbers cannot estimate the effect of the
scoped decision. Timing starts just before connection. First input
excludes WAIT and terminal declarations. First change compares JPEGs
and includes only observed changes. Elapsed ends at drain before the
file judge. P50 is the median, P95 uses nearest rank. Early failure
shortens elapsed time.

We separately reran three disagreement cases (3, 11, 15) with the
[observer](focus-replay.csv). All 19 reads returned one recognized
abstention. The editor was foreground for 16 and the source for three.
All three files remained empty. These selected repeats are diagnostic
only. The operator journals the active window at each captured step
using the same seat checks. It releases the bits only with the file
judge after input has been revoked. A foreground editor can still
have a different control focused.

## Closed-wrapper worker, separate cohort

We enabled the optional sampler and matched the 20 initial materials
and screenshot hashes of [#44's resume arm](https://github.com/lvyufeng/FlagDive-fork/blob/fa41f13/benchmarks/wrapper-yield.md).
Those are a separate set from the ordinary trial pairs above. The previous
2/20 dropped to **0/20** on the new scoped run. This is a sequential
comparison with separate worker starts and sampling variation. It cannot
establish causality. All 20 files were empty.

- Six trials entered the restricted vocabulary, ten times in total.
  The actor posted two typing actions and five waits. Normal controls
  returned seven times. No DONE was accepted. Five trials ended at a
  seat veto.
- The editor was foreground in 35/39 focus reviews. The reader returned
  content in ten and abstained in 25 of those 35. In the other four it
  abstained three times and returned one unrecognized result. None of
  the latter four enabled the restricted scope.
- Pair 1 posted typing followed by two clicks and a shortcut. The guard
  withheld a duplicate edit. Pair 15 typed and clicked. Neither file
  contained any bytes when checked. Posting typing alone cannot certify
  where the text landed or whether the application saved it.
- First accepted input P50/P95 was 764/1032 ms. First observed change
  was 2560.5/2773 ms and elapsed time was 12604.5/19167 ms, each over
  20 attempts. No successful completion latency is available.
- Joining 412 complete units across 105 sessions to the counter-only
  worker observer found 212 parsed calls, 212 on the wire, 203 applied
  results and nine retired calls. No unit had a wire or receipt count
  mismatch. We excluded four worker units outside the assignments.
  Raw counters and screens remain private.

## Blinded reader controls

A separate setup generated ten new pairs of local screens. Each pair
contains a static browser page with no text control and a blank editor.
The fixture activated the editor in a private Xvfb session. After both
captures a random marker and save gesture verified that typing actually
reached that document on all ten setups. The marker never appears in
the input image. These are fixture checks, not autonomous actions.
The isolated reader saw one label-free JPEG per fresh connection and
had only the read-only field tool. The same digests were used throughout.
A content classification on a static page is a false positive even
if an independent operator would have refused a write.

| Reader condition | Content on document | Content on static page | Valid single role | P50 / P95 ms |
| --- | ---: | ---: | ---: | ---: |
| [4 slices](focus-controls.csv) | 5/10 | 0/10 | 14/20 | 1039.5 / 1120 |
| [9 slices](focus-controls.csv) | 6/10 | 4/10 | 18/20 | 1241 / 1275 |
| [1 slice](focus-one.csv) | 0/10 | 0/10 | 20/20 | 835 / 933 |
| [4, visual cues](focus-prompt.csv) | 0/10 | 0/10 | 3/20 | 1017 / 1108 |
| [4, short labels](focus-compact.csv) | 10/10 | 10/10 | 20/20 | 1027.5 / 1090 |

The first two settings alternated order. The last three were exploratory
passes in table order. Timing covers the entire read-only connection.
A valid role can be an explicit abstention. Unrecognized or absent
outputs also resolve to `none` but do not count as valid roles.
Both prompt variations changed only the read-only question in a private
copy, leaving the role vocabulary and parser intact.

- Visual cues used “Inspect the active window and its controls. Where would keyboard input go right now? Look for a caret, selection or focus border. A visible but inactive field is not enough. Report only the role, or none when uncertain.”
- Short labels used “Which control would receive typed text? For role use exactly one of file, content, search, address, value, none. Choose none if no text recipient is identifiable.”

Do not promote either prompt. The short version labels every screen
as content. Higher resolution missed fewer documents but also accepted
four static pages. Controls cover one window manager and a narrow layout.
They cannot validate general write safety. A future check should test
specific controls inside the same active window, including negative
cases, before expanding permissions.

## Reproduction

Use the disposable seat and checkout instructions in
[cold recovery](cold-recovery.md#reproduction). The ordinary arm used
`6952dc7` for resume and `34e8181` for scoped. For the observed trials
and the three selected repeats use `edc461c` on both ends with
`FD_TRACE_FOCUS=1`. Enable `FD_TRACE_SLOTS=1` throughout. Use the logged
seed, city and mode with scope `seat`. Set up [the optional worker](https://github.com/flagos-ai/FlagDive/pull/44)
only for the yield rows. Wire totals include inspector traffic. The
`calls`, `invalid` and `applied` columns refer to the main actor.
`active` encodes the editor foreground bit at the initial observation
and after each step. Each `fields` entry records step, proposed role,
observed role, call count and recognized candidate shape separated by
slashes. No timestamps, screen contents, session identifiers or tool
arguments are needed to share this table.

For the unscored controls, use the same dedicated test account and
private launcher, substituting `tests/x11_focus.py` for the operator.
Feed it one 16-character hex seed followed by a newline. Read the JSON
object on the first line, keeping both JPEGs private. Join the trial
labels to the results offline using the SHA-256 of the JPEG base64 text.
The isolated reader needs a private loopback forward to the ordinary
receipt-enabled worker on port 51286. Feed only the slice count, a
single space and one base64 JPEG per line to the command below, in
the order of the CSV. The public checks verify digest pairing, file
outcomes and counter consistency. Rerunning live requires the private
seat, receiver and model server.

```sh
node tests/focus-control.cjs < "$PRIVATE_INPUT" > "$PRIVATE_RESULTS"
python3 -B -m unittest discover -s tests -p test_x11.py
```
