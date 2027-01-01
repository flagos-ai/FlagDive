// TextEdit only receives a freshly generated fixture or a blank sibling draft.
// Never type into the source. Close only our own unedited, disk-matching windows.
import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {createComputer} from '../../FlagDive/plugins/computer/index.cjs';

const exec=promisify(execFile);
const helper=name=>fileURLToPath(new URL('../../.build/'+name,import.meta.url));
const app='com.apple.TextEdit';

export function textEdit({root,tag,sample,source,draft}){
  async function open(path,output,ctx){
    ctx?.guard();
    const writing=output!==undefined;
    try{
      await exec('/usr/bin/open',['-b',app,path],{timeout:6000});
      let pin;
      for(let i=0;i<12&&!pin;i++){
        await sleep(200);
        ctx?.guard();
        const request={app,path,action:'readback'};
        const result=exec(helper('Accessibility'),[root],{timeout:4000});
        result.child.stdin.on('error',()=>{});
        result.child.stdin.end(JSON.stringify(request));
        const {stdout}=await result.catch(e=>e);
        const row=JSON.parse(stdout||'{}');
        if(row.ok&&row.path===path&&row.front&&row.window&&row.pid)
          pin={pid:row.pid,number:row.window};
      }
      if(!pin)throw Error('Cannot bind TextEdit fixture');
      const name=writing?'stage_result':'read_sheet';
      const profile={tools:[{name,description:'Access the current synthetic order document.',
        parameters:{type:'object',properties:{},required:[],additionalProperties:false}}],
        async execute({perform}){
          const target='sheet';
          const view=await perform('readback',{target});
          if(!view.front||typeof view.text!=='string')throw Error('Sheet unavailable');
          if(!writing)return view.text;
          const editors=view.elements.filter(e=>e.editable&&e.role==='AXTextArea');
          if(view.text!==''||editors.length!==1)throw Error('Expected an empty draft');
          await perform('type',{target,id:editors[0].id,text:output});
          await perform('save',{target,text:output});
          return (await perform('readback',{target})).text;
        }};
      const sheet={app,path,pin,...(writing?{write:true,save:true,initial:''}:{})};
      ctx?.guard();
      const pc=await createComputer({root,targets:{sheet},profile,guard:ctx?.guard});
      const id=ctx?`${ctx.action.action_id}/${randomUUID()}`:'sheet';
      try{return await pc.dispatch({generation:pc.generation,id,name,args:{},model:'order-host'})}
      finally{pc.takeover()}
    }finally{
      await exec(helper('CloseTrial'),[root,tag,sample],{timeout:15000});
    }
  }
  return {read:ctx=>open(source,undefined,ctx),stage:(text,ctx)=>open(draft,text,ctx)};
}
