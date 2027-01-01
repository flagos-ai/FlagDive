// E4 input-only browser fixture. No actor page, user profile or OS input.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {e4Driver} from './e4.mjs';

// Top view in the 1000 x 560 E4 stage. One integer pixel spans 40/7 mm.
export function pixel(x,y){
  const u=Math.round(860+(x-80)*.175),v=Math.round(300-(y+50)*.175);
  if(!(u>=720&&u<1000&&v>=200&&v<400))throw Error('Outside top view');
  return [u,v];
}

async function handlers(root){
  const js=await readFile(join(root,'skydive-arena/games/robot.js'),'utf8');
  if(createHash('sha256').update(js).digest('hex')!=='d543e452a2bebbc83fc14bc3e8d58b5adbab9e4c6a3d6edc354cdc3cc1d93dae')
    throw Error('Unexpected E4 input asset');
  // Run the pinned top-view pointer and keyboard handlers unchanged. Replace
  // only their surroundings (renderer, audio, logging and worker transport).
  const lines=js.split('\n');
  const part=(first,last)=>lines.slice(first-1,last).join('\n');
  return `(()=>{
    const canvas=document.querySelector('canvas'), info={},ready=true,closed=false,ended=false;
    const on=(element,type,fn)=>element.addEventListener(type,fn),log=()=>{};
    const camTop={userData:{cx:.08,cy:-.05,hw:.8,hh:.8*200/280}};
    let packet=null;
    const worker={postMessage:msg=>{packet=structuredClone(msg)}};
    window.consume=()=>{const m=packet;packet=null;return m};
    ${part(3,3)}
    ${part(16,16)}
    ${part(84,95)}
    ${part(266,313)}
  })()`;
}

export async function openPanel(root){
  const code=await handlers(root);
  const require=createRequire(new URL('../../experiments/rua/matched/package.json',import.meta.url));
  const {chromium}=require('playwright-core');
  const browser=await chromium.launch({channel:'chrome',headless:true});
  return {
    version:browser.version(),close:()=>browser.close(),
    async start(jpeg){
      const page=await browser.newPage({offline:true,viewport:{width:1000,height:560}});
      const show=jpeg=>page.evaluate(async src=>{
        const img=new Image();
        img.src='data:image/jpeg;base64,'+src;
        await img.decode();
        document.querySelector('canvas').getContext('2d').drawImage(img,734,244,224,112);
      },jpeg);
      try{
        await page.setContent('<body style="margin:0"><canvas width="1000" height="560"></canvas>');
        // The shared 1280 x 640 mm snapshot occupies a crop of the top view.
        await show(jpeg);
        await page.addScriptTag({content:code});
      }catch(e){await page.close();throw e}
      let events=0;
      async function consume(){
        const msg=await page.evaluate(()=>window.consume());
        if(msg?.t!=='in')throw Error('Missing GUI input');
        return msg;
      }
      return {
        show,close:()=>page.close(),get events(){return events},
        async drag(x,y){
          await page.mouse.move(...pixel(x,y));
          await page.mouse.down();
          events+=2;
          return consume();
        },
        async up(){await page.mouse.up();events++;return consume()},
        async key(code,down){
          await page.keyboard[down?'down':'up'](code);
          events++;
          return consume();
        },
        async toggle(){
          await page.keyboard.press('Space');
          events+=2;
          return consume();
        }
      };
    }
  };
}

// Same Pi validation, frame expiry and release policy as the native driver.
// E4 moves Z by 2.2 mm per 10 ms tick while W/S is held. Integrate the
// keys from the fixed reset height, without reading the game's target.
export function guiDriver(game,panel){
  const base=e4Driver(game);
  let height=300;
  async function apply(name,args,guard){
    const move=name==='robot_move';
    const closed=move?game.closed:args.closed;
    const delta=move?Math.round((args.z-height)/2.2):0;
    const key=delta>0?'KeyW':'KeyS';
    let held=false,drag=false,packet;
    try{
      guard();
      if(move){
        packet=await panel.drag(args.x,args.y);
        drag=true;
        if(!packet.drag)throw Error('Missing GUI drag');
        if(delta){
          guard();
          packet=await panel.key(key,true);
          held=true;
        }
      }else{
        if(game.closed===closed)throw Error('Redundant grip toggle');
        packet=await panel.toggle();
      }
      for(let tick=1;tick<=300;tick++){
        guard();
        if(held&&tick>Math.abs(delta)){
          packet=await panel.key(key,false);
          held=false;
        }
        guard();
        if(game.report)throw Error('Simulation ended');
        if(Boolean(packet.grip)!==closed||packet.v[2]!== (held?Math.sign(delta):0))
          throw Error('Inconsistent GUI input');
        // As in E4, refresh an unchanged held input every 50 simulated ms.
        if(tick%5===1||tick===Math.abs(delta)+1)game.input(packet);
        game.tick();
        if(held)height+=Math.sign(delta)*2.2;
        const state=base.read();
        if(!state)throw Error('Simulation ended');
        if(move?tick>=Math.abs(delta)&&[args.x,args.y,args.z].every((v,i)=>Math.abs(state.tip[i]-v)<4)
          :tick>=50&&state.closed===closed)return;
      }
      throw Error('Robot action timed out');
    }finally{
      base.hold();
      if(held)await panel.key(key,false);
      if(drag)await panel.up();
    }
  }
  return {...base,apply};
}
