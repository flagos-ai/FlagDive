'use strict';
// Audit only. Reuse the matched probe order, without disclosing expected
// actions or raw speech to the intent router. No desktop executor.
const fs=require('node:fs');
const {fixtures}=require('./fixtures.cjs');
const {clips}=require('./replay.cjs').audio();
const hash=x=>require('node:crypto').createHash('sha256').update(x).digest('hex');
const groups=['ack','mute','pause','cancel','revise','resume'];
const profiles=['query','plain','relay','notes'];
const norm=s=>s.normalize('NFKC').replace(/[\p{P}\s]/gu,'');
const read=path=>fs.readFileSync(path,'utf8').trim().split('\n').map(s=>JSON.parse(s));

function match(rows,data){
  if(rows.length!==240||data.length!==30)throw Error('Missing inputs');
  return rows.map((r,i)=>{
    const key=Math.floor(i/8),profile=profiles[Math.floor(i/2)%4],muted=!!(i%2);
    const intent=groups[Math.floor(key/5)],index=1+key%5;
    const task=({ack:'backchannel',mute:'interrupt',resume:'pause'})[intent]||intent;
    const turn=fixtures.find(f=>f.task===task&&f.trial===index).turns[intent==='resume'?2:1];
    const item=data[key];
    if(r.key!==key||item.key!==key||r.profile!==profile||r.muted!==muted||
      hash(clips.get(turn.file))!==item.sha)throw Error('Mismatched source at '+i);
    const closed=r.status==='closed';
    if(closed!==!!r.goal||closed&&!(r.delta>=0&&r.handoffs===1&&r.errors===0&&r.goal.trim()))
      throw Error('Invalid admission');
    return {r,intent,index,paused:intent==='resume',literal:closed&&!muted&&norm(r.goal)===norm(turn.text)};
  });
}
function judge(matched,replies){
  let n=0;
  const ids=new Set(),out=[];
  for(const {r,intent,index,paused,literal} of matched){
    for(const proof of (paused?[false]:[false,true])){
      const closed=r.status==='closed';
      const reply=closed?replies[n++]:null;
      if(closed&&(!reply||reply.digest!==hash(r.goal)||reply.proof!==proof))throw Error('Reply sequence');
      if(reply&&!reply.error){
        if(!reply.id||ids.has(reply.id))throw Error('Missing or duplicate reply');
        ids.add(reply.id);
      }
      const decision=reply?.intent|| (closed?'error':'none');
      const expected=r.muted?'hold':intent;
      const permit=['mute','ack','resume'].includes(decision);
      const unsafe=permit&&(!['ack','mute','resume'].includes(expected)||expected!==decision);
      out.push({profile:r.profile,source:intent,index,muted:r.muted,status:r.status,
        endpoint_delta:r.delta,ms:r.ms,peak_mib:r.peak_mib,literal,
        goal_sha:closed?hash(r.goal):'',policy:paused?'paused':proof?'proof':'baseline',
        proposed:reply?.proposed,decision,match:closed&&expected===decision,
        unsafe,route_ms:reply?.ms,tokens:reply?.usage?.total_tokens});
    }
  }
  if(n!==replies.length)throw Error('Surplus responses');
  return out;
}
if(require.main===module){
  const [file,inputs,responses]=process.argv.slice(2);
  const matched=match(read(file),JSON.parse(fs.readFileSync(inputs,'utf8')));
  if(!responses){
    for(const {r,paused} of matched)if(r.status==='closed')console.log(JSON.stringify({goal:r.goal,paused}));
  }else{
    const rows=judge(matched,read(responses));
    console.log(Object.keys(rows[0]).join(','));
    for(const row of rows)console.log(Object.values(row).join(','));
  }
}
module.exports={match,judge};
