'use strict';
// Reconstruct desktop-planning candidates from the synthetic probe only.
const {RealtimeWire} = require('./rtv-wire.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const sessions = new Map();
let proposed = 0, accepted = 0, chunks = 0;
for (const line of fs.readFileSync(process.argv[2],'utf8').split('\n')) {
  if (!line.startsWith('{"case":')) continue;
  const row = JSON.parse(line);
  const id = row.case;
  if (row.kind === 'start') {
    assert(!sessions.has(id));
    sessions.set(id,{wire:new RealtimeWire(row.session), next:0, done:false});
  } else if (row.kind === 'chunk') {
    const s = sessions.get(id);
    assert(!s.done);
    assert.equal(s.next++,row.seq);
    chunks++;
    proposed += row.goals.length;
    const offer = s.wire.receive(row);
    if (offer) {
      assert.deepEqual(offer.goals, [row.goals[0].arguments.task.trim()]);
      accepted++;
      console.log(id, row.seq, offer.goals[0]);
    }
  } else if (row.kind === 'end') {
    sessions.get(id).done = true;
  }
}
assert.equal(sessions.size,15);
assert([...sessions.values()].every(s => s.done));
console.log({chunks,proposed,accepted});
