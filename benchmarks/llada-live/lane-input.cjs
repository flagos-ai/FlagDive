'use strict';
// Emit the recorded wave phase and the actual SpeechGate boundary. Keep
// intent labels and reference material out of the inference manifest.
const fs=require('node:fs');
const {SpeechGate}=require('../../FlagDive/solo/turns.cjs');
const {fixtures}=require('./fixtures.cjs');
const {clips}=require('./replay.cjs').audio();
const hash=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');

function align(buf,phase){
  if(!Number.isInteger(phase)||phase<0||phase>=400||phase%20!==0)throw Error('Phase');
  const padded=Buffer.concat([Buffer.alloc(phase*32),buf,Buffer.alloc(32000)]);
  let start,end;
  const gate=new SpeechGate({pause(_,t){start=t}});
  gate.armed=true;
  for(let at=0;at+640<=padded.length;at+=640){
    const before=gate.listening;
    gate.input(padded.subarray(at,at+640),at/32);
    if(before&&!gate.listening&&end===undefined)end=Math.floor(at/12800);
  }
  if(start===undefined||end===undefined)throw Error('No speech boundary');
  const floor=Math.floor((start+20)/400);
  return {phase,floor,offset:Math.max(0,start-floor*400)*16,quiet:end-floor};
}

function matrix(root){
  const result=[];
  for(const [file,sources] of [['cv6-all-clock',['backchannel','interrupt']],
    ['cv6-all-guard-clock',['pause','cancel']],['cv1-all-revise',['revise']],['cv1-all-pause',['pause']]]){
    const data=fs.readFileSync(root+'/'+file+'.log','utf8').trim().split('\n').map(JSON.parse);
    for(const row of data){
      const type=sources.length===1?sources[0]:sources[Number(row.task==='interrupt')];
      const slot=file==='cv1-all-pause'?2:1;
      const fixture=fixtures.find(x=>x.task===type&&x.trial===row.index);
      const pcm=clips.get(fixture.turns[slot].file);
      const input=row.events.filter(e=>e.event==='clip')[slot];
      const onset=row.events.filter(e=>e.event==='onset')[slot];
      const endpoint=row.events.find(e=>e.event==='quiet');
      const aligned=align(pcm,input.offset%400);
      if(input.sha!==hash(pcm)||aligned.floor+Math.floor(input.offset/400)!==onset.floor||
        (endpoint&&endpoint.seq-onset.floor!==aligned.quiet))throw Error('Drift '+file+' '+row.index);
      result.push({key:result.length,sha:input.sha,...aligned});
    }
  }
  if(result.length!==30)throw Error('Incomplete matrix');
  return result;
}
if(require.main===module)console.log(JSON.stringify(matrix(process.argv[2])));
module.exports={align,matrix};
