#!/usr/bin/env node
// Test Ctrl+C at a real, model-selected foreground change. The parent never
// supplies a tool call or correct answer. This measures process cancellation,
// not voice onset, physical speaker latency or human reaction time.
'use strict';
const {parseArgs}=require('node:util');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {setTimeout:wait}=require('node:timers/promises');
const path=require('node:path');
const fs=require('node:fs');
const {createComputer}=require('../FlagDive/plugins/computer/index.cjs');

async function main(){
  const {values:{out,wav,brief}}=parseArgs({options:{out:{type:'string'},wav:{type:'string'},brief:{type:'string'}}});
  if(!out||!wav||!brief||fs.existsSync(out))throw Error('Expected --out NEW_DIR --wav FILE --brief TRANSCRIPT');
  process.umask(0o077);
  const log=path.resolve(out,'events.jsonl');
  const child=spawn(process.execPath,[path.join(__dirname,'smoke-computer.cjs'),'--out',out,'--wav',wav,'--brief',brief],
    {stdio:'ignore'});
  const exit=once(child,'close');
  const events=[];
  let sent,ack,boundary,readError=false;
  function poll(){
    if(!fs.existsSync(log))return;
    const lines=fs.readFileSync(log,'utf8').split('\n');
    for(let i=events.length;i<lines.length-1;i++){
      const e=JSON.parse(lines[i]);
      events.push(e);
      if(sent!==undefined&&ack===undefined&&e.type==='failure'&&e.message==='stopped')
        ack=performance.now()-sent;
      if(sent===undefined&&e.type==='tool_result'&&e.result?.ok&&e.result.target==='draft'&&e.result.front&&
        e.result.elements?.some(x=>x.editable&&x.text==='')){
        boundary=events.length;
        sent=performance.now();
        child.kill('SIGINT');
      }
    }
  }
  const timer=setInterval(()=>{
    try{poll()}catch{readError=true;child.kill('SIGINT')}
  },10);
  const deadline=setTimeout(()=>child.kill('SIGINT'),130000);
  const interrupt=()=>child.kill('SIGINT');
  process.once('SIGINT',interrupt);
  try{await exit;poll()}finally{
    clearInterval(timer);clearTimeout(deadline);process.off('SIGINT',interrupt);
  }
  if(readError||!fs.existsSync(log))throw Error('Missing reliable event timeline');
  const root=fs.realpathSync(out),doc=path.join(root,'Draft.txt');
  const late=events.slice(boundary).filter(e=>e.type==='scheduler'&&e.state==='dispatch').length;
  const submitted=events.filter(e=>e.type==='action'&&e.state==='submitted').length;
  const resumed=events.slice(boundary).some(e=>e.type==='recovery'||e.type==='attempt.start');
  const measures=[];
  if(sent!==undefined){
    const observer=await createComputer({root,targets:{draft:{app:'com.apple.TextEdit',path:doc}}});
    for(const offset of [500,3000]){
      await wait(Math.max(0,offset-(performance.now()-sent)));
      try{
        const check=await observer.dispatch({id:'audit-'+offset,name:'readback',args:{target:'draft'},
          model:'independent-check',generation:observer.generation});
        measures.push({after_ms:Math.round(performance.now()-sent),front:check.front,
          empty:check.text==='',disk_empty:fs.statSync(doc).size===0});
      }catch{measures.push({after_ms:offset,empty:false,blocked:true})}
    }
  }
  const ok=ack!==undefined&&!resumed&&!late&&!submitted&&measures.length===2&&
    measures.every(m=>m.front&&m.empty&&m.disk_empty);
  const result={ok,triggered:sent!==undefined,mode:'SIGINT',ack_observed_ms:ack??null,
    submitted,late_dispatches:late,resumed,measures};
  fs.writeFileSync(path.join(root,'stop-check.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(result));
  if(!ok)process.exitCode=1;
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
