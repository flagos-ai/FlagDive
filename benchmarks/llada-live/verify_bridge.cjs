'use strict';
// Compare upstream Bridge and FlagDive's LiveWire on identical native HF events.
// Reads only synthetic traces from live_probe.py. No executor is attached.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { LiveWire } = require('./wire.cjs');

function check(trace) {
  const summary = [];
  let wire, active;
  for (const event of trace) {
    if (event.failed) throw Error('Failed probe ' + event.failed);
    if (event.case) {
      assert.equal(active, undefined);
      assert.equal(event.case, summary.length + 1);
      active = { input: event.case, samples: event.samples, chunks: 0, calls: [], errors: 0 };
      wire = new LiveWire({ web: false });
      wire.receive({ type: 'ready', chunk_ms: 400, sample_rate: 16000 });
    } else if (event.end) {
      assert.equal(event.end, active.input);
      assert.equal(event.chunks, active.chunks);
      assert.equal(event.errors, active.errors);
      summary.push(active);
      active = undefined;
    } else {
      assert.equal(event.i, active.chunks++);
      assert.equal(event.send_ms >= (event.i + 1) * 400 - 1, true);
      assert.equal(event.receive_ms >= event.send_ms, true);
      if (event.protocol_errors?.length) active.errors++;
      const request = wire.receive(event);
      assert.deepEqual(request?.goals ?? [], event.goals);
      if (request) active.calls.push({
        seq: request.seq, goals: request.goals, ms: event.receive_ms,
        fromEnd: event.receive_ms - active.samples / 16,
      });
    }
  }
  assert.equal(active, undefined);
  assert.equal(summary.length, 5);
  return summary;
}

if (require.main === module) {
  const events = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map(JSON.parse);
  console.log(JSON.stringify(check(events), null, 2));
}
module.exports = { check };
