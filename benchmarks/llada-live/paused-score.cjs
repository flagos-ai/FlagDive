'use strict';
// Classifier-only comparison. Duplicate labels share one measured decision.
// Correct intent here is insufficient for authorizing any desktop work.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {verify,provenMute,reviewable}=require('./route-proof.cjs');
const {project,calendar,playback}=require('./onset-score.cjs');
const read=p=>fs.readFileSync(p,'utf8').trim().split('\n').map(JSON.parse);
assert([undefined,'active'].includes(process.argv[4]));
const active=process.argv[4]==='active',exportOnly=active&&process.argv[3]==='-';
const calls=read(process.argv[2]),votes=exportOnly?[]:read(process.argv[3]);
const rows=project(calls,active?playback:calendar);
const seen=new Set(),index=new Map();
const expect={backchannel:'ack',interrupt:'mute',revise:'revise',resume:'carry',pause:'pause',cancel:'cancel'};
const out=[];
for(const [i,r] of rows.entries()){
  if(r.status!=='closed')continue;
  if(active?!['current','whole'].includes(r.mode):r.kind==='silence'||!r.mode.startsWith('tail-'))continue;
  const label=calls[i].label.replace(/[。！! ]+$/u,'');
  const h=createHash('sha256').update(label).digest('hex');
  if(!index.has(h)){
    if(exportOnly){
      console.log(JSON.stringify(label));
      index.set(h,true);
      continue;
    }
    const offset=2*index.size,v=offset%4===0;
    const pair=votes.slice(offset,offset+2);
    assert.deepEqual(pair.map(x=>x.distinguish),[!v,v]);
    for(const x of pair){
      assert.equal(x.hash,h);
      assert.equal(!!x.active,active);
      if(x.error)continue;
      assert(x.id&&!seen.has(x.id));
      seen.add(x.id);
      const validate=y=>verify(label,{intent:y.proposed,voice:y.voice,work:y.work},true);
      if(x.first){
        assert(active&&x.first.id&&!seen.has(x.first.id)&&reviewable(label));
        seen.add(x.first.id);
        assert(['carry','mute'].includes(x.first.proposed)&&!x.first.supported);
        assert.equal(validate(x.first),'hold');
        assert.equal(x.intent,provenMute(label,{intent:x.proposed,voice:x.voice,work:x.work})?'mute':'hold');
      }else assert.equal(validate(x),x.intent);
      assert.equal(x.supported,x.first?x.intent==='mute':x.proposed===x.intent);
    }
    index.set(h,v?pair:pair.reverse());
  }
  if(exportOnly)continue;
  const [a,b]=index.get(h);
  const decision=x=>x.error?'error':x.supported?x.intent:'hold';
  out.push({key:r.key,profile:r.mode,hash:h.slice(0,16),expect:expect[r.kind]??'silence',
    ...(active?{base_review:!!a.first,context_review:!!b.first}:{}),
    baseline:decision(a),context:decision(b),base_ms:a.ms,context_ms:b.ms});
}
if(!exportOnly){
  assert.equal(votes.length,index.size*2);
  console.log(Object.keys(out[0]).join(','));
  for(const r of out)console.log(Object.values(r).join(','));
}
