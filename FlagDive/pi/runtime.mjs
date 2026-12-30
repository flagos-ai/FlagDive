// Pi owns tool argument validation and the execution hooks. The existing
// Realtime session owns inference, media timing and exactly one wire reply.
import {runToolCall} from '@earendil-works/pi-agent-core';
import {isDeepStrictEqual} from 'node:util';

const available=new Map([['keynote',()=>import('../plugins/keynote/index.cjs')]]);
export async function loadPlugin(id){
  const load=available.get(id);
  if(!load)throw Error('Unavailable desktop capability');
  return (await load()).default;
}

export function createRuntime({plugins=[],brief='',note=()=>{}}={}){
  const allowed=new Map();
  for(const plugin of plugins){
    for(const t of plugin.tools(brief)){
      if(allowed.has(t.name))throw Error('Ambiguous tool registration');
      allowed.set(t.name,{tool:t,plugin});
    }
  }
  const declarations=[...allowed.values()].map(entry=>entry.tool);
  let busy=false;
  async function dispatch({id,name,args,signal,model,execute}){
    const target=allowed.get(name);
    if(!target)throw Error('Tool disabled');
    if(busy)throw Error('Tool already in progress');
    busy=true;
    const started=performance.now();
    const call={type:'toolCall',id,name,arguments:structuredClone(args)};
    // A context for hooks only. There is no provider, HTTP client, prompt
    // or secondary inference call. Do not invent a transcript or usage.
    const assistantMessage={role:'assistant',model,content:[call],timestamp:Date.now(),stopReason:'toolUse'};
    let localError;
    const tool={...target.tool,label:target.plugin.label,
      async execute(callId,validated,abort,onUpdate){
        try{
          if(callId!==id||abort!==signal)throw Error('Tool identity changed');
          abort.throwIfAborted();
          const details=await execute(validated,progress=>onUpdate?.({content:[],details:progress}));
          return {content:[{type:'text',text:JSON.stringify(details)}],details};
        }catch(error){localError=error;throw error}
      }};
    const tools=[tool];
    try{
      note('pi.dispatch',{id,name,plugin:target.plugin.id});
      const out=await runToolCall(call,{
        tools,signal,assistantMessage,context:{systemPrompt:'',messages:[assistantMessage],tools},
        beforeToolCall(ctx){
          const permitted=ctx.toolCall.id===id&&ctx.toolCall.name===name&&isDeepStrictEqual(args,ctx.args);
          note('pi.before',{id,permitted});
          if(!permitted)return {block:true,reason:'Rejected type coercion'};
        },
        onUpdate:partial=>note('pi.update',{id,...partial.details}),
        afterToolCall:ctx=>{note('pi.after',{id,isError:ctx.isError})}
      });
      note('pi.outcome',{id,isError:out.isError,duration_ms:out.durationMs,
        wall_ms:Math.round(performance.now()-started)});
      signal.throwIfAborted();
      if(out.isError)throw localError||Error('Tool validation or permission failed');
      return out.result.details;
    }finally{busy=false}
  }
  return {declarations,dispatch};
}
