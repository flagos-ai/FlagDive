// Optional offline Pi + Chromium check. Pass a local Playwright module
// directory. No benchmark, model, user browser profile or network.
'use strict';
const assert=require('node:assert/strict');
const {createHash,randomUUID}=require('node:crypto');
const {resolve}=require('node:path');
const {barriers}=require('../FlagDive/plugins/computer/guards.cjs');
const {tools,action}=require('../FlagDive/plugins/computer/live-input.cjs');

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
    async function click(delay){
      const prior=revision,frame=stamp;
      return pi.dispatch({id:randomUUID(),name:'click',args:{point:'500,500'},model:'test-driver',
        signal:new AbortController().signal,
        preflight:()=>barriers({fresh:frame===stamp,retired:revision!==prior}),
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
      assert.deepEqual(await read(),[i,0]);
      await click(()=>sample(tabs[0]));
      assert.deepEqual(await read(),[i+1,0]);
    }
    console.log('12 stale clicks withheld, 12 fresh clicks posted, 0 unintended clicks');
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
