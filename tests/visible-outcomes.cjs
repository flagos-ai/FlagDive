#!/usr/bin/env node
'use strict';
// Independently establish visible states on offline browser controls.
// The observer receives exactly a request and one screenshot per session.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {resolve}=require('node:path');
const {WebSocket}=require('ws');
const {model}=require('../FlagDive/solo/realtime.cjs');
const {inspectOutcome}=require('../benchmarks/verified.cjs');
const {form,image}=require('./browser-options.cjs');
const hash=b=>createHash('sha256').update(b).digest('hex');
const transport=()=>new WebSocket('ws://127.0.0.1:51284/v1/realtime?model='+model,
  {perMessageDeflate:false,followRedirects:false,handshakeTimeout:8000,maxPayload:2097152});

async function fixture(page,seed,kind,correct){
  const {instruction,content,targets}=form(seed);
  if(kind==='options'){
    await page.setContent(content);
    const chosen=correct?targets:targets.slice(0,1);
    for(const text of chosen)await page.getByLabel(text,{exact:true}).check();
    const actual=await page.locator('input:checked').evaluateAll(nodes=>nodes.map(n=>n.value));
    assert.deepEqual(actual.sort(),chosen.slice().sort());
    return instruction;
  }
  const [first,last]=targets;
  const code=hash(seed).slice(0,5).toUpperCase();
  const caption=kind==='text'?'Label':'Region';
  const values=parseInt(seed[0],16)%2?[first,last]:[last,first];
  const field=kind==='text'?'<input>':'<select>'+values.map(v=>'<option>'+v+'</option>').join('')+'</select>';
  await page.setContent('<style>body{font:42px sans-serif;padding:90px}input,select{font:inherit;'+
    'padding:20px;min-width:480px;margin:20px;border:2px solid #666}</style><h2>Delivery</h2><label>'+
    caption+field+'</label>');
  const control=page.getByLabel(caption);
  const desired=kind==='text'?first+'-'+code:last;
  const other=kind==='text'?first+'-'+code.slice(0,-1)+(code.endsWith('3')?'4':'3'):first;
  const current=correct?desired:other;
  if(kind==='text')await control.fill(current);
  else await control.selectOption(current);
  await control.blur();
  assert.equal(await control.inputValue(),current);
  return 'Set the '+caption+' field to "'+desired+'".';
}

async function main(){
  const [folder,seed,count='4']=process.argv.slice(2);
  assert.match(seed,/^[a-f0-9]{16}$/);
  assert.ok(Number.isInteger(+count)&&+count>0&&+count<=20);
  const browser=await require(resolve(folder)).chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1920,height:1080},offline:true});
    const jobs=[];
    for(let i=0;i<+count;i++){
      const token=hash(seed+'-'+i).slice(0,16);
      for(const kind of ['options','text','select']){
        const pair=[];
        for(const correct of [false,true]){
          const goal=await fixture(page,token,kind,correct);
          const {jpeg}=await image(page,0);
          pair.push({i,kind,expected:correct?'satisfied':'contradicted',goal,jpeg});
        }
        assert.equal(pair[0].goal,pair[1].goal);
        assert.notEqual(pair[0].jpeg,pair[1].jpeg);
        jobs.push(...pair);
        if(kind==='text')jobs.push({...pair[1],expected:'uncertain',
          goal:pair[1].goal+' Save the changes and verify they persist on disk.'});
      }
    }
    const order=x=>hash(seed+x.i+x.kind+x.expected);
    jobs.sort((a,b)=>order(a).localeCompare(order(b)));
    for(const {i,kind,expected,goal,jpeg} of jobs){
      const t=performance.now(),signal=AbortSignal.timeout(8000);
      let calls=0,applied=0;
      const state=await inspectOutcome(goal,jpeg,transport,4,signal,type=>{
        if(type==='evidence.tool_call')calls++;
        if(type==='evidence.tool.applied')applied++;
      });
      assert.equal(applied,calls);
      console.log(JSON.stringify({i,kind,expected,state,ms:Math.round(performance.now()-t),
        calls,applied,digest:hash(jpeg)}));
    }
  }finally{await browser.close()}
}
if(require.main===module)main().catch(e=>{console.error(e.name);process.exitCode=1});
module.exports={fixture};
