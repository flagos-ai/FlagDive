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

// Retry only a timed-out read. Never retry a native edit or an unknown
// application response. check() already verifies PID, document and foreground.
function localFrames(driver,guard,note){
  let mark,serial=0,retried=false;
  const inspect=driver.check.bind(driver);
  driver.mark=()=>mark;
  driver.check=async()=>{
    mark=undefined;
    const before=await inspect();
    guard();
    try{await driver.snapshot(serial)}
    catch(e){
      if(retried||e.code!=='SNAPSHOT_TIMEOUT')throw e;
      retried=true;
      guard();
      const fresh=await inspect();
      if(fresh.window_id!==before.window_id)throw Error('Changed Keynote target');
      guard();
      note('snapshot.retry',{index:serial});
      await driver.snapshot(serial);
    }
    const captured=performance.now();
    const after=await inspect();
    if(before.window_id!==after.window_id)throw Error('Changed Keynote target');
    mark={app:driver.app,captured,id:++serial};
    return after;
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
      // Keynote is outside the three desktop video grants. Keep it masked
      // remotely. Use local verified SCWindow snapshots for the native queue.
      localFrames(driver,guard,note);
      const verified=await keynote.execute({pages,driver,guard,note,visible:async()=>{await driver.check()}});
      guard();
      const reopened=await driver.matches(pages,'reopenClose');
      note('report.reopen',{reopened,slide:pages[0],editable:verified.editable_texts,extra:verified.extra_texts});
      if(!reopened||verified.editable_texts!==2||verified.extra_texts!==0)
        throw Error('Export did not round-trip');
      return keynote.receipt(verified);
    }};
}
module.exports={sheet,expected,terminal,localFrames};
