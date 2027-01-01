import unittest
from benchmarks.slot_audit import audit, index


def record(unit, **changes):
    facts = dict(session="6b" * 8, unit=unit, applied=0, no_action=0, starts=0,
                 ends=0, aborts=0, budget=0, parsed=0, pending=False)
    return dict(facts, **changes)


def client(i, wire=0, **changes):
    return dict(dict(session="6b" * 8, unit=i, applied=int(i > 0), wire=wire, proposals=0), **changes)


class SlotTests(unittest.TestCase):
    def test_units_join_across_boundary_without_double_counting_replicas(self):
        server = [record(0, starts=1, budget=1, pending=True),
                  record(1, ends=1, applied=1, parsed=1),
                  record(2, applied=1, no_action=1)]
        rows = [client(0), client(1, 1, challenged=True), client(2, reserved=True)]
        stats = audit(rows, index(server * 2))
        self.assertEqual(stats["continued_before_ack"], 1)
        self.assertEqual(stats["reserve_no_action"], 1)
        self.assertEqual(stats["wire"], 1)
        self.assertEqual(stats["units"], 3)
        self.assertEqual(stats["wire_mismatch"] + stats["ack_mismatch"], 0)
        rows[1]["challenged"] = False
        self.assertEqual(audit(rows, index(server))["reserve_unconfirmed"], 1)

    def test_ambiguous_evidence_fails_closed(self):
        for pair in ([record(0), record(0, parsed=1)], [record(0, text="private")],
                     [record(0, applied=True)], [record(0, pending=1)]):
            with self.assertRaises(ValueError):
                index(pair)
        for rows in ([], [client(1)], [client(0), client(0)], [client(0), client(1)]):
            with self.assertRaises(ValueError):
                audit(rows, index([record(0)]))

    def test_delivery_and_abstention_are_distinct(self):
        for label, changes, wire in [
            ("wire_gap", dict(parsed=1), 0),
            ("not_dispatched", dict(parsed=1), 1),
            ("closed_unparsed", dict(ends=1), 0),
            ("unfinished", dict(pending=True), 0),
            ("unfinished", dict(budget=1), 0),
            ("aborted", dict(aborts=1), 0),
            ("unconfirmed", dict(applied=0, no_action=1), 0),
            ("other", dict(), 0),
        ]:
            stats = audit([client(0, challenged=True), client(1, wire, reserved=True)],
                          index([record(0), record(1, **dict(dict(applied=1), **changes))]))
            self.assertEqual(stats["reserve_" + label], 1)
            self.assertEqual(stats["reserve_no_action"], 0)
