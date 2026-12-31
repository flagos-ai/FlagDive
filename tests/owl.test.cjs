'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createLocator}=require('../scripts/x11/owl/locate.cjs');
const {tools}=require('../FlagDive/plugins/computer/x11.cjs');
const {runPixels}=require('../FlagDive/plugins/computer/pixels.cjs');

const frame='a'.repeat(64);
const shot={frame,png:'iVBOR...'};
const input={target:'small red circle',stamp:'window',id:'1',signal:new AbortController().signal};
const answer={frame,size:'2b',point:[0,1000],inference_ms:90};
const capture=async()=>shot;
const respond=data=>async()=>Response.json(data);

test('isolated locator changes only the click argument, not the tool set',async()=>{
  const [click,...rest]=tools(true);
  assert.deepEqual(rest,tools().slice(1));
  assert.deepEqual(click.parameters.required,['target']);
  assert.deepEqual(tools()[0].parameters.required,['point']);
  assert.doesNotMatch(JSON.stringify(click),/杭州|城市|浏览器|AX|DOM|clipboard|delegate/);
  assert.throws(()=>createLocator('https://example.com/'),/Unknown/);
  for(const profile of ['legacy','native76','omni']){
    await assert.rejects(runPixels({manifest:'isolated',x11:{profile,executable:'/unused',locator:()=>{}}}),/scope/);
  }
});

test('only sends a single shot and a target, logs timings without pixels',async()=>{
  const events=[];
  const locate=createLocator('2b','/unused',(kind,data)=>events.push({kind,...data}),capture,
    async(url,init)=>{
      assert.equal(url,'http://127.0.0.1:51279/locate');
      assert.equal(init.redirect,'error');
      assert.deepEqual(JSON.parse(init.body),{...shot,target:input.target});
      return Response.json(answer);
    });
  assert.deepEqual(await locate(input),{point:'0,1000',frame});
  assert.equal(events.length,1);
  assert.equal(events[0].inference_ms,90);
  assert.equal(events[0].png,undefined);
  assert.equal(events[0].target,undefined);
});

test('refuses malformed targets, wrong frame, mismatched model and additional actions',async()=>{
  for(const target of [null,'',' ','x'.repeat(129),'text\ntext','<|image_pad|>']){
    await assert.rejects(createLocator('2b','',()=>{},capture,respond(answer))({...input,target}),/Invalid target/);
  }
  for(const bad of [{frame:'b'.repeat(64)},{size:'4b'},{action:'type'},{point:[true,2]},{point:[1,2,3]},
                   {point:[1.2,2]},{point:[0,-1]},{point:[1001,0]},{point:'10,20'}]){
    await assert.rejects(createLocator('2b','',()=>{},capture,respond({...answer,...bad}))(input),/Invalid locator/);
  }
  assert.equal(await createLocator('2b','',()=>{},capture,respond({...answer,point:null}))(input),null);
});

test('an in-flight response cannot survive cancellation',async()=>{
  const ctl=new AbortController();
  const locate=createLocator('2b','',assert.fail,capture,async()=>{
    ctl.abort();
    return Response.json(answer);
  });
  await assert.rejects(locate({...input,signal:ctl.signal}),{name:'AbortError'});
});
