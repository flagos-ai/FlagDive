'use strict';

// A read-only magnifier for two successive frames from the same surface.
// Pixel differences include incidental motion. They cannot verify an action.
// Never use the crop as a coordinate space for the full desktop.
function changedRegion({a,b,width,height}){
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||
     width*height>8388608||a.length!==width*height*4||a.length!==b.length)
    throw Error('invalid frame pair');
  let left=width,top=height,right=-1,bottom=-1,count=0;
  for(let i=0,y=0;y<height;y++){
    for(let x=0;x<width;x++,i+=4){
      if(Math.abs(a[i]-b[i])<32&&Math.abs(a[i+1]-b[i+1])<32&&Math.abs(a[i+2]-b[i+2])<32)continue;
      count++;
      if(x<left)left=x;
      if(y<top)top=y;
      if(x>right)right=x;
      bottom=y;
    }
  }
  if(count<16)return null;
  // Retain context on each side. Do not choose among separated changes.
  const scale=Math.max(.5,(right-left+1)/width+.2,(bottom-top+1)/height+.2);
  if(scale>=1)return null;
  const w=Math.ceil(width*scale),h=Math.ceil(height*scale);
  const origin=(lo,hi,span,max)=>Math.max(0,Math.min(max-span,Math.floor((lo+hi+1-span)/2)));
  return {x:origin(left,right,w,width),y:origin(top,bottom,h,height),width:w,height:h};
}
module.exports={changedRegion};
