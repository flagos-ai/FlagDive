import {project} from './camera.mjs';
import {advance} from './tracking.mjs';

// Schedule is visible only to the fixture. Times start after the shared warmup.
export function scenarios(){
  const cases=[];
  let state=20270102;
  function draw(n){
    state=(Math.imul(1664525,state)+1013904223)>>>0;
    return Math.floor(state/2**32*n);
  }
  for(const [i,seed] of [201,203,204,205,206].entries()){
    for(const color of ['blue','red']){
      const index=2*i+Number(color==='red');
      const base={seed,color,ticks:1800+80*i};
      const rates=[10,20,50,60,70,80,90];
      const first=rates.splice(draw(rates.length),1)[0];
      cases.push({...base,experiment:'E1',changes:[[400,first],[1100,rates[draw(rates.length)]]],delay:0});
      cases.push({...base,experiment:'E2',changes:[[400,0],[1300+index*130,60]],delay:0});
      cases.push({...base,experiment:'E5',changes:[],delay:[0,850,300,2300,1200,600,1800,100,1500,2600][index]});
    }
  }
  return cases;
}

export function programBelt(game,changes){
  const tick=game.tick.bind(game);
  let elapsed=0,index=0;
  game.tick=()=>{
    if(changes[index]?.[0]===elapsed){
      game.cfg={...game.cfg,speed:changes[index++][1]/1000};
    }
    tick();
    elapsed+=10;
  };
}

// Only image coordinates and capture times enter the estimator. Reject
// impossible motion rather than silently following another object.
export function estimate(a,b){
  const dt=b.time-a.time;
  if(dt<250||dt>3000)throw Error('Invalid sample interval');
  const p=project(a.point),q=project(b.point);
  const dx=q.x-p.x;
  if(Math.abs(q.y-p.y)>15||dx< -4||dx>dt*.1+4)throw Error('Track discontinuity');
  return Math.max(0,Math.min(.1,dx/dt));
}

export async function adaptiveAim({clock,camera,center,initial,row},{capture,move,now,waitUntil}){
  const origin=initial.frame.captured_ms;
  const time=()=>now()-origin;
  const views=row.views=[];
  async function observe(prior,rate=.03){
    const result=await clock.during(async()=>{
      const frame=prior?capture():initial.frame;
      const t=frame.captured_ms-origin;
      let anchor=row.raw;
      if(prior){
        const expected=advance(prior.point,t-prior.time,rate);
        anchor={x:Math.round(500+expected.x/1.28),y:Math.round(500-(expected.y+50)/.64)};
      }
      const point=await center(prior?await camera():initial.jpeg,anchor);
      return {frame,time:t,point};
    });
    const age=time()-result.time;
    views.push({time:result.time,point:result.point,age});
    advance(result.point,age);
    return result;
  }
  async function pair(prior,rate){
    const a=await observe(prior,rate);
    await waitUntil(origin+a.time+300);
    const b=await observe(a,rate);
    return {last:b,rate:estimate(a,b)};
  }
  const first=await observe();
  let {last,rate}=await pair(first,.03);
  row.stage_mm_s=Math.round(rate*1000);
  const stage=advance(last.point,time()-last.time,rate);
  if(Math.abs(stage.x)>500||Math.abs(stage.y+50)>55)throw Error('Point outside staging area');
  await move(stage.x,20,240,last.frame);
  if(row.arm==='E')({last,rate}=await pair(last,rate));
  row.final_mm_s=Math.round(rate*1000);
  row.age_ms=time()-last.time;
  const current=advance(last.point,row.age_ms,rate);
  return {frame:row.arm==='E'?last.frame:capture(),x:current.x+Math.round(rate*1700),y:current.y};
}
