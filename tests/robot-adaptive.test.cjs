'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');

test('three E4 disturbances share ten deterministic starting fixtures',async()=>{
  const {scenarios}=await import('../scripts/rua/adaptive.mjs');
  const cases=scenarios();
  assert.deepEqual(cases,scenarios());
  assert.equal(cases.length,30);
  const starts=experiment=>cases.filter(c=>c.experiment===experiment).map(c=>[c.seed,c.ticks,c.color]);
  assert.equal(new Set(starts('E1').map(String)).size,10);
  assert.deepEqual(starts('E1'),starts('E2'));
  assert.deepEqual(starts('E1'),starts('E5'));
  for(const {changes,delay,experiment} of cases){
    if(experiment==='E5'){
      assert.deepEqual(changes,[]);
      assert(delay>=0&&delay<=2600);
    }else{
      assert.equal(delay,0);
      assert.equal(changes.length,2);
      assert.notEqual(changes[0][1],changes[1][1]);
    }
  }
});

test('belt schedule switches on exact simulation ticks, including a stop',async()=>{
  const {programBelt}=await import('../scripts/rua/adaptive.mjs');
  const speeds=[];
  const game={cfg:{speed:.03},tick(){speeds.push(this.cfg.speed)}};
  programBelt(game,[[20,0],[40,60]]);
  for(let i=0;i<6;i++)game.tick();
  assert.deepEqual(speeds,[.03,.03,0,0,.06,.06]);
});

test('pixel displacement uses capture times and rejects discontinuous tracks',async()=>{
  const {estimate}=await import('../scripts/rua/adaptive.mjs');
  const a={time:1200,point:{x:500,y:500}};
  const b=(x,y=500,time=1500)=>({point:{x,y},time});
  assert.equal(estimate(a,b(514)),.06);
  assert.equal(estimate(a,b(499)),0);
  for(const v of [b(460),b(550),b(500,540),b(500,500,1200),b(500,500,4210)])
    assert.throws(()=>estimate(a,v),/interval|discontinuity/);
});

async function aimTrial(arm,points,delay=1000){
  const {adaptiveAim}=await import('../scripts/rua/adaptive.mjs');
  let time=delay;
  const row={arm,raw:{x:500,y:500}};
  const capture=()=>({captured_ms:time});
  const control={now:()=>time,capture,waitUntil:async t=>{time=Math.max(time,t)},
    move:async()=>{time+=500}};
  const sensors={row,initial:{frame:{captured_ms:0},jpeg:'start'},
    clock:{async during(fn){const result=await fn();time+=50;return result}},
    camera:async()=>'refresh',center:async()=>{
      const x=points.shift();
      if(x===undefined)throw Error('Lost parcel');
      return {x,y:500};
    }};
  return {row,target:await adaptiveAim(sensors,control)};
}

test('a post-stage observation pair can detect restart after a stationary estimate',async()=>{
  const d=await aimTrial('D',[500,510,510]);
  const e=await aimTrial('E',[500,510,510,510,524]);
  assert.equal(d.row.stage_mm_s,0);
  assert.equal(d.row.final_mm_s,0);
  assert.equal(e.row.stage_mm_s,0);
  assert.equal(e.row.final_mm_s,60);
  assert.equal(e.target.x,31+3+102);
  assert.equal(e.row.age_ms,50);
  assert.equal(d.row.age_ms,550);
});

test('missing confirmation and an expired first frame cannot fall back to a guess',async()=>{
  await assert.rejects(aimTrial('E',[500,510,510,510]),/Lost parcel/);
  await assert.rejects(aimTrial('D',[500],3010),/Track expired/);
});

test('report keeps failed transfers and refuses unmatched inputs or false deliveries',async()=>{
  const {report}=await import('../scripts/rua/adaptive-report.mjs');
  const {scenarios}=await import('../scripts/rua/adaptive.mjs');
  const rows=scenarios().flatMap(({experiment,seed,color,delay})=>Array.from('ABCDE',arm=>({
    experiment,seed,color,arm,success:false,image:'a'.repeat(64),raw:{x:400,y:500},
    wall_ms:1000+delay,first_ms:900+delay,received_ms:900,error:'Track discontinuity'
  })));
  const [a]=report(rows);
  assert.deepEqual([a.attempts,a.success,a.failures['Track discontinuity']],[30,0,30]);
  assert.equal(a.delivered_ms,null);
  assert.throws(()=>report(rows.slice(1)));
  const bad=structuredClone(rows);
  bad[3].raw.x=5;
  assert.throws(()=>report(bad));
  rows[0].success=true;
  assert.throws(()=>report(rows));
});
