'use strict';
// Classifier-only comparison. Duplicate labels share one measured decision.
// Correct intent here is insufficient for authorizing any desktop work.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {verify}=require('./route-proof.cjs');
const {project,calendar}=require('./onset-score.cjs');
const read=p=>fs.readFileSync(p,'utf8').trim().split('\n').map(JSON.parse);
const calls=read(process.argv[2]),votes=read(process.argv[3]);
const rows=project(calls,calendar);
const seen=new Set(),index=new Map();
const expect={backchannel:'ack',interrupt:'mute',revise:'revise',resume:'carry',pause:'pause',cancel:'cancel'};
const out=[];
for(const [i,r] of rows.entries()){
  if(r.kind==='silence'||!r.mode.startsWith('tail-')||r.status!=='closed')continue;
  const label=calls[i].label.replace(/[。！! ]+$/u,'');
  const h=createHash('sha256').update(label).digest('hex');
  if(!index.has(h)){
    const offset=2*index.size,v=offset%4===0;
    const pair=votes.slice(offset,offset+2);
    assert.deepEqual(pair.map(x=>x.distinguish),[!v,v]);
    for(const x of pair){
      assert.equal(x.hash,h);
      if(x.error)continue;
      assert(x.id&&!seen.has(x.id));
      seen.add(x.id);
      assert.equal(verify(label,{intent:x.proposed,voice:x.voice,work:x.work},true),x.intent);
      assert.equal(x.supported,x.proposed===x.intent);
    }
    index.set(h,v?pair:pair.reverse());
  }
  const [a,b]=index.get(h);
  const decision=x=>x.error?'error':x.supported?x.intent:'hold';
  out.push({key:r.key,profile:r.mode,hash:h.slice(0,16),expect:expect[r.kind],
    baseline:decision(a),context:decision(b),base_ms:a.ms,context_ms:b.ms});
}
assert.equal(votes.length,index.size*2);
console.log(Object.keys(out[0]).join(','));
for(const r of out)console.log(Object.values(r).join(','));
