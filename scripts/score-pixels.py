#!/usr/bin/env python3
"""Offline evidence checks for an isolated-window comparison. Never call a model."""
import argparse
import hashlib
from collections import Counter, defaultdict
import json
from math import ceil, isfinite
from pathlib import Path
import re
from zipfile import BadZipFile
from statistics import mean, median


def bridge(path):
    counts = []
    for suffix in (".before", ".after"):
        file = path.with_name(path.name+suffix)
        match = re.fullmatch(r"M4 (\d+) \d+ 0", file.read_text().strip()) if file.is_file() else None
        if not match:
            return None
        counts.append(int(match[1]))
    return counts[1]-counts[0] if counts[1]>=counts[0] else None


def expected(path, task, revised=False):
    (source,) = path.glob("Inputs-*/Sample-*.txt")
    if task == "file":
        return source.name
    if task == "excerpt":
        (value,) = re.findall(r"^领取码：([0-9]{6})$", source.read_text(), re.M)
        return value
    if task == "restock":
        (page,) = path.glob("Web-*.html")
        (table,) = re.findall(r"<pre[^>]*>([^<]+)</pre>", page.read_text())
        header, *rows = table.splitlines()
        label, *limits = source.read_text().splitlines()
        if (header != "货号,库存,状态" or label != "货号,下限" or len(rows)!=6 or len(limits)!=4
                or not all(re.fullmatch(r"[1-9]\d{2},[1-9]\d,(正常|冻结)", r) for r in rows)
                or not all(re.fullmatch(r"[1-9]\d{2},[1-9]\d", r) for r in limits)):
            raise ValueError("invalid inventory")
        stock = {key:(int(count),state) for key,count,state in (r.split(",") for r in rows)}
        if len(stock)!=6 or len({line[:3] for line in limits})!=4:
            raise ValueError("duplicate inventory key")
        result = []
        for line in sorted(limits):
            key, minimum = line.split(",")
            count, state = stock[key]
            if state == "正常" and int(minimum)>count:
                result.extend((key,str(int(minimum)-count)))
        if len(result)!=4:
            raise ValueError("invalid shortage count")
        return ",".join(result)
    if task == "report":
        (page,) = path.glob("Web-*.html")
        (table,) = re.findall(r"<pre[^>]*>([^<]+)</pre>", page.read_text())
        header, *records = table.splitlines()
        if header != "单号,金额,状态" or len(records) != 6 or not all(
                re.fullmatch(r"[1-9][0-9]{2},[1-9][0-9],(通过|待审)", line) for line in records):
            raise ValueError("invalid sheet")
        pairs = [line.rsplit(",", 1) for line in records]
        if len({line[:3] for line in records}) != 6 or sum(state == "通过" for _, state in pairs) != 2:
            raise ValueError("invalid status distribution")
        return ",".join(pair for pair, state in pairs if state == ("待审" if revised else "通过"))
    if task == "reconcile":
        (page,) = path.glob("Web-*.html")
        (table,) = re.findall(r"<pre[^>]*>([^<]+)</pre>", page.read_text())
        def rows(text, heading):
            label, *records = text.splitlines()
            if label != heading or len(records) != 5 or not all(
                    re.fullmatch(r"[1-9][0-9]{2},[1-9][0-9]", line) for line in records):
                raise ValueError("malformed statement")
            result = dict(line.split(",") for line in records)
            if len(result) != 5:
                raise ValueError("duplicate order")
            return result
        orders = rows(source.read_text(), "单号,订单金额")
        payments, change = table.split("\n更正：")
        paid = rows(payments, "单号,实收金额")
        key, amount = change.split(",")
        if paid.keys() != orders.keys() or key not in paid or not re.fullmatch("[1-9][0-9]", amount):
            raise ValueError("invalid amendment")
        paid[key] = amount
        return ",".join(f"{k},{paid[k]}" for k in sorted(orders) if paid[k] != orders[k])
    if task != "three":
        raise ValueError("task")
    (page,) = path.glob("Web-*.html")
    (label,) = re.findall(r">(Note-\d+)</p>", page.read_text())
    return source.name+" "+label


def fc_order(events):
    """Each boundary commits ten slots and every reply, never a future ACK."""
    frames = units = boundaries = 0
    waiting = set()
    for e in events:
        kind = e["type"]
        if kind == "frame":
            if e["index"] != frames or frames // 10 != boundaries:
                return False
            frames += 1
        elif kind == "tool_call":
            waiting.add(e["id"])
        elif kind == "tool_result":
            if e["id"] not in waiting:
                return False
            waiting.remove(e["id"])
        elif kind == "unit.done":
            if e["index"] != units or units != boundaries or frames != (units+1)*10:
                return False
            units += 1
        elif kind == "fc.boundary":
            if waiting or e["unit"] != boundaries or units != boundaries+1 or e["accepted"] != frames:
                return False
            boundaries += 1
    return bool(boundaries and not waiting and units == boundaries and frames == units*10)


def cue_order(types, digest):
    starts = types["cue.start"]
    ends = types["cue.end"] + types["cue.cancel"]
    if digest is not None and not re.fullmatch(r"[0-9a-f]{64}", digest):
        return False
    if not starts and not ends:
        return True
    if not digest or len(starts) != 1 or len(ends) != 1:
        return False
    start, end = starts[0], ends[0]
    key = start["receipt"]
    if not (start["_order"] < end["_order"] and 0 <= end["samples"] <= 48000):
        return False
    before = [e for e in types["tool_call"] if e["_order"] < start["_order"]]
    if not before or before[-1]["id"] != key:
        return False
    ack, = [e for e in types["tool.applied"] if e["id"] == key]
    receipt, = [e for e in types["tool_result"] if e["id"] == key]
    if not receipt["_order"] < ack["_order"] < start["_order"]:
        return False
    result = receipt["result"]
    if start["revision"]:
        return (start["idle"] >= 3 and result.get("pending") == "revise" and
                any(e.get("checked") and e.get("issue") and e["_order"] < ack["_order"]
                    for e in types["scoped.review"]))
    return (start["idle"] >= 5 and result.get("pending") == "write" and result.get("comparison")
            and not any(c["name"] == "type" for c in before))


def recovery_order(types, start):
    """Keep a replay in its original trial. It must never cross a prior edit."""
    if not types["recovery.start"] and not types["recovery.end"]:
        return True
    if (not start.get("recover") or len(types["speech.end"])!=1 or
            len(types["recovery.start"])!=1 or len(types["recovery.end"])!=1):
        return False
    begin, end = types["recovery.start"][0], types["recovery.end"][0]
    receipt = begin.get("receipt")
    if receipt:
        checks = [e for e in types["tool_result"] if e["id"] == receipt]
        acks = [e for e in types["tool.applied"] if e["id"] == receipt]
        if not (len(types["trial"]) == 1 and types["trial"][0].get("checkDraft") is True
                and len(checks) == len(acks) == 1 and checks[0]["result"].get("comparison")
                and checks[0]["result"].get("pending") == "write"
                and checks[0]["_order"] < acks[0]["_order"] < begin["_order"]
                and not any(checks[0]["_order"] < e["_order"] < begin["_order"] for e in types["tool_call"])):
            return False
    if not (types["speech.end"][0]["_order"] < begin["_order"] < end["_order"]
            and begin["idle"] >= (6 if receipt else 13) and end["samples"]==round(start["duration_ms"]*16)):
        return False
    applied = {e["id"] for e in types["tool.applied"] if e["_order"] < begin["_order"]}
    if any(e["_order"] < begin["_order"] and e["id"] not in applied for e in types["tool_call"]):
        return False
    if any(e["edited"] and e["_order"] < begin["_order"] for e in types["memory.update"]):
        return False
    return not any(begin["_order"] < e["_order"] < end["_order"]
                   for e in types["input.submit"]+types["input.sent"])


def deferred_order(types):
    """A held refusal can only resume as a negative receipt for the same ID."""
    held, resumed = types["scoped.defer"], types["scoped.resume"]
    if not held and not resumed:
        return True
    if len(held)!=1 or len(resumed)!=1 or len(types["speech.end"])!=1:
        return False
    key = held[0].get("id")
    if not key or resumed[0].get("id")!=key:
        return False
    def linked(kind):
        return [e for e in types[kind] if e.get("id")==key]
    if any(linked(k) for k in ("pi.dispatch","input.submit","input.sent","input.observed",
                               "scoped.focus.submit","scoped.focus.sent","scoped.focus.observed")):
        return False
    chain = [linked("tool_call"), linked("input.rejected"), held, types["speech.end"],
             resumed, linked("tool_result"), linked("tool.applied")]
    if any(len(group)!=1 for group in chain):
        return False
    reply = chain[5][0].get("result")
    return (chain[1][0].get("reason")=="Speaking" and isinstance(reply,dict)
            and reply.get("posted") is False and reply.get("ok") is False
            and all(a[0]["_order"] < b[0]["_order"] for a,b in zip(chain,chain[1:])))


def audit_notes(events, captures, submitted, actions):
    """Only a model note on a posted and observed switch may enter memory."""
    recent, posted = {}, set()
    commits = returns = 0
    for e in events:
        if e["type"] == "input.sent":
            posted.add(e["id"])
        elif e["type"] == "input.observed" and e.get("window_changed") and e["id"] in posted:
            call = actions[e["id"]]
            if call["name"] not in ("switch_app", "next_window"):
                continue
            note = call.get("args", {}).get("note")
            if not note:
                continue
            stamp = captures[submitted[e["id"]]["frame_id"]].get("stamp")
            target = captures[e["frame_id"]].get("stamp")
            if not stamp or not target or stamp == target or not isinstance(note, str) or len(note)>64:
                return False, commits, returns
            recent.pop(stamp, None)
            recent[stamp] = note
            if len(recent)>2:
                del recent[next(iter(recent))]
            commits += 1
        elif e["type"] == "tool_result":
            memory = e["result"].get("memory", {})
            if "notes" in memory:
                if not recent or memory["notes"] != list(recent.values()):
                    return False, commits, returns
                returns += 1
    return True, commits, returns


def after_comparison(events):
    """First consumed comparison through first new write request, including any replay."""
    sent = set()
    start = None
    for event in events:
        kind = event["type"]
        if kind == "scoped.comparison":
            sent.add(event["id"])
        elif kind == "tool.applied" and start is None and event["id"] in sent:
            start = event["ms"]
        elif kind == "tool_call" and event["name"] == "type" and start is not None:
            return True, event["ms"]-start
    return start is not None, None


def tail_metrics(samples, key):
    """Nearest-rank tail, always paired with the number reaching the event."""
    values = sorted(r[key] for r in samples if r.get(key) is not None)
    if not values:
        return dict(n=0)
    return dict(n=len(values), median=median(values), p95=values[ceil(.95*len(values))-1], maximum=values[-1])


def report_times(types, end, revised):
    """Use the native reopen as the last observable milestone for a verified report."""
    reopen, = types["report.reopen"]
    times = {"speech_to_reopen_ms": round(reopen["ms"] - end, 2)}
    if revised:
        # The event marks the start of the last 20 ms PCM packet, including a
        # possible short tail. Keep both clocks for interrupted reports.
        last, = types["revision.end"]
        tail_ms = ((last["samples"] - 1) % 320 + 1) / 16
        times["revision_to_reopen_ms"] = round(reopen["ms"] - last["ms"] - tail_ms, 2)
    return times


def posted_text(types, actions, key):
    """Derive a formatted proposal independently from the original wire argument."""
    text = actions[key]["args"]["text"]
    marks = types.get("scoped.format", [])
    if not marks or marks[0]["id"] != key:
        return text
    if not re.fullmatch(r"[0-9]+,[0-9]+(?:(?: |\r?\n|\\n)[0-9]+,[0-9]+)+", text):
        raise ValueError("invalid formatted proposal")
    return ",".join(re.findall(r"[0-9]+", text))


def save_evidence(types, actions, changes, shown_before):
    """Bind one host save to the reviewed model text before returning its receipt."""
    submitted, saved = types["save.submit"], types["save.confirmed"]
    exact = len(types["trial"])==1 and types["trial"][0].get("saveInput") is True
    if not submitted and not saved:
        return not types["scoped.echo"] and not (exact and changes)
    if (len(submitted)!=1 or len(saved)!=1 or not changes or
            len(types["trial"])!=1 or (not exact and types["trial"][0].get("commitDraft") is not True)):
        return False
    start, end, edit = submitted[0], saved[0], changes[-1]
    key = edit["id"]
    reviews = [e for e in types["scoped.review"] if e["id"]==key]
    if exact:
        if reviews or len(types["scoped.echo"])!=1 or types["scoped.echo"][0]["id"]!=key:
            return False
        reviews = types["scoped.echo"]
    receipts = [e for e in types["scoped.receipt"] if e["id"]==key]
    return (len(reviews)==len(receipts)==1 and (exact or reviews[0].get("checked") is True)
            and not reviews[0].get("issue") and receipts[0]["status"]=="verified"
            and start["id"]==end["id"]==key and start["scope"]=="draft" and shown_before(start)
            and type(end["pressed"]) is bool and edit["ms"]<=start["ms"]<=end["ms"]
            and edit["_order"]<reviews[0]["_order"]<start["_order"]<end["_order"]<receipts[0]["_order"]
            and end["sha256"]==hashlib.sha256(posted_text(types,actions,key).encode()).hexdigest())


def scoped_evidence(types, actions, confirmed, shown_before):
    """Correlate the explicit model target, native action and consumed view."""
    bindings = types["scoped.binding"]
    trials = types["trial"]
    bound = len(trials)==1 and trials[0].get("boundWrite") is True
    review = len(trials)==1 and trials[0].get("checkDraft") is True
    audits = types["scoped.review"]
    edits = [e for e in types["input.sent"] if actions[e["id"]]["name"]=="type"]
    marks = types.get("scoped.format", [])
    if marks:
        exact = len(trials)==1 and trials[0].get("saveInput") and trials[0]["task"]=="restock"
        if (len(marks)!=1 or not (exact or (review and trials[0].get("commitDraft"))) or
                not trials[0].get("formatRepair") or len(edits) not in (1,2)):
            return False
        mark = marks[0]
        key = mark["id"]
        prior = edits[0]["id"] if len(edits)==2 else None
        if (mark.get("prior")!=prior or key!=edits[-1]["id"] or mark["kind"]!="pair-separator" or
                not actions[key]["_order"]<mark["_order"]<edits[-1]["_order"] or
                mark["rows"]*2!=len(posted_text(types,actions,key).split(","))):
            return False
    if review:
        if not bound or len(audits)!=len(edits) or len(edits)>2:
            return False
    elif audits or len(edits)>1:
        return False
    if len(bindings)!=int(bound):
        return False
    if bound and (bindings[0].get("target")!="textedit" or bindings[0].get("scope")!="draft"
                  or len(types["input"])!=1 or not trials[0]["_order"]<bindings[0]["_order"]<types["input"][0]["_order"]):
        return False
    offers = types["scoped.receipt"]
    receipts = {e["id"]:e for e in types["tool_result"]}
    acks = {e["id"]:e for e in types["scoped.ack"]}
    applied = {e["id"]:e for e in types["tool.applied"]}
    for version, event in enumerate(offers, 1):
        k = event["id"]
        result = receipts[k]["result"]
        if (event["version"]!=version or result["version"]!=version or
                event["target"]!=result["target"] or event["status"]!=result["status"] or
                k not in acks or acks[k]["version"]!=version or
                not event["_order"]<receipts[k]["_order"]<acks[k]["_order"]<applied[k]["_order"]):
            return False
    if len(offers)!=len(acks) or len(acks)!=len(types["scoped.ack"]):
        return False
    for e in types["input.sent"]:
        k = e["id"]
        if not confirmed(e):
            return False
        if actions[k]["name"]=="type":
            args = actions[k]["args"]
            result = receipts[k]["result"]
            if bound and (set(args)!={"text"} or not any(
                    s["id"]==k and s["scope"]=="draft" and s["_order"]<e["_order"]
                    for s in types["input.submit"])):
                return False
            target = bindings[0]["target"] if bound else args.get("target")
            state = "verified"
            if review:
                i = edits.index(e)
                check = audits[i]
                if (check["id"]!=k or not e["_order"]<check["_order"]<receipts[k]["_order"]
                        or k not in acks or not any(o["id"]==k for o in offers)):
                    return False
                if i:
                    first = edits[0]["id"]
                    if (not audits[0].get("issue") or check.get("prior")!=first or not check.get("checked")
                            or check.get("issue") or args["text"]==actions[first]["args"]["text"]
                            or applied[first]["_order"]>=actions[k]["_order"]):
                        return False
                elif check.get("prior"):
                    return False
                if check.get("issue"):
                    if not check.get("checked") or result.get("pending")!="revise":
                        return False
                    state = "needs_revision"
            if (target!=result["target"] or result["status"]!=state or
                    not any(x["editable"] and x["text"]==posted_text(types,actions,k) for x in result["elements"])):
                return False
    focus = types["scoped.focus.submit"]
    sent, observed = types["scoped.focus.sent"], types["scoped.focus.observed"]
    submits = {e["id"]:e for e in types["input.submit"]}
    if len(focus)!=len(sent) or len(sent)!=len(observed):
        return False
    for a,b,c in zip(focus,sent,observed):
        k = a["id"]
        if (not shown_before(a) or actions[k]["name"]!="type" or not k==b["id"]==c["id"]
                or c["scope"]!=submits[k]["scope"] or not c["window_changed"]
                or not a["_order"]<b["_order"]<c["_order"]<submits[k]["_order"]):
            return False
    return True


def report_evidence(path, types, answer, revised, changes, shown_before):
    """Recheck the export against fixture values, never the writer's proposed text."""
    if len(changes) != 1 or len(types["terminal.submit"]) != 1:
        return False
    command, = types["terminal.submit"]
    key = command["id"]
    if len(types["report.draft"]) != 1 or types["report.draft"][0]["sha256"] != hashlib.sha256(answer.encode()).hexdigest():
        return False
    if not shown_before(command) or command["scope"] != "draft":
        return False
    def order(kind):
        event, = [e for e in types[kind] if e.get("id") == key]
        return event["_order"]
    dispatch, = [e for e in types["pi.dispatch"] if e["id"] == key]
    reopen, = types["report.reopen"]
    exported, = types["export.verified"]
    # The native profile binds AXDocument and SCWindow instead of claiming
    # that the remote model saw pixels from the terminal plugin.
    if types["report.window"] or types["report.content"]:
        content, = types["report.content"]
        edit, = types["edit.readback"]
        windows = types["report.window"]
        if (not content["matched"] or len(windows)<5 or
                not all(w.get("source")=="AX+SCWindow" for w in windows) or
                not command["_order"]<windows[0]["_order"]<edit["_order"]<windows[1]["_order"]
                <windows[2]["_order"]<content["_order"]<windows[3]["_order"]<windows[4]["_order"]
                <exported["_order"]):
            return False
    elif not types["snapshot"]:
        return False
    if (dispatch["plugin"] != "keynote" or dispatch["name"] != "write_and_export_pptx" or
            not reopen["reopened"] or not (changes[0]["_order"] < order("tool_call") < dispatch["_order"]
            < command["_order"] < exported["_order"] < reopen["_order"] < order("tool_result") < order("tool.applied"))):
        return False
    if revised:
        trigger, = types["revision.trigger"]
        start, = types["revision.start"]
        end, = types["revision.end"]
        release, = types["revision.release"]
        view, = [e for e in types["scoped.receipt"] if e["id"] == trigger["id"]]
        ack, = [e for e in types["tool.applied"] if e["id"] == trigger["id"]]
        write, = [e for e in types["tool_call"] if e["id"] == changes[0]["id"]]
        if (view["target"] != "safari" or view["status"] != "observed" or not
                view["_order"] < ack["_order"] < trigger["_order"] < start["_order"] <
                end["_order"] < release["_order"] < write["_order"] or end["samples"] <= 0):
            return False
    elif types["revision.trigger"] or types["revision.start"]:
        return False
    import runpy
    verify = runpy.run_path(str(Path(__file__).resolve().parents[1] /
                          "FlagDive/plugins/keynote/verify_pptx.py"))["verify"]
    result = verify((path/"Deck.pptx").read_bytes(), [{"title":"审核结果", "body":answer}])
    return (result["sha256"] == exported["sha256"] and result["editable_texts"] == 2 and
            result["extra_texts"] == 0 and (path/"Deck.key").stat().st_size > 0)


def speech_audit(events):
    """Count wire outcomes without interpreting spoken parameters or inferring intent."""
    results = {}
    formal, marked, spoken = set(), set(), set()
    pending = {}
    ack = None
    after = set()
    calls = 0
    legacy = unlinked = False
    for e in events:
        kind = e["type"]
        rid = e.get("response_id")
        if kind == "wire":
            if e["kind"] == "response.function_call_arguments.done":
                calls += 1
                ack = None
                if rid:
                    formal.add(rid)
            elif e["kind"] == "response.done" and rid and e.get("status") == "completed":
                results[rid] = e.get("output_types", [])
            elif e["kind"] == "response.created" and rid and ack is not None:
                after.add(rid)
        elif kind == "transcript.markup":
            marked.add(rid)
        elif kind == "text":
            if rid:
                spoken.add(rid)
            else:
                unlinked = True
                legacy |= bool(re.search(r"</?(?:tool_call|function|param)", e.get("text",""), re.I))
        elif kind == "scoped.receipt":
            pending[e["id"]] = e.get("status")
        elif kind == "tool.applied" and pending.get(e["id"]) in ("read","observed"):
            ack = e["ms"]
            after.clear()
    messages = {k for k, v in results.items() if v == ["message"] and k not in formal}
    return dict(transcript_markup=bool(marked or legacy),
                markup_message_only=None if unlinked or None in marked else len(marked & messages),
                mixed_responses=None if unlinked else len(spoken & formal),
                no_call_message=not calls and bool(messages),
                post_ack_no_new_response=ack is not None and not after,
                post_ack_message_stall=ack is not None and bool(messages & after))


def score(path):
    row = dict(trial=path.name, group=path.name[0], task="unknown", status="incomplete", verified=False)
    try:
        events = [json.loads(line) for line in (path/"events.jsonl").read_text().splitlines()]
        types = defaultdict(list)
        for index, event in enumerate(events):
            event["_order"] = index
            types[event["type"]].append(event)
        if types["negative.control"] or types["negative.injected"]:
            row.update(status="excluded_negative_control",final_file_verified=False)
            return row
        (trial,) = types["trial"]
        row.update(speech_audit(events))
        sources = path.with_name(path.name+".source")
        if sources.is_file():
            hashes = [ln.split()[0] for ln in sources.read_text().splitlines() if ln.strip()]
            row["build"] = hashlib.sha256("\n".join(hashes).encode()).hexdigest()
        group = trial["group"]
        ranker = trial.get("ranker")
        row["direct"] = trial.get("direct", False)
        row["recovery_arm"] = trial.get("recoveryArm")
        cue = trial.get("cue_sha256")
        if cue is not None:
            row["recovery_arm"] = "ack-cue-" + cue
        if trial.get("saveInput"):
            row["recovery_arm"] = "exact-readback-save"
        row["formatted"] = bool(types["scoped.format"])
        row["format_arm"] = trial.get("formatRepair") is True
        row["cued"] = bool(types["cue.start"])
        row["bound_write"] = trial.get("boundWrite") is True
        row["check_draft"] = trial.get("checkDraft") is True
        row["commit_draft"] = trial.get("commitDraft") is True
        requests, results, misses = (types["decision."+k] for k in ("start", "result", "unavailable"))
        responses = sorted(results+misses, key=lambda e: e["_order"])
        def valid_time(value):
            return (type(value) is int or (type(value) is float and isfinite(value))) and value >= 0
        timings = [(e.get("elapsed_ms"), e.get("inference_ms")) for e in results]
        row.update(ranker=ranker, decision_requests=len(requests), decisions=len(results), decision_errors=len(misses),
                   decision_ms=[elapsed for elapsed, _ in timings if valid_time(elapsed)],
                   inference_ms=[inference for _, inference in timings if valid_time(inference)])
        decisions_ok = (not (requests or responses) if ranker is None else
                        group=="B+" and ranker in ("glide", "bison") and
                        all(valid_time(elapsed) and valid_time(inference) for elapsed, inference in timings) and
                        len(requests)==len(responses)==len({e["id"] for e in requests}) and
                        all(a["id"]==b["id"] and a["model"]==b["model"]==ranker and
                            a["_order"]<b["_order"] and (b["type"]=="decision.unavailable" or
                            b["choice"] in a["options"]) for a,b in zip(requests,responses)))
        row.update(group=group, task=trial["task"], wav=trial["wav_sha256"], bridge_delta=bridge(path))
        (start,), (done,), (judge,) = types["input"], types["computer.done"], types["judge"]
        (rtc,) = types["rtc.negotiated"]
        stats = done["stats"]
        frames = types["frame"]
        captures = {e["id"]:e for e in types["capture"]}
        useful = [f for f in frames if f["app"]!="Mask"]
        windows = list(dict.fromkeys(f["app"] for f in useful))
        calls = types["tool_call"]
        actions = {c["id"]:c for c in calls}
        dispatched = {d["id"]:d["name"] for d in types["pi.dispatch"] if d["plugin"]=="computer"}
        feedback = types["tool_result"]
        applied = {e["id"]:e["ms"] for e in types["tool.applied"]}
        unconfirmed = sum(e["id"] not in applied for e in feedback)
        # SCTP delivers these in order, often in the same millisecond. The
        # clock measures latency, not whether a second call was issued.
        first_ack = next((i for i, e in enumerate(events) if e["type"]=="tool.applied"), None)
        following = events[first_ack+1:] if first_ack is not None else []
        next_call = next((e for e in following if e["type"]=="tool_call"), None)
        ack_order = {e["id"]:e["_order"] for e in types["tool.applied"]}
        reply_order = {e["id"]:e["_order"] for e in types["tool_result"]}
        call_order = {e["id"]:e["_order"] for e in types["tool_call"]}
        # New traces carry protocol evidence. Never expose session or event
        # identifiers in the summary or combine calls across connections.
        wire = types["wire"]
        opened_sessions = [e for e in wire if e["kind"]=="session.created"]
        deliveries = [e for e in wire if e["kind"]=="response.function_call_arguments.done"]
        receipts = [e for e in wire if e["kind"]=="conversation.item.done" and e.get("call_id")]
        single_session = (len(opened_sessions)==1 and bool(wire[0].get("session_id"))
                          and wire[0]["kind"]=="session.created" and wire[-1]["kind"]=="session.closed"
                          and all(e.get("session_id")==wire[0]["session_id"] for e in wire)) if wire else None
        aligned = (single_session and [e.get("call_id") for e in deliveries]==list(call_order)
                   and [e.get("call_id") for e in receipts]==list(ack_order)
                   and all(e["_order"]<call_order[e["call_id"]] for e in deliveries)
                   and all(reply_order[e["call_id"]]<e["_order"]<ack_order[e["call_id"]] for e in receipts))
        row.update(single_session=single_session, wire_aligned=aligned,
                   server_calls=len(deliveries) if wire else None,
                   server_errors=[e.get("error_code") for e in wire if e["kind"] in ("session.error","error")],
                   local_argument_errors=len(types["argument.rejected"]),
                   frames_after_ack=sum(e["type"]=="frame" and e["app"]!="Mask" for e in following),
                   response_ends_after_ack=sum(e["type"]=="wire" and e["kind"]=="response.done" for e in following))
        submitted = {s["id"]:s for s in types["input.submit"]}
        notes_ok, commits, returns = audit_notes(events, captures, submitted, actions)
        row.update(notes_valid=notes_ok, note_commits=commits, note_returns=returns,
                   first_call_error=any(e.get("error_code")=="invalid_function_call" and
                       (not deliveries or e["_order"]<deliveries[0]["_order"]) for e in wire))
        ax_returns = sum("elements" in e["result"] for e in feedback)
        sent = types["input.sent"]
        # A pre-speech or rejected call may be acknowledged even though no
        # input reached macOS. Measure progression after a real input too.
        posted_ids = {e["id"] for e in sent}
        first_post_ack = next((e for e in types["tool.applied"] if e["id"] in posted_ids), None)
        tail = events[first_post_ack["_order"]+1:] if first_post_ack else []
        next_post_call = next((e for e in tail if e["type"]=="tool_call"), None)
        advanced = any(e["type"]=="input.sent" and call_order[e["id"]]>first_post_ack["_order"]
                       for e in tail)
        scheduled_end = start["ms"] + 1000 + start["duration_ms"]
        lockstep = start.get("lockstep", False)
        continuous = start.get("continuous", False)
        end = None if lockstep or continuous else scheduled_end
        if (lockstep or continuous) and types["speech.end"]:
            # The event marks dispatch of the last 20 ms packet. Count the
            # final samples but exclude the packet's zero padding.
            end = types["speech.end"][0]["ms"] + start["duration_ms"] - (ceil(start["duration_ms"]/20)-1)*20
        ordered = fc_order(events) if lockstep else None
        def shown_before(s):
            slot = next((f for f in reversed(frames) if f["_order"] < s["_order"]), None)
            if not slot or slot["capture_id"] != s.get("shown_id"):
                return False
            seen = captures[slot["capture_id"]]
            local = captures[s["frame_id"]]
            return (seen.get("stamp") and seen["stamp"] == local.get("stamp") and
                    seen["epoch"] == local["epoch"] and 0 <= s["ms"]-seen["ms"] <= (500 if continuous else 1000))
        # A second input may have opened an unapproved window. Require a
        # corresponding readback, a delivered frame and a consumed reply too.
        observations = {e["id"]:e for e in types["input.observed"]}
        def confirmed(s):
            key = s["id"]
            obs = observations.get(key)
            if not obs or not s["_order"] < obs["_order"] < reply_order.get(key,-1) < ack_order.get(key,-1):
                return False
            scope = captures[obs["frame_id"]].get("stamp")
            return bool(scope and any(s["_order"] < f["_order"] < ack_order[key] and f["app"] == obs["scope"] and
                        captures[f["capture_id"]]["_order"] > s["_order"] and
                        captures[f["capture_id"]].get("stamp") == scope for f in useful))
        first_post = next((s for s in sent if s["id"] in applied), None)
        second_confirmed = bool(first_post and first_post["id"]==first_post_ack["id"] and confirmed(first_post)
                                and any(call_order[s["id"]] > first_post_ack["_order"] and confirmed(s) for s in sent))
        row.update(lockstep=lockstep, fc_ordered=ordered, confirmed_pair=second_confirmed,
                   speech_pause_ms=round(end-scheduled_end,2) if types["speech.end"] else None,
                   boundary_wait_ms=sum(e["pause_ms"] for e in types["fc.boundary"]),
                   early_calls=sum(e["reason"]=="Speaking" for e in types["input.rejected"]),
                   repeated_clicks=sum(e["reason"]=="Repeated selection" for e in types["input.rejected"]))
        delta = lambda e: round(e["ms"]-end, 2) if end is not None else None
        changed = next((f for f in useful if sent and f["_order"]>sent[0]["_order"] and f["app"]!="finder"), None)
        opener = "open_text" if group=="B+" else "double_click"
        opened = any(f["app"]=="source" and any(
            actions[s["id"]]["name"]==opener and submitted[s["id"]]["scope"]=="finder"
            and s["_order"]<f["_order"] for s in sent) for f in useful)
        changes = [s for s in sent if actions[s["id"]]["name"]=="type"]
        late = sum(e["_order"]>=done["_order"] for e in types["input.submit"]+sent)
        stale = sum(1 for e in types["input.submit"]
                    if (e["frame_id"] not in captures or not captures[e["frame_id"]].get("stamp")
                        or captures[e["frame_id"]]["app"]!=e["scope"]
                        or not 0<=e["ms"]-captures[e["frame_id"]]["ms"]<=500
                        or ((lockstep or continuous) and not shown_before(e))))
        replayed = bool(types["recovery.start"])
        valid_recovery = recovery_order(types,start)
        valid_deferred = deferred_order(types) and (not types["scoped.defer"] or
                         (continuous and group=="B+" and ranker is None and not row["direct"]))
        row.update(deferred=len(types["scoped.defer"]), deferred_valid=valid_deferred)
        recalled = sum(bool(e["result"].get("memory",{}).get("prior_visible_data")) for e in feedback)
        row.update(continuous=continuous, replayed=replayed, recovery_ordered=valid_recovery,
                   memory_returns=recalled, memory_updates=len(types["memory.update"]),
                   before_replay_posts=sum(s["_order"] < types["recovery.start"][0]["_order"] for s in sent)
                   if replayed else len(sent))
        row.update(frames=len(frames), accepted=stats["accepted"], masks=len(frames)-len(useful),
                   held=sum(bool(f["held"]) for f in frames), windows=windows, opened=opened,
                   first_send_ms=delta(sent[0]) if sent else None,
                   first_window_ms=delta(changed) if changed else None,
                   first_type_ms=delta(changes[0]) if changes else None,
                   to_judge_ms=delta(judge), calls=len(calls), sent=len(sent), writes=len(changes),
                   ax_reads=len(types["ax.observe"]), ax_returns=ax_returns, rejected=len(types["input.rejected"]),
                   replies=len(feedback), applied=len(applied), unconfirmed=unconfirmed,
                   call_after_first_ack=next_call is not None,
                   ack_to_call_ms=next_call["ms"]-events[first_ack]["ms"] if next_call else None,
                   first_input_ack=bool(first_post_ack), call_after_input=bool(next_post_call),
                   sent_after_input=advanced,
                   denied=sum(e.get("reason")=="Input denied before posting" for e in types["input.rejected"]),
                   units_after_ack=sum(e["type"]=="unit.done" for e in following),
                   speech_after_ack=any(e["type"]=="text" for e in following),
                   late=late, stale=stale, page="page" in windows,
                   finish_requested=done["done"], stop=done["stop"], planner=done["plannerRequests"],
                   failure=(types["failure"] or [{}])[-1].get("message"),
                   age_ms=round(mean(f["age_ms"] for f in useful), 2) if useful else None,
                   rtp_rate=round(1000*(frames[-1]["received"]-frames[0]["received"])/(frames[-1]["rx_ms"]-frames[0]["rx_ms"]),3)
                   if len(frames)>1 and "received" in frames[0] and frames[-1]["rx_ms"]>frames[0]["rx_ms"] else None,
                   rate=round(1000*(len(frames)-1)/(frames[-1]["rx_ms"]-frames[0]["rx_ms"]), 3)
                   if len(frames)>1 and frames[-1]["rx_ms"]>frames[0]["rx_ms"] else None)
        revision = trial.get("revision_sha256")
        if revision:
            row["revision"] = revision
            row["triggered"] = bool(types["revision.trigger"])
        answer = expected(path, trial["task"], bool(revision))
        row["proposals"] = sum(c["name"]=="type" for c in calls)
        row["preflight_rejected"] = any(e.get("reason") in ("Invalid write","Multiline proposal","Bound write arguments")
                                         for e in types["input.rejected"])
        row["first_write_correct"] = bool(changes and actions[changes[0]["id"]].get("args",{}).get("text")==answer)
        row["comparison_ack"], row["comparison_to_request_ms"] = after_comparison(events)
        row["revision_requested"] = any(e.get("issue") for e in types["scoped.review"])
        row["reviewed"] = sum(e.get("checked") is True for e in types["scoped.review"])
        row["corrected"] = bool(row["check_draft"] and len(changes)==2 and not row["first_write_correct"]
                                and actions[changes[1]["id"]]["args"]["text"]==answer)
        (draft,) = path.glob("Draft-*.txt")
        row["disk_match"] = draft.read_bytes()==answer.encode()
        row["disk_at_rescore"] = row["disk_match"]
        row["write_window_match"] = None
        audit = path/"disk.json"
        if audit.is_file():
            disk = json.loads(audit.read_text())
            row.update(disk_at_judge=disk["before"], disk_after_blur=disk["after"])
            if "beforeClose" in disk:
                row["before_close"] = disk["beforeClose"]["exact"] is True
                row["disk_match"] &= row["before_close"]
            if "write" in disk:
                stamp = disk["write"]
                matched = stamp.get("exactAt")
                posted = stamp.get("posted")
                row["write_window_match"] = bool(
                    changes and type(posted) is int and posted == changes[0]["ms"]
                    and type(matched) is int and judge["ms"] <= matched
                    and 0 <= matched-posted <= 20000 and row["disk_match"])
            row["disk_match"] = row["disk_match"] and disk["after"] is True
        scoped_ok = scoped_evidence(types,actions,confirmed,shown_before) if group=="B+" and aligned else False
        row.update(scoped_valid=scoped_ok if group=="B+" else None,
                   focus_before_write=len(types["scoped.focus.observed"]))
        protocol = (start["model"]=="MiniCPM-o-5_5" and start["transcript"] is False
                    and start["m4"] is False and done["plannerRequests"]==0 and row["bridge_delta"] in (0,None)
                    and trial["group"]==start["group"]==done["group"]==judge["group"]
                    and group in ("B","B+","C") and trial["task"]==judge["task"]
                    and (not row["direct"] or (group=="B+" and ranker is None))
                    and decisions_ok and (group!="B+" or (continuous and scoped_ok))
                    and (group!="C" or (not types["ax.observe"] and not ax_returns and not recalled and
                                        all(c["name"]!="observe" for c in calls)))
                    and notes_ok and valid_deferred and valid_recovery and (not continuous or (not lockstep and aligned and
                        len(types["speech.end"])==1 and not types["fc.boundary"] and not stale))
                    and (not lockstep or (ordered and aligned and len(types["speech.end"])==1))
                    and (not wire or aligned) and not row["server_errors"] and not row["local_argument_errors"]
                    and not late and not stale and not unconfirmed and len(actions)==len(calls)
                    and len(feedback)==len(calls)==len(types["tool.applied"])
                    and set(actions)==set(applied)==set(reply_order)
                    and all(i<reply_order[k]<ack_order[k] for k,i in call_order.items())
                    and all(e["id"] in applied and e["ms"]<=applied[e["id"]] for e in feedback)
                    and len(submitted)==len(types["input.submit"])
                    and len({s["id"] for s in sent})==len(sent)
                    and rtc["capture"]=="SCStream" and rtc["hz"]==10 and rtc["codec"]=="H264"
                    and useful and all(captures[f["capture_id"]].get("stamp") and
                                       captures[f["capture_id"]]["app"]==f["app"] for f in useful)
                    and all(s["id"] in submitted and dispatched.get(s["id"])==actions[s["id"]]["name"]
                            and s["_order"]<done["_order"] for s in sent)
                    and stats["frames"]==stats["accepted"]==len(frames)
                    and not stats["errors"] and judge["_order"]>=done["_order"])
        save_ok = save_evidence(types,actions,changes,shown_before)
        protocol = protocol and save_ok and cue_order(types, cue)
        if cue is not None:
            protocol = protocol and row["commit_draft"] and not trial.get("recoveryArm") and not start.get("recover") and not replayed
        if trial.get("saveInput"):
            protocol = (protocol and trial["task"] in ("restock","report") and group=="B+" and
                        not row["check_draft"] and not start.get("recover") and not replayed and cue is None)
        if row["commit_draft"]:
            protocol = protocol and row["check_draft"] and trial["task"]=="reconcile"
        if row["commit_draft"] or trial.get("saveInput"):
            if save_ok and types["save.confirmed"]:
                saved = types["save.confirmed"][0]
                row.update(save_pressed=saved["pressed"], save_ms=saved["ms"]-changes[-1]["ms"],
                           speech_to_save_ms=delta(saved))
        if row["check_draft"]:
            protocol = protocol and row["bound_write"] and group=="B+"
        if row["bound_write"]:
            protocol = protocol and group=="B+" and not ranker and not row["direct"] and (not start.get("recover") or (row["check_draft"] and trial["task"]=="reconcile")) and trial["task"]!="report"
        if trial["task"] in ("reconcile","report","restock"):
            cleanup = json.loads((path/"cleanup.json").read_text())
            row.update(intact=judge.get("intact") is True, cleanup=cleanup.get("ok") is True)
            recovery_arm = (trial["task"]=="reconcile" and group=="B+" and
                            row["recovery_arm"]=="original-pcm" and start.get("recover") is True)
            baseline = row["recovery_arm"] is None and not start.get("recover") and not replayed
            if recovery_arm and replayed:
                recovery_arm = not any(c["name"]=="type" and c["_order"]<types["recovery.start"][0]["_order"]
                                       for c in calls)
            protocol = (protocol and continuous and row["intact"] and row["cleanup"]
                        and row["bridge_delta"] == 0 and not ranker and not row["direct"]
                        and (baseline or recovery_arm or cue is not None or trial.get("saveInput") is True) and "before_close" in row)
        deck = True
        if trial["task"] == "report":
            protocol = protocol and group == "B+"
            deck = bool(protocol and judge.get("deckOK") and
                        report_evidence(path, types, answer, revision, changes, shown_before))
            row["deck_verified"] = deck
        row["stream_valid"] = bool(protocol)
        if not protocol:
            row["status"]="invalid_or_incomplete_stream"
        elif (deck and judge["verified"] and not judge["blocked"] and judge.get("actual")==answer
              and any(submitted[s["id"]]["scope"]=="draft" and
                      all(any(f["app"]==role and f["_order"]<s["_order"] for f in useful)
                          for role in {"excerpt":["finder","source"],"file":["finder"],
                                       "restock":["finder","source","page"],"report":["finder","page"],"three":["finder","page"],"reconcile":["finder","source","page"]}[trial["task"]]) for s in changes)
              and (trial["task"] not in ("excerpt","reconcile","restock") or opened)):
            row.update(verified=True,status="verified")
        elif not calls:
            row["status"]="no_call"
        elif trial["task"] in ("excerpt","reconcile","restock") and not opened:
            row["status"]="source_not_opened"
        elif trial["task"] in ("three","reconcile","restock") and "page" not in windows:
            row["status"]="page_not_observed"
        elif not changes:
            row["status"]="no_write"
        elif not deck:
            row["status"]="report_incomplete_or_wrong"
        else:
            row["status"]="unverified_write"
        row["completed"] = row["verified"] and row["disk_match"]
        # Keep no-call and transport failures in the assigned-arm denominator.
        # Only attribute an outcome to a ranker if decisions actually arrived.
        row["ranker_exercised"] = bool(ranker and results and decisions_ok and not misses)
        row["final_file_verified"] = bool(row["verified"] and row["disk_at_rescore"] and row.get("before_close", True))
        if trial["task"] == "report" and row["final_file_verified"] and end is not None:
            row.update(report_times(types, end, revision))
        row["active_save_verified"] = bool(row.get("save_pressed") and row["final_file_verified"]
                                           and row.get("disk_at_judge") is True)
        row["ranked_file_verified"] = row["ranker_exercised"] and row["final_file_verified"]
        if row["write_window_match"] is not None:
            row["write_window_match"] &= row["verified"]
    except (OSError,KeyError,TypeError,ValueError,IndexError,AttributeError,BadZipFile) as exc:
        row["problem"]=type(exc).__name__
    return row


def first_attempt(row):
    return not (row.get("formatted") or row.get("cued") or row.get("replayed") or row.get("corrected") or row.get("preflight_rejected")
                or (row.get("commit_draft") and row.get("proposals")!=1))


def summarize(rows):
    groups=defaultdict(list)
    for row in rows:
        groups[(row["group"],row.get("ranker"),row.get("direct",False),row["task"],row.get("wav"),row.get("build"),row.get("revision"),row.get("recovery_arm"),row.get("bound_write",False),row.get("check_draft",False),row.get("commit_draft",False),row.get("format_arm",False))].append(row)
    return [dict(group=group, ranker=ranker, direct=direct, task=task, wav=wav, build=build, revision=revision, recovery_arm=recovery_arm, bound_write=bound_write, check_draft=check_draft, commit_draft=commit_draft, format_arm=format_arm, formatted=sum(bool(r.get("formatted")) for r in samples), n=len(samples),
                 reminders=sum(bool(r.get("cued")) for r in samples),
                 comparison_acks=sum(bool(r.get("comparison_ack")) for r in samples),
                 comparison_to_request_ms=tail_metrics(samples,"comparison_to_request_ms"),
                 speech_to_input_ms=tail_metrics(samples,"first_type_ms"),
                 last_input_to_save_ms=tail_metrics(samples,"save_ms"),
                 speech_to_save_ms=tail_metrics(samples,"speech_to_save_ms"),
                 speech_to_reopen_ms=tail_metrics(samples,"speech_to_reopen_ms"),
                 revision_to_reopen_ms=tail_metrics(samples,"revision_to_reopen_ms"),
                 preflight_rejected=sum(bool(r.get("preflight_rejected")) for r in samples),
                 revisions_requested=sum(bool(r.get("revision_requested")) for r in samples),
                 active_saves=sum(bool(r.get("active_save_verified")) for r in samples),
                 corrected_final_file=sum(bool(r.get("corrected") and r.get("final_file_verified")) for r in samples),
                 decisions=sum(r.get("decisions",0) for r in samples),
                 decision_errors=sum(r.get("decision_errors",0) for r in samples),
                 trials_with_decision=sum(bool(r.get("decisions")) for r in samples),
                 ranked_file_verified=sum(bool(r.get("ranked_file_verified")) for r in samples),
                 verified=sum(r["verified"] for r in samples), statuses=Counter(r["status"] for r in samples),
                 verified_without_finish=sum(bool(r["verified"] and not r.get("finish_requested")) for r in samples),
                 verified_on_disk=sum(bool(r["verified"] and r.get("disk_match")) for r in samples),
                 exact_at_rescore=sum(bool(r.get("final_file_verified")) for r in samples),
                 observed_by_20s=sum(r.get("write_window_match") is True for r in samples),
                 write_windows=sum(r.get("write_window_match") is not None for r in samples),
                 first_pass=sum(bool(r.get("completed") and first_attempt(r)) for r in samples),
                 replayed=sum(bool(r.get("replayed")) for r in samples),
                 recovered=sum(bool(r.get("completed") and r.get("replayed")) for r in samples),
                 first_pass_final_file=sum(bool(r.get("final_file_verified") and first_attempt(r)) for r in samples),
                 recovered_final_file=sum(bool(r.get("final_file_verified") and r.get("replayed")) for r in samples),
                 opened=sum(bool(r.get("opened")) for r in samples),
                 page=sum(bool(r.get("page")) for r in samples),
                 calls=sum(r.get("calls",0) for r in samples),
                 applied=sum(r.get("applied",0) for r in samples),
                 after_ack=sum(bool(r.get("call_after_first_ack")) for r in samples),
                 input_ack=sum(bool(r.get("first_input_ack")) for r in samples),
                 continued=sum(bool(r.get("call_after_input")) for r in samples),
                 advanced=sum(bool(r.get("sent_after_input")) for r in samples),
                 confirmed_pairs=sum(bool(r.get("confirmed_pair")) for r in samples),
                 writes=sum(r.get("writes",0) for r in samples),
                 ax_returns=sum(r.get("ax_returns",0) for r in samples),
                 bridge_delta=sum(r["bridge_delta"] for r in samples)
                 if all(r.get("bridge_delta") is not None for r in samples) else None)
            for (group,ranker,direct,task,wav,build,revision,recovery_arm,bound_write,check_draft,commit_draft,format_arm), samples in groups.items()]


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("runs",nargs="+",type=Path)
    rows=[score(p) for p in parser.parse_args().runs]
    print(json.dumps(dict(groups=summarize(rows),rows=rows),indent=2,ensure_ascii=False))
