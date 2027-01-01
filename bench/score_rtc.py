"""Read only. Score one or more archived runs without opening apps or calling a model."""
import json
import sys
from collections import Counter
from pathlib import Path
from statistics import mean, median

EXPECTED = {"A2": "RF391", "B2": "青山-75", "C3": "2268"}


def events(file):
    return [json.loads(s) for s in file.read_text().splitlines()]


def rate(n, span_ms):
    return round(n*1000 / span_ms, 3) if span_ms > 0 else None


def stale_slots(frames):
    return sum(not (0 <= f["rx_age_ms"] < 380 and 0 <= f["age_ms"] <= 650) for f in frames)


def terminal_metrics(log):
    """Separate wire proposals, accepted results, and late work never admitted."""
    seen, admitted, replied, retired = [], set(), set(), set()
    seal = saved = verified_at = consumed = None
    after = 0
    for e in log:
        kind = e["event"]
        if kind == "wire" and e["kind"] == "response.function_call_arguments.done":
            seen.append(e["call_id"])
            after += int(verified_at is not None)
        elif kind in ("tool_call", "argument.rejected"):
            assert seal is None and e["id"] not in admitted
            admitted.add(e["id"])
        elif kind == "save_verified":
            assert verified_at is None
            verified_at = e["ms"]
        elif kind == "tool_result":
            assert e["id"] in admitted and e["id"] not in replied
            replied.add(e["id"])
            if e["result"].get("status") == "saved":
                assert verified_at is not None and saved is None and e["result"]["ok"]
                saved = e["id"]
        elif kind == "document.sealed":
            assert seal is None and saved and e["write"] == saved
            seal = saved
        elif kind == "tool.retired":
            assert seal and e["write"] == seal and e["id"] not in admitted | retired
            retired.add(e["id"])
        elif kind == "tool.applied":
            assert e["id"] in replied
            if e["id"] == saved:
                consumed = e["ms"]
    assert len(seen) == len(admitted) + len(retired) and set(seen) == admitted | retired
    return dict(proposed=len(seen), admitted=len(admitted), retired=len(retired),
                post_save_proposals=after, sealed=seal is not None,
                save_receipt_ms=None if consumed is None else consumed - verified_at)


def continuation_metrics(log):
    """Separate client submission, server consumption and a subsequent proposal.

    Use the last receipt in a burst. Exclude post-save and post-failure traffic
    from decision latency. New proposals can arrive in the same model unit and
    are not necessarily caused by the receipt.
    """
    pending = set()
    ack = None
    units = after = nudges = 0
    gaps = []
    terminal = False
    for e in log:
        kind = e["event"]
        if kind == "unit.done":
            units = e["index"] + 1
        elif kind == "save_verified" or (kind == "task_state" and e["phase"] == "failed"):
            terminal = True
        elif kind in ("tool_call", "argument.rejected"):
            if ack is not None and not terminal and kind == "tool_call":
                gaps.append(e["ms"] - ack)
            pending.add(e["id"])
            ack = None
        elif kind == "tool.applied":
            pending.remove(e["id"])
            after = max(after, int(e["unit_id"].removeprefix("unit_")) + 1)
            if not pending:
                ack = e["ms"]
        elif kind == "flow.continue" and "units" in e:
            assert not pending and not terminal
            assert e["units"] == units >= after == e["after"]
            nudges += 1
    return dict(receipt_to_proposal_ms=gaps, checked_markers=nudges)


def measure(path):
    log = events(path / "voice.jsonl")
    obs = events(path / "observe.jsonl")

    def all_of(event):
        return [r for r in log if r["event"] == event]

    def one(event):
        x, = all_of(event)
        return x

    config, negotiation, session, clip, end = map(one, ["policy", "rtc.negotiated", "ready", "clip", "finish"])
    assert config["native"] and config["rtc"] and not config["planner"]
    assert negotiation["capture"] == "SCStream" and negotiation["codec"] == "H264"
    assert session["model"] == "MiniCPM-o-5_5" and session["unit_ms"] == 1000
    task, hz = clip["task"], config["hz"]
    assert session["video_hz"] == hz and session["format"]["max_frames_per_unit"] >= hz
    assert end["m4_requests"] == end["proxy_errors"] == 0 and end["source_intact"]
    origin = next(r["unix_ms"] for r in obs if r["event"] == "start")
    offset = clip["unix_ms"] - origin
    target = "Calculator" if task == "C3" else "Preview"
    front = next((r["ms"]-offset for r in obs if r.get("event") == "front" and r["app"] == target), None)
    written = next((r["ms"]-offset for r in obs if r.get("event") == "file" and r.get("text") == EXPECTED[task]), None)
    body = (path / "Bench.txt").read_text()
    verified = written is not None and body == EXPECTED[task] and end["model_saved"]
    if "task_state" in end:
        verified = verified and end["task_state"] == "complete"
    info = dict(run=path.name, task=task, correct=verified, error=end.get("stop_reason"),
                task_state=end.get("task_state"), task_reason=end.get("task_reason"),
                source_s=front/1000 if front is not None else None, m4=end["m4_requests"],
                write_after_end_s=round((written-clip["duration_ms"])/1000, 4) if verified else None,
                tools=[x["name"] for x in all_of("tool_call")], reminded=bool(all_of("reminder_start")))
    if config.get("overlap"):
        info.update(continuation_metrics(log))
        if "listen_units" in session or all_of("document.sealed") or all_of("tool.retired"):
            info.update(terminal_metrics(log))
            info.update(listen_units=session.get("listen_units"), audio_packets=end["output_packets"],
                        transcript_events=len(all_of("text")))
            if verified:
                assert info["sealed"] and info["save_receipt_ms"] is not None
    if end["errors"] or info["error"]:
        info["complete"] = False
        return info
    frames, captures, acks, units = map(all_of, ["frame", "capture", "image.accepted", "unit.done"])
    rtp = one("rtc.rtp")
    assert len(frames) == len(acks) == len(units)*hz == end["frames"] == end["accepted"]
    assert end["total_samples"] == len(units)*16000 == one("drained")["ms_consumed"]*16
    assert not one("session.done")["unapplied"]
    assert {e["id"] for e in all_of("tool_call")+all_of("argument.rejected")} == {e["id"] for e in all_of("tool.applied")}
    assert all(c["id"] == i for i, c in enumerate(captures))
    for i, (f, ack) in enumerate(zip(frames, acks)):
        assert f["index"] == i == ack["index"] and f["t_ms"]*hz == 1000*i
        assert f["app"] == captures[f["capture_id"]]["app"]
        assert f["held"] == (i > 0 and frames[i-1]["capture_id"] == f["capture_id"])
        assert not i or f["capture_id"] >= frames[i-1]["capture_id"]
        assert ack["ms"] >= f["ms"]
    assert all(u["index"] == i and u["images_accepted"] >= (i+1)*hz for i, u in enumerate(units))
    if config.get("overlap"):
        # Only a complete calculator call on the disposable calculator
        # can produce keys during speech. An editor key is never exempt.
        assert session["receipts"] and hz == 10
        assert len(all_of("typed")) <= 1
        speech_end = clip["start_ms"] + clip["duration_ms"]
        assert all(r["ms"] >= speech_end for r in all_of("typed"))
        for k in all_of("key"):
            if k["ms"] < speech_end:
                assert task == "C3" and k["app"] == "Calculator"
                assert any(c["name"] == "calculator_keys" and c["ms"] <= k["ms"] for c in all_of("tool_call"))
        returned = next((r["ms"] - offset for r in obs if front is not None and
                         r.get("event") == "front" and r["app"] == "TextEdit" and r["ms"] - offset > front), None)
        calc = all_of("display_verified")
        info.update(return_after_end_s=round((returned - clip["duration_ms"])/1000, 4) if returned is not None else None,
                    calculation_after_end_s=round((calc[0]["ms"] - speech_end)/1000, 4) if calc else None,
                    early_focus=bool(all_of("early_focus")), early_return=bool(all_of("early_return")),
                    reminders=[r["type"] for r in all_of("flow.continue")],
                    resumed_ms=[r["delay_ms"] for r in all_of("flow.resumed")])
        if verified:
            writes = {c["id"] for c in all_of("tool_call") if c["name"] in ("save_text", "save_table")
                      and c["ms"] >= speech_end}
            assert any(r["id"] in writes and r["result"].get("status") == "saved" for r in all_of("tool_result"))
    else:
        assert all(r["ms"] >= one("voice_fed")["ms"] for r in all_of("key"))
    if verified:
        cmd, = [e for e in all_of("key") if e["keys"] == "cmd+s"]
        assert one("typed")["text"] == one("save_verified")["text"] == body
        info["type_to_save_ms"] = cmd["ms"]-one("typed")["ms"]
        if config.get("verify_caret"):
            assert one("editor_ready")["samples"] >= 3 and one("editor_ready")["ms"] <= cmd["ms"]
        if task == "C3":
            assert one("initial_calculator")["display"] == "7" and one("cleared")["display"] == "0"
            assert one("display_verified")["value"] == body
        elif config["table"]:
            assert one("cells_verified")["text"] == body
            checked = set(all_of("table_selection")[-1]["frames"])
            assert len(checked) == 2 and all(captures[i]["app"] == "Preview" for i in checked)
            info["vision_distinct_updates"] = len({(captures[i]["epoch"],captures[i]["serial"]) for i in checked})
    # An RTP packet, a decoded video frame and a visual change are distinct.
    serial = Counter()
    for f in captures:
        serial[f["epoch"]] = max(serial[f["epoch"]], f["serial"])
    first, last = frames[0], frames[-1]
    # Preserve the age gate while reporting this attempt alongside the rest.
    stale = stale_slots(frames)
    if stale:
        info["error"] = "stale_video"
    info.update(complete=not stale, stale_slots=stale, seconds=len(units), accepted=len(acks), masks=sum(f["app"]=="Mask" for f in frames),
                held=sum(f["held"] for f in frames), packets=rtp["packets"], lost=rtp["lost"],
                decoded_fps=rate(last["received"]-first["received"], last["rx_ms"]-first["rx_ms"]),
                sender_fps=rate(len(captures)-1, captures[-1]["mono_ms"]-captures[0]["mono_ms"]),
                ack_fps=rate(len(acks)-1, acks[-1]["ms"]-acks[0]["ms"]),
                stream_complete_observed=sum(serial.values()),
                nonmask_samples=len({(captures[f["capture_id"]]["epoch"],captures[f["capture_id"]]["serial"])
                                     for f in frames if f["app"] != "Mask"}),
                median_slot_rtt_ms=median(f["slot_rtt_ms"] for f in frames),
                max_skew_ms=max(f["skew_ms"] for f in frames))
    return info


if __name__ == "__main__":
    if not __debug__ or len(sys.argv)<2:
        sys.exit("Run python3 bench/score_rtc.py TRIAL [TRIAL...] without -O")
    rows = [measure(Path(p)) for p in sys.argv[1:]]
    complete = [r for r in rows if r["complete"]]
    totals = {k:sum(r[k] for r in complete) for k in ("seconds","accepted","held","masks","packets","lost","nonmask_samples")}
    totals.update(attempts=len(rows),complete=len(complete),correct=sum(r["correct"] for r in rows),
                  m4=sum(r["m4"] for r in rows))
    for field in ("source_s","write_after_end_s","type_to_save_ms"):
        if all(r.get(field) is not None for r in rows):
            totals["mean_"+field] = round(mean(r[field] for r in rows),4)
    print(json.dumps(dict(totals=totals,rows=rows),indent=2,ensure_ascii=False))
