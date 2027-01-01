// Only the E4 browser's input packets reach the simulator. No aiming,
// interpolation, grip correction or access to object state.
import {e4Driver} from './e4.mjs';
import {project} from './camera.mjs';

const integer=maximum=>({type:'integer',minimum:1,maximum});
const axis={...integer(1000),minimum:0};
const tool=(name,description,properties)=>({name,description,
  parameters:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}});
export const guiTools=[
  tool('drag_to','Drag to an image point (0..1000) and hold for ticks; keep height.',{x:axis,y:axis,ticks:integer(200)}),
  tool('key_hold','Hold W to raise or S to lower for ticks.',{key:{type:'string',enum:['W','S']},ticks:integer(120)}),
  tool('press_space','Toggle gripper open/closed once.',{})
];

function validate(name,args){
  const schema=guiTools.find(t=>t.name===name)?.parameters;
  if(!schema||!args||typeof args!=='object'||Array.isArray(args)||
    Object.keys(args).length!==schema.required.length)throw Error('Invalid input');
  for(const key of schema.required){
    const spec=schema.properties[key],v=args[key];
    if(!Object.hasOwn(args,key)||(spec.enum?!spec.enum.includes(v):
      !Number.isInteger(v)||v<spec.minimum||v>spec.maximum))throw Error('Invalid argument');
  }
}

export function primitiveDriver(game,panel){
  const base=e4Driver(game);
  async function apply(name,args,guard){
    validate(name,args);
    const closed=name==='press_space'?!game.closed:game.closed;
    const drag=name==='drag_to'?project(args):null;
    const key=name==='key_hold'?'Key'+args.key:null;
    const vz=key?(args.key==='W'?1:-1):0;
    let cleanup;
    try{
      guard();
      if(game.report)throw Error('Simulation ended');
      let packet;
      if(drag){
        cleanup=()=>panel.up();
        packet=await panel.drag(drag.x,drag.y);
      }else if(key){
        cleanup=()=>panel.key(key,false);
        packet=await panel.key(key,true);
      }else packet=await panel.toggle();
      guard();
      const v=packet?.v,p=packet?.drag;
      if(!Array.isArray(v)||v.length!==3||v[0]!==0||v[1]!==0||v[2]!==vz||
        ![closed,Number(closed)].includes(packet.grip)||packet.slow||packet.yaw||
        (drag?!(Array.isArray(p)&&p.length===2&&Math.abs(p[0]*1000-drag.x)<3&&
        Math.abs(p[1]*1000-drag.y)<3):p!=null))throw Error('Inconsistent GUI packet');
      for(let i=0;i<(args.ticks??50);i++){
        guard();
        if(game.report)throw Error('Simulation ended');
        if(i%5===0)game.input(packet);
        game.tick();
      }
      guard();
    }finally{
      base.hold();
      await cleanup?.();
    }
  }
  return {...base,apply};
}
