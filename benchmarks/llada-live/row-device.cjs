'use strict';
// Generic single-line editor: no vocabulary, fixture, target length or answers.
const {createHash}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const hash=s=>createHash('sha256').update(s).digest('hex');
const tools=[
  {name:'type',description:'在文本编辑器中填写指定的一行，或替换已有的一行，并保存。line 为从 1 开始的行号。text 是该行纯文本，不含序号和换行。每次只写一行。',
    parameters:{type:'object',properties:{line:{type:'integer',minimum:1,maximum:128},text:{type:'string',minLength:1,maxLength:128}},
      required:['line','text'],additionalProperties:false}},
  {name:'finish',description:'核对当前画面，确认整个任务完成后结束。',
    parameters:{type:'object',properties:{},additionalProperties:false}}
];

function editor({desk,runtime,model,emit,verified}){
  const lines=[];
  let mark=-1,seq=0;
  const expected=()=>hash(lines.join('\n'));
  return {
    snapshot(){return lines.slice()},
    async recheck(check,revision,phase='commit'){
      check();
      const state=await desk.issue('observe');
      check();
      if(state.app!=='editor'||state.status!=='observed'||state.hash!==expected())
        throw Error('Unverified resume state');
      mark=desk.frame().frame;
      emit('rechecked',{phase,revision,count:lines.length,hash:state.hash,frame:mark});
    },
    async frame(after=-1){
      for(let i=0;i<25;i++){
        const f=desk.frame();
        if(f.frame>Math.max(after,mark))return f;
        await delay(20);
      }
      throw Error('Missing post-action frame');
    },
    bind({signal,task_id,revision}){
      return async ({id,name,args},check,beforeWrite)=>{
        const binding={id,name,task_id,revision,step_id:++seq};
        check();
        const result=await runtime.dispatch({id,name,args,model,signal,execute:async input=>{
          check();
          const prior=await desk.issue('observe');
          if(prior.app!=='editor'||prior.hash!==expected())throw Error('User takeover');
          const next=lines.slice();
          if(name==='type'){
            const {line,text}=input;
            if(line>lines.length+1||!text.trim()||/[\x00-\x1f\x7f\u2028\u2029]/.test(text))
              throw Error('Invalid line');
            next[line-1]=text;
          }
          const text=next.join('\n');
          if(text.length>512)throw Error('Document too long');
          check();
          if(beforeWrite){
            if(name!=='type'||text===lines.join('\n'))throw Error('Not a change');
            beforeWrite(input);
            check();
          }
          const frame=desk.frame();
          emit('submitted',{...binding,frame:frame.frame});
          const effect=await desk.issue(name,{text},check);
          emit('device',{...binding,...effect});
          const after=await desk.issue('observe');
          if(['dirty','cancelled'].includes(effect.status)){
            const unchanged=after.app==='editor'&&after.hash===expected()&&after.hash===effect.hash;
            emit('withheld',{...binding,status:effect.status,diskUnchanged:unchanged});
            throw Error(unchanged?'Interrupted before save':'Unknown disk state');
          }
          if(after.app!=='editor'||after.hash!==hash(text)||effect.hash!==after.hash)
            throw Error('Unknown effect: reconcile before continuing');
          mark=desk.frame().frame;
          lines.splice(0,lines.length,...next);
          emit('verified',{...binding,hash:after.hash,count:lines.length,status:effect.status});
          check();
          if(name==='type'&&effect.status==='saved')verified(lines.length);
          return {status:effect.status,line:input.line,lines:lines.length};
        }});
        check();
        return result;
      };
    }
  };
}
module.exports={editor,tools,hash};
