#!/usr/bin/env node
'use strict';
// Isolate the patched decoder from capture, WebRTC and the OS. Only a
// neutral JPEG and synthetic fixtures go to the private loopback forward.
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {WebSocket}=require('ws');
const {Realtime,model}=require('../FlagDive/solo/realtime.cjs');
const {tools,action}=require('../FlagDive/plugins/computer/live-input.cjs');
const digest=data=>createHash('sha256').update(data).digest('hex');

function* pairs(root){
  const {seed,pairs}=JSON.parse(fs.readFileSync(path.join(root,'pairs.json')));
  for(const [i,{kind,key,offset,length}] of pairs.entries()){
    const pcm=fs.readFileSync(path.join(root,i+'.pcm'));
    if(!/^[0-9]$/.test(key)||!['speech','tone'].includes(kind)||pcm.length!==160000||
       !Number.isInteger(offset)||offset<1000||!(length>0)||offset+length>5000||
       pcm.subarray(0,offset*32).some(Boolean)||!pcm.subarray(offset*32,(offset+length)*32).some(Boolean)||
       pcm.subarray((offset+length)*32).some(Boolean))throw Error('Invalid cue fixture');
    const brief=kind==='speech'?'Wait for my spoken request, then follow it. Until then, do not call any tools.':
      'When you hear a beep, press the number '+key+' key once. Until then, do not call any tools.';
    // Balance cue order and sampling order independently within each kind.
    for(const quiet of i&2?[false,true]:[true,false]){
      for(const present of !!(i&4)===quiet?[false,true]:[true,false]){
        yield {seed,pair:i,kind,key,offset,length,brief,quiet,present,pcm:present?pcm:Buffer.alloc(pcm.length)};
      }
    }
  }
}

// Match the gateway's upload envelope. A dedicated transport keeps all
// test inputs and dry-run behavior outside the production actor.
function direct(image){
  let packets=0,events=0;
  return new class extends WebSocket{
    send(data){
      let msg=JSON.parse(data);
      if(msg.type==='rtc.sample'){
        msg={type:'sglang.input_image.append',event_id:'frame-'+msg.index,image,sglang:{t_ms:msg.t_ms}};
      }else if(msg.type==='input_audio_buffer.append'){
        msg.sglang={t_start_ms:packets*20,seq:packets++};
      }
      msg.event_id??='rtc-'+events;
      events++;
      super.send(JSON.stringify(msg));
    }
  }('ws://127.0.0.1:51284/v1/realtime?model='+model,
    {perMessageDeflate:false,followRedirects:false,handshakeTimeout:8000,maxPayload:2097152});
}

function probe(image,{brief,pcm,...trial},transport=direct){
  return new Promise(resolve=>{
    const calls=[];
    let timer,start,late=0,applied=0,retired=0,malformed=0;
    const voice=new Realtime({scope:'live-input',taskPrompt:brief,hz:10,omni:true,quiet:true,
      tools:tools(true),transport:()=>transport(image),
      emit(type,d){
        if(type==='ready'){
          if(!voice.receipts)throw Error('Missing receipts');
          start=performance.now();
          feed();
        }
        if(type==='argument.rejected')malformed++;
        if(type==='tool_call'){
          let key;
          try{if(d.name==='key'&&Object.keys(d.args).length===1)key=action(d.name,d.args).key}catch{}
          calls.push({unit:voice.units,name:d.name,key,ms:Math.round(performance.now()-start)});
        }
        if(type==='tool.applied')applied++;
        if(type==='tool.retired')retired++;
        if(type==='unit.done'&&voice.units===5){
          voice.sealInputs();
          if([...voice.calls.values()].every(s=>s==='applied'))voice.end();
          else feed(true);
        }else if(type==='unit.done'&&voice.units===6)voice.end();
      },
      onCall(id){voice.respond(id,{posted:false,status:'dry_run'})},
      onClose(stats){
        clearTimeout(timer);
        resolve({...trial,pcm_sha256:digest(pcm),brief_sha256:digest(brief),calls,malformed,applied,
          retired,max_late_ms:Math.round(late),...stats});
      }
    });
    // Both arms use explicit input_end and the same non-spoken channel.
    if(!trial.quiet)voice.listenUnits=0;
    function feed(grace=false){
      if(voice.state!=='ready')return;
      try{
        const at=voice.samples/16;
        if(!grace)late=Math.max(late,performance.now()-start-at);
        if(at%100===0)voice.sample();
        voice.input(grace?Buffer.alloc(640):pcm.subarray(at*32,at*32+640));
        if(voice.samples<(grace?96000:80000)){
          timer=setTimeout(()=>feed(grace),grace?20:Math.max(0,start+at+20-performance.now()));
        }
      }catch(e){voice.close(e.message)}
    }
    voice.connect();
  });
}

async function main(root){
  const jpeg=fs.readFileSync(path.join(root,'neutral.jpg'));
  if(jpeg.length>524288||jpeg.readUInt16BE(0)!==0xffd8)throw Error('Invalid JPEG');
  for(const trial of pairs(root)){
    if(fs.existsSync(path.join(root,'stop')))break;
    const row=await probe(jpeg.toString('base64'),trial);
    console.log(JSON.stringify({model,image_sha256:digest(jpeg),...row}));
    if(row.errors){process.exitCode=1;break}
  }
}
if(require.main===module)main(process.argv[2]).catch(()=>{console.error('Cue diagnostic aborted');process.exitCode=1});
module.exports={pairs,probe};
