'use strict';
// One optional planning request per task. No SDK, proxy discovery, inherited
// auth, cloud fallback, raw AX data, screen pixels or speech buffers.
const https=require('node:https');
const {randomUUID}=require('node:crypto');
const {validate}=require('../gateway.cjs');
const model='MiniMax-M4';
const safe=new Set(['focus','observe','readback']);
const reasons=new Set(['complex','blocked','repeated_failure']);
const declaration={
  name:'request_plan',
  description:'仅在需复杂规划或自己无法解决时，请求一次内网规划帮助。普通操作直接完成。只可返回观察建议。',
  parameters:{type:'object',properties:{reason:{type:'string',description:'complex 或 blocked'}},required:['reason']}
};

function endpoint(env){
  // Attestation is an operator decision, not a claim that a private IP proves
  // residency. Only a dedicated IP with a valid certificate is supported.
  if(env.FLAGDIVE_M4_LOCAL_VERIFIED!=='1')throw Error('Private M4 backend is not verified');
  const match=/^https:\/\/([0-9.]+):([1-9][0-9]{0,4})$/.exec(env.FLAGDIVE_M4_ORIGIN||'');
  if(!match||Number(match[2])>65535)throw Error('Expected https://PRIVATE_IP:PORT');
  return {hostname:validate(match[1]),port:Number(match[2])};
}
function send(address,body,signal){
  return new Promise((resolve,reject)=>{
    const payload=Buffer.from(JSON.stringify(body));
    const req=https.request({...address,path:'/v1/chat/completions',method:'POST',
      agent:false,rejectUnauthorized:true,signal,
      headers:{'Content-Type':'application/json','Content-Length':payload.length}},res=>{
      const parts=[];
      let n=0;
      res.on('error',reject);
      if(res.statusCode!==200){res.destroy();reject(Error('Private inference unavailable'));return}
      res.on('data',piece=>{
        n+=piece.length;
        if(n>32768){res.destroy(Error('Oversized plan'));return}
        parts.push(piece);
      });
      res.on('end',()=>{
        try{resolve(JSON.parse(Buffer.concat(parts).toString('utf8')))}
        catch{reject(Error('Invalid planning response'))}
      });
    });
    req.on('error',reject);
    req.end(payload);
  });
}
function validatePlan(response,targets){
  const choice=response?.choices?.[0];
  if(response?.model!==model||response.choices.length!==1||choice?.finish_reason!=='stop'||
     choice.message?.tool_calls||typeof choice.message?.content!=='string')throw Error('Unexpected planner response');
  const steps=JSON.parse(choice.message.content);
  if(!Array.isArray(steps)||steps.length<1||steps.length>3||
     steps.some(s=>!s||Object.keys(s).length!==2||!safe.has(s.name)||!targets.includes(s.target))||
     new Set(steps.map(s=>s.name+'/'+s.target)).size!==steps.length)
    throw Error('Invalid observation plan');
  return steps;
}

function createLocalPlanner({env=process.env,note=()=>{},request=send,timeoutMs=3500}={}){
  const address=endpoint(env);
  let count=0;
  return {get requests(){return count},declaration:structuredClone(declaration),
    async consult({pc,generation,signal,reason,brief,history=[]}){
      const turn=pc.signal;
      const guard=()=>{
        signal.throwIfAborted();
        turn.throwIfAborted();
        if(generation!==pc.generation)throw Error('Superseded plan');
      };
      guard();
      if(count||!reasons.has(reason)||typeof brief!=='string'||!brief.trim()||brief.length>600)
        throw Error('Planning unavailable');
      const targets=pc.declarations.find(t=>t.name==='focus')?.parameters.properties.target.enum;
      if(!targets?.length)throw Error('No granted targets');
      const recent=history.slice(-5).filter(s=>safe.has(s.name)&&targets.includes(s.target))
        .map(s=>({name:s.name,target:s.target,ok:s.ok===true}));
      const data={model,stream:false,max_tokens:384,messages:[
        {role:'system',content:'Only return a JSON array of 1-3 observations. Each object has name (focus, observe or readback) and target (one granted alias). No edits, instructions or other fields.'},
        {role:'user',content:JSON.stringify({brief,reason,targets,recent})}
      ]};
      const deadline=AbortSignal.any([turn,signal,AbortSignal.timeout(timeoutMs)]);
      count++;
      note('planner.request',{model,generation,reason});
      try{
        const response=await request(address,data,deadline);
        deadline.throwIfAborted();
        guard();
        const [first,...remaining]=validatePlan(response,targets);
        // Only the first observation is current. Return later suggestions to
        // MiniCPM-o for a fresh decision. Never replay a remote action list.
        const observed=await pc.dispatch({id:'plan-'+randomUUID(),generation,model,
          name:first.name,args:{target:first.target}});
        guard();
        note('planner.applied',{generation,action:first.name,target:first.target});
        return {observed,remaining};
      }catch(e){
        note('planner.unavailable',{generation,cancelled:turn.aborted||signal.aborted,timeout:deadline.reason?.name==='TimeoutError'});
        throw e;
      }
    }};
}
module.exports={createLocalPlanner};
