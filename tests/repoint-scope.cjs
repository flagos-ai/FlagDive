'use strict';
// Optional offline Chromium check. No inference services needed.
const assert=require('node:assert/strict');
const {watchPage}=require('./browser-options.cjs');

async function main(folder){
  const {chromium}=require(require('node:path').resolve(folder));
  const browser=await chromium.launch();
  try{
    for(const kind of ['reload','close','popup','already-open','takeover']){
      const context=await browser.newContext({offline:true,serviceWorkers:'block'});
      const page=await context.newPage(),cancel=new AbortController();
      const listeners=context.listenerCount('page');
      if(kind==='already-open'){
        await context.newPage();
        assert.throws(()=>watchPage(page,cancel),/surface changed/);
      }else{
        watchPage(page,cancel);
        const initial=await page.screenshot();
        cancel.signal.throwIfAborted();
        if(kind==='reload'){
          await page.reload();
          assert.deepEqual(await page.screenshot(),initial);
        }
        if(kind==='close')await page.close();
        if(kind==='popup')await context.newPage();
        if(kind==='takeover')cancel.abort(Error('user takeover'));
      }
      assert.throws(()=>cancel.signal.throwIfAborted(),kind==='takeover'?/takeover/:/surface changed/);
      assert.equal(context.listenerCount('page'),listeners);
      await context.close();
    }
  }finally{await browser.close()}
}
main(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1});
