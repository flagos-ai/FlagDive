'use strict';
// A bench-only second recording enters at the next PCM slot after a real
// window receipt. The tool loop never sees the text or filter of either turn.
function intervention(pcm,note){
  let pending,at=-1,closed=false;
  return {
    get holding(){return at>=0&&!closed},
    observe(type,e){
      if(at!==-1)return;
      if(type==='scoped.receipt'&&e.target==='safari'&&e.status==='observed')pending=e.id;
      if(type==='tool.applied'&&pending&&e.id===pending){
        at=0;
        note('revision.trigger',{id:pending});
      }
    },
    fill(buf){
      if(at<0||closed)return false;
      if(at===0)note('revision.start',{});
      if(at<pcm.length){
        at+=pcm.copy(buf,0,at,at+buf.length);
        if(at===pcm.length)note('revision.end',{samples:at/2});
      }else{
        // One complete inference unit of silence after the tail. Pending calls
        // get refusals, never a queue to execute on release.
        at+=buf.length;
        if(at>=pcm.length+32000){
          closed=true;
          note('revision.release',{});
        }
      }
      return true;
    }
  };
}
module.exports={intervention};
