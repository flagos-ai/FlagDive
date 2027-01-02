import {createAgentRuntime} from '../../FlagDive/pi/agent.mjs';
import {createRuntime} from '../../FlagDive/pi/runtime.mjs';
import {createHash,randomBytes} from 'node:crypto';
import {lstat,open,readFile,rename,stat,realpath,unlink} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {queueSheet} from './order-queue.mjs';

export const template='ORDER | RED | BLUE | ACTUAL RED | ACTUAL BLUE\nR17 | B | A | - | -\nR28 | C | B | C | B\nR42 | A | B | - | -\n';

const HEADER='ORDER | RED | BLUE | ACTUAL RED | ACTUAL BLUE';
const ROW=/^([^|\s]+) \| ([^|\s]+) \| ([^|\s]+) \| (-|[^|\s]+) \| (-|[^|\s]+)$/;
const digest=text=>createHash('sha256').update(text).digest('hex');

function parseDocument(text){
  if(typeof text!=='string')throw Error('Invalid document');
  const finalNewline=text.endsWith('\n');
  const body=finalNewline?text.slice(0,-1):text;
  if(body.includes('\r'))throw Error('Invalid document');
  const lines=body.split('\n');
  if(lines[0]!==HEADER||lines.length<2)throw Error('Invalid document');
  const rows=new Map();
  for(let i=1;i<lines.length;i++){
    const match=ROW.exec(lines[i]);
    if(!match)throw Error('Invalid document row');
    const [,id,red,blue,actualRed,actualBlue]=match;
    if(rows.has(id))throw Error('Duplicate order');
    rows.set(id,{index:i,id,red,blue,actualRed,actualBlue,line:lines[i]});
  }
  return {lines,finalNewline,rows};
}

function checkOpenRow(doc,id){
  const row=doc.rows.get(id);
  if(!row)throw Error('Unknown order');
  if(row.actualRed!=='-'||row.actualBlue!=='-')throw Error('Completed order');
  return row;
}

function checkOrder(order,id,row){
  if(!order||typeof order!=='object'||Array.isArray(order))throw Error('Invalid order');
  if(order.id!==id)throw Error('Order ID mismatch');
  if(order.red!==row.red||order.blue!==row.blue)throw Error('Order destination mismatch');
}

function checkEvidence(evidence,order){
  const eq=(value,expected)=>Array.isArray(value)&&value.length===expected.length&&expected.every((v,i)=>value[i]===v);
  if(!evidence||typeof evidence!=='object'||Array.isArray(evidence))throw Error('Unverified sort evidence');
  if(!eq(evidence.colors,['red','blue'])||!eq(evidence.lifts,[0,1])||!eq(evidence.releases,[0,1])||
     !eq(evidence.bins,['C',order.blue])||evidence.held!==null||evidence.intent!=='C'||
     !eq(evidence.settled,['C',order.blue]))throw Error('Unverified sort evidence');
}

function updatedText(doc,row,actualRed,actualBlue){
  const lines=doc.lines.slice();
  const cells=row.line.split(' | ');
  cells[3]=actualRed;
  cells[4]=actualBlue;
  lines[row.index]=cells.join(' | ');
  const body=lines.join('\n');
  return doc.finalNewline?body+'\n':body;
}

function checkFinal(doc,finalText,row,order){
  if(finalText!==updatedText(doc,row,'C',order.blue))throw Error('Unrelated row changed');
  const final=parseDocument(finalText);
  if(final.lines.length!==doc.lines.length||final.lines[0]!==HEADER)throw Error('Unrelated row changed');
  for(const [id,old] of doc.rows){
    const now=final.rows.get(id);
    if(!now)throw Error('Unrelated row changed');
    if(id===order.id){
      if(now.red!==old.red||now.blue!==old.blue||now.actualRed!=='C'||now.actualBlue!==order.blue)throw Error('Order row not updated');
    }else if(now.line!==old.line)throw Error('Unrelated row changed');
  }
}

async function readOptional(path){
  try{return await readFile(path,'utf8');}
  catch(e){if(e.code==='ENOENT')return null;throw e;}
}

async function draftSize(path){
  let info;
  try{info=await lstat(path);}
  catch(e){if(e.code==='ENOENT')return null;throw e;}
  if(!info.isFile()||info.nlink!==1)throw Error('Draft mismatch');
  return info.size;
}

async function createEmptyDraft(path){
  let handle;
  try{handle=await open(path,'wx',0o600);}
  catch(e){if(e.code==='EEXIST')throw Error('Draft exists');throw e;}
  await handle.close();
}

async function syncDir(dir){
  let handle;
  try{handle=await open(dir,'r');await handle.sync();}
  catch{}
  finally{if(handle)await handle.close().catch(()=>{});}
}

async function durableCreate(path,data){
  const handle=await open(path,'wx',0o600);
  try{await handle.writeFile(data);await handle.sync();}
  finally{await handle.close();}
  await syncDir(dirname(path));
}

async function durableReplace(path,data){
  const temp=`${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  try{
    const handle=await open(temp,'wx',0o600);
    try{await handle.writeFile(data);await handle.sync();}
    finally{await handle.close();}
    await rename(temp,path);
    await syncDir(dirname(path));
  }catch(e){await unlink(temp).catch(()=>{});throw e;}
}

async function lockRoot(root){
  const lockPath=join(root,'.flagdive-ledger.lock');
  let handle;
  try{handle=await open(lockPath,'wx',0o600);}
  catch(e){if(e.code==='EEXIST')throw Error('Ledger locked');throw e;}
  try{await handle.writeFile(`${process.pid}\n`);await handle.sync();}
  catch(e){
    await handle.close().catch(()=>{});
    await unlink(lockPath).catch(()=>{});
    throw e;
  }
  return async()=>{
    await handle.close().catch(()=>{});
    await unlink(lockPath).catch(()=>{});
  };
}

function parseState(raw,message){
  let value;
  try{value=JSON.parse(raw);}catch{throw Error(message);}
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error(message);
  return value;
}

const singleSheet={
  parse(text,id){
    const doc=parseDocument(text);
    return {doc,row:checkOpenRow(doc,id)};
  },
  bind({row},picked){
    checkOrder(picked,row.id,row);
    return {id:row.id,red:picked.red,blue:picked.blue};
  },
  finish({doc,row},order,evidence){
    checkEvidence(evidence,order);
    const finalText=updatedText(doc,row,'C',order.blue);
    checkFinal(doc,finalText,row,order);
    return finalText;
  }
};

function verifyJournal(result,started,{sourcePath,draftPath,id,sheet}){
  if(result.kind!=='result'||result.source!==sourcePath||result.draft!==draftPath||result.id!==id)throw Error('Result journal mismatch');
  if(typeof result.originalText!=='string'||typeof result.finalText!=='string')throw Error('Unverified result');
  if(started.kind!=='started'||started.source!==sourcePath||started.draft!==draftPath||started.id!==id)throw Error('Started marker mismatch');
  // Legacy two-parcel journals predate action IDs. Queue journals never do.
  if(started.action_id!==result.action_id||
     (sheet!==singleSheet&&(typeof result.action_id!=='string'||!result.action_id)))
    throw Error('Placement receipt mismatch');
  const parsed=sheet.parse(result.originalText,id);
  const order=sheet.bind(parsed,result.order);
  if(sheet.finish(parsed,order,result.evidence)!==result.finalText)throw Error('Result journal mismatch');
  if(result.originalHash!==digest(result.originalText)||result.finalHash!==digest(result.finalText))throw Error('Result journal mismatch');
  if(!isDeepStrictEqual(started.order,order)||
     started.originalHash!==result.originalHash)throw Error('Started marker mismatch');
  return {original:result.originalText,finalText:result.finalText,parsed,order};
}

export async function fulfill({fixture,id,desktop,select,sort,fault='none',trace={},note,signal,queueScenario}={}){
  const sheet=queueScenario===undefined?singleSheet:queueSheet(queueScenario);
  trace.read=false;
  trace.placement=false;
  trace.write=false;
  trace.reopen=false;
  if(!fixture||typeof fixture!=='object')throw Error('Invalid fixture');
  const {root,source,draft}=fixture;
  if(typeof root!=='string'||typeof source!=='string'||typeof draft!=='string')throw Error('Invalid fixture');
  if(typeof id!=='string'||!id)throw Error('Invalid order ID');
  if(!desktop||typeof desktop.read!=='function'||typeof desktop.stage!=='function')throw Error('Invalid desktop');
  if(typeof select!=='function'||typeof sort!=='function')throw Error('Invalid callbacks');
  if(!['none','interrupted','lost_ack'].includes(fault))throw Error('Unknown fault');
  const rootPath=resolve(root);
  const info=await stat(rootPath);
  if(!info.isDirectory())throw Error('Invalid fixture root');
  const rootDir=await realpath(rootPath);
  const sourcePath=resolve(source);
  const draftPath=resolve(draft);
  if(sourcePath===draftPath)throw Error('Invalid fixture');
  const key=createHash('sha256').update(sourcePath).update('\0').update(id).digest('hex').slice(0,24);
  const startedPath=join(rootDir,`.flagdive-ledger-${key}.started.json`);
  const resultPath=join(rootDir,`.flagdive-ledger-${key}.result.json`);
  const release=await lockRoot(rootDir);
  try{
    const sourceIs=async (text,ctx)=>{
      let bytes;
      try{bytes=await readFile(sourcePath);}catch{return false;}
      if(!bytes.equals(Buffer.from(text,'utf8')))return false;
      ctx.guard();
      try{
        if(await desktop.read(ctx)!==text)return false;
        return (await readFile(sourcePath)).equals(bytes);
      }catch{return false;}
    };
    const draftIs=async text=>{
      let bytes;
      try{bytes=await readFile(draftPath);}catch{return false;}
      return bytes.equals(Buffer.from(text,'utf8'));
    };
    const startedRaw=await readOptional(startedPath);
    const resultRaw=await readOptional(resultPath);
    let state,reopenedOnly=false;
    if(resultRaw!==null){
      const result=parseState(resultRaw,'Unverified result');
      if(startedRaw===null)throw Error('Started marker missing');
      const started=parseState(startedRaw,'Invalid started marker');
      state=verifyJournal(result,started,{sourcePath,draftPath,id,sheet});
      trace.read=true;
      trace.placement=true;
      const bytes=await readFile(sourcePath).catch(()=>null);
      reopenedOnly=!!bytes?.equals(Buffer.from(state.finalText,'utf8'));
      if(!reopenedOnly&&!bytes?.equals(Buffer.from(state.original,'utf8')))throw Error('Source changed');
    }else{
      if(startedRaw!==null)throw Error('Started without verified result');
      if(await draftSize(draftPath)!==null)throw Error('Draft exists');
    }

    // The ledger holds the paths, document and evidence privately. The
    // decision interface gets only the fixed action kind and device.
    const commit=createRuntime({plugins:[{id:'ledger',label:'Order sheet',tools:()=>[{
      name:'commit_order',description:'Publish the verified order draft.',
      parameters:{type:'object',properties:{id:{type:'string',enum:[id]}},required:['id'],additionalProperties:false}
    }]}]});
    const computer={
      type:'computer',actions:['read_order','write_order','reopen_order'],
      async dispatch(_,ctx){
        if(ctx.action.kind==='read_order'){
          const original=await desktop.read(ctx);
          ctx.accepted();
          // Selection can send the whole sheet to the model. Check it
          // before disclosure and again after selection in verify().
          if(typeof original!=='string')throw Error('Invalid document');
          if(!(await readFile(sourcePath)).equals(Buffer.from(original)))throw Error('Source changed');
          const parsed=sheet.parse(original,id);
          ctx.guard();
          const picked=await select({text:original,id});
          state={original,parsed,order:sheet.bind(parsed,picked)};
          return {id};
        }
        if(reopenedOnly){
          const reopened=await desktop.read(ctx);
          ctx.accepted();
          return {id,reopened};
        }
        const {original,finalText}=state;
        // The editor can fail after exclusive creation but before typing.
        // Recover only a missing or still-empty draft for this journal.
        const size=await draftSize(draftPath);
        if(resultRaw===null&&size!==null)throw Error('Draft exists');
        if(size===null||size===0){
          if(!await sourceIs(original,ctx))throw Error('Source changed');
          ctx.guard();
          if(size===null)await createEmptyDraft(draftPath);
          else if(await draftSize(draftPath)!==0)throw Error('Draft mismatch');
          ctx.guard();
          if(await desktop.stage(finalText,ctx)!==finalText||!await draftIs(finalText))
            throw Error('Draft mismatch');
        }
        // TextEdit and the robot already own their own Pi calls. Only the
        // final filesystem operation needs a new Pi tool here.
        if(!await sourceIs(original,ctx))throw Error('Source changed');
        return commit.dispatch({id:ctx.action.action_id,name:'commit_order',args:{id},
          model:'order-host',signal:ctx.signal,async execute(){
            if(await draftSize(draftPath)!==Buffer.byteLength(finalText)||!await draftIs(finalText))
              throw Error('Draft mismatch');
            if(!(await readFile(sourcePath)).equals(Buffer.from(original)))throw Error('Source changed');
            if(fault==='interrupted')throw Error('Interrupted write');
            ctx.guard();
            await rename(draftPath,sourcePath);
            ctx.accepted();
            return {id};
          }});
      },
      async verify(reply,ctx){
        const {original,finalText}=state;
        const bytes=await readFile(sourcePath).catch(()=>null);
        if(ctx.action.kind==='read_order'){
          ctx.observed();
          if(!bytes?.equals(Buffer.from(original)))throw Error('Source changed');
          trace.read=true;
          return reply.id===id;
        }
        if(!bytes?.equals(Buffer.from(finalText)))throw Error('Write mismatch');
        trace.write=true;
        if(!reopenedOnly&&fault==='lost_ack')throw Error('Lost receipt');
        ctx.guard();
        const reopened=reopenedOnly?reply.reopened:await desktop.read(ctx);
        ctx.observed();
        if(reopened!==finalText)throw Error(reopenedOnly?'Source changed':'Reopen mismatch');
        if(!(await readFile(sourcePath)).equals(bytes))throw Error('Source changed');
        trace.reopen=true;
        return reply.id===id;
      }
    };
    const arm={
      type:'robot',actions:['sort_order'],
      async dispatch(_,ctx){
        const {original,order}=state;
        if(!await sourceIs(original,ctx))throw Error('Source changed');
        ctx.guard();
        await durableCreate(startedPath,JSON.stringify({kind:'started',source:sourcePath,draft:draftPath,
          id,order,originalHash:digest(original),action_id:ctx.action.action_id}));
        if(!(await readFile(sourcePath)).equals(Buffer.from(original)))throw Error('Source changed');
        ctx.guard();
        const evidence=await sort(structuredClone(order),ctx);
        ctx.accepted();
        return evidence;
      },
      async verify(evidence,ctx){
        const {original,parsed,order}=state;
        ctx.observed();
        const finalText=sheet.finish(parsed,order,evidence);
        await durableReplace(resultPath,JSON.stringify({kind:'result',source:sourcePath,draft:draftPath,
          id,order,evidence,originalText:original,finalText,originalHash:digest(original),
          finalHash:digest(finalText),action_id:ctx.action.action_id}));
        state.finalText=finalText;
        trace.placement=true;
        return true;
      }
    };
    const plan=resultRaw!==null?[]:[
      {device:'desktop',kind:'read_order',ttl_ms:60000},
      {device:'arm',kind:'sort_order',ttl_ms:120000}
    ];
    plan.push({device:'desktop',kind:reopenedOnly?'reopen_order':'write_order',ttl_ms:60000});
    const runtime=createAgentRuntime({devices:{desktop:computer,arm},note,
      authorize:({type,args})=>type==='action'&&Object.keys(args).length===0&&!signal?.aborted});
    const task=runtime.start(plan);
    const cancel=()=>task.control({...task.snapshot(),kind:'cancel'});
    signal?.throwIfAborted();
    signal?.addEventListener('abort',cancel,{once:true});
    try{
      for(let i=0;i<plan.length;i++){
        signal?.throwIfAborted();
        await task.run();
      }
      return state.finalText;
    }finally{signal?.removeEventListener('abort',cancel)}
  }finally{
    await release();
  }
}
