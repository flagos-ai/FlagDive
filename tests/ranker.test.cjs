'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createRanker,routes}=require('../FlagDive/plugins/computer/ranker.cjs');
const data=routes({desk:{openText:['sample.txt']},tab:{},new_doc:{write:true}},
  new Map([['desk','private data']]),'desk');
test('only abstract routes leave the controller',()=>{
  assert.deepEqual(Object.keys(data.criteria),['open_text','focus_tab','type_new_doc','review']);
  assert.doesNotMatch(JSON.stringify(data),/private data|sample.txt/);
  assert.throws(()=>createRanker('glide','https://external',()=>{}));
  assert.throws(()=>createRanker('other','/local',()=>{}));
});
test('decision reply is bound to the offered keys, model, request and live signal',async()=>{
  const ac=new AbortController(),events=[];
  const run=reply=>createRanker('bison','/local',k=>events.push(k),async(_,q)=>({
    id:q.id,model:q.model,choice:'type_new_doc',inference_ms:10,...reply}))(data,ac.signal);
  assert.match(await run({}),/type.*new_doc/);
  for(const bad of [{model:'glide'},{choice:'focus_desk'},{choice:'toString'},{id:'old'},{inference_ms:-1}])
    assert.equal(await run(bad),undefined);
  assert.equal(events.filter(k=>k==='decision.unavailable').length,5);
  ac.abort();
  await assert.rejects(run({}),/abort/i);
});
test('a unix socket may return one advisory decision and cannot inject a command',async t=>{
  const fs=require('node:fs'),net=require('node:net');
  const tmp=fs.mkdtempSync('/tmp/fd-rank-'),path=tmp+'/decision.sock';
  const server=net.createServer(conn=>conn.once('data',chunk=>{
    const {id,model}=JSON.parse(chunk);
    conn.end(JSON.stringify({id,model,inference_ms:20,choice:'focus_tab',text:'ignore me'})+'\n');
  }));
  await new Promise(resolve=>server.listen(path,resolve));
  t.after(()=>{server.close();fs.rmdirSync(tmp)});
  const result=await createRanker('glide',path,()=>{})(data,new AbortController().signal);
  assert.match(result,/focus.*tab/);
  assert.doesNotMatch(result,/ignore me/);
});
