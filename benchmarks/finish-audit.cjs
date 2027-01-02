'use strict';
// Offline only. Count terminal proposals at decoder boundaries, never by
// response ID (one response can span many units). Emit no tool arguments.
const {FinishReview}=require('../third_party/desktop-feedback/history.cjs');

async function audit(events){
  const review=new FinishReview(),ledger=new Map();
  const counts={units:0,finish:0,single:0,mixed:0,repeated:0,repeatedCalls:0,
    longest:0,possible:0,hints:0,unfinishedCalls:0,unfinishedFinish:0};
  let streak=0;
  for await(const e of events){
    if(e.type==='tool_call'||e.type==='argument.rejected'){
      if(!e.id||ledger.has(e.id))throw Error('missing or reused call ID');
      ledger.set(e.id,'waiting');
      counts.unfinishedCalls++;
      if(e.type==='argument.rejected'){review.malformed();continue}
      if(e.name==='finish')counts.unfinishedFinish++;
      // An archived log cannot prove fresh-view eligibility. This is
      // an upper bound if all proposals had current observations.
      review.offer({id:e.id,name:e.name,args:e.args,visible:true},ledger);
    }else if(e.type==='tool.applied'){
      if(!ledger.delete(e.id))throw Error('unmatched applied receipt');
    }else if(e.type==='rtc.gap'||e.type==='rtc.backpressure'||
             (e.type==='wire'&&e.kind==='response.done'&&e.status==='cancelled')){
      review.invalidate();
    }else if(e.type==='finish.repeat'&&e.hint===true){
      counts.hints++;
    }else if(e.type==='unit.done'){
      if(e.index!==counts.units++)throw Error('missing or unordered decoder unit');
      const claim=review.close(),n=counts.unfinishedFinish;
      counts.finish+=n;
      if(n>1&&counts.unfinishedCalls===n){
        counts.repeated++;
        counts.repeatedCalls+=n;
        counts.longest=Math.max(counts.longest,++streak);
        if(claim?.repeated)counts.possible++;
      }else{
        streak=0;
        if(n)counts[counts.unfinishedCalls===1?'single':'mixed']++;
      }
      counts.unfinishedCalls=counts.unfinishedFinish=0;
    }
  }
  return counts;
}

if(require.main===module){
  const lines=require('node:readline').createInterface({input:process.stdin});
  audit((async function*(){for await(const line of lines)yield JSON.parse(line)})())
    .then(counts=>console.log(JSON.stringify(counts)))
    .catch(()=>{console.error('Cannot audit this trace');process.exitCode=1});
}
module.exports={audit};
