'use strict';
const {isDeepStrictEqual}=require('node:util');
const live=require('./live.cjs');

// One document, one in-memory plan. The host retires the old Pi session,
// reconciles Keynote with pages, then requests a fresh plugin for the turn.
function createPlan({count=6}={}){
  if(!Number.isInteger(count)||count<1||count>8)throw Error('逐页计划需要 1 至 8 页');
  let original,owner,current=-1,busy=false;
  const confirmed=[];
  const snapshot=()=>structuredClone(original||[]);

  function plugin(pages,{generation,hint='',literal}={}){
    if(!Array.isArray(pages)||busy||!Number.isSafeInteger(generation)||generation<=current||
       (owner&&owner!==pages)||!isDeepStrictEqual(pages,confirmed)||Boolean(original)!==Boolean(pages.length))
      throw Error('请先核对文稿及当前轮次');
    const first=!original;
    if(literal!==undefined&&(first||typeof literal!=='string'||!literal.trim()))
      throw Error('本轮标题要求无效');
    // Reuse exact quoted-text validation, but never obtain edit data from it.
    const base=live.livePlugin(pages,{single:true,hint});
    const tool=first?{
      name:'edit_keynote',
      description:'在 Keynote 一次规划并逐页制作 '+count+' 页。自己写每页实际标题和简短正文。每页为 数字|标题|正文，多页用分号隔开。版式 1封面 2聚焦 3并列 4流程 5强调 6收尾。仅用户要求导出时末尾加 ;导出。',
      parameters:{type:'object',properties:{action:{type:'string',description:'整份文稿'}},required:['action']}
    }:{
      name:'replace_text',
      description:'旧操作已暂停。当前第 '+pages.length+' 页，共计划 '+count+' 页。当前标题为'+
        JSON.stringify(pages.at(-1).title)+'。只改本页标题，保留正文。按最新要求决定是否接着制作剩余页及是否导出。',
      parameters:{type:'object',properties:{
        text:{type:'string',description:'新标题原文，不加引号或操作指令'},
        resume:{type:'boolean',description:'是否继续完成原计划的未写页面'},
        export:{type:'boolean',description:'是否完成后导出 PPTX'}
      },required:['text','resume','export']}
    };
    tool.description+='直接操作，不口述内部步骤。'+(hint?'\n用户本轮原话：'+hint:'');
    owner=pages;
    current=generation;
    let used=false;
    function parseEdit(name,args){
      if(name!==tool.name)throw Error('本轮不支持此操作');
      if(first){
        const edit=live.parseEdit(name,args);
        if(edit.edits.length!==count||edit.edits.some(e=>e.kind!=='insert'))
          throw Error('请一次提交完整的 '+count+' 页文稿');
        return edit;
      }
      if(Object.keys(args||{}).length!==3||typeof args.resume!=='boolean'||
         !['text','resume','export'].every(key=>Object.hasOwn(args,key)))
        throw Error('请明确是否继续及是否导出');
      const edit=live.parseEdit(name,{field:'title',text:args.text,export:args.export});
      edit.resume=args.resume;
      return edit;
    }
    function validateHint(edit){
      if(generation!==current||used||busy||!isDeepStrictEqual(pages,confirmed))
        throw Error('本轮已失效或文稿发生变化');
      base.validateHint(edit);
      if(literal!==undefined&&edit.edits[0]?.value!==literal)throw Error('请逐字保留用户指定的新标题');
    }

    async function perform(ctx){
      const {edit,limits,check,note,driver}=ctx;
      check();
      validateHint(edit);
      if(ctx.pages!==pages||ctx.queue.generation!==generation||driver.uncertain)
        throw Error('文稿或执行轮次不匹配');
      live.permit(edit,limits,pages);
      if(edit.resume&&(limits.resume!==true||limits.noAdd))throw Error('尚未授权续做');
      if(!first&&edit.exportFile&&!edit.resume&&pages.length<count)
        throw Error('整份文稿尚未完成');
      if(!first&&original.some((p,i)=>i>=pages.length&&p.title===edit.edits[0].value))
        throw Error('新标题与后续页面重复');
      busy=used=true;
      try{
        const run=(operation,scope=limits)=>live.perform({...ctx,edit:operation,limits:scope,
          note(type,data){
            // Never count a requested write as committed. A missing receipt
            // blocks subsequent generations until the host reconciles it.
            if(type==='edit.readback'&&data.ok)confirmed[data.index]={...pages[data.index]};
            note(type,data);
          }});
        if(first){
          original=edit.edits.map(e=>({...e.page}));
          note('plan.accepted',{pages:snapshot(),count});
          return await run(edit);
        }
        // Replacing the title and adding the remaining pages are separate
        // permissions. Keep the initial single-field guard for the correction.
        const result=await run({...edit,exportFile:false});
        if(!edit.resume&&!edit.exportFile)return result;
        check();
        if(!limits.replaced||!isDeepStrictEqual(pages,confirmed)||!(await driver.matches(pages)))
          throw Error('修改后未能核对文稿');
        check();
        const from=pages.length;
        const remaining=edit.resume?original.slice(from):[];
        // Only the explicit, current authorization unlocks the uncommitted
        // suffix. Other limits remain live for each guarded native operation.
        const scope=Object.create(limits,{
          field:{get:()=>limits.field==='title'&&limits.replaced?undefined:limits.field},
          noAdd:{get:()=>limits.noAdd||limits.resume!==true}
        });
        const next={edits:remaining.map(page=>({kind:'insert',page:{...page}})),exportFile:edit.exportFile};
        live.permit(next,scope,pages);
        if(edit.resume)note('plan.resume',{from,count,remaining:remaining.length,exportFile:edit.exportFile});
        return await run(next,scope);
      }finally{busy=false}
    }
    return {...base,tools:()=>[tool],parseEdit,validateHint,perform,
      retryMessage:()=>first?'请直接制作完整的 '+count+' 页文稿，不口述过程。':'请核对本轮标题与续做要求，直接操作。'};
  }
  return {plugin,snapshot};
}
module.exports={createPlan};
