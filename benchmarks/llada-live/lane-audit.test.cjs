'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {judge}=require('./lane-audit.cjs');
const {align}=require('./lane-input.cjs');

test('changing input or routing mode invalidates a matched diagnostic',()=>{
  const goal='sample';
  const row={r:{goal,status:'closed',muted:false},paused:false,intent:'pause'};
  const digest=require('node:crypto').createHash('sha256').update(goal).digest('hex');
  const a={proof:false,intent:'ack',digest,id:'a'};
  const b={proof:true,intent:'pause',digest,id:'b'};
  const scored=judge([row],[a,b]);
  assert(scored[0].unsafe&&scored[1].match&&!scored[1].unsafe);
  for(const pair of [[a],[b,a],[a,{...b,digest:'no'}],[a,{...b,id:'a'}],[a,b,a]]){
    assert.throws(()=>judge([row],pair));
  }
});

test('two real gate ticks can confirm speech one block later without inventing samples',()=>{
  const audio=Buffer.alloc(1280,55);
  assert.deepEqual(align(audio,380),{phase:380,floor:1,offset:0,quiet:0});
  assert.equal(align(audio,0).offset,0);
  assert.throws(()=>align(Buffer.alloc(64000),0),/boundary/);
});
