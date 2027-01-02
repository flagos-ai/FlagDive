import {WebSocket} from 'ws';
import {Realtime,model} from '../../FlagDive/solo/realtime.cjs';
import {createRuntime} from '../../FlagDive/pi/runtime.mjs';

const axis={type:'integer',minimum:0,maximum:1000};
const point={name:'robot_point',
  description:'Report the center of the requested parcel. Normalize x from left to right and y from top to bottom, both 0 to 1000.',
  parameters:{type:'object',properties:{x:axis,y:axis},required:['x','y'],additionalProperties:false}};

export function localService(port){
  const url='ws://127.0.0.1:'+port+'/v1/realtime?model='+model;
  return ()=>new WebSocket(url,{perMessageDeflate:false,followRedirects:false,handshakeTimeout:8000,maxPayload:2097152});
}

const bin={type:'string',enum:['A','B','C']};
const select={name:'select_order',description:'Report the requested order ID and the RED and BLUE destination bins.',
  parameters:{type:'object',properties:{id:{type:'string'},red:bin,blue:bin},
    required:['id','red','blue'],additionalProperties:false}};

export async function selectOrder({jpeg,id,text},transport){
  const taskPrompt='Read order '+id+' from TextEdit. Report its RED and BLUE bins with select_order.\n'+text;
  const {result}=await observe({jpeg,transport,unitMs:200,scope:'sorting-order',tool:select,taskPrompt});
  return result;
}

// No voice correction or expected destinations are supplied to this session.
export async function selectQueue({jpeg,text},transport){
  const tool={name:'select_order',description:'Read REQUESTED bins for orders 1, 2 and 3, in order.',
    parameters:{type:'object',properties:{order1:bin,order2:bin,order3:bin},
      required:['order1','order2','order3'],additionalProperties:false}};
  const taskPrompt='Read the REQUESTED column for orders 1, 2 and 3. Ignore completed rows. '+
    'Call select_order once with order1, order2 and order3.\n'+text;
  const {result}=await observe({jpeg,transport,unitMs:200,scope:'sorting-order',tool,taskPrompt});
  return [result.order1,result.order2,result.order3];
}

export async function locate({jpeg,color},transport,unitMs=1000){
  const taskPrompt='Point to the center of the '+color+' parcel on the conveyor. Use robot_point now.';
  const {result,frames}=await observe({jpeg,transport,unitMs,scope:'robot',tool:point,taskPrompt});
  return {point:result,frames};
}

// A proposal receipt only acknowledges parsing. The arm dispatcher still
// checks the original frame, task generation and release authority.
export async function proposeAction({jpeg,arm,tools,taskPrompt},transport){
  if(!['gui','native','skill','planner','orders'].includes(arm))throw Error('Unknown arm');
  const {name,result,frames}=await observe({jpeg,transport,unitMs:200,
    scope:'arm-'+arm,tools,taskPrompt});
  return {name,args:result,frames};
}

// One read-only proposal per fresh session. Require acknowledged results
// and a clean drain before the caller may consider a proposal.
async function observe({jpeg,transport,unitMs,scope,tool,tools=[tool],taskPrompt}){
  const pi=createRuntime({plugins:[{id:scope,label:scope,tools:()=>tools}]});
  let next=Promise.withResolvers(),candidate,failure;
  const closed=Promise.withResolvers();
  const voice=new Realtime({scope,omni:true,quiet:true,unitMs,hz:1000/unitMs,transport,tools:pi.declarations,
    taskPrompt,
    emit(type,data){
      if(type==='failure')failure=Error(data.message);
      if(type==='ready'||type==='unit.done')next.resolve();
    },
    onCall(id,name,args){
      if(candidate)voice.respond(id,{posted:false,status:'duplicate'});
      else candidate={id,name,args};
    },
    onClose(stats){next.resolve();closed.resolve(stats)}
  });
  async function wait(){
    await next.promise;
    if(failure)throw failure;
    if(voice.state!=='ready')throw Error('Unexpected model disconnect');
    next=Promise.withResolvers();
  }
  try{
    voice.connect();
    await wait();
    if(!voice.receipts)throw Error('Explicit tool receipts required');
    for(let i=0;i<4&&!candidate;i++){
      voice.screenshot(jpeg);
      await wait();
    }
    voice.sealInputs();
    if(!candidate)throw Error(!tool?'No action proposed':tool===point?'No camera point':'No order selection');
    const result=await pi.dispatch({...candidate,model,signal:new AbortController().signal,execute:args=>args});
    if(!voice.respond(candidate.id,{posted:true,action:candidate.name,...(tool===point?{point:result}:{})}))throw Error('Observation rejected');
    voice.screenshot(jpeg);
    await wait();
    voice.end();
    const stats=await closed.promise;
    if(failure)throw failure;
    return {name:candidate.name,result,frames:stats.accepted};
  }finally{voice.close()}
}
