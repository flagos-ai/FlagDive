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

// One extra view, at most one return to full-screen grounding. No input
// method, target labels or application state. The caller owns the writer.
class PointReview {
  #window;
  #spent=false;
  #stopped=false;
  #misses=[];
  constructor({width,height,scale,render,match,signal,note,model}){
    Object.assign(this,{width,height,scale,render,match,signal,note,model});
  }
  event(type,data){
    const w=this.#window;
    if(!w)return;
    if(type==='argument.rejected')w.invalid=true;
    if(type==='review.invalid')w.aborted=true;
    if(type==='input.rejected'&&!(data.reason==='conflicting_actions'&&w.finish===data.id))
      w.invalid=true;
    if(type!=='tool_call')return;
    if(w.ready()!==true||data.name==='fail')w.aborted=true;
    // The session has already designated the first proposal. Never pick
    // another from the batch. Wait and finish tails still get refusals.
    if(!w.id){w.id=data.id;return}
    if(!data.passive||w.finish||(w.wait&&data.name==='wait'))w.invalid=true;
    else if(data.name==='finish')w.finish=data.id;
    else w.wait=true;
  }
  async current(jpeg){
    this.signal.throwIfAborted();
    const same=await this.match(jpeg);
    this.signal.throwIfAborted();
    return same===true;
  }
  async fresh(jpeg){
    if(!await this.current(jpeg))throw Error('scene_changed');
  }
  check(input){
    // A crop round trip can shift a point by one normalized bin.
    const near=(a,b,n)=>Math.abs(a-b)<=Math.ceil((n-1)/1000);
    if(input.action.endsWith('CLICK')&&this.#misses.some(({x,y})=>
        near(input.x,x,this.width)&&near(input.y,y,this.height))){
      this.note('point.repeat',{});
      throw Error('repeated_without_change');
    }
  }
  feedback(input,changed){
    if(input.action==='CLICK'&&this.#misses.length)this.note('point.relocated',{changed});
    if(changed)this.#misses.length=0;
    if(changed||input.action!=='CLICK')return;
    this.#misses.push({x:input.x,y:input.y});
    this.note('point.unchanged',{});
    const norm=(x,n)=>Math.round(x*1000/(n-1));
    return {point:norm(input.x,this.width)+','+norm(input.y,this.height),review:'no_visible_progress_reassess'};
  }
  bind(actor,runtime){
    const {snapshot,atLimit}=actor;
    const read=async jpeg=>{
      const w=this.#window={ready:actor.receiptFence()};
      try{
        const p=await snapshot(jpeg);
        this.signal.throwIfAborted();
        return {p,clean:!!p&&!w.invalid&&w.id===p.id,aborted:w.aborted||w.ready()!==true,
          tails:Number(!!w.wait)+Number(!!w.finish)};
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
    // Recovery carries no coordinates across the boundary. Only a new
    // proposal on the original full view can reach Pi and its write checks.
    const recover=async(jpeg,prior)=>{
      refuse(prior,'not_clicked_relocate_on_full_image');
      if(atLimit())return stop(null,'view_limit');
      if(!await this.current(jpeg))return stop(null,'scene_changed');
      this.note('point.reconsider',{});
      const {p,clean,aborted,tails}=await read(jpeg);
      if(aborted)return stop(p,'stale_review');
      if(!clean||!click(p)||p.id===prior?.id)return stop(p,'no_fresh_point');
      try{point(p.args.point,this.width,this.height)}
      catch{return stop(p,'invalid_fresh_point')}
      this.note('point.recovered',{tails});
      return p;
    };
    actor.clickReview=this;
    actor.atLimit=()=>this.#stopped||atLimit();
    actor.snapshot=async jpeg=>{
      if(this.#stopped)throw Error('Review ended');
      if(this.#spent&&!this.#misses.length)return snapshot(jpeg);
      const {p,clean,aborted}=await read(jpeg);
      if(aborted)return stop(p,'stale_review');
      if(!p)return p;
      if(this.#spent){
        if(clean)return p;
        refuse(p,'choose_one_new_action_on_full_view');
        return null;
      }
      this.#spent=true;
      if(!clean){
        if(click(p))return recover(jpeg,p);
        return stop(p,'conflicting_review');
      }
      if(!click(p))return p;
      let box;
      try{box=region(p.args.point,this.width,this.height,this.scale)}
      catch{return p} // Ordinary Pi validation handles malformed proposals.
      const started=performance.now();
      this.note('point.offer',{});
      const allowed=await runtime.dispatch({...p,model:this.model,signal:this.signal,
        execute:()=>this.current(jpeg)});
      if(!allowed)return stop(p,'scene_changed');
      const view=await this.render(jpeg,box);
      if(!view||!await this.current(jpeg))return stop(p,'scene_changed');
      refuse(p,this.scale===2?'not_clicked_next_image_is_detail_click_relative_to_it_then_full_view':
        'not_clicked_next_image_is_full_click_relative_to_it_then_full_view');
      const {p:q,clean:single,aborted:expired,tails}=await read(view);
      if(expired||q?.id===p.id)return stop(q,'stale_review');
      if(!single||!click(q))return recover(jpeg,q);
      let mapped;
      try{mapped=restore(q.args.point,box,this.width,this.height)}
      catch{return recover(jpeg,q)}
      this.note('point.review',{ms:Math.round(performance.now()-started),tails});
      // The new model call still passes through the ordinary Pi writer
      // and a fresh full-screen comparison. Never replay the first click.
      return {...q,args:{...q.args,point:mapped}};
    };
  }
}
module.exports={PointReview,region,restore};
