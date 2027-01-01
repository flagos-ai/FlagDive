'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {EventEmitter}=require('node:events');
const {model}=require('../FlagDive/solo/realtime.cjs');
const {pairs,probe}=require('../benchmarks/cue-probe.cjs');

test('Only the PCM carries the spoken target. Paired controls keep the exact same brief',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'fd-cues-'));
  t.after(()=>fs.rmSync(root,{recursive:true}));
  const fixtures=Array.from({length:8},(_,i)=>({kind:i%2?'tone':'speech',key:String(i),offset:1200,length:300}));
  fs.writeFileSync(path.join(root,'pairs.json'),JSON.stringify({pairs:fixtures}));
  const audio=Buffer.alloc(160000);
  audio[1200*32]=1;
  fixtures.forEach((_,i)=>fs.writeFileSync(path.join(root,i+'.pcm'),audio));
  const trials=[...pairs(root)];
  assert.equal(trials.length,32);
  assert.equal(new Set(trials.filter(x=>x.kind==='speech').map(x=>x.brief)).size,1);
  for(let i=0;i<8;i++){
    const group=trials.filter(t=>t.pair===i);
    assert.equal(new Set(group.map(t=>t.brief)).size,1);
    assert.equal(new Set(group.map(t=>[t.present,t.quiet].join())).size,4);
    for(const trial of group){
      assert.equal(trial.brief.includes(trial.key),trial.kind==='tone');
      assert.equal(trial.pcm.some(Boolean),trial.present);
    }
  }
  audio[0]=1;
  fs.writeFileSync(path.join(root,'0.pcm'),audio);
  assert.throws(()=>[...pairs(root)],/Invalid cue/);
});

test('A late proposal gets one negative receipt and extra proposals during drain stay retired',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let now=0,frames=0,packets=0;
  t.mock.method(performance,'now',()=>now);
  const ws=new EventEmitter(),receipts=[];
  const fire=(type,data={})=>ws.emit('message',JSON.stringify({type,...data}),false);
  const send=line=>{
    const e=JSON.parse(line);
    if(e.item?.call_id)receipts.push(e.item);
    if(e.type==='session.update'){
      const granted={native_full_duplex:true,native_unit_ms:1000,tool_result_receipts:true,
        supports_text_injection:true,sampling_parameters:['force_listen_count'],
        input_image_format:{types:['image/jpeg'],max_stack_frames:10,max_frames_per_unit:10}};
      queueMicrotask(()=>fire('session.updated',{session:{...e.session,model,sglang:{...e.session.sglang,granted},
        audio:{input:{format:{rate:16000}},output:{format:{rate:24000}}}}}));
    }
    if(e.type==='rtc.sample'){frames++;queueMicrotask(()=>fire('sglang.input_image.accepted'))}
    if(e.type==='input_audio_buffer.append'){
      const seq=packets++;
      queueMicrotask(()=>{
        fire('sglang.input_audio.accepted',{seq,accepted_end_ms:20*(seq+1)});
        if((seq+1)%50)return;
        const unit=Math.floor(seq/50),unit_id='unit_'+unit;
        if(unit===5){
          const item={type:'function_call_output',call_id:'call_4',status:'completed'};
          fire('conversation.item.added',{item});
          fire('conversation.item.done',{item,sglang:{unit_id}});
        }
        if(unit>=4)fire('response.function_call_arguments.done',{call_id:'call_'+unit,name:'key',arguments:'{"key":"3"}'});
        fire('sglang.unit.done',{unit_id,sglang:{media_time:{t_start_ms:unit*1000,duration_ms:1000}}});
      });
    }
    if(e.type==='sglang.input_audio.end')queueMicrotask(()=>fire('sglang.input_audio.drained',
      {consumed_ms:packets*20,accepted_end_ms:packets*20}));
    if(e.type==='session.close')queueMicrotask(()=>fire('session.closed'));
  };
  Object.assign(ws,{readyState:1,bufferedAmount:0,terminate(){},close(){ws.emit('close')},send});
  const done=probe('neutral',{brief:'Wait',quiet:true,pcm:Buffer.alloc(160000)},()=>ws);
  fire('session.created',{session:{model}});
  for(;now<6200;now+=20){await Promise.resolve();t.mock.timers.tick(20)}
  const row=await done;
  assert.deepEqual([frames,packets,row.applied,row.retired,row.errors],[60,300,1,1,0]);
  assert.equal(row.calls.length,1);
  assert.deepEqual(receipts.map(r=>JSON.parse(r.output)),[{posted:false,status:'dry_run'}]);
});
