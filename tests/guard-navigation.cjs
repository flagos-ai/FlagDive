// Optional offline Pi + Chromium check. Pass a local Playwright module
// directory. No benchmark, model, user browser profile or network.
'use strict';
const assert=require('node:assert/strict');
const {createHash,randomUUID}=require('node:crypto');
const {resolve}=require('node:path');
const {barriers,DecisionGuard}=require('../FlagDive/plugins/computer/guards.cjs');
const {FinishReview}=require('../third_party/desktop-feedback/history.cjs');
const {tools,action,InputGuard}=require('../FlagDive/plugins/computer/live-input.cjs');

async function run(){
  const {chromium}=require(resolve(process.argv[2]));
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const pi=createRuntime({plugins:[{id:'computer',tools:()=>tools()}]});
  const browser=await chromium.launch();
  try{
    const ctx=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width:1280,height:800}});
    const tabs=[await ctx.newPage(),await ctx.newPage()];
    for(const page of tabs)await page.setContent(
      '<button style="width:95vw;height:95vh" onclick="window.count++">'+randomUUID()+'</button><script>window.count=0</script>');
    let stamp,tab,revision=0;
    async function sample(page){
      await page.bringToFront();
      const current=createHash('sha256').update(await page.screenshot()).digest('hex');
      if(current!==stamp)revision++;
      stamp=current;
      tab=page;
    }
    const review=new FinishReview();
    async function click(delay){
      const prior=revision,frame=stamp,id=randomUUID(),batch=review.batch;
      review.offer({id,name:'click'},new Map());
      return pi.dispatch({id,name:'click',args:{point:'500,500'},model:'test-driver',
        signal:new AbortController().signal,
        preflight:()=>barriers({batch,fresh:frame===stamp,retired:revision!==prior}),
        execute:async (args,_,authorize)=>{
          await delay();
          authorize();
          await tab.mouse.click(...action('click',args).at);
          return {posted:true};
        }});
    }
    const read=()=>Promise.all(tabs.map(page=>page.evaluate(()=>window.count)));
    for(let i=0;i<12;i++){
      await sample(tabs[0]);
      const before=stamp;
      await assert.rejects(click(async()=>{
        await sample(tabs[1]);
        assert.notEqual(stamp,before);
        await sample(tabs[0]);
        assert.equal(stamp,before);
      }),/retired_action/);
      review.close();
      assert.deepEqual(await read(),[i,0]);
      await assert.rejects(click(async()=>{
        review.offer({id:randomUUID(),name:'finish'},new Map());
        assert.equal(review.close().reason,'conflicting_actions');
        await sample(tabs[0]);
      }),/conflicting_actions/);
      assert.deepEqual(await read(),[i,0]);
      await click(()=>sample(tabs[0]));
      review.close();
      assert.deepEqual(await read(),[i+1,0]);
    }
    console.log('12 stale and 12 conflicting clicks withheld, 12 fresh clicks posted, 0 unintended clicks');
    // Legitimate repeated inputs should continue even after the review hint.
    const page=tabs[0],input=new InputGuard(),decisions=new DecisionGuard(),checks=[];
    await page.setContent('<input type="range" min="0" max="20" value="0" style="width:80vw">');
    const range=page.locator('input');
    await range.focus();
    await sample(page);
    for(let i=0;i<12;i++){
      const id=randomUUID();
      await pi.dispatch({id,name:'key',args:{key:'ArrowRight'},model:'test-driver',
        signal:new AbortController().signal,preflight:()=>barriers({fresh:tab===page}),
        execute:async args=>{
          const command=action('key',args),before={stamp,epoch:1};
          input.check(command,before);
          await page.keyboard.press(command.key);
          input.posted(command);
          await sample(page);
          assert.notEqual(stamp,before.stamp);
          input.record(command,before,{stamp,epoch:1});
          if(decisions.changed(id,command,i))checks.push(i+1);
          return {posted:true};
        }});
      decisions.consumed(id,i);
      assert.equal(await range.inputValue(),String(i+1));
    }
    assert.deepEqual(checks,[5]);
    console.log('12/12 intentional slider advances confirmed, one advisory on post 5');
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
