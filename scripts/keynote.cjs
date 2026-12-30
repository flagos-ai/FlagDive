#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {parseArgs}=require('node:util');
const {setTimeout:delay}=require('node:timers/promises');

const {present,wavPCM}=require('../SkyCPM/solo/presentation.cjs');
const {gateway}=require('../SkyCPM/gateway.cjs');
const {spawn}=require('node:child_process');

function showActivity(cancel){
  const panel=spawn(path.resolve(__dirname,'../.build/Activity'),[],{stdio:['pipe','pipe','inherit']});
  panel.stdout.on('data',b=>{if(b.toString().trim()==='stop')cancel()});
  panel.on('error',cancel);
  panel.stdin.on('error',()=>{});
  const send=state=>{if(panel.stdin.writable)panel.stdin.write(JSON.stringify(state)+'\n')};
  return {send,close:()=>panel.stdin.end()};
}

async function main(){
  const {values:opt}=parseArgs({options:{
    wav:{type:'string'},brief:{type:'string'},out:{type:'string'},now:{type:'boolean'},fullscreen:{type:'boolean'},
    snapshots:{type:'boolean'},status:{type:'boolean'},reopen:{type:'boolean'},pi:{type:'boolean'}
  }});
  if(!opt.out||!opt.wav)throw Error('Usage: node scripts/keynote.cjs --wav audio.wav [--brief transcript.txt] --out NEW_DIR [--now]');
  gateway();
  const wav=fs.readFileSync(opt.wav);
  const brief=opt.brief?fs.readFileSync(opt.brief,'utf8').trim():'';
  wavPCM(wav);
  if(brief.length>1300)throw Error('Transcript too long');
  process.umask(0o077);
  const dir=path.resolve(opt.out);
  fs.mkdirSync(dir,{recursive:true});
  if(fs.readdirSync(dir).length)throw Error('Use a new empty output directory');
  const root=fs.realpathSync(dir);
  const file=name=>path.join(root,name);
  const exists=name=>fs.existsSync(file(name));
  const write=(name,value)=>{
    fs.writeFileSync(file('.'+name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
    fs.renameSync(file('.'+name),file(name));
  };
  const events=fs.openSync(file('events.jsonl'),'wx');
  let hud,total;
  function note(type,data={}){
    const event={unix_ms:Date.now(),...data,type};
    fs.writeSync(events,JSON.stringify(event)+'\n');
    if(type==='plan')total=data.pages;
    const label=({'start':'正在连接 MiniCPM-o 5.5','ready':'已连接 · 共享当前窗口',
      'speech.start':'听取任务语音','speech.end':'等待模型操作','plan':'收到制作指令',
      'edit.request':'编辑第 '+(data.index+1)+' / '+total+' 页','save.request':'核对原稿并保存',
      'export.request':'导出并核验 PPTX','export.verified':'文件已核验',
      'reopen.request':'重开原稿核验',result:data.ok?'已完成 · '+total+' 页':'本次未完成'})[type];
    if(label)hud?.send({label,level:0,done:type==='result'});
    if(['ready','speech.start','speech.end','plan','edit.readback','export.verified','failure','operation.failure','session.done'].includes(type))
      console.log(JSON.stringify(event));
  }
  const controller=new AbortController(),signal=controller.signal;
  const cancel=()=>controller.abort(Error('Stopped'));
  process.on('SIGTERM',cancel);process.on('SIGINT',cancel);
  const watcher=setInterval(()=>{if(exists('stop'))cancel()},65);
  const setup=performance.now();
  const pi=opt.pi?await import('../SkyCPM/pi/runtime.mjs'):null;
  const plugin=pi?await pi.loadPlugin('keynote'):require('../SkyCPM/plugins/keynote/index.cjs');
  const runtime=pi?.createRuntime({plugins:[plugin],brief,note});
  const harness=pi?'pi':'native';
  note('runtime',{harness,load_ms:Math.round(performance.now()-setup),rss:process.memoryUsage().rss});
  const driver=plugin.createDriver(root,note,signal);
  driver.snapshots=opt.snapshots;
  if(opt.reopen)driver.reopen=pages=>driver.matches(pages,'reopen');
  let result;
  try{
    const info=await driver.prepare(opt.fullscreen);
    if(opt.status)hud=showActivity(cancel);
    note('window',info);write('ready.json',info);console.log(JSON.stringify(info));
    while(!opt.now&&!exists('start'))await delay(60,null,{signal});
    await driver.check();
    note('start',{mode:opt.now?'immediate':'signal'});
    result=await present({wav,brief,driver,note,signal,plugin,runtime,meter:hud?.send});
  }catch(error){result={ok:false,error:error.message,m4:false}}
  finally{clearInterval(watcher)}
  result.harness=harness;
  result.file=driver.file;
  if(fs.existsSync(driver.output))result.pptx=driver.output;
  note('result',result);write('result.json',result);
  if(hud){await delay(4500);hud.close()}
  console.log(JSON.stringify(result));
  if(!result.ok)process.exitCode=1;
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
