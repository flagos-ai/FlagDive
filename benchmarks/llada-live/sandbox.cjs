'use strict';

// File-backed fixture for exercising the real Pi boundary. No graphical
// application or model is involved. Setup and the final judge own separate
// file reads. The only editor write after setup occurs in driver.issue().
const fs=require('node:fs');
const path=require('node:path');
const {isDeepStrictEqual:equal}=require('node:util');
const home=path.resolve(__dirname,'../../experiments/llada-live');
const plugin={id:'replay-document',tools:()=>[{
  name:'write_row',description:'Set one sandbox document row.',
  parameters:{type:'object',additionalProperties:false,required:['row','text'],
    properties:{row:{type:'integer',minimum:1,maximum:64},text:{type:'string',minLength:1,maxLength:128}}}
}]};

function createSandbox(environment){
  fs.mkdirSync(home,{recursive:true});
  const root=fs.mkdtempSync(path.join(home,'trial-'));
  const file=path.join(root,'document.json'),table=path.join(root,'source.json');
  fs.writeFileSync(file,JSON.stringify(environment.editor),{mode:0o600});
  if(environment.source)fs.writeFileSync(table,JSON.stringify(environment.source),{mode:0o600});
  const read=()=>JSON.parse(fs.readFileSync(file,'utf8'));
  const writes=[];
  let frame=0;
  const driver={
    windowId:1,app:'sandbox',check:async()=>({window_id:1}),
    mark:()=>({id:++frame,app:'sandbox',captured:performance.now()}),
    issue({args:{row,text}},ctx){
      const rows=read();
      if(row>rows.length||/[\p{C}]/u.test(text))throw Error('Unsafe row');
      rows[row-1]=text;
      ctx.check();
      fs.writeFileSync(file,JSON.stringify(rows));
      writes.push({id:ctx.id,index:ctx.index,row,text,revision:ctx.revision});
      return {posted:true,id:ctx.id};
    },
    verify({args},{posted,id}){
      return posted===true&&writes.at(-1)?.id===id&&read()[args.row-1]===args.text;
    },
    readback({args},{index,state}){
      const latest=writes.findLast(w=>w.row===args.row);
      const current=read()[args.row-1];
      if(latest?.index>=index&&current===latest.text)return 'confirmed';
      // Only this isolated, synchronous file driver can prove absence.
      if(state==='unknown'&&!writes.some(w=>w.index===index)&&
         current===(latest?.text??environment.editor[args.row-1]))return 'absent';
      return 'unknown';
    },
    finalCheck(effects){
      const expected=[...environment.editor];
      for(const {args} of effects)expected[args.row-1]=args.text;
      return equal(expected,read());
    }
  };
  return {driver,plugin,writes,source:()=>JSON.parse(fs.readFileSync(table,'utf8')),
    judge:expected=>equal(expected,read()),dispose:()=>fs.rmSync(root,{recursive:true,force:true})};
}
module.exports={createSandbox};
