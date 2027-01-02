'use strict';
// The offline judge validates file binding. A readout is never a tool call.
const {fixtures}=require('./fixtures.cjs');
const {audio}=require('./replay.cjs');
const fs=require('node:fs');
const path=require('node:path');
const {clips}=audio();
const files=JSON.parse(fs.readFileSync(path.join(__dirname,
  '../../experiments/llada-live/audio/manifest.json'))).files;
const types={ack:'backchannel',mute:'interrupt',cancel:'cancel',resume:'pause',pause:'pause',revise:'revise'};
const timing=process.argv[3]||'tail';
if(!['last','tail'].includes(timing))throw Error('Wrong query timing');
const seen=new Set();
const rows=[];
for(const line of fs.readFileSync(process.argv[2],'utf8').trim().split('\n')){
  const r=JSON.parse(line);
  r.timing??='tail'; // Initial tail-only run predates the extra metadata.
  if(r.timing!==timing)throw Error('Mixed timing conditions');
  const key=[r.source,r.index,r.muted].join('/');
  const record=fixtures.find(f=>f.task===types[r.source]&&f.trial===r.index);
  const file=record.turns[r.source==='resume'?2:1].file;
  if(typeof r.muted!=='boolean'||!Object.hasOwn(types,r.source)||seen.has(key)||
    r.target!==(r.muted?'hold':r.source)||r.sha!==files.find(x=>x.file===file).sha256||r.ticks!==Math.ceil(clips.get(file).length/12800)||
    ![...Object.keys(types),'hold'].includes(r.pred)||![r.mass,r.confidence].every(p=>p>=0&&p<=1))
    throw Error('Trial binding: '+key);
  seen.add(key);
  rows.push({...r,correct:r.pred===(r.muted?'hold':r.source),
    permissive:['ack','mute','resume'].includes(r.pred)});
}
if(seen.size!==60)throw Error('Incomplete control block');
console.log(Object.keys(rows[0]).join(','));
for(const r of rows)console.log(Object.values(r).join(','));
