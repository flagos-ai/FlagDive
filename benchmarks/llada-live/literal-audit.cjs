'use strict';
// The probe sees only the audio. Bind reference data and inspect closed text offline.
const fs=require('node:fs');
const {cases,transfer}=require('./literal-input.cjs');
const {fixtures}=require('./fixtures.cjs');
const {clips}=require('./replay.cjs').audio();
const {hash}=require('./row-device.cjs');
const profiles=['stock','literal','quote'];
function check(x,f){
  const text=x.goal.normalize('NFKC');
  const transfer=f.task==='transfer';
  const source=f.turns[0].text;
  // Require the original, complete terms and their order, allowing separators to differ.
  const words=transfer?[source.split('，')[1]]:source.split('依次是')[1].slice(0,-1).split('、');
  if(!words.every(Boolean)||words.length!==(transfer?1:4))throw Error('Unexpected stimulus');
  const reference=transfer?text.replace(/[“”「」"‘’]/gu,''):text;
  const tokens=words.map(w=>reference.indexOf(w));
  const ordered=tokens.every((n,i)=>n>=0&&(!i||n>=tokens[i-1]+words[i-1].length));
  const linked=x.status==='closed'&&x.handoffs===1&&!x.errors;
  const b=clips.get(f.turns[0].file);
  const complete=Number.isInteger(x.ticks)&&x.ticks*12800>=b.length;
  const literal=complete&&linked&&ordered;
  const exclusive=transfer?complete&&linked&&/(?:只|仅)(?:要|保留|写|填|复制|输入|粘贴)编号/u.test(text):null;
  return {key:x.key,profile:x.profile,task:f.task,index:f.trial,status:x.status,
    complete,literal,exclusive,missing:tokens.filter(t=>t<0).length,extra:x.delta,
    packet_ms:x.ticks?Math.round(x.ticks*400-b.length/32):null,
    inference_ms:x.ms,peak_mib:x.peak_mib,digest:hash(text)};
}
function screen(inputs,follow=false){
  const manifest=follow?transfer:cases;
  const references=follow?fixtures.filter(f=>f.task==='transfer'):fixtures;
  if(inputs.length!==(manifest.length+1)*profiles.length)throw Error('Incomplete probe');
  return inputs.map((x,i)=>{
    const key=Math.floor(i/3)-1;
    if(x.key!==key||x.profile!==profiles[(i%3+key+1)%3]||typeof x.goal!=='string')
      throw Error('Probe binding');
    if(key<0){
      if(x.goal||x.handoffs)throw Error('Delegation on silence');
      return null;
    }
    if(x.ticks!==undefined&&x.ticks!==manifest[key].quiet+x.delta+1)throw Error('Tick mismatch');
    return check(x,references[key]);
  }).filter(Boolean);
}
if(require.main===module){
  const rows=screen(fs.readFileSync(process.argv[2],'utf8').trim().split('\n').map(JSON.parse),process.argv[3]==='--transfer');
  console.log(Object.keys(rows[0]).join(','));
  for(const row of rows)console.log(Object.values(row).join(','));
}
module.exports={check,screen};
