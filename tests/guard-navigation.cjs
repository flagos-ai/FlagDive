// Optional offline Pi + Chromium check. Pass a local Playwright module
// directory. No benchmark, model, user browser profile or network.
'use strict';
const assert=require('node:assert/strict');
const {createHash,randomUUID}=require('node:crypto');
const {resolve}=require('node:path');
const {barriers,DecisionGuard,observeWait}=require('../FlagDive/plugins/computer/guards.cjs');
const {DenialLoop}=require('../FlagDive/plugins/computer/serial.cjs');
const {receipt}=require('../FlagDive/solo/omni.cjs');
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
    const page=tabs[0],input=new InputGuard(),decisions=new DecisionGuard();
    await page.setContent('<input type="range" min="0" max="20" value="0" style="width:80vw">');
    const range=page.locator('input');
    await range.focus();
    await sample(page);
    // The pointer itself is absent from browser screenshots. Different
    // movements over blank content can have the same visible result.
    const stationary=new DecisionGuard(),notices=[];
    await page.evaluate(()=>{
      window.moves=0;
      document.addEventListener('pointermove',()=>window.moves++);
    });
    for(let i=0;i<10;i++){
      const id=randomUUID();
      await pi.dispatch({id,name:'move',args:{point:(100+i*64)+',650'},model:'test-driver',
        signal:new AbortController().signal,preflight:()=>barriers({fresh:tab===page}),
        execute:async args=>{
          const command=action('move',args),before={stamp,epoch:1};
          input.check(command,before);
          await page.mouse.move(...command.at);
          input.posted(command);
          await sample(page);
          assert.equal(stamp,before.stamp);
          const after={stamp,epoch:1};
          input.record(command,before,after);
          const review=stationary.effect(id,command,i,false,before,after);
          const facts=receipt({posted:true,action:'move',status:'screen_unchanged',review});
          if(facts.review)notices.push([i+1,facts.review]);
          return facts;
        }});
      stationary.consumed(id,i+1,'unit_'+(i+1));
    }
    assert.equal(await page.evaluate(()=>window.moves),10);
    assert.deepEqual(notices,[[5,'no_visible_progress_reassess']]);
    console.log('10/10 distinct pointer moves delivered on unchanged pixels, one advisory on post 5');
    for(const alternate of [false,true]){
      const series=alternate?new DecisionGuard():decisions,checks=[];
      for(let i=0;i<12;i++){
        const id=randomUUID(),key=alternate&&i%2===0?'ArrowLeft':'ArrowRight';
        await pi.dispatch({id,name:'key',args:{key},model:'test-driver',
          signal:new AbortController().signal,preflight:()=>barriers({fresh:tab===page}),
          execute:async args=>{
            const command=action('key',args),before={stamp,epoch:1};
            input.check(command,before);
            await page.keyboard.press(command.key);
            input.posted(command);
            await sample(page);
            assert.notEqual(stamp,before.stamp);
            input.record(command,before,{stamp,epoch:1});
            if(series.changed(id,command,i))checks.push(i+1);
            return {posted:true};
          }});
        series.consumed(id,i,'unit_'+i);
        assert.equal(await range.inputValue(),String(alternate?11+i%2:i+1));
      }
      assert.deepEqual(checks,[alternate?7:5]);
      console.log('12/12 intentional slider inputs confirmed, one advisory on post',checks[0]);
    }
    // At the limit, the very same input becomes a no-op. Simulate only
    // receipt timing. Chromium determines the actual visible effect.
    await page.keyboard.press('End');
    await sample(page);
    const loop=new DenialLoop(),blocked=[],advisories=[];
    const boundary=new DecisionGuard(),requests=[];
    for(let i=0;i<12;i++){
      const id=randomUUID(),args={key:i===11?'ArrowLeft':'ArrowRight'};
      if(blocked.length){
        const previous=blocked.at(-1);
        loop.consumed(previous,i,'unit_'+i);
        decisions.consumed(previous,i,'unit_'+i);
      }
      if(i===11){
        assert.equal(decisions.reviewFinish(1),true);
        assert.equal(decisions.reviewFinish(1),false);
      }
      try{
        await pi.dispatch({id,name:'key',args,model:'test-driver',
          signal:new AbortController().signal,preflight:()=>barriers({fresh:tab===page}),
          execute:async data=>{
            const command=action('key',data),before={stamp,epoch:1};
            input.check(command,before);
            await page.keyboard.press(command.key);
            await sample(page);
            input.record(command,before,{stamp,epoch:1});
            return {posted:true};
          }});
        loop.reset();
        decisions.posted();
        boundary.posted();
      }catch(e){
        assert.equal(e.message,'repeated_without_change');
        blocked.push(id);
        const cycle=loop.rejected(id,'key',args,e.message,i);
        const hint=decisions.request(1,{cycle,receipt:true,id},()=>({fresh:tab===page}));
        if(receipt({posted:false,status:e.message,review:hint?.review}).review)advisories.push(i+1);
        decisions.rejected(1,id,i);
        boundary.rejected(1,id,i);
        // Shadow the alternate signaling route. No second desktop input.
        const pending=!loop.onlyDeniedRepeats(i,'unit_'+i,new Map([[id,'sent']]));
        const retry=boundary.request(1,{cycle:loop.atBoundary(i,'unit_'+i)},
          ()=>({pending,fresh:tab===page}));
        if(retry)requests.push([i+1,retry.type]);
      }
      assert.equal(await range.inputValue(),i===11?'19':'20');
    }
    assert.equal(blocked.length,9);
    assert.deepEqual(advisories,[6]);
    assert.deepEqual(requests,[[6,'rtc.retry']]);
    assert.equal(loop.stalled,false);
    console.log('9 ineffective repeats refused, one negative review on attempt 6, new direction accepted');
    console.log('Shadow boundary retry on attempt 6, one isolated terminal check after later refusals');
    // Stop after handing a real screenshot request to Chromium. Measure
    // guard rejection only. The browser may still finish its passive read.
    const latencies=[];
    for(let i=0;i<20;i++){
      const ctrl=new AbortController(),started=Promise.withResolvers();
      let calls=0,pending;
      const wait=observeWait(ctrl.signal,{epoch:page,stamp},async()=>{
        calls++;
        pending=page.screenshot({timeout:1800});
        started.resolve();
        const pixels=await pending;
        return {epoch:page,stamp:createHash('sha256').update(pixels).digest('hex')};
      });
      await started.promise;
      const start=performance.now();
      ctrl.abort();
      const status=await wait.then(()=>'returned',e=>e.name);
      latencies.push(performance.now()-start);
      assert.equal(status,'AbortError');
      await pending;
      assert.equal(calls,1);
      assert.equal(await range.inputValue(),'19');
    }
    console.log(JSON.stringify({abort_ms:latencies.map(v=>+v.toFixed(3))}));
    // The same intentional inputs have meaningful effects in both modes.
    // Hiding the counter makes the resulting false positives measurable.
    for(const visible of [true,false])for(const sustained of [false,true]){
      await page.setContent('<output style="font-size:80px">0</output><script>'+
        'window.total=0;onkeydown=e=>{if(e.isTrusted)total++;'+
        (visible?'document.querySelector("output").value=total':'')+'}</script>');
      const guard=new InputGuard({sustained});
      await sample(page);
      let refused=0;
      for(const key of 'qwsdez'.repeat(6)){
        try{
          await pi.dispatch({id:randomUUID(),name:'key',args:{key},model:'test-driver',
            signal:new AbortController().signal,preflight:()=>barriers({fresh:tab===page}),
            execute:async args=>{
              const command=action('key',args),before={stamp,epoch:1};
              guard.check(command,before);
              await page.keyboard.press(command.key);
              guard.posted(command);
              await sample(page);
              const after={stamp,epoch:1};
              guard.observe(after);
              guard.record(command,before,after,stamp!==before.stamp);
              return {posted:true};
            }});
        }catch(e){
          assert.equal(e.message,'repeated_without_change');
          refused++;
        }
      }
      const received=await page.evaluate(()=>window.total);
      assert.equal(received,visible||!sustained?36:24);
      assert.equal(refused+received,36);
      console.log(JSON.stringify({visible,sustained,received,refused}));
    }
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
