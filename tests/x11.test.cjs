'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {tools,command,receipt}=require('../FlagDive/plugins/computer/x11.cjs');
const {runPixels,lowLevel}=require('../FlagDive/plugins/computer/pixels.cjs');

test('X11 input has no semantic, clipboard, delegation or application shortcuts',()=>{
  assert.deepEqual(tools().map(t=>t.name),['click','switch_app','type','key','finish']);
  assert.doesNotMatch(JSON.stringify(tools()),/杭州|城市|浏览器|\.txt|AX|DOM|clipboard|select|delegate|enum/);
  assert.deepEqual(command('click',{point:'0,1000'}),{action:'click',x:0,y:1000});
  assert.deepEqual(command('switch_app',{}),{action:'key',key:'alt+tab'});
  for(const key of ['ctrl+s','ctrl+a','ctrl+z','backspace'])
    assert.equal(command('key',{key}).key,key);
  for(const key of ['ctrl+v','ctrl+l','ctrl+alt+t','cmd+s','alt+f2','enter'])
    assert.throws(()=>command('key',{key}));
  assert.throws(()=>lowLevel('key',{key:'ctrl+s'}));
  for(const point of ['0, 1001','0,-1','0.2,5','1,2,3','0,3\nctrl+s','missing',null,5])
    assert.throws(()=>command('click',{point}));
  for(const text of ['','aa\nbb','\x00','a'.repeat(65),'$(test)'])assert.throws(()=>command('type',{text}));
  assert.deepEqual(command('type',{text:'0123'}),{action:'type',text:'0123'});
  assert.deepEqual(Object.keys(receipt('click',false)).sort(),['action','posted','request','window_changed']);
  assert.equal(receipt('key',false,true).posted,false);
});

test('X11 rejects auxiliary routes before connecting',async()=>{
  for(const option of [{observe:()=>{}},{recover:true},{interruption:{}},{scoped:{}},{cuePCM:Buffer.from('x')}]){
    await assert.rejects(runPixels({x11:{executable:'/unused'},...option}),/video-only/);
  }
});

test('X11 separates the speech stream from real calls even for interleaved responses',()=>{
  const {Realtime}=require('../FlagDive/solo/realtime.cjs');
  const log=[],calls=[],speech=[];
  const voice=new Realtime({scope:'pixels',tools:tools(),emit:(type,e)=>log.push({type,...e}),
    onSpeech:e=>speech.push(e),onCall:(...args)=>calls.push(args)});
  voice.state='ready';
  const text=delta=>voice.event({type:'response.output_audio_transcript.delta',
    event_id:'event',response_id:'r1',item_id:'msg',delta});
  text('好<fun');
  voice.event({type:'response.function_call_arguments.done',response_id:'r2',call_id:'native',
    name:'switch_app',arguments:'{}'});
  text('ction name="computer"><param name="action">ctrl+s</param></function>');
  voice.event({type:'response.output_audio_transcript.done',response_id:'r1',transcript:'ctrl+s'});
  voice.event({type:'response.done',response:{id:'r1',status:'completed',output:[{type:'message'}]}});
  assert.equal(log.find(e=>e.type==='transcript.markup').response_id,'r1');
  assert.equal(log.find(e=>e.type==='tool_call').response_id,'r2');
  assert.deepEqual(calls,[['native','switch_app',{}]]);
  assert.equal(speech.map(e=>e.delta).join(''),'好');
  assert.doesNotMatch(JSON.stringify([log,speech]),/ctrl\+s|<fun/);
});

test('channel counters preserve legacy ambiguity, suppressed events and real calls',()=>{
  const {channels}=require('../scripts/x11/channels.cjs');
  const stats=channels([
    {type:'text',text:'<function name="click">hidden'},
    {type:'text',response_id:'a',text:'{"name":'},
    {type:'text',response_id:'a',text:'"computer","arguments":{}' },
    {type:'wire',kind:'response.done',response_id:'a',output_types:['message']},
    {type:'transcript.markup',response_id:'b',format:'xml'},
    {type:'wire',kind:'response.function_call_arguments.done',response_id:'b'},
    {type:'wire',kind:'response.done',response_id:'b',output_types:['message','function_call']},
    {type:'tool.applied'},{type:'wire',kind:'error',error_code:'invalid_function_call'}
  ]);
  assert.deepEqual(stats,{calls:1,invalid:1,ack:1,posted:0,formats:['json','xml'],
    unbound:true,taggedResponses:2,messageOnly:1});
});
