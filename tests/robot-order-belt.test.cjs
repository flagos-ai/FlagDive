'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {mkdtemp,writeFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');

test('the live adapter only receives a JPEG and color and must identify this exact observation',async t=>{
  const {innata}=await import('../scripts/rua/innata-client.mjs');
  const root=await mkdtemp(join(tmpdir(),'rua-point-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const adapter=join(root,'predict');
  const jpeg='/9j/AA==',color='blue',point={x:510,y:490};
  const sha=createHash('sha256').update(jpeg,'base64').digest('hex');
  const predict=async (overrides,belt=false)=>{
    const reply={sha,color,point,request_ms:465,...overrides};
    await writeFile(adapter,`#!/usr/bin/env node
require('node:assert/strict').deepEqual(process.argv.slice(2),${JSON.stringify(belt?['--belt']:[])});
require('node:assert/strict').deepEqual(JSON.parse(require('node:fs').readFileSync(0,'utf8')),
  ${JSON.stringify({jpeg,color})});
console.log(${JSON.stringify(JSON.stringify(reply))});
`,{mode:0o700});
    return innata(adapter,{jpeg,color,bin:'B',order:2,held:1},belt);
  };
  assert.deepEqual(await predict({}),{point,frames:1,request_ms:465});
  const cropped={mode:'belt-json-v1',response:JSON.stringify(point)};
  assert.deepEqual(await predict(cropped,true),{beltPoint:point,point:{x:510,y:496},frames:1,request_ms:465});
  await assert.rejects(predict(cropped),/camera mode/);
  await assert.rejects(predict({},true),/camera mode/);
  await assert.rejects(predict({...cropped,response:'{"x":510,490}'},true),/constrained/);
  await assert.rejects(predict({...cropped,response:'{"x":510,"y":490,"y":490}'},true),/constrained/);
  for(const invalid of [{sha:'stale'},{color:'red'}])await assert.rejects(predict(invalid),/Mismatched/);
  await assert.rejects(predict({point:null}),/No camera point/);
  for(const bad of [{...point,x:1001},{...point,y:.5},{...point,bin:'C'}])
    await assert.rejects(predict({point:bad}),/Invalid camera point/);
  await assert.rejects(predict({...cropped,request_ms:-1},true),/Invalid request time/);
  await writeFile(adapter,'#!/usr/bin/env node\nconsole.log("invalid output")');
  await assert.rejects(innata(adapter,{jpeg,color}),/Malformed Innata reply/);
  await writeFile(adapter,'#!/usr/bin/env node\nconsole.error("private path");process.exit(1)');
  await assert.rejects(innata(adapter,{jpeg,color}),{message:'Innata adapter failed'});
});

test('fixed belt coordinates map to original rows before RGB tracking',async()=>{
  const {fullPoint}=await import('../scripts/rua/innata-client.mjs');
  for(const [y,expected] of [[0,313],[500,500],[1000,688]]){
    for(const x of [0,1000])assert.deepEqual(fullPoint({x,y}),{x,y:expected});
  }
  for(const y of [-1,1001,3.5,'50'])assert.throws(()=>fullPoint({x:0,y}),/camera point/);
});

test('a belt run cannot fall back to scripted selection or the default locator', async()=>{
  const {runPair}=await import('../scripts/rua/pair.mjs');
  for(const invalid of [{dir:null},{beltAdapter:''},{parent:null},{skills:true}]){
    await assert.rejects(runPair({beltAdapter:'unused',parent:{},dir:'unused',...invalid}),
      /requires a live order/);
  }
});

test('a desktop queue cannot silently replace the selected destinations or scenario',async()=>{
  const {runPair}=await import('../scripts/rua/pair.mjs');
  const queue={queued:true,parent:{},scoped:true,sequence:['order2B'],when:'transit',destinations:['A','A','C']};
  for(const invalid of [{sequence:undefined},{sequence:['unknown']},{destinations:['A','B','C']},
      {destinations:['A','A']},{when:'before_open'},{seed:53},{scoped:false}]){
    await assert.rejects(runPair({...queue,...invalid}),/Invalid desktop queue/);
  }
});
