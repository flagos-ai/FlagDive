// External, pinned MuJoCo WASM fixture. No browser, network or global window.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {setImmediate as yieldTurn} from 'node:timers/promises';

export const revision='55382bfa4b0734debf00c2dde039a44ac342f878';
const hashes={
  'mujoco-bundle.js':'913ad60abbc005137ea36e04887a4c413c2d8d6c3c701101d2f8316568e61d26',
  'scene.js':'5a0ca4de5cb197da1d63868e5815ea6340154a7d59507c4e6ee66c50be0bf73b',
  'simulation.js':'26067f5de4765a25e6cc73316646edd2d256d512ee1843e0a1a8eb56bab17170'
};
const moduleURL=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
export async function loadE4(root){
  const sources=[];
  for(const [file,hash] of Object.entries(hashes)){
    const data=await readFile(join(root,'skydive-arena','robot',file));
    if(createHash('sha256').update(data).digest('hex')!==hash)
      throw Error('Unexpected E4 asset '+file+' (expected MiniSkydive '+revision+')');
    sources.push(data.toString('utf8'));
  }
  // The upstream scripts assign their exports to window. Execute only the bytes just checked.
  const {window}=await import(moduleURL('export const window={};\n'+sources.join('\n')));
  const {js,wasm}=window.robotEngine;
  const {default:load}=await import(moduleURL(js.replaceAll('import.meta.url',JSON.stringify(import.meta.url))));
  const mj=await load({wasmBinary:Buffer.from(wasm,'base64')});
  const scene=window.robotScene;
  const create=window.robotSimulation(mj,scene);
  // Trusted renderer input only. Mirror the pinned game's MJCF substitution.
  create.cameraInput=game=>{
    const parts=game.items.map(({shape,color},i)=>scene.parts[shape][i]
      .replace(/rgba="[^"]+"/,'rgba="'+scene.colors[color].join(' ')+' 1"'));
    return {xml:scene.xml.replace('@items@',parts.join('')),qpos:Array.from(game.data.qpos)};
  };
  return create;
}

export function e4Driver(game,onTick=()=>{},clock){
  const now=()=>Math.round(game.t*1000);
  function read(){
    if(game.report)return null;
    const {grip,open,closed}=game.state();
    return {captured_ms:now(),tip:grip.map(v=>v*1000),opening:open*1000,closed};
  }
  // Clear velocity and drag immediately. Never open a held gripper on cancellation.
  function hold(){game.input({grip:game.closed})}
  async function apply(name,args,guard){
    const move=name==='robot_move';
    const closed=move?game.closed:args.closed;
    const target=move?[args.x,args.y,args.z]:null;
    try{
      for(let tick=1;tick<=300;tick++){
        if(clock)await clock.beforeTick();
        guard();
        if(game.report)throw Error('Simulation ended');
        const input={grip:closed};
        if(move){
          input.drag=[args.x/1000,args.y/1000];
          input.v=[0,0,Math.max(-1,Math.min(1,(args.z/1000-game.target[2])/.012))];
        }
        game.input(input);
        game.tick();
        onTick(name,tick);
        guard();
        const state=read();
        if(!state)throw Error('Simulation ended');
        if(move?target.every((v,i)=>Math.abs(state.tip[i]-v)<4):tick>=50&&state.closed===closed)return;
        if(tick%5===0)await yieldTurn();
      }
      throw Error('Robot action timed out');
    }finally{hold()}
  }
  return {now,read,hold,apply};
}
