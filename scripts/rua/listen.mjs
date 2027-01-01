import {setTimeout as sleep} from 'node:timers/promises';
import {Realtime,model} from '../../FlagDive/solo/realtime.cjs';
import {createRuntime} from '../../FlagDive/pi/runtime.mjs';

const tool={name:'robot_instruction',
  description:'识别语音。改放某箱只填对应字母 A、B 或 C，暂停填 pause，明确继续填 resume，听不清或没有明确指令填 unclear。',
  parameters:{type:'object',additionalProperties:false,required:['intent'],
    properties:{intent:{type:'string',enum:['A','B','C','pause','resume','unclear']}}}};

// No transcript, destination label or scenario metadata enters the session.
export async function listen({jpeg,pcm,start=performance.now()},transport,unitMs=200){
  const pi=createRuntime({plugins:[{id:'speech',label:'Voice control',tools:()=>[tool]}]});
  const bytes=unitMs*32;
  if(!Buffer.isBuffer(pcm)||!pcm.length||pcm.length>32000*8)throw Error('Expected up to 8s of PCM');
  let next=Promise.withResolvers(),failure,candidate,finished=false,early=0,reviews=0;
  const closed=Promise.withResolvers();
  const voice=new Realtime({scope:'robot-voice',omni:true,quiet:true,unitMs,hz:1000/unitMs,transport,
    tools:pi.declarations,taskPrompt:'听取接下来的语音。用户说完后，用 robot_instruction 报告指令。',
    emit(type,data){
      if(type==='failure')failure=Error(data.message);
      if(type==='ready'||type==='unit.done')next.resolve();
    },
    onCall(id,name,args){
      if(!finished){early++;voice.respond(id,{posted:false,status:'listening'})}
      else if(candidate)voice.respond(id,{posted:false,status:'duplicate'});
      else candidate={id,name,args};
    },
    onClose(stats){next.resolve();closed.resolve(stats)}
  });
  async function wait(){
    await next.promise;
    if(failure)throw failure;
    if(voice.state!=='ready')throw Error('Unexpected model disconnect');
    next=Promise.withResolvers();
  }
  try{
    voice.connect();
    await wait();
    if(!voice.receipts)throw Error('Explicit tool receipts required');
    for(let offset=0;offset<pcm.length;offset+=bytes){
      const unit=Buffer.alloc(bytes);
      pcm.copy(unit,0,offset,offset+bytes);
      // Recorded media cannot arrive ahead of its original sample clock.
      const ready=start+Math.min(pcm.length,offset+bytes)/32;
      while(performance.now()<ready)await sleep(ready-performance.now());
      finished=offset+bytes>=pcm.length;
      voice.screenshot(jpeg,unit);
      await wait();
    }
    // Allow one bounded review if the end marker did not yield a proposal.
    // Never replay audio or supply the expected intent.
    for(let i=0;i<8&&!candidate;i++){
      if(i===0||i===4){
        reviews++;
        const text=i===0?'语音已结束。现在调用 robot_instruction 报告刚才听到的指令。':
          '请回顾刚才的语音，调用 robot_instruction 一次。如无法确认，填 unclear。';
        voice.post({type:'conversation.item.create',item:{type:'message',role:'system',
          content:[{type:'input_text',text}]}});
      }
      voice.screenshot(jpeg);
      await wait();
    }
    voice.sealInputs();
    if(!candidate){
      voice.end();
      await closed.promise;
      throw failure||Error('No spoken instruction after '+early+' early proposals');
    }
    const {intent}=await pi.dispatch({...candidate,model,signal:new AbortController().signal,execute:args=>args});
    if(!voice.respond(candidate.id,{posted:true,action:'robot_instruction'}))throw Error('Instruction rejected');
    voice.screenshot(jpeg);
    await wait();
    voice.end();
    const stats=await closed.promise;
    if(failure)throw failure;
    return {intent,early,reviews,frames:stats.accepted};
  }finally{voice.close()}
}
