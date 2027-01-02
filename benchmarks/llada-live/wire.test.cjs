'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { LiveWire } = require('./wire.cjs');

const chunk = (seq, extra) => ({ seq, state: 'response', delegations: ['move'], ...extra });
const hello = { type: 'ready', chunk_ms: 400, sample_rate: 16000 };
const preview = { ...hello, delegation_mode: 'preview' };
const packet = (samples, extra) => ({ type: 'audio_packet', packet: {
  type: 'audio', epoch: 0, speech_id: 'abc', samples, sample_rate: 24000,
  audio_samples_end: samples, pcm_f32_base64: Buffer.alloc(samples * 4).toString('base64'), ...extra
} });

test('HF objects and preview strings become one immutable request, even on backchannel', () => {
  const wire = new LiveWire();
  const request = wire.receive(chunk(0, { state: 'backchannel', protocol_errors: [],
    delegations: [' 甲 ', { content: ' 乙 ' }] }));
  assert.deepEqual(request, { seq: 0, goals: ['甲', '乙'] });
  assert.ok(Object.isFrozen(request) && Object.isFrozen(request.goals));
  assert.equal(wire.current({ ...request }), false);
  const response = wire.receive(chunk(1, { type: 'chunk', delegations: request.goals }));
  assert.equal(wire.current(request), false);
  assert.ok(wire.current(response));
  wire.cancel();
  assert.equal(wire.current(response), false);
  assert.equal(wire.current(null), false);
  assert.equal(wire.receive(chunk(1)), null);
});

test('ignore non-decision traffic and reject malformed chunk indices', () => {
  const wire = new LiveWire();
  for (const type of ['task', 'accepted', 'text', 'speech_started']) {
    assert.equal(wire.receive(chunk(90, { type })), null);
  }
  for (const seq of [true, -1, 0.5, '3', undefined, null, NaN, Infinity, 2 ** 53]) {
    assert.throws(() => wire.receive(chunk(seq)), /seq/);
  }
  for (const event of [null, 1, []]) assert.throws(() => wire.receive(event), /event/);
  assert.equal(wire.lastSeq, -1);
});

test('a rejected decision consumes seq without superseding the current request', () => {
  const wire = new LiveWire();
  const original = wire.receive(chunk(2));
  let seq = 5;
  for (const extra of [
    { state: 'listen' }, { state: 'silence' }, { protocol_errors: ['invalid'] },
    ...[[], ['a', ' '], [{ content: 1 }], 'move', [null], undefined].map(delegations => ({ delegations }))
  ]) {
    assert.equal(wire.receive(chunk(seq, extra)), null);
    assert.equal(wire.receive(chunk(seq)), null);
    assert.equal(wire.receive(chunk(seq - 1)), null);
    assert.equal(wire.lastSeq, seq++);
    assert.ok(wire.current(original));
  }
});

test('require 16 kHz / 400 ms and Web preview before accepting PCM', () => {
  for (const event of [hello, { ...preview, preview_only: false }, { ...preview, sample_rate: 24000 },
    { ...preview, chunk_ms: 401 }, { ...hello, delegation_mode: 'execute', preview_only: true }]) {
    const wire = new LiveWire();
    assert.throws(() => wire.receive(event), /preview/);
    assert.throws(() => wire.input(Buffer.alloc(12800)), /not ready/);
  }
  for (const [web, event] of [[true, preview], [true, { ...hello, preview_only: true }], [false, hello]]) {
    const wire = new LiveWire({ web });
    assert.throws(() => wire.input(Buffer.alloc(12800)), /not ready/);
    wire.receive(event);
    assert.ok(wire.ready);
    assert.equal(wire.input(Buffer.alloc(12800)).length, 25600);
  }
});

test('convert LE PCM16 precisely, only pad a short final block', () => {
  const wire = new LiveWire();
  wire.receive(preview);
  const pcm = Buffer.from('00800040ff7f', 'hex');
  assert.throws(() => wire.input(pcm), /PCM16/);
  for (const size of [0, 3, 12802]) assert.throws(() => wire.input(Buffer.alloc(size), { final: true }), /PCM16/);
  const out = wire.input(pcm, { final: true });
  assert.equal(out.length, 25600);
  assert.equal(out.readFloatLE(0), -1);
  assert.equal(out.readFloatLE(4), 0.5);
  assert.equal(out.readFloatLE(8), 32767 / 32768);
  assert.ok(out.subarray(12).every(x => x === 0));
});

test('stop on input backlog or a terminal event and discard outstanding state', () => {
  for (const type of ['error', 'stopped', 'ended', 'input_skipped', 'backlog']) {
    const wire = new LiveWire();
    wire.receive(preview);
    const request = wire.receive(chunk(0));
    wire.receive(packet(12));
    const part = wire.nextAudio();
    if (type === 'backlog') {
      const block = Buffer.alloc(12800);
      for (let i = 0; i < 22; i++) wire.input(block);
      assert.throws(() => wire.input(block), /backlog/);
    } else assert.throws(() => wire.receive({ type }), /halted/);
    assert.equal(wire.ready, false);
    assert.equal(wire.current(request), false);
    assert.equal(wire.played(part), null);
    assert.throws(() => wire.receive(chunk(1)), /closed/);
  }
});

test('validate packet sizes, rates, identifiers, canonical base64 and finite samples', () => {
  const wire = new LiveWire();
  for (const extra of [{ epoch: -1 }, { speech_id: '' }, { samples: 0 }, { samples: 1.5 },
    { audio_samples_end: 0 }, { sample_rate: 16000 }, { pcm_f32_base64: 'AAAAAA' },
    { pcm_f32_base64: '!!!!AA==' }, { pcm_f32_base64: 'AAAAAAE=' },
    { pcm_f32_base64: Buffer.from('0000807f', 'hex').toString('base64') }]) {
    assert.throws(() => wire.receive(packet(1, extra)));
  }
  assert.equal(wire.nextAudio(), null);
});

test('one outstanding slice, at most 20 ms, acknowledge once per whole packet', () => {
  const wire = new LiveWire();
  wire.receive(packet(961));
  wire.receive(packet(1, { audio_samples_end: 962 }));
  wire.receive({ type: 'audio_packet', packet: { type: 'done' } });
  for (const [size, end] of [[1920, 0], [1920, 0], [4, 961], [4, 962]]) {
    const part = wire.nextAudio();
    assert.equal(part.pcm.length, size);
    assert.equal(wire.nextAudio(), null);
    assert.equal(wire.played({ ...part }), null);
    assert.deepEqual(wire.played(part), end ? {
      type: 'playback', epoch: 0, speech_id: 'abc', played_samples: end
    } : null);
    assert.equal(wire.played(part), null);
  }
  assert.equal(wire.nextAudio(), null);
});

test('manual and remote audio-only stop fence pending and late audio independently of tasks', () => {
  const wire = new LiveWire();
  const request = wire.receive(chunk(3));
  wire.receive(packet(480));
  wire.receive(packet(960));
  const stale = wire.nextAudio();
  assert.deepEqual(wire.stopAudio(), { type: 'interrupt' });
  assert.equal(wire.epoch, 1);
  wire.receive(packet(1));
  assert.equal(wire.nextAudio(), null);
  wire.receive(packet(1, { epoch: 1 }));
  const fresh = wire.nextAudio();
  wire.receive({ type: 'cancel_audio', epoch: 1 });
  assert.equal(wire.played(stale), null);
  assert.equal(wire.played(fresh).epoch, 1);
  wire.receive(packet(2, { epoch: 1 }));
  const delayed = wire.nextAudio();
  wire.receive({ type: 'cancel_audio', epoch: 4 });
  wire.receive({ type: 'cancel_audio', epoch: 2 });
  assert.equal(wire.epoch, 4);
  assert.equal(wire.played(delayed), null);
  assert.ok(wire.current(request));
  assert.equal(wire.lastSeq, 3);
});

test('web timeline primes once, exposes only unplayed samples and resets across epochs',()=>{
  let t=0;
  const w=new LiveWire({browserClock:true,clock:()=>t});
  w.receive(packet(960));
  t=199;
  assert.equal(w.nextAudio(),null);
  w.receive(packet(960)); // Duplicate delivery cannot extend playout.
  assert.equal(w.pendingSamples,960);
  t=200;
  const a=w.nextAudio();
  assert.equal(w.pendingSamples,480);
  w.receive(packet(480,{audio_samples_end:1440}));
  assert.equal(w.pendingSamples,960);
  assert.equal(w.played(a),null);
  assert.equal(w.played(w.nextAudio()).played_samples,960);
  assert.equal(w.played(w.nextAudio()).played_samples,1440);
  assert.equal(w.pendingSamples,0);
  t=300;
  w.receive(packet(480,{audio_samples_end:1920}));
  t=499;
  assert.equal(w.nextAudio(),null);
  t=500;
  const stale=w.nextAudio();
  w.stopAudio();
  w.receive(packet(480,{epoch:1}));
  assert.equal(w.played(stale),null);
  assert.equal(w.nextAudio(),null);
  t=700;
  assert.equal(w.played(w.nextAudio()).epoch,1);
  assert.throws(()=>w.receive(packet(480,{epoch:1,audio_samples_end:1440})),/Noncontiguous/);
});
