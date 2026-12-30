'use strict';
const {Receipts}=require('../../solo/receipts.cjs');
const {tools,command}=require('./slides.cjs');
const {Keynote}=require('./keynote.cjs');

function parse(name,args,brief){
  const {pages}=command(name,args);
  const match=brief?.match(/(?:^|[，。\s])(?:制作|共|需要|一共)?([1-9]|1[0-6]|[一二三四五六七八九十])\s*页(?:依次|[，。\s])/u);
  const expected=match&&(Number(match[1])||' 一二三四五六七八九十'.indexOf(match[1]));
  if(expected&&pages.length!==expected)throw Error('页数与用户要求不符，请重新提交完整文稿');
  return pages;
}

async function applyPages({pages,driver,guard,visible,note,progress,queue=new Receipts({driver,guard,note})}){
  for(const [index,page] of pages.entries()){
    await queue.dispatch('insert',index,async (mark,transition,check)=>{
      note('edit.request',{index,layout:page.layout});
      let result;
      try{
        result=await driver.insert(index,page);
        if(!result.ok||result.count!==index+1)throw Error('Keynote did not confirm the edit');
      }catch(error){
        // A lost reply is not a failed write. Read once, never type twice.
        check();
        if(!driver.matches||!(await driver.matches(pages.slice(0,index+1))))throw error;
        check();
        result={ok:true,count:index+1,reconciled:true};
        queue.reconciled++;
      }
      queue.confirmed=index+1;
      transition('readback');
      note('edit.readback',{index,...result});
      check();
      await visible(mark,index);
      transition('observed');
      progress?.({operation:'insert',confirmed:index+1,total:pages.length});
      check();
      if(driver.snapshots)await driver.snapshot(index);
    });
  }
  await queue.dispatch('save',pages.length,async()=>{
    note('save.request',{pages:pages.length});
    await driver.save(pages);
    note('save.readback',{pages:pages.length});
    progress?.({operation:'save',confirmed:pages.length});
  });
  return queue.dispatch('export',pages.length,async (_mark,transition,check)=>{
    note('export.request',{format:'PowerPoint'});
    await driver.export(pages.length);
    transition('exported');
    check();
    const result=await driver.verify(pages);
    if(!result.ok||result.pages!==pages.length)throw Error('PPTX verification failed');
    note('export.verified',result);
    return result;
  });
}

module.exports={
  id:'keynote',app:'Keynote',label:'Keynote',scope:'presentation',tools,parse,
  createDriver:(...args)=>new Keynote(...args),
  describe:pages=>({pages:pages.length,layouts:pages.map(p=>p.layout)}),
  execute:applyPages,
  receipt:result=>({ok:true,pages:result.pages,verified:true,format:'Keynote + PPTX'})
};
