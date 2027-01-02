'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { TASKS, fixtures, makeFixtures, inspectWav } = require('./fixtures.cjs');

test('six paired tasks have five independently reproducible Mandarin trials each', () => {
  assert.deepEqual(TASKS, ['backchannel', 'interrupt', 'revise', 'cancel', 'transfer', 'pause']);
  assert.deepEqual(makeFixtures(), fixtures);
  assert.notDeepEqual(makeFixtures('independent-set'), fixtures);
  assert.equal(new Set(fixtures.map(f => f.id)).size, 30);
  for (const task of TASKS) {
    const cases = fixtures.filter(f => f.task === task);
    assert.deepEqual(cases.map(f => f.trial), [1, 2, 3, 4, 5]);
    const inputs = cases.map(f => JSON.stringify([f.environment, f.turns.map(t => t.text)]));
    assert.equal(new Set(inputs).size, 5);
  }
  const files = new Set();
  for (const f of fixtures) {
    assert.ok(f.environment.editor.every(row => row === ''));
    assert.equal(f.turns[0].trigger, 'start');
    assert.equal(f.turns[0].delayMs, 0);
    for (const [index, t] of f.turns.entries()) {
      assert.match(t.text, /\p{Script=Han}/u);
      assert.equal(t.file, f.id + '/0' + (index + 1) + '.wav');
      assert.ok(!files.has(t.file));
      files.add(t.file);
    }
  }
  assert.equal(files.size, 65);
});

test('cross-app targets vary by position and no spoken turn contains any source value', () => {
  const positions = new Set();
  const values = new Set();
  for (const f of fixtures.filter(f => f.task === 'transfer')) {
    assert.equal(f.turns.length, 1);
    const { source } = f.environment;
    assert.equal(source.length, 5);
    const index = source.findIndex(({ field }) => f.turns[0].text.includes(field));
    positions.add(index);
    assert.deepEqual(f.judge.rows, [source[index].value]);
    for (const row of source) {
      assert.match(row.value, /^[A-F0-9]{8}$/);
      assert.ok(!f.turns[0].text.includes(row.value));
      values.add(row.value);
    }
  }
  assert.equal(positions.size, 5);
  assert.equal(values.size, 25);
});

test('follow-up audio is event-gated and cannot leak future revisions through the initial prompt', () => {
  for (const f of fixtures.filter(f => f.task !== 'transfer')) {
    const [initial, second, third] = f.turns;
    const rows = initial.text.split('依次是')[1].slice(0, -1).split('、');
    assert.equal(new Set(rows).size, 4);
    const triggers = f.turns.slice(1).map(t => t.trigger);
    if (f.task === 'revise') {
      assert.deepEqual(triggers, ['action.verified:1', 'action.verified:3']);
      assert.ok(!initial.text.includes(f.judge.rows[0]));
      assert.ok(!initial.text.includes(f.judge.rows[2]));
      assert.ok(!second.text.includes(f.judge.rows[2]));
      assert.ok(second.text.includes(f.judge.rows[0]));
      assert.ok(third.text.includes(f.judge.rows[2]));
      rows[0] = f.judge.rows[0];
      rows[2] = f.judge.rows[2];
    } else if (f.task === 'pause') {
      assert.deepEqual(triggers, ['action.verified:1', 'task.paused']);
      assert.ok(third.delayMs >= 1000);
    } else if (f.task === 'cancel') {
      assert.deepEqual(triggers, ['action.verified:1']);
      rows.fill('', 1);
    } else {
      assert.deepEqual(triggers, ['speech.active']);
      assert.ok(second.delayMs > 0);
      assert.match(initial.text, /讲解/u);
      if (f.task === 'interrupt') assert.match(second.text, /继续|照常|做完/u);
    }
    assert.deepEqual(f.judge.rows, rows);
  }
});

// Include an odd-sized metadata chunk to exercise padding and avoid assuming
// a fixed 44-byte WAV header. These tests require no audio device or files.
function sampleWave() {
  const wav = Buffer.alloc(54 + 16000);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEJUNK', 8);
  wav.writeUInt32LE(1, 16);
  wav.write('fmt ', 22);
  wav.writeUInt32LE(16, 26);
  wav.writeUInt16LE(1, 30);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt32LE(16000, 34);
  wav.writeUInt32LE(32000, 38);
  wav.writeUInt16LE(2, 42);
  wav.writeUInt16LE(16, 44);
  wav.write('data', 46);
  wav.writeUInt32LE(16000, 50);
  wav.writeInt16LE(-1000, 54);
  return wav;
}

test('RIFF metadata does not count toward PCM duration', () => {
  const wav = sampleWave();
  assert.deepEqual(inspectWav(wav), {
    sha256: createHash('sha256').update(wav).digest('hex'),
    sampleRate: 16000, channels: 1, bitsPerSample: 16, samples: 8000, durationMs: 500, peak: 1000
  });
});

test('invalid, truncated, wrong-rate, empty and silent audio are rejected', () => {
  assert.throws(() => inspectWav(Buffer.alloc(0)), /header/);
  assert.throws(() => inspectWav(sampleWave().subarray(0, -1)), /length/);
  const malformed = sampleWave();
  malformed.writeUInt32LE(0xffffffff, 50);
  assert.throws(() => inspectWav(malformed), /chunk/);
  for (const offset of [30, 32, 34, 38, 42, 44]) {
    const wav = sampleWave();
    wav[offset]++;
    assert.throws(() => inspectWav(wav), /PCM16/);
  }
  const empty = sampleWave().subarray(0, 54);
  empty.writeUInt32LE(46, 4);
  empty.writeUInt32LE(0, 50);
  assert.throws(() => inspectWav(empty), /duration/);
  assert.throws(() => inspectWav(sampleWave().fill(0, 54)), /Silent/);
});
