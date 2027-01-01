'use strict';
const path=require('node:path');
const fs=require('node:fs/promises');
const {promisify}=require('node:util');
const exec=promisify(require('node:child_process').execFile);
const {setTimeout:delay}=require('node:timers/promises');

// A granted AXRow may open a small, local .txt document. Only the OS
// reads its contents for the model. Never forward paths or source handles.
async function openText({base,root,filename,signal,invoke,launch=exec,guard=()=>{}}){
  const app='com.apple.TextEdit';
  if(path.basename(filename)!==filename||filename.startsWith('.')||!filename.endsWith('.txt'))
    throw Error('Invalid source');
  const file=path.join(base,filename);
  if(!file.startsWith(path.resolve(root)+path.sep)||await fs.realpath(file)!==file)
    throw Error('Source outside workspace');
  const stamp=await fs.lstat(file);
  if(!stamp.isFile()||stamp.nlink!==1||stamp.size>4096)throw Error('Unsupported source');
  signal.throwIfAborted();
  guard();
  await launch('/usr/bin/open',['-b',app,file],{timeout:3500,signal});
  let previous;
  for(let i=0;i<8;i++){
    await delay(140,undefined,{signal});
    guard();
    let row;
    try{row=await invoke(root,{app,path:file,action:'readback'},signal)}
    catch(e){
      if(!previous&&['AX document','AX hidden'].includes(e.message))continue;
      throw e;
    }
    if(!row.ok||row.app!==app||row.path!==file||!row.window||!row.pid)throw Error('Source changed');
    if(!row.front&&!previous)continue;
    if(!row.front||typeof row.text!=='string'||row.text.length>4096)throw Error('Source unavailable');
    if(!previous){previous=row;continue}
    const now=await fs.lstat(file);
    if(previous.pid!==row.pid||previous.window!==row.window||previous.text!==row.text||
       stamp.ino!==now.ino||stamp.dev!==now.dev||stamp.mtimeMs!==now.mtimeMs||stamp.size!==now.size)
      throw Error('Source changed');
    signal.throwIfAborted();
    return {pin:{app,path:file,pid:row.pid,window:row.window,text:row.text},
      target:'source',front:true,elements:[{role:'AXTextArea',text:row.text,editable:false}]};
  }
  throw Error('Source did not become visible');
}
module.exports={openText};
