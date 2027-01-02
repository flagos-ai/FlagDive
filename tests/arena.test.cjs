'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Realtime,model}=require('../FlagDive/solo/realtime.cjs');
const {tools,action}=require('../FlagDive/plugins/computer/live-input.cjs');

test('Live controls are fixed by operator capabilities and have no task input',()=>{
  const {InputGuard}=require('../FlagDive/plugins/computer/live-input.cjs');
  const expected=['click','move','drag','key','type','hold','release','finish'];
  for(const owl of [false,true]){
    const list=tools(owl);
    assert.deepEqual(list.map(t=>t.name),expected);
    assert.deepEqual(list.slice(1),tools().slice(1));
    for(const prompt of ['Type 123','拖动画面','Observe quietly','No keyboard']){
      assert.throws(()=>tools(prompt),/localization flag/);
    }
  }
  const q=new InputGuard();
  assert.throws(()=>action('watch',{}),/invalid input/);
  for(const text of ['a'.repeat(25),'\n','<script>','evil\0',';'])assert.throws(()=>action('type',{text}));
  assert.deepEqual(action('type',{text:'=1+2'}),{action:'type',text:'=1+2'});
  assert.throws(()=>action('hold',{control:'ctrl+w'}));
  assert.deepEqual(action('hold',{control:'z'}),{action:'hold',key:'z'});
  q.posted(action('hold',{control:'120,700'}));
  assert.throws(()=>q.check(action('move',{point:'120,700'}),{}),/pointer_already_there/);
  q.check(action('move',{point:'121,700'}),{});
  q.posted(action('drag',{start:'0,0',end:'302,401'}));
  assert.throws(()=>q.check(action('move',{point:'302,401'}),{}),/pointer_already_there/);
  q.check(action('click',{point:'302,401'}),{});
});

test('Arena maps both edges, refuses off-image guesses and shortcuts',()=>{
  assert.deepEqual(action('click',{point:'500, 500'}),{action:'click',at:[640,400]});
  assert.deepEqual(action('drag',{start:'0,0',end:'1000,1000'}),{action:'drag',at:[0,0],end:[1279,799]});
  for(const point of ['-1,0','1,1001','0,0,0','0.2,0.2','',{},null])assert.throws(()=>action('click',{point}));
  for(const key of ['Cmd+Q','Ctrl+W','F12','Alt','AB',''])assert.throws(()=>action('key',{key}));
  assert.equal(action('key',{key:'ArrowUp'}).key,'ArrowUp');
  assert.throws(()=>action('switch_app',{}));
  assert.throws(()=>action('click',{target:'supplied by locator only'}));
  assert.deepEqual(tools(true)[0].parameters.required,['target']);
  assert.deepEqual(tools()[0].parameters.required,['point']);
});

test('Arena has a dedicated tool, prompt, clock and service policy',t=>{
  const options={scope:'live-input',taskPrompt:'Opaque official prompt — '.repeat(38),hz:10,transport(){},
    tools:tools(),emit(){},onClose(){}};
  for(const bad of [{tools:[{name:'observe'}]},{tools:[{name:'request_plan'}]},{hz:5},
    {taskPrompt:''},{taskPrompt:undefined},{transport:null},{quiet:true},{unitMs:200,omni:true}]){
    assert.throws(()=>new Realtime({...options,...bad}));
  }
  for(const omni of [false,true]){
    let session,brief;
    const s=new Realtime({...options,omni,quiet:omni});
    t.after(()=>s.close());
    s.ws={readyState:1,bufferedAmount:0,send:line=>{const m=JSON.parse(line);if(m.session)session=m.session;else brief=m.item},terminate(){}};
    s.state='connecting';
    s.event({type:'session.created',session:{model}});
    if(omni)assert.ok(!session.instructions.includes(options.taskPrompt));
    else {
      assert.equal(session.instructions,undefined);
      assert.equal(session.tools.filter(t=>t.description.includes('User task part')).map(t=>t.description.split(/User task part [0-9]+:\n/)[1]).join(''),options.taskPrompt);
      assert.ok(session.tools.every(t=>Buffer.byteLength(t.description)<=512));
    }
    assert.equal(session.sglang.stack_frames,10);
    assert.equal(session.sglang.sampling?.force_listen_count,omni?601:undefined);
    assert.equal(Boolean(session.sglang.post_audio_instructions),omni);
    assert.deepEqual(session.tools.map(x=>x.name),['click','move','drag','key','type','hold','release','finish']);
    const granted={native_full_duplex:true,native_unit_ms:1000,supports_text_injection:omni,
      sampling_parameters:['force_listen_count'],input_image_format:{types:['image/jpeg'],max_stack_frames:10,max_frames_per_unit:10}};
    s.start=performance.now();
    s.event({type:'session.updated',session:{...session,model,sglang:{...session.sglang,granted},
      audio:{input:{format:{rate:16000}},output:{format:{rate:24000}}}}});
    if(omni)assert.deepEqual(brief,{type:'message',role:'user',content:[{type:'input_text',text:options.taskPrompt}]});
    else assert.equal(brief,undefined);
  }
});

test('a live call arriving six frames into the next unit cannot use those frames as evidence',t=>{
  const {DecisionFrames}=require('../FlagDive/plugins/computer/live-input.cjs');
  for(const omni of [false,true]){
    const views=new DecisionFrames(),calls=[];
    let current;
    const voice=new Realtime({scope:'live-input',taskPrompt:'Operate',hz:10,tools:tools(),transport(){},
      omni,quiet:omni,onClose(){},emit(){},onCall:()=>calls.push(views.bind(voice,current))});
    t.after(()=>voice.close());
    voice.state='ready';
    voice.ws={readyState:1,bufferedAmount:0,send(){},terminate(){}};
    for(let i=0;i<16;i++){
      current={serial:i+20,epoch:1};
      views.observe(current,i);
      voice.frames++;
      voice.event({type:'sglang.input_image.accepted'});
    }
    const tap=call_id=>voice.event({type:'response.function_call_arguments.done',call_id,
      name:'click',arguments:'{"point":"520,320"}'});
    tap('first');
    voice.event({type:'sglang.unit.done',unit_id:'unit_0',sglang:{media_time:{t_start_ms:0,duration_ms:1000}}});
    tap('second');
    assert.deepEqual(calls,[{unit:0,slot:9,serial:29},{unit:1,slot:15,serial:35}]);
  }
});

test('Unchanged screen limits a repeated key without assuming a goal or new target',()=>{
  const {InputGuard}=require('../FlagDive/plugins/computer/live-input.cjs');
  const guard=new InputGuard(),a={stamp:'a',epoch:1},b={stamp:'b',epoch:1};
  const cmd=action('key',{key:'1'});
  guard.record(cmd,a,a);
  guard.check(cmd,a);
  guard.record(cmd,a,a);
  assert.throws(()=>guard.check(cmd,a),/repeated_without_change/);
  guard.check(cmd,b);
  guard.check(action('key',{key:'2'}),a);
  guard.record(cmd,a,b);
  guard.check(cmd,a);
  assert.deepEqual(action('move',{point:'[500, 300]'}).at,[640,240]);
  assert.throws(()=>action('move',{point:'[500, 300'}));
});

test('Live Pi capacity is one pending proposal, retired on a changed, stale or cancelled view',async()=>{
  const {SerialActions}=require('../FlagDive/plugins/computer/serial.cjs');
  for(const mode of ['same','changed','stale','cancelled','expired']){
    const gate=Promise.withResolvers(),posted=[],refused=[];
    let frame={id:1,stamp:'a',epoch:2};
    const serial=new SerialActions({signal:new AbortController().signal,note(){},live:true,
      snapshot:()=>frame,refuse:id=>{refused.push(id)},
      execute:async id=>{posted.push(id);await gate.promise}});
    const running=serial.enqueue('a','key',{key:'a'});
    serial.enqueue('b','click',{point:'1,2'});
    serial.enqueue('c','move',{point:'3,4'});
    if(mode!=='stale')frame={...frame,id:2,stamp:mode==='changed'?'b':'a'};
    if(mode==='cancelled')serial.invalidate();
    if(mode==='expired')serial.queue[0].at-=501;
    gate.resolve();
    await running;
    assert.deepEqual(posted,mode==='same'?['a','b']:['a']);
    assert.deepEqual(refused,mode==='same'?['c']:['c','b']);
  }
});

test('Arena cutoff retires late proposals through drain without posting new results',()=>{
  const notes=[],wire=[];
  const s=new Realtime({scope:'live-input',taskPrompt:'Task',tools:tools(),transport(){},hz:10,
    onCall:()=>assert.fail('late action'),onClose(){},emit:type=>notes.push(type)});
  s.state='ready';
  s.ws={readyState:1,bufferedAmount:0,send:line=>wire.push(JSON.parse(line).type),terminate(){}};
  const late=id=>s.event({type:'response.function_call_arguments.done',name:'click',call_id:id,arguments:'{}'});
  s.sealInputs();
  late('one');
  s.end();
  late('two');
  assert.throws(()=>late('two'),/late proposal/);
  assert.deepEqual(wire,['sglang.input_audio.end']);
  assert.equal(notes.filter(x=>x==='tool.retired').length,2);
  s.close();
});

test('Alternating ineffective actions exhaust the same-scene budget',()=>{
  const {InputGuard}=require('../FlagDive/plugins/computer/live-input.cjs');
  const guard=new InputGuard(),frame={stamp:'flat',epoch:1};
  const a=action('key',{key:'1'}),b=action('move',{point:'309,210'});
  for(const cmd of [a,b,a,b]){
    guard.check(cmd,frame);
    guard.record(cmd,frame,frame);
  }
  assert.throws(()=>guard.check(a,frame),/repeated_without_change/);
  assert.throws(()=>guard.check(b,frame),/repeated_without_change/);
  guard.check(action('click',{point:'309,210'}),frame);
  guard.check(a,{...frame,stamp:'updated'});
});

test('sustained repetitions need unchanged observations and exact command history',()=>{
  const {InputGuard}=require('../FlagDive/plugins/computer/live-input.cjs');
  const serial={stamp:'still',epoch:0},other={stamp:'other',epoch:0};
  const seq=[...'acbfge'].map(key=>action('key',{key}));
  for(const mode of ['off','on','changed','gap','epoch','intermediate','unknown','evict']){
    const guard=new InputGuard({sustained:mode!=='off'});
    for(let i=0;i<4;i++){
      for(const c of seq){
        guard.check(c,serial);
        guard.record(c,serial,serial,false);
      }
    }
    if(mode==='gap')guard.resetSeries();
    if(mode==='changed')guard.record({action:'move',at:[3,4]},serial,serial,true);
    if(mode==='intermediate'){guard.observe(other);guard.observe(serial)}
    if(mode==='epoch')guard.observe({...serial,epoch:1});
    if(mode==='unknown')guard.record(seq[0],serial,null);
    if(mode==='evict')for(let i=0;i<32;i++)guard.record({action:'move',at:[i,0]},serial,serial,false);
    if(mode==='on'){
      for(const c of seq)assert.throws(()=>guard.check(c,serial),/repeated_without_change/);
      guard.check({action:'release'},serial);
      guard.check(seq[0],other);
      guard.check({action:'key',key:'h'},serial);
    }else guard.check(seq[0],serial);
    assert.ok(!JSON.stringify(guard).includes('"key"'));
  }
});

test('replay stops at the first additional possible veto and requires a closed trace',()=>{
  const {sustained}=require('./replay-reviews.cjs');
  const events=[{type:'capture',id:0,stamp:'scene',epoch:1},{type:'frame',capture_id:0}];
  for(let id=0;id<28;id++){
    events.push({type:'input.request',id,frame:0,action:'key',key:'asdfgh'[id%6],ms:25*id},
      {type:'input.posted',id},{type:'input.review',id,changed:false});
  }
  assert.throws(()=>sustained(events),/Incomplete trace/);
  events.push({type:'result'});
  assert.deepEqual(sustained(events),{prior:24,ms:600,action:'key'});
  events.splice(62,0,{type:'rtc.gap'});
  assert.equal(sustained(events),null);
});

test('recovery replay separates a result hint from a subsequent finish claim',()=>{
  const {recovery}=require('./replay-reviews.cjs');
  const events=[];
  for(let index=0;index<7;index++){
    const unit_id='unit_'+index;
    if(index>0&&index<=5)events.push({type:'tool.applied',id:'call'+(index-1),unit_id});
    if(index<=4){
      const id='call'+index,name='key';
      events.push({type:'tool_call',id,name,args:{key:'r'}},
        {type:'input.rejected',id,name,reason:'repeated_without_change'},
        {type:'tool_result',id,result:{posted:false,status:'repeated_without_change',
          ...(index===2?{review:'check_goal'}:{})}});
      if(index===2)events.push({type:'decision.review',id});
    }
    events.push({type:'unit.done',unit_id,index});
  }
  events.push({type:'pi.dispatch',name:'finish',id:'end'},
    {type:'tool_result',id:'end',result:{posted:true,action:'finish'}});
  assert.throws(()=>recovery(events),/Incomplete trace/);
  events.push({type:'result'});
  assert.deepEqual(recovery(events),{inline:2,confirmed:3,boundary:3,terminal:7});
  for(const type of ['rtc.gap','operator.cutoff','input.posted','finish.review']){
    assert.equal(recovery([...events.slice(0,-3),{type},...events.slice(-3)]).terminal,null,type);
  }
  assert.equal(recovery(events.filter(e=>e.type!=='tool.applied')).terminal,null);
  assert.equal(recovery(events.filter(e=>e.type!=='tool_result'||e.id!=='end')).terminal,null);
});

test('Revocation preserves a dispatched input when review was cut short',()=>{
  const {retirePending}=require('../FlagDive/plugins/computer/live-input.cjs');
  const results=[];
  const voice={calls:new Map([['a','waiting'],['b','waiting'],['c','waiting'],['d','applied']]),
    respond:(id,r)=>results.push([id,r])};
  retirePending(voice,new Set(['a']),'b');
  assert.deepEqual(results,[['a',{posted:true,status:'effect_unknown'}],
    ['b',{status:'posting_unknown'}],['c',{posted:false,status:'cancelled'}]]);
  const {receipt}=require('../FlagDive/solo/omni.cjs');
  assert.deepEqual(receipt(results[1][1]),{status:'posting_unknown'});
  assert.deepEqual(receipt(results[2][1]),{posted:false,status:'cancelled'});
});

test('Both live protocols preserve delivery uncertainty through the wire cutoff',t=>{
  const {retirePending}=require('../FlagDive/plugins/computer/live-input.cjs');
  for(const omni of [false,true]){
    const sent=[];
    const voice=new Realtime({scope:'live-input',taskPrompt:'Observe',hz:10,transport(){},
      tools:tools(),omni,emit(){},onCall(){},onClose(){}});
    t.after(()=>voice.close());
    voice.ws={readyState:1,bufferedAmount:0,send:line=>sent.push(JSON.parse(line)),terminate(){}};
    voice.state='ready';
    voice.event({type:'response.function_call_arguments.done',call_id:'a',name:'click',arguments:'{}'});
    voice.sealInputs();
    retirePending(voice,new Set(),'a');
    assert.equal(voice.respond('a',{posted:false,status:'cancelled'}),false);
    assert.equal(sent.length,1);
    assert.equal(sent[0].item.call_id,'a');
    assert.deepEqual(JSON.parse(sent[0].item.output),{status:'posting_unknown'});
  }
});

test('Changing the user instruction cannot change the live actor or its permissions',t=>{
  const requests=['Observe the highlighted card','PRESS Space, TAB, move, drag, hold, release',
    '在界面上找到文件，先等我说完','اكتب الرقم ثم توقف','Do not touch the keyboard.'];
  for(const owl of [false,true])for(const omni of [false,true]){
    const schemas=requests.map(taskPrompt=>{
      let config;
      const s=new Realtime({scope:'live-input',taskPrompt,hz:10,transport(){},omni,quiet:omni,
        tools:tools(owl),emit(){},onClose(){}});
      t.after(()=>s.close());
      s.ws={readyState:1,bufferedAmount:0,send:line=>{config=JSON.parse(line).session},terminate(){}};
      s.state='connecting';
      s.event({type:'session.created',session:{model}});
      if(!omni){
        // Legacy text transport is the only variable field in session.update.
        let wire='';
        for(const tool of config.tools){
          const [description,part]=tool.description.split(/\nUser task part [0-9]+:\n/);
          if(part)wire+=part;
          tool.description=description;
        }
        assert.equal(wire,taskPrompt);
      }
      return config;
    });
    for(const schema of schemas.slice(1))assert.deepEqual(schema,schemas[0]);
  }
});
