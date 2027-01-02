// Optional integration diagnostic. Isolated Chromium DOM tabs, neutral video,
// structured test controls. No native accessibility or pixel grounding claim.
'use strict';
const {chromium}=require('playwright-core');
const {createComputer}=require('../../FlagDive/plugins/computer/index.cjs');
const {runComputer}=require('../../FlagDive/plugins/computer/session.cjs');
const {createPlanReview}=require('../../FlagDive/solo/plan-review.cjs');
const {createHash}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const cases=require('./cases.json');
const aliases={orders:'订单',shipping:'发货记录',draft:'空白文稿'};
const brief=fs.readFileSync(path.join(__dirname,'brief.txt'),'utf8').trim();

async function trial(root,model,fixture,wav,env,actionOnly,stallOnly){
  fs.mkdirSync(root);
  const note=(type,data)=>fs.appendFileSync(path.join(root,'events.jsonl'),
    JSON.stringify({type,...data,at:Date.now()})+'\n');
  const targets=Object.fromEntries(Object.keys(aliases).map(k=>[k,{path:path.join(root,k),app:'test.browser',
    ...(k==='draft'?{write:true,initial:''}:{})}]));
  const planner=model!=='solo'?createPlanReview({model,stallOnly,targets:Object.keys(targets),brief,note,env}):undefined;
  const browser=await chromium.launch({headless:true});
  const controller=new AbortController();
  const stop=()=>controller.abort();
  const timer=setTimeout(stop,185000);
  process.once('SIGINT',stop);
  try{
    const context=await browser.newContext({offline:true});
    const pages=new Map();
    for(const [i,k] of Object.keys(aliases).entries()){
      const page=await context.newPage();
      pages.set(k,{page,id:String(i+1)});
      const rows=fixture[k];
      await page.setContent(k==='draft'?'<textarea></textarea>':'<table><tr><th>编号</th><th>数量</th></tr>'+
        rows.map(([id,value])=>'<tr><td>'+id+'</td><td>'+value+'</td></tr>').join('')+'</table>');
    }
    let front='orders',writes=0;
    await pages.get(front).page.bringToFront();
    async function invoke(_,r,signal){
      signal.throwIfAborted();
      const key=path.basename(r.path),{page,id}=pages.get(key);
      const edit=key==='draft';
      if(r.action==='focus'){await page.bringToFront();front=key}
      if(r.action==='type'){
        if(!edit||front!==key)throw Error('Foreground changed');
        writes++;
        await page.locator('textarea').fill(r.text);
      }
      const text=edit?await page.locator('textarea').inputValue():await page.locator('table').innerText();
      return {ok:true,path:r.path,app:r.app,front:key===front,pid:1,window:id,text,
        elements:[{id:'tab-'+key,role:edit?'AXTextArea':'AXStaticText',text,editable:edit}]};
    }
    const pc=await createComputer({root,targets,invoke,planner,note});
    note('tools',{names:pc.declarations.map(t=>t.name),stallOnly:!!planner?.stallOnly});
    await pc.dispatch({id:'setup',name:'observe',args:{target:front},model:'fixture',generation:0});
    const start=Date.now();
    let result;
    try{result=await runComputer({pc,brief,wav,targets:aliases,signal:controller.signal,note,planner,actionOnly,recover:true})}
    catch{note('episode.incomplete',{cancelled:controller.signal.aborted})}
    const value=await pages.get('draft').page.locator('textarea').inputValue();
    const source=new Map(fixture.orders);
    const expected=fixture.shipping.filter(([k,v])=>source.get(k)!==v).map(([k])=>k).sort((a,b)=>a-b).join(',');
    const row={model,ms:Date.now()-start,completed:!!result?.completed,requests:planner?.requests??0,writes,value,
      expected,verified:!!result?.completed&&writes===1&&value===expected,sha256:createHash('sha256').update(wav).digest('hex')};
    fs.writeFileSync(path.join(root,'result.json'),JSON.stringify(row),{flag:'wx'});
    console.log(path.basename(root),row.verified,row.ms,row.requests);
    controller.signal.throwIfAborted();
  }finally{
    clearTimeout(timer);process.off('SIGINT',stop);
    controller.abort();await browser.close();
  }
}
async function main(){
  const [out,audio,flag,...options]=process.argv.slice(2);
  const stallOnly=options.includes('--stall-only');
  if(options.some(o=>!['--action-only','--stall-only'].includes(o))||stallOnly&&flag==='--solo')
    throw Error('Unknown option or no planner selected');
  if(!out||!audio||!['--solo','--allow-both-planners'].includes(flag))throw Error('Use NEW_DIR INPUT.wav --solo|--allow-both-planners [--action-only] [--stall-only]');
  process.umask(0o077);
  const env={FLAGDIVE_PLANNER_ORIGIN:process.env.FLAGDIVE_PLANNER_ORIGIN,FLAGDIVE_PLANNER_KEY:process.env.FLAGDIVE_PLANNER_KEY};
  delete process.env.FLAGDIVE_PLANNER_KEY;
  const wav=fs.readFileSync(audio);
  const models=flag==='--solo'?['solo']:['solo','minimax-m4','deepseek-v4.1-flash'];
  for(const model of models.slice(1))createPlanReview({model,stallOnly,brief,targets:Object.keys(aliases),env});
  fs.mkdirSync(out);
  for(const [i,fixture] of cases.entries()){
    for(const model of models)await trial(path.resolve(out,(i+1)+'-'+model),model,fixture,wav,env,options.includes('--action-only'),stallOnly);
    models.push(models.shift());
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
