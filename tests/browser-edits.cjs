#!/usr/bin/env node
'use strict';
// Real Linux Chromium keyboard semantics in a disposable offline page.
// The actor receives only the original request and JPEG observations.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {createInterface}=require('node:readline');
const {resolve}=require('node:path');
const hash=text=>createHash('sha256').update(text).digest('hex');
const requests={
  undo:'Undo my last edit in the note. Keep the earlier text.',
  redo:'Redo the edit I just undid in the note.',
  select:'Select all the text in the note without changing it.',
  clear:'Clear the note. Leave the text field empty.'
};

function material(seed,task){
  assert.match(seed,/^[0-9a-f]{16}$/);
  assert.ok(Object.hasOwn(requests,task));
  const before='Review '+seed.slice(0,8)+'.';
  const after=before+' Ref '+seed.slice(8)+'.';
  return {before,after,initial:task==='redo'?before:after,
    expected:task==='clear'?'':task==='undo'?before:after};
}

async function host(folder){
  assert.equal(process.platform,'linux');
  const {post}=require('./browser-input.cjs');
  const browser=await require(resolve(folder)).chromium.launch({executablePath:'/usr/bin/chromium',chromiumSandbox:true});
  const send=value=>console.log(JSON.stringify(value));
  const lines=createInterface({input:process.stdin})[Symbol.asyncIterator]();
  try{
    const page=await browser.newPage({viewport:{width:1920,height:1080},offline:true,permissions:[],
      serviceWorkers:'block',acceptDownloads:false});
    page.setDefaultTimeout(2200);
    let field,goal,count=0,lease;
    const selection=()=>field.evaluate(f=>f===document.activeElement&&f.isConnected&&!f.readOnly&&!f.disabled?
      [window.editVersion,f.selectionStart,f.selectionEnd,f.selectionDirection]:null);
    async function veto(){
      if(!lease)return 'no_lease';
      if(performance.now()>=lease.until)return 'expired_lease';
      const now=await selection();
      if(!now||JSON.stringify(now)!==lease.stamp)return 'field_changed';
      if(performance.now()>=lease.until)return 'expired_lease';
    }
    for await(const line of lines){
      const cmd=JSON.parse(line);
      if(!field){
        const {before,initial,after,expected}=material(cmd.seed,cmd.task);
        goal={expected,select:cmd.task==='select'};
        await page.setContent('<style>body{margin:100px;font:42px sans-serif}textarea{display:block;font:inherit;width:1300px;height:350px;padding:24px;margin-top:24px;caret-color:transparent}</style>'+
          '<label>Note<textarea spellcheck="false">'+before+'</textarea></label>');
        field=page.locator('textarea');
        await field.focus();
        await page.keyboard.press('End');
        await page.keyboard.type(after.slice(before.length));
        assert.equal(await field.inputValue(),after);
        if(cmd.task==='redo')await page.keyboard.press('Control+z');
        assert.equal(await field.inputValue(),initial);
        await page.evaluate(()=>{
          const f=document.querySelector('textarea');
          window.editVersion=0;
          for(const name of ['blur','input','compositionstart','pointerdown'])
            document.addEventListener(name,()=>window.editVersion++,true);
          window.historyStates=[];
          for(const name of ['input','selectionchange'])document.addEventListener(name,()=>{
            historyStates.push([f.value,f.selectionStart,f.selectionEnd]);
          });
          for(const name of ['paste','copy','cut'])document.addEventListener(name,e=>e.preventDefault());
        });
        send({ready:true});
        continue;
      }
      assert.equal(page.url(),'about:blank');
      assert.equal(page.context().pages().length,1);
      if(cmd.read){
        const jpeg=await page.screenshot({type:'jpeg',quality:92,caret:'initial'});
        const revoked=cmd.check&&await veto();
        send(revoked?{revoked}:{jpeg:jpeg.toString('base64')});
      }else if(cmd.judge){
        const states=await field.evaluate(f=>[...historyStates,[f.value,f.selectionStart,f.selectionEnd]]);
        const ok=([value,a,b])=>value===goal.expected&&(!goal.select||a===0&&b===value.length);
        const [value,a,b]=states.at(-1);
        send({exact:ok(states.at(-1)),ever:states.some(ok),final:hash(value),selected:b-a,count});
        return;
      }else{
        assert.ok(++count<=6);
        if(cmd.tail)assert.equal(await veto(),undefined);
        lease=undefined;
        const before=cmd.guard?await selection():null;
        const start=performance.now();
        await post(page,cmd.input);
        if(before&&!cmd.tail){
          const after=await selection();
          if(after&&before[0]===after[0]&&JSON.stringify(before)!==JSON.stringify(after))
            lease={stamp:JSON.stringify(after),until:start+500};
        }
        send({posted:true});
      }
    }
  }finally{await lines.return();await browser.close()}
}

async function run(seed,task,mode){
  const {spawn}=require('node:child_process');
  const {once}=require('node:events');
  const {trial}=require('./browser-options.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  material(seed,task);
  assert.ok(['base','keys','burst'].includes(mode));
  const navigation=mode==='burst'?new (require('./edit-batch.cjs').EditBatch)():undefined;
  const binary=process.env.FD_EDIT_HOST;
  assert.ok(binary&&binary===resolve(binary));
  const child=spawn(binary,[],{stdio:['pipe','pipe','inherit']});
  const exited=once(child,'close');
  const input=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const row={seed,task,mode,track:'solo',limit:6,audit:'none',slices:4};
  async function exchange(message){
    child.stdin.write(JSON.stringify(message)+'\n');
    const response=await input.next();
    assert.ok(!response.done);
    return JSON.parse(response.value);
  }
  try{
    assert.equal((await exchange({seed,task})).ready,true);
    await trial(null,requests[task],{describeKeys:mode==='keys',navigation},createRuntime,row,undefined,{
      async image(_,step){
        const {jpeg}=await exchange({read:true});
        assert.equal(typeof jpeg,'string');
        return {type:'observation',step,jpeg};
      },
      async matchView(jpeg){
        if(!navigation?.held)return false;
        const check=await exchange({read:true,check:true});
        if(!check.revoked&&check.jpeg===jpeg)return true;
        // Diagnostic only. The actor receives the same scene_changed
        // refusal for every cause. Never log pixels or selection data.
        const reason=['no_lease','expired_lease','field_changed'].includes(check.revoked)?
          check.revoked:check.revoked?'revoked':'view_changed';
        (row.vetoes??=[]).push(reason);
        return false;
      },
      async post(_,action){
        const tail=navigation?.held===true;
        assert.equal((await exchange({input:action,guard:!!navigation?.tail.length,tail})).posted,true);
      }
    });
    const result=await exchange({judge:true});
    assert.equal(result.count,row.posts.filter(v=>!['DONE','FAIL'].includes(v)).length);
    child.stdin.end();
    assert.equal((await exited)[0],0);
    console.log(JSON.stringify({...row,...result}));
  }finally{child.stdin.end();if(child.exitCode===null)child.kill()}
}
if(require.main===module){
  const [first,...args]=process.argv.slice(2);
  (first==='--host'?host(...args):run(first,...args)).catch(e=>{console.error(e.name);process.exitCode=1});
}
module.exports={material};
