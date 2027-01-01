import {setTimeout as sleep} from 'node:timers/promises';
import {Realtime,model} from '../../FlagDive/solo/realtime.cjs';
import {createRuntime} from '../../FlagDive/pi/runtime.mjs';

const tool={name:'robot_instruction',
  description:'识别语音。改放某箱只填对应字母 A、B 或 C，暂停填 pause，明确继续填 resume，听不清或没有明确指令填 unclear。',
  parameters:{type:'object',additionalProperties:false,required:['intent'],
    properties:{intent:{type:'string',enum:['A','B','C','pause','resume','unclear']}}}};

const scopedTool={name:tool.name,
  description:'唯一参数名是 intent。改派时参数值是一个字符串，依次为范围、英文冒号、箱号。范围用 current 表示这一件，next 表示下一件。暂停填 pause，明确继续填 resume，范围或箱号不明确填 unclear。',
  parameters:{type:'object',additionalProperties:false,required:['intent'],
    properties:{intent:{type:'string',enum:['current:A','current:B','current:C','next:A','next:B','next:C','pause','resume','unclear']}}}};

function queueTool(numbers){
  if(!Array.isArray(numbers)||!numbers.length||new Set(numbers).size!==numbers.length||
      numbers.some(n=>!Number.isSafeInteger(n)||n<1))throw Error('Invalid order numbers');
  const choices=numbers.flatMap(n=>['A','B','C'].map(bin=>'order'+n+':'+bin));
  return {name:tool.name,
    description:'唯一参数名是 intent。订单改派用字符串 order 加阿拉伯数字订单号、英文冒号和箱号。暂停填 pause，明确继续填 resume，听不清、订单不存在或目标不明确填 unclear。',
    parameters:{...tool.parameters,properties:{intent:{type:'string',enum:[...choices,'pause','resume','unclear']}}}};
}

// The vocabulary names every addressable order, never the expected answer.
export async function listen({jpeg,pcm,start=performance.now(),scoped=false,orderNumbers},transport,unitMs=200){
  const declaration=orderNumbers?queueTool(orderNumbers):scoped?scopedTool:tool;
  const pi=createRuntime({plugins:[{id:'speech',label:'Voice control',tools:()=>[declaration]}]});
  const bytes=unitMs*32;
  if(!Buffer.isBuffer(pcm)||!pcm.length||pcm.length>32000*8)throw Error('Expected up to 8s of PCM');
  let next=Promise.withResolvers(),failure,candidate,finished=false,early=0,reviews=0;
  const closed=Promise.withResolvers();
  const voice=new Realtime({scope:orderNumbers?'robot-queue-voice':scoped?'robot-order-voice':'robot-voice',omni:true,quiet:true,unitMs,hz:1000/unitMs,transport,
    tools:pi.declarations,taskPrompt:orderNumbers?
      '请先完整听取语音。收到文字【语音结束】之前禁止调用工具。收到该标记后，在非语音槽用 robot_instruction 的 intent 参数报告订单和目标箱。':
      '听取接下来的语音。用户说完后，用 robot_instruction 报告指令。',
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
      finished=!orderNumbers&&offset+bytes>=pcm.length;
      voice.screenshot(jpeg,unit);
      await wait();
    }
    // Two end markers. A numbered order with a premature call gets one
    // final receipt reminder; the earlier arguments are never reused.
    // Never replay audio or supply the expected intent.
    const limit=orderNumbers&&early?12:8;
    for(let i=0;i<limit&&!candidate;i++){
      if(i%4===0){
        reviews++;
        const text=i===0&&orderNumbers?'【语音结束】现在调用 robot_instruction，报告完整的订单改派指令。':
          i===0?'语音已结束。现在调用 robot_instruction 报告刚才听到的指令。':
          i===4?'请回顾刚才的语音，调用 robot_instruction 一次。如无法确认，填 unclear。':
          '说话期间的调用已被拒绝，订单仍暂停。请根据完整语音，在非语音槽重新调用 robot_instruction，仅填 intent。无法确认填 unclear。';
        voice.post({type:'conversation.item.create',item:{type:'message',role:'system',
          content:[{type:'input_text',text}]}});
        finished=true;
      }
      voice.screenshot(jpeg);
      await wait();
    }
    // Some models emit the scope as the argument name. Reject that call.
    // Only a new, schema-valid call for the same instruction may proceed.
    let repair;
    if((scoped||orderNumbers) && candidate?.name===tool.name){
      const keys=Object.keys(candidate.args);
      const key=keys[0], bin=candidate.args[key];
      if(keys.length===1&&['A','B','C'].includes(bin)&&declaration.parameters.properties.intent.enum.includes(key+':'+bin)){
        repair=key+':'+bin;
        if(!voice.respond(candidate.id,{posted:false,status:'expected_intent_field'}))
          throw Error('Format rejection not posted');
        candidate=undefined;
        voice.post({type:'conversation.item.create',item:{type:'message',role:'system',
          content:[{type:'input_text',text:'参数名错误。只纠正格式，保持原语义。用唯一参数 intent，值为“范围:箱号”字符串，再调用一次 robot_instruction。无法确认填 unclear。'}]}});
        for(let i=0;i<4&&!candidate;i++){
          voice.screenshot(jpeg);
          await wait();
        }
        if(!candidate)throw Error('Missing corrected voice instruction');
      }
    }
    voice.sealInputs();
    if(!candidate){
      voice.end();
      await closed.promise;
      throw failure||Error('No spoken instruction after '+early+' early proposals');
    }
    const {intent}=await pi.dispatch({...candidate,model,signal:new AbortController().signal,execute:args=>{
      if(repair&&args.intent!==repair&&args.intent!=='unclear')throw Error('Voice correction changed intent');
      return args;
    }});
    if(!voice.respond(candidate.id,{posted:true,action:'robot_instruction'}))throw Error('Instruction rejected');
    voice.screenshot(jpeg);
    await wait();
    voice.end();
    const stats=await closed.promise;
    if(failure)throw failure;
    return {intent,early,reviews,frames:stats.accepted,...(scoped||orderNumbers?{formatRepairs:Number(!!repair)}:{})};
  }finally{voice.close()}
}
