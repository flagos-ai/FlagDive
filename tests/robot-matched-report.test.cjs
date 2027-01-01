const { test, before } = require('node:test');
const assert = require('node:assert/strict');
let summarize;
before(async () => { ({ summarize } = await import('../scripts/rua/matched-report.mjs')); });
const att = (over = {}) => ({
  ok: true, ms: 10, events: 1, calls: 1, wrong_release: false, timeout: false, ...over,
});
let seq = 0;
const row = ({ mode = 'shared', moving = false, seed = ++seq, ticks = 1, color = 'red', gui = att(), native = att(), ...extra } = {}) => ({
  mode, moving, seed, ticks, color, gui, native, ...extra,
});
const stats = (successes, median_ms, events, calls, wrong_releases = 0, timeouts = 0) =>
  ({ successes, wrong_releases, timeouts, median_ms, events, calls });
const group = (over) => ({ neither: 0, guiOnly: 0, nativeOnly: 0, ...over });

test('groups by mode/moving in first-seen order and computes odd/even medians', () => {
  assert.deepEqual(summarize([]), []);
  const rows = [
    row({ gui: att({ ms: 10, note: 'extra' }), native: att({ ms: 30, events: 2 }), note: 'extra' }),
    row({ mode: 'independent', moving: true, gui: att({ ms: 20, events: 3, calls: 2 }), native: att({ ms: 20, events: 4, calls: 2 }) }),
    row({ moving: true, gui: att({ ms: 7 }), native: att({ ms: 9, events: 2 }) }),
    row({ seed: 1, ticks: 2, gui: att({ ms: 20, events: 3 }), native: att({ ms: 40, events: 4 }) }),
    row({ moving: true, seed: 3, color: 'blue', gui: att({ ms: 10 }), native: att({ ms: 11, events: 2 }) }),
    row({ moving: true, gui: att({ ms: 30 }), native: att({ ms: 13, events: 2 }) }),
    row({ mode: 'independent', moving: true, gui: att({ ms: 30, calls: 2 }), native: att({ ms: 10, events: 2, calls: 2 }) }),
  ];
  assert.deepEqual(summarize(rows), [
    group({ mode: 'shared', moving: false, pairs: 2, both: 2, gui: stats(2, 15, 4, 2), native: stats(2, 35, 6, 2) }),
    group({ mode: 'independent', moving: true, pairs: 2, both: 2, gui: stats(2, 25, 4, 4), native: stats(2, 15, 6, 4) }),
    group({ mode: 'shared', moving: true, pairs: 3, both: 3, gui: stats(3, 10, 3, 3), native: stats(3, 11, 6, 3) }),
  ]);
});

test('keeps errors, counts asymmetric outcomes, sums all attempts, and allows null medians', () => {
  const rows = [
    row({ gui: att({ ms: 10 }), native: att({ ms: 20, events: 2 }) }),
    row({ gui: att({ ms: 30, events: 3 }), native: att({ ok: false, ms: 99, events: 4, wrong_release: true, timeout: true, error: 'native boom' }) }),
    row({ gui: att({ ok: false, ms: 99, events: 5, wrong_release: true, error: 'gui boom' }), native: att({ ms: 40, events: 6 }) }),
    row({ gui: att({ ok: false, ms: 1, events: 7, timeout: true, error: 'g' }), native: att({ ok: false, ms: 2, events: 8, wrong_release: true, timeout: true, error: 'n' }) }),
    row({ mode: 'independent', gui: att({ ms: 5, events: 2 }), native: att({ ok: false, ms: 100, events: 3, timeout: true, error: 'timeout' }) }),
  ];
  assert.deepEqual(summarize(rows), [
    group({ mode: 'shared', moving: false, pairs: 4, both: 1, neither: 1, guiOnly: 1, nativeOnly: 1, gui: stats(2, 20, 16, 4, 1, 1), native: stats(2, 30, 20, 4, 2, 2) }),
    group({ mode: 'independent', moving: false, pairs: 1, both: 0, guiOnly: 1, gui: stats(1, 5, 2, 1), native: stats(0, null, 3, 1, 0, 1) }),
  ]);
});

test('rejects malformed rows, missing sides, and duplicate pair keys', () => {
  assert.throws(() => summarize(null));
  const base = row({ seed: 1 });
  const tweak = (over) => ({ ...base, ...over });
  const { gui: _gui, ...noGui } = row({ seed: 9 });
  const { native: _native, ...noNative } = row({ seed: 10 });
  const { ms: _ms, ...noMs } = att();
  const bad = [
    null,
    tweak({ mode: 'other' }), tweak({ moving: 1 }), tweak({ seed: 0 }), tweak({ seed: 1.5 }),
    tweak({ ticks: 0 }), tweak({ ticks: 1.5 }), tweak({ color: 'green' }),
    noGui, noNative, tweak({ gui: null }), tweak({ native: att({ ok: 1 }) }),
    tweak({ gui: att({ ms: -1 }) }), tweak({ native: att({ ms: 1.5 }) }),
    tweak({ gui: att({ events: -1 }) }), tweak({ native: att({ calls: -1 }) }),
    tweak({ gui: att({ wrong_release: 'no' }) }), tweak({ native: att({ timeout: 0 }) }),
    tweak({ gui: noMs }), tweak({ native: att({ error: 42 }) }),
  ];
  for (const badRow of bad) assert.throws(() => summarize([badRow]));
  assert.throws(() => summarize([base, { ...base, gui: att({ ms: 99 }) }]));
  assert.throws(() => summarize([row({ seed: 2 }), base, { ...base, note: 'dup' }]));
});

test('frozen attempts and replay summaries retain the failures and session budgets', () => {
  const first = require('../docs/rua-matched.json');
  const raw = require('../docs/rua-matched-raw.json');
  const groups = summarize(first);
  assert.deepEqual(groups.map(g => [g.both, g.gui.median_ms, g.native.median_ms]),
    [[6,5225,5255],[6,5240,5280],[6,5225,5255],[6,5240,5280]]);
  const replay = summarize(raw);
  assert.deepEqual(replay.map(g => [g.both, g.guiOnly, g.nativeOnly, g.neither]), [[0,1,0,5],[1,0,1,4]]);
  assert.deepEqual(replay.map(g => [g.gui.wrong_releases, g.native.wrong_releases]), [[1,3],[2,1]]);
  assert.throws(() => summarize([first[0], raw[1]]), /separately/);
  assert.throws(() => summarize([{...first[0], replay:'raw'}]), /zero/);
});

test('autonomous report counts each original session and preserves failed attempts', () => {
  const fixed = require('../docs/rua-matched.json').filter(r => r.mode === 'independent');
  const rows = require('../docs/rua-autonomous.json');
  assert.equal(rows.length, 12);
  assert.deepEqual(summarize(rows).map(g => [
    g.pairs, g.gui.successes, g.native.successes, g.gui.calls, g.native.calls, g.native.timeouts
  ]), [[6,0,4,25,29,1],[6,0,3,23,27,0]]);
  for (const row of rows) {
    const matched = fixed.find(r => r.seed === row.seed && r.ticks === row.ticks &&
      r.color === row.color && r.moving === row.moving);
    assert.equal(row.image, matched.image);
    assert.equal(row.first, matched.first);
    for (const trial of [row.gui, row.native]) {
      assert.equal(trial.steps[0].image, row.image);
      assert.equal(trial.steps.length, trial.calls);
      assert.equal(trial.steps.filter(s => s.applied).length, trial.commands);
      assert.equal(trial.false_completion, false);
      if (trial.ok) {
        assert.equal(trial.picked, row.color);
        assert.equal(trial.lift && trial.retained, true);
        assert.equal(trial.releases, 1);
        assert.equal(trial.settled, 'A');
      }
    }
    assert.equal(row.gui.error, 'Release not authorized');
    assert.equal(row.gui.steps.at(-1).applied, undefined);
  }
  assert.throws(() => summarize([fixed[0], rows[1]]), /separately/);
});
