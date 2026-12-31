'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createScoped}=require('../FlagDive/plugins/computer/scoped.cjs');
const {Recovery,ActionFeedback}=require('../third_party/desktop-feedback/history.cjs');
const {Realtime}=require('../FlagDive/solo/realtime.cjs');

test('navigation recovery distinguishes the same action reaching a different view',()=>{
  const r=new Recovery();
  r.record('A','focus','B');
  r.record('A','focus','C');
  assert.equal(r.avoids('A','focus'),false);
  assert.ok(r.record('A','focus','B'));
  assert.ok(r.avoids('A','focus'));
  assert.equal(r.avoids('B','focus'),false);
  for(let i=0;i<40;i++)r.record('A',String(i),'B');
  assert.equal(r.attempts.length,12);
});

test('feedback retirement requires a matching call ID',()=>{
  const f=new ActionFeedback();
  for(let i=1;i<=6;i++)assert.equal(f.offer(String(i),'focus').version,i);
  assert.equal(f.acknowledge('missing'),undefined);
  assert.equal(f.notes.length,6);
  assert.equal(f.acknowledge('3'),3);
  assert.equal(f.notes.length,3);
  f.acknowledge('1');
  assert.equal(f.seen,3);
});

async function fixture(t,rank,terminal,observations,boundWrite=false,utterance,save=false,formatRepair=false,formattingSpeech){
  let now=0,serial=0;
  const state={value:'',app:'web',events:[],log:[]};
  t.mock.method(performance,'now',()=>now);
  t.mock.method(require('node:timers/promises'),'setTimeout',async ms=>{now+=ms});
  const key=require.resolve('../FlagDive/plugins/computer/scoped.cjs');
  delete require.cache[key];
  const {createScoped}=require(key);
  const ac=new AbortController();
  t.after(()=>{ac.abort();delete require.cache[key]});
  const targets={
    ...(observations?{second:{scope:'second',app:'second',path:'/lab/two',pin:{pid:4,number:14}}}:{}),
    web:{scope:'web',app:'browser',path:'/lab/page',pin:{pid:2,number:12}},
    editor:{scope:'editor',app:save?'com.apple.TextEdit':'edit',save,path:'/lab/new',pin:{pid:3,number:13},initial:'',write:true}
  };
  const plus=await createScoped({root:'/lab',targets,signal:ac.signal,rank,terminal,boundWrite,utterance,formatRepair,formattingSpeech,note:(k,e)=>state.events.push({k,...e}),
    sample(){
      const app=state.drift?'wrong':state.app;
      const frame={id:now,app,stamp:app,epoch:1,captured:now};
      return {frame,shown:frame};
    },
    session:{close(){},async invoke(_,r){
      const editable=r.app==='edit'||r.app==='com.apple.TextEdit',target=editable?'editor':r.app==='second'?'second':'web';
      state.log.push(r.action);
      if(r.action==='focus')state.app=target;
      if(r.action==='type'&&!state.refuse)state.value=r.text;
      const text=editable?state.value:observations?.[target]??'visible';
      if(r.action==='save'&&state.saveFailure)throw Error('Uncertain save');
      return {ok:true,...(r.action==='save'?{pressed:true,saved:true}:{}),...r,text,window:state.changed?'wrong':r.window,front:state.app===target,
        elements:[{id:'x',role:editable?'AXTextArea':'AXStaticText',editable,text}]};
    }}});
  state.call=(n,a)=>plus.dispatch(String(++serial),n,a,'test');
  return {state,plus,ac};
}

test('a private decision can suggest a route but cannot write or decide again after verification',async t=>{
  let queries=0;
  const {state}=await fixture(t,async input=>{
    queries++;
    assert.doesNotMatch(JSON.stringify(input),/visible|\/lab|draft text/);
    return 'hint';
  });
  const receipt=await state.call('focus',{target:'web'});
  assert.match(receipt.request,/hint/);
  assert.equal(state.value,'');
  await state.call('type',{target:'editor',text:'draft text'});
  assert.equal(queries,1);
  assert.equal(state.value,'draft text');
});

test('window drift invalidates a pending route suggestion',async t=>{
  const {state}=await fixture(t,async()=>{state.drift=true;return 'unsafe'});
  await assert.rejects(state.call('focus',{target:'web'}),/Foreground changed/);
  assert.equal(state.value,'');
});

test('the scoped wire has no privileged paths or enums, Pi still enforces grants',async t=>{
  const {state,plus}=await fixture(t);
  assert.doesNotMatch(JSON.stringify(plus.tools),/enum|\/lab|open_text|request_plan/);
  assert.throws(()=>new Realtime({tools:[{name:'request_plan'}],scope:'scoped'}),/policy/);
  assert.equal((await state.call('focus',{target:'unknown'})).posted,false);
  assert.equal((await state.call('type',{target:'web',text:'test'})).posted,false);
  assert.equal(state.log.length,0);
});

test('an explicit type call checks video after focus and reads back one native write',async t=>{
  const {state,plus}=await fixture(t);
  const result=await state.call('type',{target:'editor',text:'user value'});
  assert.equal(result.status,'verified');
  assert.equal(result.history.web,'visible');
  assert.equal(state.value,'user value');
  assert.equal(plus.written,'1');
  assert.deepEqual(state.events.filter(e=>e.k.startsWith('scoped.focus')).map(e=>e.k),
    ['scoped.focus.submit','scoped.focus.sent','scoped.focus.observed']);
  assert.equal(state.events.filter(e=>e.k==='pi.dispatch').length,1);
  await assert.rejects(state.call('type',{target:'editor',text:'again'}));
  assert.equal(state.log.filter(x=>x==='type').length,1);
});

test('drift, user edits and unknown write results never trigger a replacement write',async t=>{
  const {state}=await fixture(t);
  await state.call('focus',{target:'web'});
  state.drift=true;
  await assert.rejects(state.call('focus',{target:'editor'}),/Foreground changed/);
  state.drift=false;
  state.value='external';
  await assert.rejects(state.call('type',{target:'editor',text:'x'}));
  assert.ok(!state.log.includes('type'));
});

test('failed native readback blocks subsequent dispatch',async t=>{
  const {state}=await fixture(t);
  state.refuse=true;
  await assert.rejects(state.call('type',{target:'editor',text:'value'}));
  await assert.rejects(state.call('type',{target:'editor',text:'again'}));
  assert.equal(state.log.filter(x=>x==='type').length,1);
});

test('B+ receipts suggest unused grants and drop them after observation',()=>{
  const {progress}=require('../FlagDive/plugins/computer/scoped.cjs');
  const targets={left:{openText:['private.txt']},right:{},editor:{write:true}};
  const visited=new Map([['left','untrusted content']]);
  const before=progress(targets,visited,'left');
  assert.match(before,/open_text/);
  assert.match(before,/right/);
  assert.doesNotMatch(before,/private|untrusted|editor/);
  visited.set('source','visible');
  visited.set('right','visible');
  const after=progress(targets,visited,'left');
  assert.doesNotMatch(after,/open_text|focus|visible/);
  assert.match(after,/type/);
});

test('speech-time scope can only read an already active grant',async t=>{
  const {state,plus}=await fixture(t);
  const call=(id,name,args)=>plus.dispatch(id,name,args,'test',{readOnly:true});
  assert.equal(plus.canRead('focus',{target:'web'}),true);
  assert.equal(plus.canRead('focus',{target:'editor'}),false);
  assert.equal(plus.canRead('type',{target:'web'}),false);
  assert.equal(plus.canRead('open_text',{id:'only'}),false);
  const view=await call('a','focus',{target:'web'});
  assert.equal(view.status,'read');
  await assert.rejects(call('b','focus',{target:'editor'}));
  await assert.rejects(call('c','type',{target:'editor',text:'blocked'}));
  assert.deepEqual(state.log,['readback']);
});

test('direct prompting changes descriptions only and cannot combine with a ranker',async()=>{
  const {declarations,createScoped}=require('../FlagDive/plugins/computer/scoped.cjs');
  const targets={documents:{openText:['private.md']},blank:{write:true}};
  const plain=declarations(targets),direct=declarations(targets,true);
  const schema=({name,parameters})=>({name,parameters});
  assert.deepEqual(plain.map(schema),direct.map(schema));
  assert.ok(direct.every((d,i)=>d.description.length<plain[i].description.length));
  assert.doesNotMatch(JSON.stringify(direct),/private\.md/);
  await assert.rejects(createScoped({targets,direct:true,rank:async()=>{},session:{}}),/cannot use a ranker/);
});

test('a scoped document write never implicitly starts a second plugin',async t=>{
  const calls=[];
  const terminal={...require('../bench/reconcile/report.cjs').terminal('/lab',()=>{}),
    async run(pages){calls.push(pages);return {ok:true}}};
  const {state,plus}=await fixture(t,undefined,terminal);
  const name='write_and_export_pptx';
  const typed=await state.call('type',{target:'editor',text:'draft text'});
  assert.equal(typed.status,'verified');
  assert.equal(plus.written,undefined);
  assert.equal((await state.call('type',{target:'editor',text:'again'})).posted,false);
  assert.equal(state.value,'draft text');
  assert.equal(calls.length,0);
  assert.equal((await state.call(name,{slides:'2|Title|other text'})).ok,true);
  assert.equal(calls[0][0].body,'other text');
  assert.equal(plus.written,'3');
  assert.deepEqual(state.events.filter(e=>e.k==='pi.dispatch').map(e=>e.plugin),['computer','keynote']);
  await assert.rejects(state.call(name,{slides:'2|Title|other text'}));
  assert.equal(calls.length,1);
});
test('changed draft prevents a terminal plugin from switching apps',async t=>{
  const terminal={...require('../bench/reconcile/report.cjs').terminal('/lab',()=>{}),
    async run(){assert.fail('must not launch')}};
  const {state}=await fixture(t,undefined,terminal);
  await state.call('type',{target:'editor',text:'draft text'});
  state.value='user adjustment';
  await assert.rejects(state.call('write_and_export_pptx',{slides:'2|Title|Body'}),/Foreground changed/);
  assert.equal(state.events.some(e=>e.k==='terminal.submit'),false);
});

test('only observed tables get a read-only comparison and new observations invalidate it',async t=>{
  const data={web:'ID,Min\n7,66\n3,21',second:'ID,Max\n3,41\n7,66'};
  const {state}=await fixture(t,null,null,data);
  const read=target=>state.call('focus',{target});
  assert.equal((await read('web')).comparison,undefined);
  const paired=await read('second');
  assert.equal(paired.history.web,data.web);
  assert.equal(Object.keys(paired).at(-1),'request');
  assert.match(paired.request,/尚未写入.*type.*editor/);
  assert.doesNotMatch(paired.request,/Min|Max|21|41/);
  assert.equal(paired.elements[0].text,data.second);
  assert.match(paired.comparison,/不同 1 行\n3 \| 21 \| 41/);
  data.web='ID,Min\n7,66\n3,21\n'+'9'.repeat(140);
  assert.equal((await read('web')).comparison,undefined);
  assert.equal(state.log.includes('type'),false);
  assert.equal(state.events.filter(e=>e.k==='scoped.comparison').length,1);
});

test('single-file affordance does not expose file names or force a call for arbitrary windows',()=>{
  const {declarations}=require('../FlagDive/plugins/computer/scoped.cjs');
  const describe=files=>JSON.stringify(declarations({folder:{openText:files}}));
  assert.match(describe(['secret.txt']),/先发起工具调用/);
  assert.doesNotMatch(describe(['secret.txt']),/secret/);
  assert.doesNotMatch(describe(['secret.txt','second.txt']),/先发起工具调用/);
});

test('leaving a folder is not evidence that the source was read',()=>{
  const {progress}=require('../FlagDive/plugins/computer/scoped.cjs');
  const targets={folder:{openText:['data.txt']},web:{},dest:{write:true}};
  const seen=new Map([['folder','data.txt'],['web','visible']]);
  const reminder=progress(targets,seen,'web');
  assert.match(reminder,/focus 回 folder/);
  assert.match(reminder,/open_text/);
  assert.doesNotMatch(reminder,/直接 type|data.txt/);
  seen.set('source','contents');
  assert.match(progress(targets,seen,'web'),/直接 type/);
});

test('unranked observation and confirmed write expose distinct task states',async t=>{
  const {state}=await fixture(t);
  const observed=await state.call('focus',{target:'web'});
  assert.equal(observed.status,'read');
  assert.equal(observed.pending,'write');
  assert.match(observed.request,/静默.*type.*editor/);
  const typed=await state.call('type',{target:'editor',text:'chosen'});
  assert.equal(typed.pending,undefined);
  assert.equal(typed.status,'verified');
  assert.equal(state.log.filter(a=>a==='type').length,1);
});

test('binding can omit the single pinned blank destination but never supplies the body',async t=>{
  const {state,plus}=await fixture(t,null,null,null,true);
  const tool=plus.tools.find(e=>e.name==='type');
  assert.deepEqual(tool.parameters.required,['text']);
  assert.deepEqual(Object.keys(tool.parameters.properties),['text']);
  assert.match(tool.description,/editor/);
  assert.equal((await state.call('type',{target:'web',text:'wrong'})).posted,false);
  assert.equal((await state.call('type',{})).posted,false);
  assert.equal(state.log.length,0);
  const receipt=await state.call('type',{text:'By model'});
  assert.equal(receipt.target,'editor');
  assert.equal(state.value,'By model');
  assert.equal(state.log.filter(k=>k==='type').length,1);
});

test('binding fails closed on missing pins, nonempty or multiple editors',async()=>{
  const valid={write:true,pin:{pid:1,number:1},initial:''};
  for(const targets of [{},{a:valid,b:valid},{a:{...valid,pin:null}},{a:{...valid,initial:'old'}}]){
    await assert.rejects(createScoped({targets,boundWrite:true,session:{}}),/one pinned blank/);
  }
});

async function mismatched(t){
  const data={web:'ID,Min\n7,66\n3,21',second:'ID,Max\n3,41\n7,32'};
  const f=await fixture(t,null,null,data,true,()=> '不同的按ID升序写ID和Max用英文逗号');
  const {state,plus}=f;
  await state.call('focus',{target:'web'});plus.ack('1');
  const evidence=await state.call('focus',{target:'second'});plus.ack('2');
  assert.equal(evidence.pending,'write');
  const first=await state.call('type',{text:'3,41'});
  assert.equal(first.status,'needs_revision');
  assert.equal(plus.written,undefined);
  assert.equal(state.log.at(-1),'readback');
  assert.doesNotMatch(first.request,/3,41|7,32/);
  return {...f,data};
}

test('repair requires an ACK and a fresh verified proposal, then closes after one change',async t=>{
  const {state,plus}=await mismatched(t);
  const good={text:'3,41,7,32'};
  assert.equal((await state.call('type',good)).posted,false);
  plus.ack('3');
  assert.equal((await state.call('focus',{target:'web'})).posted,false);
  assert.equal((await state.call('type',{text:'3,41,7,66'})).posted,false);
  assert.equal(state.value,'3,41');
  const last=await state.call('type',good);
  assert.equal(last.status,'verified');
  assert.equal(state.value,good.text);
  assert.equal(state.events.filter(e=>e.k==='scoped.review').at(-1).prior,'3');
  await assert.rejects(state.call('type',good),/Unverified input/);
  assert.equal(state.log.filter(a=>a==='type').length,2);
});
for(const drift of ['draft','source','focus','cancel'])test('no correction on '+drift+' drift',async t=>{
  const {state,plus,data,ac}=await mismatched(t);
  plus.ack('3');
  if(drift==='draft')state.value='user change';
  if(drift==='focus')state.drift=true;
  if(drift==='source')data.web+='\n8,42';
  if(drift==='cancel')ac.abort();
  await assert.rejects(state.call('type',{text:'3,41,7,32'}));
  assert.equal(state.log.filter(a=>a==='type').length,1);
});

async function saveFixture(t,transcript='不同的按ID升序写ID和Max用英文逗号',formatRepair=false){
  const data={web:'ID,Min\n7,66\n3,21',second:'ID,Max\n3,41\n7,32'};
  const f=await fixture(t,null,null,data,true,()=>transcript,true,formatRepair);
  const {state,plus}=f;
  await state.call('focus',{target:'web'});plus.ack('1');
  const pair=await state.call('focus',{target:'second'});plus.ack('2');
  assert.equal(Object.keys(pair)[0],'pending');
  assert.equal(pair.pending,'write');
  assert.equal(pair.request.includes('type'),true);
  assert.equal(plus.tools.some(t=>t.name==='save'),false);
  return f;
}

test('save only the corrected text, through the same Pi dispatch',async t=>{
  const {state,plus}=await saveFixture(t);
  assert.equal((await state.call('type',{text:'3,41'})).status,'needs_revision');
  assert.equal(state.log.includes('save'),false);
  plus.ack('3');
  await state.call('type',{text:'3,41,7,32'});
  assert.equal(state.log.filter(a=>a==='save').length,1);
  assert.deepEqual(state.events.filter(e=>e.id==='4'&&/^(scoped.review|save\.|scoped.receipt)/.test(e.k)).map(e=>e.k),
    ['scoped.review','save.submit','save.confirmed','scoped.receipt']);
  assert.equal(state.events.at(-2).id,'4');
  assert.equal(plus.written,'4');
});

test('never actively save an unchecked draft',async t=>{
  const {state}=await saveFixture(t,'');
  await state.call('type',{text:'3,41'});
  assert.equal(state.log.includes('save'),false);
  assert.equal(state.events.find(e=>e.k==='scoped.review').checked,false);
});

test('a missing save receipt blocks all retries and later edits',async t=>{
  const {state,plus}=await saveFixture(t);
  state.saveFailure=true;
  await assert.rejects(state.call('type',{text:'3,41,7,32'}));
  assert.equal(plus.written,undefined);
  await assert.rejects(state.call('type',{text:'3,41,7,32'}));
  assert.equal(state.log.filter(a=>a==='save').length,1);
  assert.equal(state.log.filter(a=>a==='type').length,1);
  assert.equal(state.events.some(e=>e.k==='save.confirmed'),false);
});

test('a rejected multiline proposal gives a precise fresh decision request before any edit',async t=>{
  const {state,plus}=await saveFixture(t);
  for(const sep of ['\n','\\n']){
    const rejected=await state.call('type',{text:'3,41'+sep+'7,32'});
    assert.equal(rejected.posted,false);
    assert.equal(rejected.pending,'revise');
    assert.match(rejected.request,/type.*2 组/);
    assert.doesNotMatch(rejected.request,/41|32/);
    assert.equal(plus.written,undefined);
    assert.equal(state.log.includes('type'),false);
    assert.equal(state.log.includes('save'),false);
  }
  assert.equal((await state.call('type',{text:'3,41,7,32'})).status,'verified');
  assert.equal(state.log.filter(a=>a==='save').length,1);
});

test('an invalid repair keeps the draft and asks for the recognized separator without supplying an answer',async t=>{
  const {state,plus}=await saveFixture(t);
  await state.call('type',{text:'3,41'});
  plus.ack('3');
  const response=await state.call('type',{text:'3,41 7,32'});
  assert.equal(response.posted,false);
  assert.equal(response.pending,'revise');
  assert.match(response.request,/分隔符「,」/);
  assert.doesNotMatch(response.request,/41|32/);
  assert.equal(state.value,'3,41');
  assert.equal(state.log.includes('save'),false);
  assert.equal((await state.call('type',{text:'3,41,7,32'})).status,'verified');
  assert.equal(state.log.filter(a=>a==='type').length,2);
  assert.equal(state.log.filter(a=>a==='save').length,1);
});

test('only fresh, value-preserving, checked pair spacing may be formatted',async t=>{
  const {state,plus}=await saveFixture(t,undefined,true);
  await state.call('type',{text:'3,41'});
  plus.ack('3');
  for(const text of ['3,41 7,99','7,32 3,41','3,41 7','3,41  7,32','3,41 7,32 7,32'])
    assert.equal((await state.call('type',{text})).posted,false);
  assert.equal(state.value,'3,41');
  assert.ok(!state.log.includes('save'));
  const proposal={text:'3,41 7,32'};
  assert.equal((await state.call('type',proposal)).status,'verified');
  assert.equal(proposal.text,'3,41 7,32');
  assert.equal(state.value,'3,41,7,32');
  assert.equal(state.events.filter(e=>e.k==='scoped.format').length,1);
  assert.equal(state.log.filter(a=>a==='save').length,1);
});

test('a host save on exact echo is distinct from semantic review',async t=>{
  const {state}=await fixture(t,null,null,null,false,undefined,true);
  await state.call('type',{target:'editor',text:'unchanged proposal'});
  assert.equal(state.value,'unchanged proposal');
  assert.deepEqual(state.events.filter(e=>/^(scoped.echo|scoped.review|save\.)/.test(e.k)).map(e=>e.k),
    ['scoped.echo','save.submit','save.confirmed']);
});

test('validated multi-line pairs only lose row breaks when the user specified commas',async t=>{
  const {state}=await saveFixture(t,undefined,true);
  assert.equal((await state.call('type',{text:'3,41\\n7,33'})).posted,false);
  assert.equal(state.log.includes('type'),false);
  await state.call('type',{text:'3,41\\n7,32'});
  assert.equal(state.value,'3,41,7,32');
  assert.equal(state.events.filter(e=>e.k==='scoped.format').length,1);
  assert.equal(state.log.filter(a=>a==='save').length,1);
});

for(const spoken of ['写一行数字，用英文逗号隔开','写多行，用英文逗号隔开','写一行，不要用英文逗号','']){
  test('plain bound file echo only formats an explicit single-line request: '+spoken,async t=>{
    const {state}=await fixture(t,null,null,null,false,undefined,true,true,()=>spoken);
    const posted=await state.call('type',{target:'editor',text:'49,2\n35,3'});
    if(spoken.startsWith('写一行数字')){
      assert.equal(state.value,'49,2,35,3');
      assert.equal(state.events.filter(e=>e.k==='scoped.format').length,1);
      assert.ok(state.log.includes('save'));
    }else{
      assert.equal(posted.posted,false);
      assert.equal(state.value,'');
      assert.equal(state.log.includes('save'),false);
    }
  });
}

test('a compact joined read keeps every value and both source orders exactly once',async t=>{
  const data={web:'ID,Qty\n7,881\n3,444',second:'ID,Max,Flag\n3,112,N\n9,773,Y'};
  const {state,plus}=await fixture(t,null,null,data,false,undefined,true,true,()=> '写一行，用英文逗号');
  await state.call('focus',{target:'web'});plus.ack('1');
  const r=await state.call('focus',{target:'second'});
  assert.equal(r.aligned,'ID | Qty | Max | Flag\n3 | 444 | 112 | N\n7 | 881 | — | —\n9 | — | 773 | Y');
  assert.deepEqual(r.order,{web:['7','3'],second:['3','9']});
  for(const field of ['history','elements','recent'])assert.equal(field in r,false);
  assert.equal(state.log.includes('type'),false);
});
