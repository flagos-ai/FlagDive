'use strict';
// Two real, separately requested outputs. No model access to the judge.
// The existing one-slide native plugin owns its own document only.
const {randomInt}=require('node:crypto');
const keynote=require('../../FlagDive/plugins/keynote/index.cjs');

function sheet(){
  const ids=new Set();
  while(ids.size<6)ids.add(randomInt(100,1000));
  const chosen=new Set();
  while(chosen.size<2)chosen.add(randomInt(6));
  return ['单号,金额,状态',...[...ids].map((id,i)=>[id,randomInt(10,100),chosen.has(i)?'通过':'待审'].join(','))].join('\n');
}
function expected(text,revised=false){
  return text.split('\n').slice(1).filter(line=>line.endsWith(revised?',待审':',通过'))
    .map(line=>line.split(',').slice(0,2)).flat().join(',');
}

// Separate native profile. A fresh AX document + SCWindow observation
// authorizes the queue, as in the Computer driver. Never claim a pixel
// observation of Keynote. The remote track stays masked during this tool.
function nativeWindow(driver,guard,note){
  let mark;
  const inspect=driver.check.bind(driver);
  driver.mark=()=>mark;
  driver.check=async()=>{
    mark=undefined;
    guard();
    const window=await inspect();
    guard();
    if(!window.window_id||window.window_id!==driver.windowId||!window.pid||window.pid!==driver.windowPid)
      throw Error('Changed Keynote target');
    mark={app:driver.app,id:window.window_id,captured:performance.now(),source:'AX+SCWindow'};
    note('report.window',{source:mark.source});
    return window;
  };
}

function terminal(root,note,audit){
  return {...keynote,audit,
    tools(){
      const [tool]=keynote.tools('');
      return [{...tool,description:'按用户要求在 Keynote 中创建一页演示文稿、保存、导出并结束操作。标题、正文均由你提供，slides 格式为 数字|标题|正文。这是最后一步。'}];
    },
    parse(name,args){
      const pages=keynote.parse(name,args);
      if(pages.length!==1)throw Error('One-page grant exceeded');
      return pages;
    },
    async run(pages,signal){
      const driver=keynote.createDriver(root,note,signal);
      const guard=()=>signal.throwIfAborted();
      await driver.prepare();
      nativeWindow(driver,guard,note);
      const verified=await keynote.execute({pages,driver,guard,note,visible:async()=>{
        await driver.check();
        if(!await driver.matches(pages))throw Error('Changed page after insertion');
        await driver.check();
        note('report.content',{matched:true});
      }});
      guard();
      const reopened=await driver.matches(pages,'reopenClose');
      note('report.reopen',{reopened,slide:pages[0],editable:verified.editable_texts,extra:verified.extra_texts});
      if(!reopened||verified.editable_texts!==2||verified.extra_texts!==0)
        throw Error('Export did not round-trip');
      return keynote.receipt(verified);
    }};
}
module.exports={sheet,expected,terminal,nativeWindow};
