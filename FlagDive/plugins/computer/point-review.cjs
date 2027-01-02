'use strict';
const {point}=require('./live-input.cjs');

// Keep the full frame's aspect ratio. Shift inward at edges instead of
// padding with pixels the actor never observed. Coordinates are inclusive.
function region(value,width,height,scale){
  if(![width,height].every(n=>Number.isSafeInteger(n)&&n>=4&&n%2===0)||![1,2].includes(scale))
    throw Error('Invalid review geometry');
  const [x,y]=point(value,width,height);
  const start=(p,n)=>Math.min(n-n/scale,Math.max(0,Math.round(p-(n/scale-1)/2)));
  return {x:start(x,width),y:start(y,height),width:width/scale,height:height/scale};
}

function restore(value,box,width,height){
  const [x,y]=point(value,box.width,box.height);
  const axis=(v,start,length,size)=>{
    const scale=1000/(size-1);
    const q=Math.round((start+v)*scale);
    const actual=Math.round(q*(size-1)/1000);
    return actual<start?q+1:actual>=start+length?q-1:q;
  };
  return axis(x,box.x,box.width,width)+','+axis(y,box.y,box.height,height);
}

// Disposable screenshot experiment. No input method, new model or
// destination labels. One eligible proposal can request one more look.
class PointReview {
  #window;
  #spent=false;
  #stopped=false;
  constructor({width,height,scale,render,match,signal,note,model}){
    Object.assign(this,{width,height,scale,render,match,signal,note,model});
  }
  event(type,data){
    const w=this.#window;
    if(!w)return;
    if(type==='argument.rejected'||type==='input.rejected')w.invalid=true;
    if(type==='review.invalid')w.aborted=true;
    if(type==='tool_call'){
      if(w.id)w.invalid=true;
      if(w.ready()!==true)w.aborted=true;
      w.id=data.id;
    }
  }
  bind(actor,runtime){
    const {snapshot,atLimit}=actor;
    const current=async jpeg=>{
      this.signal.throwIfAborted();
      const ok=await this.match(jpeg);
      this.signal.throwIfAborted();
      return ok===true;
    };
    const read=async jpeg=>{
      const w=this.#window={ready:actor.receiptFence()};
      try{
        const p=await snapshot(jpeg);
        this.signal.throwIfAborted();
        return {p,clean:!!p&&!w.invalid&&w.id===p.id,aborted:w.aborted||w.ready()!==true};
      }finally{this.#window=undefined}
    };
    const refuse=(p,status)=>{
      if(p&&!actor.reply(p.id,{posted:false,status}))throw Error('Missing review receipt');
    };
    const stop=(p,status)=>{
      this.#stopped=true;
      refuse(p,status);
      this.note('point.stop',{status});
      return null;
    };
    const click=p=>p?.name==='pointer'&&p.args?.kind==='click'&&
      Object.keys(p.args).length===2&&typeof p.args.point==='string';
    actor.checkPointer=current;
    actor.atLimit=()=>this.#stopped||atLimit();
    actor.snapshot=async jpeg=>{
      if(this.#stopped)throw Error('Review ended');
      if(this.#spent)return snapshot(jpeg);
      const {p,clean,aborted}=await read(jpeg);
      if(aborted)return stop(p,'stale_review');
      if(!p)return p;
      this.#spent=true;
      if(!clean||!click(p))return p;
      let box;
      try{box=region(p.args.point,this.width,this.height,this.scale)}
      catch{return p} // Ordinary Pi validation handles malformed proposals.
      const started=performance.now();
      this.note('point.offer',{});
      const allowed=await runtime.dispatch({...p,model:this.model,signal:this.signal,
        execute:()=>current(jpeg)});
      if(!allowed)return stop(p,'scene_changed');
      const view=await this.render(jpeg,box);
      if(!view||!await current(jpeg))return stop(p,'scene_changed');
      refuse(p,this.scale===2?'not_clicked_next_image_is_detail_click_relative_to_it_then_full_view':
        'not_clicked_next_image_is_full_click_relative_to_it_then_full_view');
      const {p:q,clean:single,aborted:expired}=await read(view);
      if(expired||!single||!click(q)||q.id===p.id)return stop(q,'no_confirmed_point');
      let mapped;
      try{mapped=restore(q.args.point,box,this.width,this.height)}
      catch{return stop(q,'invalid_review_point')}
      this.note('point.review',{ms:Math.round(performance.now()-started)});
      // The new model call still passes through the ordinary Pi writer
      // and a fresh full-screen comparison. Never replay the first click.
      return {...q,args:{...q.args,point:mapped}};
    };
  }
}
module.exports={PointReview,region,restore};
