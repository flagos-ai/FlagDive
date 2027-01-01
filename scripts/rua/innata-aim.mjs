import {advance} from './tracking.mjs';

export async function singleView({capture,now,move},frame,row,rate){
  const {arm}=row;
  if(arm!=='C'&&arm!=='D')throw Error('Unknown single-view arm');
  // Simulation-only single-view controls. Refresh robot state before each
  // dispatch, keeping the original target timestamp and expiry separate.
  const target=()=>{
    row.age_ms=now()-frame.captured_ms;
    return advance(row.raw,row.age_ms,arm==='C'?rate:0);
  };
  const staged=target();
  if(Math.abs(staged.x)>500||Math.abs(staged.y+50)>55)throw Error('Point outside staging area');
  await move(staged.x,20,240,capture());
  const current=target();
  return {frame:capture(),x:current.x+(arm==='C'?Math.round(rate*1700):0),y:current.y};
}
