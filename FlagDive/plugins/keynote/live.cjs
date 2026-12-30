'use strict';
const {parseSlides,layouts}=require('./slides.cjs');
const base=require('./index.cjs');
const layoutAliases=new Map([
  ['title slide','封面'],['title','封面'],['title and content','聚焦'],['title and body','聚焦'],
  ['标题与正文','聚焦'],['标题和内容','聚焦'],['two content','并列']
]);

function livePlugin(pages=[],{compose=false,single=false}={}){
  const prior=pages.length?'已中断旧操作。当前是第'+pages.length+'页，当前页的已有文字为'+
    JSON.stringify({title:pages.at(-1).title,body:pages.at(-1).body})+'。不要重建已有页面。':'当前是新文稿。';
  const edit={
    name:'edit_keynote',
    description:prior+'按用户最新语音立刻调用，勿口述。新增时每页写成 数字|实际标题|正文，多页一次提交，用分号分隔各页，正文内不用分号。数字版式选1封面、2聚焦、3并列、4流程、5强调、6收尾。只改当前页用 标题|新文字 或 正文|新文字，仅提交变动的字段。需要保存和导出时在末尾加 ;导出。禁止重复写入。',
    parameters:{type:'object',properties:{action:{type:'string',description:'一条或多条操作，分号分隔。单独导出填 导出。'}},required:['action']}
  };
  // Reuse the batch declaration for new decks. A resumed edit must never
  // be able to resubmit the original deck, even after a lost tool receipt.
  const append={name:'add_slide',
    description:'立刻调用，在 Keynote 中新增一页。直接传入自己写的实际标题和正文。每次只做一页，看到结果后继续下一页，直到达到用户要求的页数。不要口述。',
    parameters:{type:'object',properties:{
      title:{type:'string',description:'本页标题'},
      body:{type:'string',description:'本页具体正文'},
      layout:{type:'string',description:'版式名称，选择其一：'+layouts.join('、')}
    },required:['title','body','layout']}};
  const patch={name:'replace_text',
    description:prior+'按最新语音直接调用。只修改当前页指定的一个文本框，其余内容保持不变。仅在用户同时要求导出时保存并导出。',
    parameters:{type:'object',properties:{
      field:{type:'string',description:'标题填 title，正文填 body'},
      text:{type:'string',description:'文本框的新文字本身，不要写指令'},
      export:{type:'boolean',description:'是否还要导出 PPTX'}
    },required:['field','text','export']}};
  const tools=single?(pages.length?[patch]:[append]):pages.length||!compose?[edit]:base.tools('');
  return {...base,scope:'live-presentation',tools:()=>tools};
}

function parseEdit(name,args){
  if(name==='replace_text'){
    const key=new Map([['title','title'],['标题','title'],['body','body'],['正文','body']]).get(args?.field);
    const value=typeof args?.text==='string'?args.text.trim():'';
    if(!key||!value||Object.keys(args).length!==3||typeof args.export!=='boolean'||
       /end of listen|<\||[\p{Cc}\p{Cf}]/iu.test(value)||value.length>(key==='title'?72:200))
      throw Error('请指定一个文本框、新文字和导出选项');
    return {edits:[{kind:'replace',key,value}],exportFile:args.export};
  }
  if(name==='add_slide'){
    const {title,body,layout:raw}=args||{};
    const layout=typeof raw==='string'?(layoutAliases.get(raw.trim().toLowerCase())||raw.trim()):null;
    if(Object.keys(args||{}).length!==3||!layouts.includes(layout)||
      ![title,body].every(t=>typeof t==='string'&&t.trim()&&!/end of listen|<\||[\p{Cc}\p{Cf}]/iu.test(t.replaceAll('\n','')))||
      title.includes('\n')||body.split('\n').length>6||title.trim()===body.trim()||
      title.length>72||body.length>200)throw Error('请提交一页完整的标题、正文和版式');
    return {edits:[{kind:'insert',page:{title:title.trim(),body:body.trim(),layout}}],exportFile:false};
  }
  if(name==='write_and_export_pptx'){
    const pages=base.parse(name,args);
    return {edits:pages.map(page=>({kind:'insert',page})),exportFile:true,batch:true};
  }
  const raw=args?.action;
  if(name!=='edit_keynote'||Object.keys(args||{}).length!==1||typeof raw!=='string'||raw.length>3200||
    /end of listen|<\||[\u0000-\u0009\u000b\u000c\u000e-\u001f]/iu.test(raw))throw Error('无效的讲演操作');
  const parts=raw.trim().split(/[;；\n\r]+/u).map(s=>s.trim()).filter(Boolean);
  if(!parts.length||parts.length>9)throw Error('请缩短本次操作');
  const exportFile=/^(?:保存并)?导出(?:PPTX?)?$/iu.test(parts.at(-1));
  if(exportFile)parts.pop();
  const edits=parts.flatMap(part=>{
    const match=part.match(/^(?:改|修改)?(标题|正文)\s*[|｜]\s*([^|｜]+)$/u);
    if(!match)return parseSlides(part).map(page=>({kind:'insert',page}));
    const key=match[1]==='标题'?'title':'body';
    if(!match[2].trim()||match[2].length>(key==='title'?72:200))throw Error('请缩短文字');
    return {kind:'replace',key,value:match[2].trim()};
  });
  if(edits.length>8)throw Error('请缩短本次操作');
  if(edits.some(e=>e.kind==='replace')&&edits.length>1)throw Error('一次只能修改当前页的一个文本框');
  return {edits,exportFile};
}

// This guard never supplies text. It can only narrow the operations allowed
// for the current turn. Only native function calls provide replacement data.
function permit(edit,limits,pages){
  const {edits,exportFile}=edit;
  if(limits.withdrawn)throw Error('用户更改了操作范围');
  if(edit.batch&&pages.length)throw Error('仅空白文稿可整份创建');
  if(limits.field&&edits.some(e=>e.kind!=='replace'||limits.field!==e.key))throw Error('只允许修改指定的文本框');
  if(limits.field&&!edits.length&&!limits.replaced)throw Error('请先完成当前页的修改');
  if(exportFile&&!limits.export)throw Error('尚未确认导出');
  if(!pages.length&&edits[0]?.kind!=='insert')throw Error('当前没有可修改的页面');
  const seen=new Set(pages.map(p=>p.title));
  for(const e of edits){
    if(e.kind==='insert'){
      if(limits.noAdd||seen.has(e.page.title)||seen.size>=16)throw Error('不能重复或追加页面');
      seen.add(e.page.title);
    }else if(pages.at(-1)[e.key]===e.value)throw Error('文字未变化');
  }
}

async function perform({edit,driver,queue,note,progress,pages,limits,visible,check,preview}){
  permit(edit,limits,pages);
  if(preview.active){
    check();
    await driver.preview(false);
    preview.active=false;
    check();
  }
  for(const op of edit.edits){
    const index=op.kind==='insert'?pages.length:pages.length-1;
    await queue.dispatch(op.kind,index,async(mark,transition,active)=>{
      const old=pages[index];
      if(pages.length&&!(await driver.matches(pages)))throw Error('文稿已由用户修改');
      active();
      permit({edits:[op],exportFile:edit.exportFile},limits,pages);
      const page=op.kind==='insert'?op.page:{...old,[op.key]:op.value};
      note('edit.request',{kind:op.kind,field:op.key,index});
      driver.uncertain=op.kind;
      const reply=op.kind==='insert'?await driver.insert(index,page):await driver.replace(index,op.key,old,page);
      if(!reply.ok||reply.count!==index+1)throw Error('写入未核实，停止操作');
      // A submitted Apple event may have finished while the user spoke.
      // Track the committed state separately from permission to continue.
      pages[index]=page;
      driver.uncertain=null;
      queue.confirmed=pages.length;
      active();
      if(op.kind==='replace')limits.replaced=true;
      transition('readback');
      note('edit.readback',{kind:op.kind,index,field:op.key,...reply});
      await visible(mark,index);
      active();
      transition('observed');
      progress({operation:op.kind,index});
      if(driver.snapshots)await driver.snapshot(driver.snapshotId++);
    });
  }
  if(!edit.exportFile)return {ok:true,pages:pages.length,exported:false};
  await queue.dispatch('save',pages.length,async()=>{
    permit({edits:[],exportFile:true},limits,pages);
    note('save.request',{pages:pages.length});
    driver.uncertain='save';
    await driver.save(pages);
    driver.uncertain=null;
    note('save.readback',{pages:pages.length});
  });
  return queue.dispatch('export',pages.length,async(_mark,transition,active)=>{
    permit({edits:[],exportFile:true},limits,pages);
    note('export.request',{pages:pages.length});
    driver.uncertain='export';
    await driver.export(pages.length);
    transition('exported');
    active();
    const result=await driver.verify(pages);
    if(!result.ok||result.pages!==pages.length||result.extra_texts)throw Error('PPTX 不匹配');
    driver.uncertain=null;
    active();
    note('export.verified',result);
    return {ok:true,pages:pages.length,exported:true};
  });
}
module.exports={livePlugin,parseEdit,permit,perform};
