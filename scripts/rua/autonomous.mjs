// Synthetic E4 only. Fresh world, camera and decision sessions per trial.
import {parseArgs} from 'node:util';
import {readFile} from 'node:fs/promises';
import {strict as assert} from 'node:assert';
import {model} from '../../FlagDive/solo/realtime.cjs';
import {createRobot,createPanelRobot} from '../../FlagDive/plugins/robot/index.mjs';
import {openCamera,center,beltView} from './camera.mjs';
import {createSkills} from './skills.mjs';
import {e4Driver,loadE4,revision} from './e4.mjs';
import {openPanel} from './panel.mjs';
import {localService,proposeAction} from './point.mjs';
import {mixedScenes,prepare,scoreTransfer} from './transfer.mjs';
import {digest,limits,operate} from './autonomy.mjs';

const {values}=parseArgs({options:{
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  python:{type:'string',default:'python3'},port:{type:'string',default:'51281'},
  suite:{type:'boolean'},pilot:{type:'string'},replay:{type:'boolean'},block:{type:'string'},
  diagnostic:{type:'boolean'},skills:{type:'boolean'},centered:{type:'boolean'},
  planner:{type:'boolean'},bin:{type:'string'},holdout:{type:'boolean'},'grip-view':{type:'boolean'}
}});
if(values['grip-view']&&!values.planner)throw Error('Use --grip-view with --planner');
if(values.holdout&&(!values.skills||!values.suite||values.diagnostic))
  throw Error('Use --holdout with --skills --suite');
if(values.planner&&(!values.skills||values.replay||values.diagnostic))
  throw Error('Use --planner with live --skills only');
if(values.bin!==undefined&&(!values.planner||!['A','B','C'].includes(values.bin)))
  throw Error('Use --bin A, B or C with --planner');
const bin=values.bin??'A';
if(values.centered&&!values.skills)throw Error('Centering is a separate skill condition');
if(values.skills&&(values.pilot||values.block))throw Error('Run skills separately');
if(values.diagnostic){
  if(values.suite||values.replay||values.pilot)throw Error('Run diagnostic separately');
  if(!values.skills)values.pilot='gui';
}
if(!/^\d{1,5}$/.test(values.port)||+values.port<1||+values.port>65535)throw Error('Invalid port');
if(values.pilot!==undefined&&(values.suite||!['gui','native'].includes(values.pilot)))throw Error('Invalid pilot');
if(values.replay&&(values.suite||values.pilot))throw Error('Choose replay or inference');
if(values.block!==undefined&&(!values.suite||!['native-first','gui-first','native-second','gui-second'].includes(values.block)))
  throw Error('A block selects one arm and position in the suite');
const records=async name=>JSON.parse(await readFile(new URL('../../docs/rua-'+name+'.json',import.meta.url),'utf8'));
const saved=values.replay?await records(values.skills?(values.centered?'skills-centered':'skills'):'autonomous'):null;
const create=await loadE4(values.root),transport=localService(+values.port);
const gui=values.skills||values.pilot==='native'||values.block?.startsWith('native-')?null:await import('./primitive.mjs');
const browser=gui?await openPanel(values.root):null;

// Independent reachability check on the development fixture only. No model
// session can see or select this script. It never runs on evaluation seeds.
function diagnostic(index){
  if(values.skills){
    const plan=[{name:'pick',args:{x:500,y:500}},{name:'place',args:{bin:'A'}}];
    if(!plan[index])throw Error('Diagnostic exhausted');
    return {...plan[index],frames:0};
  }
  const drag=(x,y,ticks)=>({name:'drag_to',args:{x,y,ticks}});
  const key=(key,ticks)=>({name:'key_hold',args:{key,ticks}});
  const toggle={name:'press_space',args:{}};
  const plan=[drag(500,500,65),key('S',81),toggle,key('W',54),
    drag(289,984,130),key('S',73),toggle];
  if(!plan[index])throw Error('Diagnostic exhausted');
  return {...plan[index],frames:0};
}

async function trial(pair,arm,source){
  const {seed,ticks,moving,color}=pair;
  const game=await create({level:1,seed});
  const row=pair[arm]={ok:false};
  let camera,panel;
  try{
    prepare(game,ticks,moving,true);
    camera=await openCamera(values.python,create.cameraInput(game));
    const first=await camera.capture(game.data.qpos);
    pair.image??=digest(first);
    if(pair.image!==digest(first))throw Error('Initial image mismatch');
    const start=game.t,tick=game.tick.bind(game);
    const elapsed=()=>Math.round((game.t-start)*1000);
    game.tick=()=>{
      if(elapsed()>=limits.simulation_ms)throw Error('Simulation timeout');
      if(game.report)throw Error('Simulation ended');
      tick();
    };
    if(arm==='gui')panel=await browser.start(first);
    const note=(type,data)=>{
      if(type==='robot.command'){
        const choice=row.steps.at(-1);
        choice.age_ms??=data.age_ms;
        if(choice.motion)choice.motion.at(-1).age_ms=data.age_ms;
      }
    };
    const driver=panel?gui.primitiveDriver(game,panel):e4Driver(game);
    const robot=panel?createPanelRobot({driver,tools:gui.guiTools,note}):
      createRobot({driver,note});
    const skills=arm==='skill'?createSkills({moving,now:driver.now,tick:()=>game.tick(),
      refine:values.centered?(jpeg,point,wide)=>center(values.python,jpeg,point,wide,values.planner?color:undefined):null}):null;
    const verify=()=>scoreTransfer(game,color,row,bin)&&game.events.filter(e=>e.type==='release').length===1;
    try{
      await operate({arm,color,moving,row,robot,skills,planner:values.planner,bin,
        gripView:values['grip-view']?async frame=>{
          const jpeg=await camera.gripView(game.data.qpos,frame.tip_mm);
          const point=await center(values.python,jpeg,{x:500,y:500},false,color);
          return {jpeg,point};
        }:undefined,
        beltView:jpeg=>beltView(values.python,jpeg),
        async camera(){
          if(!row.steps.length)return first;
          const jpeg=await camera.capture(game.data.qpos);
          if(panel)await panel.show(jpeg);
          return jpeg;
        },
        propose:input=>{
          if(values.diagnostic)return diagnostic(row.steps.length-1);
          if(!source)return proposeAction(input,transport);
          // Only replay proposals. A turn without a valid proposal is a
          // recorded stop, not a fresh measurement of transport behavior.
          const action=source.steps[row.calls-1];
          if(!action?.name)throw Error('Recorded stop');
          return {name:action.name,args:action.args,frames:0};
        },
        settle(){for(let i=0;i<50;i++)game.tick()},
        verify});
      row.ok=true;
    }catch(e){row.error=e.message.slice(0,150)}
    row.ms=elapsed();
    row.events=skills?row.steps.reduce((n,s)=>n+(s.motion??[]).filter(m=>m.age_ms!==undefined).length,0):
      panel?panel.events:row.commands;
    const verified=verify();
    const releases=game.events.filter(e=>e.type==='release');
    row.releases=releases.length;
    row.wrong_release=releases.some(e=>game.items[e.item]?.color!==color||game.settled[e.item]!==bin);
    row.false_completion=row.ok&&!verified;
    row.timeout=/timeout|timed out/i.test(row.error??'');
    row.ok=row.ok&&verified;
    if(values.diagnostic)row.calls=0;
    if(source){
      if(!source.steps.at(-1)?.name)assert.equal(row.error,'Recorded stop');
      else assert.equal(row.error,source.error);
      const trace=steps=>steps.map(({image,tip,closed,gap,at_ms,name,args,applied,age_ms,motion,refined})=>
        ({image,tip,closed,gap,at_ms,name,args,applied,age_ms,motion,refined}));
      assert.deepEqual(trace(row.steps),trace(source.steps));
      for(const key of ['commands','events','ms','picked','lift','retained','settled','releases',
        'wrong_release','ok','false_completion'])assert.equal(row[key],source[key],key);
      row.calls=0;
    }
  }finally{
    camera?.close();
    game.dispose();
    await panel?.close();
  }
}

try{
  console.error(JSON.stringify({model,revision,chrome:browser?.version,limits}));
  const scenes=values.suite?[[42,1800],[43,2100],[48,2300]]:[[17,2000]];
  if(values.skills){
    const fixtures=values.holdout?
      mixedScenes.flatMap(([seed,ticks])=>['red','blue'].map(color=>({seed,ticks,color,moving:true}))):
      saved??(values.suite?await records('autonomous'):[{seed:17,ticks:2000,color:'red',moving:false}]);
    for(const {seed,ticks,color,moving,image,skill} of fixtures){
      const policy=values.diagnostic?'scripted-skill-control':values.centered?'skill-centered':'skill';
      const pair={policy,seed,ticks,color,moving,image};
      if(values.planner)Object.assign(pair,{policy:'skill-planner',bin,centered:!!values.centered});
      if(values['grip-view'])pair.gripView=true;
      if(saved&&!skill)throw Error('Missing skill trace');
      await trial(pair,'skill',skill);
      console.log(JSON.stringify(saved?{seed,color,moving,ok:pair.skill.ok,matched:true}:pair));
      if(!saved&&!pair.skill.ok)process.exitCode=1;
    }
  }else if(saved){
    for(const {seed,ticks,color,moving,first,image,...source} of saved){
      const pair={seed,ticks,color,moving,first,image};
      for(const arm of [first,first==='gui'?'native':'gui'])await trial(pair,arm,source[arm]);
      console.log(JSON.stringify({seed,color,moving,gui:pair.gui.ok,native:pair.native.ok,matched:true}));
    }
  }else for(const moving of values.suite?[false,true]:[false]){
    for(const [i,[seed,ticks]] of scenes.entries()){
      for(const color of values.suite?['red','blue']:['red']){
        const first=(i+Number(color==='blue')+Number(moving))%2?'native':'gui';
        const pair={mode:'independent',policy:'autonomous',seed,ticks,color,moving,first:values.pilot??first};
        if(values.diagnostic)pair.policy='scripted-gui-control';
        const arms=values.pilot?[values.pilot]:[first,first==='gui'?'native':'gui'];
        const selected=arms.filter((arm,i)=>!values.block||values.block===arm+(i?'-second':'-first'));
        if(!selected.length)continue;
        for(const arm of selected){
          await trial(pair,arm);
          if(!pair[arm].ok)process.exitCode=1;
        }
        console.log(JSON.stringify(pair));
      }
    }
  }
}finally{await browser?.close()}
