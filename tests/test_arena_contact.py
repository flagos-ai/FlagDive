import hashlib
from unittest import TestCase
from unittest.mock import Mock

from benchmarks.arena_contact import first_click, hit_test


class Contact(TestCase):
    def setUp(self):
        self.log = [
            dict(type='capture', id=0, epoch=0, serial=3, stamp='still'),
            dict(type='frame', capture_id=0, index=0, app='Chromium'),
            dict(type='image.accepted', index=0),
            dict(type='tool_call', id='a', name='click', args=dict(point='[500, 500]')),
            dict(type='capture', id=1, epoch=0, serial=4, stamp='still'),
            dict(type='input.request', id='a', action='click', seq=1, frame=1, at=[640,400],
                 observed=4, decision=dict(unit=0, slot=0, serial=3)),
            dict(type='input.posted', id='a', seq=1, through=4),
            dict(type='result')]

    def test_only_the_original_decision_can_bind(self):
        self.assertEqual(first_click(self.log), dict(at=[640,400],digest='still',through=4))
        with self.assertRaises(ValueError):
            first_click(self.log[:-1])
        for i,kwargs in [(1,dict(retired=True)),(1,dict(app='Mask')),(3,dict(args=dict(point='200,300'))),
                         (4,dict(stamp='different')),(4,dict(epoch=2)),(5,dict(observed=5)),
                         (5,dict(decision=dict(unit=1,slot=0,serial=3))),(6,dict(seq=2))]:
            events = list(self.log)
            events[i] = dict(events[i],**kwargs)
            self.assertIsNone(first_click(events))
        late = list(self.log)
        late[2],late[3] = late[3],late[2]
        self.assertIsNone(first_click(late))
        self.assertIsNone(first_click(self.log[:4]+[dict(type='rtc.gap')]+self.log[4:]))

    def test_locator_is_a_distinct_source_and_must_precede_dispatch(self):
        target = dict(self.log[3], args=dict(target='blue circle'))
        found = dict(type='locator.result', id='a', size='4b', point=[500,500])
        log = self.log[:3]+[target, self.log[4], found]+self.log[5:]
        self.assertEqual(first_click(log, 'owl4b'), first_click(self.log))
        self.assertIsNone(first_click(log, 'solo'))
        self.assertIsNone(first_click(self.log, 'owl4b'))
        with self.assertRaises(ValueError):
            first_click(log, 'other')
        for changes in (dict(id='other'), dict(size='2b'), dict(point=None), dict(point=[800, 700]),
                        dict(point=[True,500]), dict(point=[-1,1]), dict(point=[1,1001])):
            self.assertIsNone(first_click(log[:5]+[dict(found,**changes)]+log[6:], 'owl4b'))
        for replacement in ([], [found,found], [dict(found,point=None),found]):
            self.assertIsNone(first_click(log[:5]+replacement+log[6:], 'owl4b'))
        for index in (3,4,6):
            swapped = list(log)
            swapped[index], swapped[5] = swapped[5], swapped[index]
            self.assertIsNone(first_click(swapped, 'owl4b'))

    def test_matching_endpoints_do_not_establish_admission(self):
        later = dict(self.log[4], id=2, serial=5)
        for middle in ([], [dict(self.log[4], stamp='changed')], [dict(self.log[4], epoch=2)]):
            log = self.log[:4]+middle+[later, dict(self.log[5],frame=2),
                                      dict(self.log[6],through=5), self.log[7]]
            self.assertIsNone(first_click(log))

    def test_pre_and_post_pixels_must_match(self):
        record = dict(at=[640,400],digest=hashlib.sha256(b'A').hexdigest())
        for pair,expected in [(b'BA','unmatched'),(b'AB','unstable'),(b'AA','control')]:
            page,view = Mock(),Mock()
            view.capture.side_effect = [(bytes([x]),0) for x in pair]
            page.evaluate.return_value='control'
            self.assertEqual(hit_test(page,view,record),expected)
            self.assertEqual(page.evaluate.call_count,int(expected!='unmatched'))
            page.click.assert_not_called()

    def test_frozen_display_cohort_keeps_missing_reports_unscored(self):
        import csv
        from pathlib import Path
        from benchmarks.arena import TASKS
        base = Path(__file__).resolve().parents[1] / 'benchmarks'
        with (base / 'arena-uniform-06.csv').open() as f:
            rows = list(csv.DictReader(f))
        self.assertEqual([r['task'] for r in rows], list(TASKS))
        for r in rows:
            self.assertEqual((r['track'], r['revision'], r['service']), ('solo', '960b080', 'patched'))
            self.assertEqual((r['score'], r['export_sha256'], r['export_status']), ('', '', 'missing'))
            self.assertEqual((r['validated_run'], r['media_drained']), ('0', '1'))
            self.assertEqual(int(r['units']) * 10, int(r['accepted']))
            self.assertEqual(r['frames'], r['accepted'])
            self.assertEqual(r['calls'], r['applied'])
            self.assertEqual(int(r['posted']), sum(int(r[k]) for k in
                             ('screen_changed', 'screen_unchanged', 'effect_unknown')))
            self.assertLessEqual(int(r['no_effect_refusals']) + int(r['stale_dependent']), int(r['refused']))
            if r['contact_bound'] == '1':
                self.assertLessEqual(int(r['later_different']), int(r['later_captures']))
                if r['source_images'] == '1':
                    self.assertEqual(r['later_different'], '0')
            else:
                self.assertEqual((r['surface'], r['later_captures'], r['later_different']), ('unresolved', '', ''))

    def test_startup_probe_is_separate_from_the_scored_cohort(self):
        import csv
        from pathlib import Path
        file = Path(__file__).resolve().parents[1] / 'benchmarks' / 'arena-startup-diagnostic.csv'
        with file.open() as f:
            probes = list(csv.DictReader(f))
        self.assertEqual([p['track'] for p in probes], ['solo', 'owl4b'])
        for p in probes:
            self.assertEqual(p['exported'], '0')
            self.assertEqual(p['proposals'], p['applied'])
            self.assertEqual(p['sent'], p['accepted'])
            self.assertEqual(int(p['pcm_packets']) * 20, int(p['consumed_ms']))
            self.assertEqual(int(p['accepted']) * 100, int(p['consumed_ms']))
            self.assertEqual(int(p['pcm_checkpoints']) * 1000, int(p['consumed_ms']))
            self.assertEqual(p['pcm_mismatches'], '0')
            self.assertLessEqual(int(p['nonzero_pcm']), int(p['pcm_packets']))
            self.assertLessEqual(int(p['distinct_sent']), int(p['sent']))
            self.assertLessEqual(int(p['later_different']), int(p['later']))
            self.assertEqual(int(p['locator_calls']) > 0, p['track'] == 'owl4b')
