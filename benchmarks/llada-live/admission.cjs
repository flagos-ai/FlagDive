'use strict';
const {SpeechGate}=require('../../FlagDive/solo/turns.cjs');

// A microphone frame is evidence of speech, never authorization to edit.
// A semantic responder must retain the opaque token for this utterance.
// Give the old pause-on-VAD path and the held path the same classifications.
function admission(task,{mode='held',onset=()=>{},playout=null}={}){
  if(!['eager','held'].includes(mode))throw Error('Unrecognized admission mode');
  if(playout&&(!['holdAudio','releaseAudio','send'].every(k=>typeof playout[k]==='function')||mode!=='held'))
    throw Error('Expected held playout with a control sender');
  let token,clock=0,initial,audio;
  const gate=new SpeechGate({
    pause(_kind,started){
      token=task.begin();
      audio=playout?.holdAudio();
      initial=task.view().status;
      if(mode==='eager'&&initial==='active'){
        // The existing pause transition is synchronous before its returned
        // Promise settles. We will require readback before continuation.
        task.resolve(token,{kind:'pause'}).catch(()=>task.cancel());
        token=task.begin();
      }
      onset({started,detected:clock,token});
    }
  });
  gate.armed=true;
  return {
    input(buf,start){
      if(!Buffer.isBuffer(buf)||buf.length!==640||!Number.isFinite(start)||start<clock)
        throw Error('Expected ordered 20 ms PCM16 frames');
      clock=start+20;
      gate.input(buf,start);
      if(gate.quiet>=18)gate.armed=true;
    },
    async decision(bound,decision){
      if(!bound||bound!==token)throw Error('Expired speech');
      token=null;
      const eager=mode==='eager'&&initial==='active';
      if(eager&&['ack','query','silence'].includes(decision.kind)){
        if(decision.kind==='silence')task.stopAudio();
        return task.resolve(bound,{kind:'resume'});
      }
      if(eager&&decision.kind==='pause')return task.resolve(bound,{kind:'query'});
      const ticket=audio;
      const result=await task.resolve(bound,decision);
      if(playout){
        const control=playout.releaseAudio(ticket,{kind:decision.kind,discard:!['ack','query'].includes(decision.kind)});
        if(control)playout.send(control);
      }
      return result;
    }
  };
}
module.exports={admission};
