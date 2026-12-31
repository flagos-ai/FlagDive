"""The post-session judge and media trace must agree. No model required."""
import hashlib
import json
from pathlib import Path
import runpy
import tempfile
import unittest

module = runpy.run_path(str(Path(__file__).parents[1]/"scripts/score-pixels.py"))


class PixelScoreTests(unittest.TestCase):
    def test_verified_report_times_end_at_reopen_with_separate_revision_clock(self):
        events = {"report.reopen": [{"ms": 10000}]}
        times = module["report_times"]
        self.assertEqual(times(events, 1500.25, False), {"speech_to_reopen_ms": 8499.75})
        for samples, expected in [(320, 980), (321, 999.94), (88372, 996.75)]:
            events["revision.end"] = [{"ms": 9000, "samples": samples}]
            self.assertEqual(times(events, 1500.25, True),
                             dict(speech_to_reopen_ms=8499.75, revision_to_reopen_ms=expected))

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)/"C1"
        source = self.root/"Inputs-new"
        source.mkdir(parents=True)
        (source/"Sample-1947.txt").write_text("领取码：472031")
        (self.root/"Draft-new.txt").write_text("")
        self.events = []

        def add(kind, **data):
            self.events.append(dict(type=kind, ms=len(self.events)*100, **data))

        add("trial", group="C", task="excerpt", wav_sha256="same")
        add("rtc.negotiated", capture="SCStream", hz=10, codec="H264")
        add("input", group="C", duration_ms=1, transcript=False, m4=False, model="MiniCPM-o-5_5")
        for i, (kind, action) in enumerate([("finder", "double_click"), ("source", "key"), ("draft", "type")]):
            add("capture", id=i, app=kind, stamp=str(i))
            add("frame", capture_id=i, app=kind, held=False, rx_ms=100*i, age_ms=80)
            add("tool_call", name=action, id=str(i))
            add("pi.dispatch", id=str(i), name=action, plugin="computer")
            add("input.submit", id=str(i), scope=kind, frame_id=i)
            add("input.sent", id=str(i))
            add("tool_result", id=str(i), result=dict(ok=True))
            add("tool.applied", id=str(i))
        add("computer.done", group="C", stats=dict(frames=3, accepted=3, errors=0),
            done=True, stop="finished", plannerRequests=0)
        add("judge", group="C", verified=True, blocked=False, actual="472031", task="excerpt")

    def score(self):
        (self.root/"events.jsonl").write_text("\n".join(map(json.dumps,self.events)))
        return module["score"](self.root)

    def test_separate_assigned_recovery_arm_even_without_actual_replay(self):
        normal = dict(group="B+", task="reconcile", verified=False, status="no_call")
        arms = module["summarize"]([normal, dict(normal, recovery_arm="original-pcm")])
        self.assertEqual({a["recovery_arm"] for a in arms}, {None, "original-pcm"})
        self.assertTrue(all(a["n"] == 1 and not a["replayed"] for a in arms))

    def test_reconcile_rebuilds_answer_from_both_files(self):
        source = self.root/"Inputs-new/Sample-1947.txt"
        source.write_text("单号,订单金额\n340,91\n581,88\n309,67\n773,49\n110,35")
        page = self.root/"Web-new.html"
        base = "<pre>单号,实收金额\n110,35\n773,87\n581,88\n340,40\n309,67\n更正："
        page.write_text(base+"340,91</pre>")
        self.assertEqual(module["expected"](self.root, "reconcile"), "773,87")
        page.write_text(base+"110,19</pre>")
        self.assertEqual(module["expected"](self.root, "reconcile"), "110,19,340,40,773,87")
        page.write_text(base+"911,93</pre>")
        with self.assertRaises(ValueError):
            module["expected"](self.root, "reconcile")

    def test_bad_decision_time_cannot_receive_ranker_credit(self):
        for e in self.events:
            if "group" in e:
                e["group"]="B+"
        self.events[0]["ranker"]="glide"
        reply=dict(type="decision.result", id="test", model="glide", choice="review", ms=201)
        self.events[2:2]=[dict(type="decision.start", id="test", model="glide",
                               options=["review"], ms=200),reply]
        for key in ("inference_ms","elapsed_ms"):
            for bad in (-1, False, "5", None, float("inf"), float("nan")):
                reply.update(inference_ms=2, elapsed_ms=10)
                if bad is None:
                    del reply[key]
                else:
                    reply[key]=bad
                row=self.score()
                self.assertNotIn("problem",row)
                self.assertFalse(row["ranker_exercised"])
                self.assertEqual(row["inference_ms" if key=="inference_ms" else "decision_ms"],[])

    def test_correct_window_and_judge_do_not_prove_disk_persistence(self):
        result = self.score()
        self.assertTrue(result["verified"])
        self.assertTrue(result["opened"])
        self.assertFalse(result["disk_match"])
        self.assertIsNone(result["bridge_delta"])
        self.events[-1]["actual"]="000000"
        self.assertFalse(self.score()["verified"])

    def test_close_cannot_upgrade_a_missing_preclose_file(self):
        (self.root/"Draft-new.txt").write_text("472031")
        audit = self.root/"disk.json"
        for exact in (False, True):
            audit.write_text(json.dumps(dict(before=False,after=False,beforeClose=dict(exact=exact))))
            result = self.score()
            self.assertTrue(result["disk_at_rescore"])
            self.assertFalse(result["completed"])
            self.assertEqual(result["final_file_verified"],exact)

    def test_neutral_video_wrong_group_and_hidden_assistance_are_ineligible(self):
        for index, key, value in [(1,"capture","test"), (2,"transcript",True), (-1,"group","B"),
                                  (-2,"plannerRequests",1), (3,"stamp",None)]:
            old = self.events[index][key]
            self.events[index][key] = value
            self.assertFalse(self.score()["verified"])
            self.events[index][key] = old
        self.events.append(dict(type="ax.observe"))
        self.assertFalse(self.score()["verified"])

    def test_incomplete_trials_remain_in_denominator(self):
        a = self.score()
        self.events.pop()
        b = self.score()
        self.assertFalse(b["verified"])
        (summary,) = module["summarize"]([a,b])
        self.assertEqual((summary["verified"],summary["n"]), (1,2))

    def test_stale_action_and_contaminated_reply_cannot_pass(self):
        event = next(e for e in self.events if e["type"]=="input.submit")
        event["ms"] += 501
        self.assertEqual(self.score()["stale"], 1)
        self.assertFalse(self.score()["verified"])
        event["ms"] -= 501
        next(e for e in self.events if e["type"]=="tool_result")["result"]["elements"] = []
        self.assertFalse(self.score()["verified"])

    def test_one_missing_ack_and_different_build_are_reported(self):
        a = self.score()
        self.assertTrue(a["call_after_first_ack"])
        self.events.remove(next(e for e in self.events if e["type"]=="tool.applied"))
        (self.root.parent/"C1.source").write_text("abc  helper\n")
        b = self.score()
        self.assertEqual(b["unconfirmed"], 1)
        self.assertFalse(b["verified"])
        self.assertEqual(len(module["summarize"]([a,b])), 2)

    def test_order_breaks_same_millisecond_ties(self):
        for e in self.events:
            e["ms"] = 25
        result = self.score()
        self.assertTrue(result["call_after_first_ack"])
        self.assertEqual(result["ack_to_call_ms"], 0)
        self.assertTrue(result["verified"])
        i = next(i for i,e in enumerate(self.events) if e["type"]=="tool.applied")
        self.events[i-1], self.events[i] = self.events[i], self.events[i-1]
        self.assertFalse(self.score()["verified"])
        self.events.insert(i+1, self.events[i].copy())
        self.assertFalse(self.score()["verified"])

    def test_refused_followup_does_not_count_as_another_post(self):
        self.assertTrue(self.score()["sent_after_input"])
        self.events[:] = [e for e in self.events if e["type"]!="input.sent" or e.get("id")=="0"]
        after = self.score()
        self.assertTrue(after["call_after_input"])
        self.assertFalse(after["sent_after_input"])
        self.events[:] = [e for e in self.events if e["type"]!="input.sent"]
        none = self.score()
        self.assertTrue(none["call_after_first_ack"])
        self.assertFalse(none["first_input_ack"])
        self.assertFalse(none["call_after_input"])

    def test_fc_boundary_requires_all_slots_and_a_sent_reply_but_not_consumption(self):
        order = module["fc_order"]
        unit = [dict(type="frame", index=i) for i in range(10)]
        unit.extend([dict(type="tool_call", id="a"), dict(type="unit.done", index=0),
                     dict(type="tool_result", id="a"), dict(type="fc.boundary", unit=0, accepted=10)])
        self.assertTrue(order(unit))
        self.assertFalse(order(unit[1:]))
        self.assertFalse(order(unit[:-2]+unit[-1:]))
        self.assertFalse(order(unit[:-2]+unit[-2:][::-1]))
        self.assertFalse(order(unit[:-1]+[dict(type="frame", index=10), unit[-1]]))
        self.assertFalse(order(unit+[dict(type="tool_call", id="late")]))

    def test_posted_pair_requires_new_frame_and_receipt_to_count_as_confirmed(self):
        for key, app in (("0","source"),("1","draft")):
            i = next(i for i,e in enumerate(self.events) if e["type"]=="tool_result" and e["id"]==key)
            frame = 10 + int(key)
            self.events[i:i] = [
                dict(type="capture",id=frame,stamp=app,app=app,ms=self.events[i]["ms"]),
                dict(type="input.observed",frame_id=frame,scope=app,id=key,ms=self.events[i]["ms"]),
                dict(type="frame",capture_id=frame,app=app,held=False,rx_ms=frame*10,age_ms=80,ms=self.events[i]["ms"])]
        self.assertTrue(self.score()["confirmed_pair"])
        self.events[:] = [e for e in self.events if e.get("capture_id")!=11]
        row = self.score()
        self.assertTrue(row["sent_after_input"])
        self.assertFalse(row["confirmed_pair"])

    def test_paced_input_accounts_for_pauses_and_requires_both_frame_sources(self):
        self.events[2].update(lockstep=True,duration_ms=455)
        for i, frame in enumerate(e for e in self.events if e["type"]=="frame"):
            frame["index"] = i
        for event in self.events[3:]:
            event["ms"] += 1800
        self.events.insert(3,dict(type="speech.end",ms=1800))
        row = self.score()
        self.assertEqual(row["speech_pause_ms"],160)
        self.assertEqual(row["first_send_ms"],2600-1815)
        self.assertEqual(row["stale"],3)
        self.assertFalse(row["fc_ordered"])
        self.assertFalse(row["verified"])

    def test_correct_write_without_finish_is_separate_from_session_and_disk(self):
        done=self.events[-2]
        done.update(done=False,stop="stalled")
        a=self.score()
        self.assertTrue(a["verified"])
        self.assertLess(a["first_type_ms"],a["to_judge_ms"])
        (self.root/"Draft-new.txt").write_text("472031")
        b=self.score()
        done.update(done=True,stop="finished")
        c=self.score()
        result,=module["summarize"]([a,b,c])
        self.assertEqual(result["verified_without_finish"],2)
        self.assertEqual(result["verified_on_disk"],2)

    def test_fixed_write_deadline_does_not_change_legacy_result(self):
        draft = self.root/"Draft-new.txt"
        draft.write_text("472031")
        posted = [e["ms"] for e in self.events if e["type"]=="input.sent"][-1]
        self.assertIsNone(self.score()["write_window_match"])
        def audit(start, end):
            data = dict(before=False, after=False, write=dict(posted=start, exactAt=end))
            (self.root/"disk.json").write_text(json.dumps(data))
            return self.score()
        row = audit(posted, posted+20000)
        self.assertTrue(row["write_window_match"])
        self.assertTrue(row["disk_at_rescore"])
        self.assertFalse(row["completed"])
        self.assertFalse(audit(posted, posted+20001)["write_window_match"])
        self.assertFalse(audit(posted+50, posted+6000)["write_window_match"])
        self.assertFalse(audit(posted, None)["write_window_match"])
        draft.write_text("changed")
        self.assertFalse(audit(posted, posted+6000)["write_window_match"])

    def test_spoken_markup_and_formal_calls_use_distinct_response_ids(self):
        audit = module["speech_audit"]
        events = [dict(type="text", response_id="one", text="hello"),
                  dict(type="transcript.markup", response_id="two"),
                  dict(type="wire", kind="response.done", response_id="two",
                       status="completed", output_types=["message"])]
        self.assertTrue(audit(events)["no_call_message"])
        events.append(dict(type="wire", kind="response.function_call_arguments.done", response_id="one"))
        self.assertEqual(audit(events)["markup_message_only"], 1)
        self.assertEqual(audit(events)["mixed_responses"], 1)
        self.assertFalse(audit(events)["no_call_message"])
        old = audit([dict(type="text", text='<function name="x">')])
        self.assertTrue(old["transcript_markup"])
        self.assertIsNone(old["markup_message_only"])

    def test_stall_needs_a_new_completed_message_after_the_read_and_no_later_call(self):
        audit = module["speech_audit"]
        events = [dict(type="wire", kind="response.created", response_id="old"),
                  dict(type="scoped.receipt", id="a", status="observed"),
                  dict(type="tool.applied", id="a", ms=318),
                  dict(type="wire",kind="response.done", response_id="old",
                       status="completed", output_types=["message"])]
        self.assertFalse(audit(events)["post_ack_message_stall"])
        self.assertTrue(audit(events)["post_ack_no_new_response"])
        events.extend([dict(type="wire",kind="response.created",response_id="new"),
                       dict(events[-1],response_id="new")])
        self.assertTrue(audit(events)["post_ack_message_stall"])
        self.assertFalse(audit(events)["post_ack_no_new_response"])
        events.append(dict(type="wire",kind="response.function_call_arguments.done",response_id="next"))
        self.assertFalse(audit(events)["post_ack_message_stall"])

    def test_wire_ids_are_checked_but_not_exported(self):
        def wire(kind, **fields):
            return dict(type="wire",kind=kind,ms=1,session_id="private-id",**fields)
        trace=[wire("session.created")]
        for e in self.events:
            if e["type"]=="tool_call":
                trace.append(wire("response.function_call_arguments.done",call_id=e["id"]))
            if e["type"]=="tool.applied":
                trace.append(wire("conversation.item.done",call_id=e["id"]))
            trace.append(e)
        trace.insert(-2,wire("session.closed"))
        self.events=trace
        row=self.score()
        self.assertTrue(row["verified"] and row["wire_aligned"])
        self.assertNotIn("private-id",json.dumps(row))
        trace[-3]["session_id"]="another"
        self.assertFalse(self.score()["verified"])
        trace[-3]["session_id"]="private-id"
        trace.insert(-3,wire("response.function_call_arguments.done",call_id="missing"))
        self.assertFalse(self.score()["verified"])
        trace[-4]=wire("error",error_code="invalid_function_call")
        self.assertEqual(self.score()["server_errors"],["invalid_function_call"])
        self.assertFalse(self.score()["verified"])

    def test_new_replay_cannot_convert_a_completed_draft_to_a_first_pass(self):
        (self.root/"Draft-new.txt").write_text("472031")
        self.events[2].update(recover=True)
        self.events[3:3] = [
            dict(type="speech.end", ms=300),
            dict(type="recovery.start", ms=301, idle=13),
            dict(type="recovery.end", ms=302, samples=16)]
        r = self.score()
        self.assertTrue(r["completed"] and r["replayed"])
        g, = module["summarize"]([r])
        self.assertEqual((g["first_pass"],g["replayed"],g["recovered"]), (0,1,1))
        self.events[5]["samples"] = 8
        self.assertFalse(self.score()["completed"])
        self.events[5]["samples"] = 16
        self.events.insert(4,dict(type="memory.update",ms=300,edited=True))
        self.assertFalse(self.score()["completed"])

    def test_recovery_requires_an_idle_session_with_no_unsent_or_unapplied_calls(self):
        self.events[2].update(recover=True)
        self.events.insert(3,dict(type="speech.end",ms=300))
        ack=next(i for i,e in enumerate(self.events) if e["type"]=="tool.applied")
        self.events[ack:ack]=[dict(type="recovery.start", ms=1100, idle=13),
                              dict(type="recovery.end", ms=1101, samples=16)]
        self.assertFalse(self.score()["recovery_ordered"])
        self.events[ack:ack+3]=[self.events[ack+2],*self.events[ack:ack+2]]
        self.assertTrue(self.score()["recovery_ordered"])
        self.events[ack+1]["idle"]=12
        self.assertFalse(self.score()["recovery_ordered"])

    def test_cannot_carry_an_ax_read_across_windows_in_pixels_only(self):
        r = next(e for e in self.events if e["type"]=="tool_result")
        r["result"]["memory"]={"recent":["click"], "prior_visible_data":["unauthorized"]}
        self.assertFalse(self.score()["verified"])

    def test_scoped_write_needs_the_selected_target_and_matching_acknowledgment(self):
        from collections import defaultdict
        events = defaultdict(list, {
            "scoped.receipt":[dict(id="t", version=1, target="editor", status="verified", _order=4)],
            "tool_result":[dict(id="t", result=dict(target="editor", version=1, status="verified",
                         elements=[dict(editable=True,text="chosen")]), _order=5)],
            "scoped.ack":[dict(id="t", version=1, _order=6)],
            "tool.applied":[dict(id="t", _order=7)],
            "input.sent":[dict(id="t", _order=3)]
        })
        calls = {"t":dict(name="type",args=dict(target="editor",text="chosen"))}
        def valid():
            return module["scoped_evidence"](events,calls,lambda e: True,lambda e: True)
        self.assertTrue(valid())
        calls["t"]["args"]["text"]="different"
        self.assertFalse(valid())
        calls["t"]["args"]["text"]="chosen"
        events["scoped.ack"][0]["version"]=2
        self.assertFalse(valid())

    def test_single_target_write_needs_prior_binding_original_argument_and_destination(self):
        from collections import defaultdict
        events = defaultdict(list,{
            "trial":[dict(boundWrite=True,_order=0)],
            "scoped.binding":[dict(target="textedit",scope="draft",_order=1)],
            "input":[dict(_order=2)],
            "input.submit":[dict(id="t",scope="draft",_order=3)],
            "input.sent":[dict(id="t",_order=4)],
            "tool_result":[dict(id="t",result=dict(target="textedit",status="verified",
                elements=[dict(editable=True,text="from call")]),_order=5)]
        })
        call={"t":dict(name="type",args={"text":"from call"})}
        def valid():
            return module["scoped_evidence"](events,call,lambda e: True,lambda e: True)
        self.assertTrue(valid())
        events["input.submit"][0]["scope"]="page"
        self.assertFalse(valid())
        events["input.submit"][0]["scope"]="draft"
        events["scoped.binding"][0]["_order"]=3
        self.assertFalse(valid())
        events["scoped.binding"][0]["_order"]=1
        call["t"]["args"]["text"]="modified"
        self.assertFalse(valid())
        call["t"]["args"]={"text":"from call","target":"textedit"}
        self.assertFalse(valid())
        events["scoped.binding"].clear()
        self.assertFalse(valid())

    def test_early_replay_needs_the_consumed_comparison_in_the_review_arm(self):
        from collections import defaultdict
        events = defaultdict(list, {
            "trial":[dict(checkDraft=True)], "speech.end":[dict(_order=1)],
            "tool_result":[dict(id="r",_order=3,result=dict(pending="write",comparison="columns"))],
            "tool_call":[dict(id="r",_order=2)], "tool.applied":[dict(id="r",_order=4)],
            "recovery.start":[dict(receipt="r",_order=5,idle=6)],
            "recovery.end":[dict(_order=6,samples=16000)]})
        def valid():
            return module["recovery_order"](events,dict(recover=True,duration_ms=1000))
        self.assertTrue(valid())
        events["recovery.start"][0]["idle"]=5
        self.assertFalse(valid())
        events["recovery.start"][0]["idle"]=6
        events["trial"][0]["checkDraft"]=False
        self.assertFalse(valid())
        events["trial"][0]["checkDraft"]=True
        events["tool.applied"][0]["id"]="other"
        self.assertFalse(valid())

    def test_revision_requires_failed_review_and_new_call_after_ack(self):
        from collections import defaultdict
        events = defaultdict(list, {
            "trial":[dict(boundWrite=True,checkDraft=True,_order=0)],
            "scoped.binding":[dict(target="textedit",scope="draft",_order=1)],
            "input":[dict(_order=2)]})
        calls={}
        for i, (key,text,state) in enumerate([("a","1","needs_revision"),("b","1,2","verified")]):
            n=10*i
            calls[key]=dict(name="type",args=dict(text=text),_order=n+3)
            events["input.submit"].append(dict(id=key,scope="draft",_order=n+4))
            events["input.sent"].append(dict(id=key,_order=n+5))
            events["scoped.review"].append(dict(id=key,checked=True,issue=None if i else "count",
                                                prior="a" if i else None,_order=n+6))
            data=dict(id=key,target="textedit",version=i+1,status=state)
            events["scoped.receipt"].append(dict(**data,_order=n+7))
            events["tool_result"].append(dict(id=key,_order=n+8,result=dict(
                **data,pending="revise" if not i else None,elements=[dict(text=text,editable=True)])))
            events["scoped.ack"].append(dict(id=key,_order=n+9,version=i+1))
            events["tool.applied"].append(dict(id=key,_order=n+10))
        def valid():
            return module["scoped_evidence"](events,calls,lambda _:True,lambda _:True)
        self.assertTrue(valid())
        calls["b"]["_order"]=9
        self.assertFalse(valid())
        calls["b"]["_order"]=13
        events["scoped.review"][1]["prior"]="other"
        self.assertFalse(valid())
        events["scoped.review"][1]["prior"]="a"
        events["scoped.review"][0]["issue"]=None
        self.assertFalse(valid())

    def test_repaired_files_do_not_count_as_first_pass(self):
        base=dict(group="B+",task="reconcile",verified=True,completed=True,status="verified",
                  final_file_verified=True,bound_write=True)
        arms=module["summarize"]([base,dict(base,check_draft=True,corrected=True)])
        self.assertEqual({a["check_draft"]:a["first_pass_final_file"] for a in arms},{False:1,True:0})

    def test_save_needs_checked_text_and_pre_receipt_disk_proof(self):
        events={"trial":[dict(commitDraft=True)],
                "scoped.review":[dict(id="t",checked=True,_order=2)],
                "save.submit":[dict(id="t",scope="draft",_order=3,ms=2)],
                "save.confirmed":[dict(id="t",pressed=True,_order=4,ms=3,sha256=hashlib.sha256(b"value").hexdigest())],
                "scoped.receipt":[dict(id="t",status="verified",_order=5)]}
        edits=[dict(id="t",_order=1,ms=1)]
        actions={"t":dict(args={"text":"value"})}
        def valid(shown=True):
            return module["save_evidence"](events,actions,edits,lambda _:shown)
        self.assertTrue(valid())
        self.assertFalse(valid(False))
        for key,prop,value in [("trial","commitDraft",False),("scoped.review","checked",False),
                               ("save.submit","scope","page"),("save.confirmed","sha256","invalid"),
                               ("save.confirmed","id","a"),("save.confirmed","_order",6)]:
            with self.subTest(key=key,prop=prop):
                old=events[key][0][prop]
                events[key][0][prop]=value
                self.assertFalse(valid())
                events[key][0][prop]=old
        events["save.confirmed"].clear()
        self.assertFalse(valid())

    def test_comparison_gap_keeps_replay_and_excludes_unreached_actions(self):
        events=[dict(type="scoped.comparison",id="one"),
                dict(type="tool.applied",id="other",ms=5)]
        measure=module["after_comparison"]
        self.assertEqual(measure(events),(False,None))
        events.extend([dict(type="tool.applied",id="one",ms=10),
                       dict(type="recovery.start",ms=100),dict(type="recovery.end",ms=500)])
        self.assertEqual(measure(events),(True,None))
        events.extend([dict(type="tool_call",name="type",ms=510),dict(type="tool_call",name="type",ms=600)])
        self.assertEqual(measure(events),(True,500))
        rows=[{"delay":i} for i in range(20)]+[{},{"delay":None}]
        self.assertEqual(module["tail_metrics"](rows,"delay"),dict(n=20,median=9.5,p95=18,maximum=19))

    def test_only_one_unmodified_proposal_can_count_for_first_attempt(self):
        valid=dict(commit_draft=True,proposals=1,corrected=False,replayed=False)
        self.assertTrue(module["first_attempt"](valid))
        for field,value in [("cued",True),("proposals",2),("preflight_rejected",True),("corrected",True),("replayed",True)]:
            self.assertFalse(module["first_attempt"]({**valid,field:value}))
        self.events.append(dict(type="negative.control",ms=9999))
        score=self.score()
        self.assertEqual(score["status"],"excluded_negative_control")
        self.assertFalse(score["verified"] or score["final_file_verified"])

    def test_cue_requires_the_last_consumed_receipt_and_an_observed_defect(self):
        from collections import defaultdict
        log = defaultdict(list)
        for i, kind in enumerate(("tool_call","scoped.review","tool_result","tool.applied","cue.start","cue.end")):
            log[kind].append(dict(id="one", _order=i))
        log["scoped.review"][0].update(checked=True, issue="keys")
        log["tool_result"][0]["result"] = {"pending":"revise"}
        log["cue.start"][0].update(receipt="one", revision=True, idle=3)
        log["cue.end"][0].update(samples=8000)
        check = module["cue_order"]
        self.assertFalse(check(log,None))
        self.assertTrue(check(log,"a"*64))
        log["scoped.review"][0]["checked"] = False
        self.assertFalse(check(log,"a"*64))
        log["scoped.review"][0]["checked"] = True
        log["tool_call"].append(dict(id="two",_order=3))
        self.assertFalse(check(log,"a"*64))

    def test_lossless_formatting_preserves_all_cells_and_is_never_first_pass(self):
        marks = {"scoped.format":[dict(id="b")]}
        for sep in (" ", "\n", "\\n", "\r\n"):
            action = {"b":dict(args={"text":"31,20"+sep+"72,15"})}
            self.assertEqual(module["posted_text"](marks,action,"b"),"31,20,72,15")
        for text in ("31,20,72", "31,20;72,15", "31,20 72,15 extra"):
            with self.assertRaises(ValueError):
                module["posted_text"](marks,{"b":dict(args={"text":text})},"b")
        self.assertFalse(module["first_attempt"]({"formatted": True}))

    def test_commit_is_a_separate_arm(self):
        base=dict(group="B+",task="reconcile",verified=False,status="no_write",check_draft=True)
        arms=module["summarize"]([base,dict(base,commit_draft=True)])
        self.assertEqual({row["commit_draft"] for row in arms},{True,False})

    def test_binding_is_a_separate_comparison_arm(self):
        base=dict(group="B+",task="reconcile",verified=False,status="no_write")
        arms=module["summarize"]([base,dict(base,bound_write=True)])
        self.assertEqual({row["bound_write"] for row in arms},{True,False})

    def test_notes_must_come_from_a_model_switch_and_a_real_transition(self):
        events = [
            dict(type="input.sent", id="a"),
            dict(type="input.observed", id="a", frame_id=2, window_changed=True),
            dict(type="tool_result", result={"memory":{"notes":["from model"]}}),
        ]
        captures = {1:{"stamp":"first"}, 2:{"stamp":"second"}}
        args = (events, captures, {"a":{"frame_id":1}},
                {"a":{"name":"switch_app", "args":{"note":"from model"}}})
        self.assertEqual(module["audit_notes"](*args), (True, 1, 1))
        captures[2]["stamp"]="first"
        self.assertFalse(module["audit_notes"](*args)[0])
        captures[2]["stamp"]="second"
        events[-1]["result"]["memory"]["notes"]=["host supplied"]
        self.assertFalse(module["audit_notes"](*args)[0])
        r = next(e for e in self.events if e["type"]=="tool_result")
        r["result"]["memory"]={"notes":["host supplied"]}
        self.assertFalse(self.score()["verified"])


class DecisionGroups(unittest.TestCase):
    def test_rankers_never_pool_or_claim_unexercised_trials(self):
        base = dict(group="B+", task="three", verified=False, status="no_call")
        rows = [base, dict(base, ranker="glide", decision_errors=1),
                dict(base, ranker="bison", decisions=1, ranked_file_verified=True, verified=True)]
        by_arm = {r["ranker"]: r for r in module["summarize"](rows)}
        self.assertEqual(set(by_arm), {None, "glide", "bison"})
        self.assertEqual(by_arm["glide"]["trials_with_decision"], 0)
        self.assertEqual(by_arm["glide"]["decision_errors"], 1)
        self.assertEqual(by_arm["glide"]["ranked_file_verified"], 0)
        self.assertEqual(by_arm["bison"]["ranked_file_verified"], 1)
