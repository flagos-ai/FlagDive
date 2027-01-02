'use strict';
// Counterfactual: replay the exact injected PCM against FlagDive's 20 ms gate.
// No inference, speaker or real-time clock is used here.
const {audio} = require('./replay.cjs');
const {admission} = require('./admission.cjs');
const fs = require('node:fs');
const assert = require('node:assert/strict');

function detect(clip, onset) {
  const start = Math.round(onset*16);
  const offset = start % 320;
  const input = Buffer.alloc(Math.ceil((clip.length+offset*2)/640)*640);
  clip.copy(input,offset*2);
  let first;
  const gate = admission({begin:()=>({}),view:()=>({status:'active'})},{
    onset:({detected})=>{first ??= detected;}
  });
  for(let i=0; i<input.length && first == null; i+=640)
    gate.input(input.subarray(i,i+640),(start-offset)/16+i/32);
  return first;
}

function measure(events, clips) {
  const rows=[];
  for(const e of events.filter(e=>e.kind==='scheduled')){
    const {case:id,onset,length,epoch} = e;
    const key=id.replace(/([1-5])$/,'-0$1/02.wav');
    const clip=clips.get(key);
    assert.equal(clip.length/32,length);
    const held=detect(clip,onset);
    const same=events.filter(x=>x.case===id);
    const covers=t=>same.some(q=>q.kind==='packet'&&q.epoch===epoch&&q.start<=t&&q.end>t);
    const clear=same.find(q=>q.kind==='cancel'&&q.epoch>epoch);
    const upload=same.find(q=>q.kind==='chunk'&&(q.seq+1)*500>onset);
    const delay=t=>t==null?null:Math.round((t-onset)*100)/100;
    rows.push({id,playing:covers(onset),gate_ms:delay(held),
      playing_at_gate:held!=null&&covers(held)&&(!clear||clear.ms>held),
      prefill_ms:delay(upload?.send),native_clear_ms:delay(clear?.ms)});
  }
  return rows;
}

if(require.main===module){
  const events=fs.readFileSync(process.argv[2],'utf8').split('\n')
    .filter(s=>s.startsWith('{"case":')).map(JSON.parse);
  for(const row of measure(events,audio().clips))console.log(JSON.stringify(row));
}
module.exports={detect,measure};
