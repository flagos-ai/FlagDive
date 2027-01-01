// Optional driver integration check. Run from the repository root with
// node tests/browser-lease.cjs /path/to/playwright-venv/bin/python
// An optional second path selects a trusted archived computer plugin for comparison.
'use strict';
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {once}=require('node:events');
const {randomInt}=require('node:crypto');
const path=require('node:path'),assert=require('node:assert/strict');

async function exercise(src,controls,read,send){
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const {tools,action,InputGuard}=require(path.join(src,'live-input.cjs'));
  const {SerialActions}=require(path.join(src,'serial.cjs'));
  const pi=createRuntime({plugins:[{id:'computer',tools:()=>tools()}]});
  let ok=0,cleanup=0,rejected=0,changed=0;
  const pair_ms=[];
  for(const control of controls){
    const signal=new AbortController().signal,guard=new InputGuard(),prior=read();
    const serial=new SerialActions({live:true,signal,note(){},snapshot:read,refuse(){rejected++},
      execute:(id,name,args)=>pi.dispatch({id,name,args,signal,model:'test-driver',execute:async validated=>{
        const cmd=action(name,validated),before=read();
        guard.check(cmd,before);
        await send(cmd);
        guard.posted(cmd);
        guard.record(cmd,before,read());
        if(name==='hold'&&read().stamp!==before.stamp)changed++;
        return {posted:true,action:name};
      }})});
    const start=performance.now();
    const run=serial.enqueue('down-'+prior.id,'hold',{control});
    serial.enqueue('up-'+prior.id,'release',{});
    await run;
    assert.equal(read().presses,prior.presses+1);
    if(read().down){
      cleanup++;
      await send({action:'release'}); // Excluded from successes.
    }else{
      ok++;
      pair_ms.push(Math.round(performance.now()-start));
    }
    assert.equal(read().releases,prior.releases+1);
    assert.equal(read().down,false);
  }
  return {pairs:controls.length,changed,ok,rejected,cleanup,pair_ms};
}

async function main(){
  const [python,archive]=process.argv.slice(2);
  assert.ok(python,'Supply a Python executable with Playwright and Chromium installed');
  const child=spawn(python,['-B',path.join(__dirname,'browser_lease.py')],{
    stdio:['pipe','pipe','inherit'],env:{...process.env,PYTHONPATH:path.resolve(__dirname,'..')}});
  const exit=once(child,'close');
  try{
    const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
    let id=0,frame;
    const receive=async()=>{frame={...JSON.parse((await lines.next()).value),id:++id,epoch:1}};
    async function send(cmd){
      child.stdin.write(JSON.stringify(cmd)+'\n');
      await receive();
      assert.equal(frame.status,null);
    }
    await receive();
    const inputs=Array.from({length:12},(_,i)=>i%2?'m':randomInt(100,900)+','+randomInt(100,900));
    const probe=dir=>exercise(dir,inputs,()=>frame,send);
    if(archive)console.log('reference',await probe(path.resolve(archive)));
    const result=await probe(path.resolve(__dirname,'../FlagDive/plugins/computer'));
    console.log('current',result);
    assert.equal(result.changed,inputs.length);
    assert.equal(result.ok,inputs.length);
    assert.equal(result.rejected,0);
  }finally{
    child.stdin.end();
    assert.equal((await exit)[0],0);
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});
