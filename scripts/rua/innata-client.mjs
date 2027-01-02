import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {project} from './camera.mjs';

export const innataModel='Innata-0-Understanding';
export const beltMode='belt-json-v1';

// The original camera spans 512 rows. The belt model sees [160, 352).
export function fullPoint({x,y}){
  project({x,y});
  return {x,y:Math.round((160000+192*y)/512)};
}

export const digest=jpeg=>createHash('sha256').update(jpeg,'base64').digest('hex');

// The adapter gets one image and a target color. No task, simulator or tools.
export async function innata(adapter,{jpeg,color},belt=false){
  const output=await new Promise((resolve,reject)=>{
    const child=execFile(adapter,belt?['--belt']:[],{timeout:15000,maxBuffer:8192},(error,text)=>{
      // Do not put adapter stderr or remote paths into a public trial log.
      if(error)reject(Error(error.killed?'Innata adapter timed out':'Innata adapter failed'));
      else resolve(text);
    });
    child.stdin.on('error',reject);
    child.stdin.end(JSON.stringify({jpeg,color}));
  });
  let reply;
  try{reply=JSON.parse(output)}catch{throw Error('Malformed Innata reply')}
  if(reply?.sha!==digest(jpeg)||reply.color!==color)throw Error('Mismatched prediction');
  if(!reply.point)throw Error('No camera point');
  project(reply.point);
  if(Object.keys(reply.point).length!==2)throw Error('Invalid camera point');
  if(belt&&(!Number.isSafeInteger(reply.request_ms)||reply.request_ms<0))throw Error('Invalid request time');
  if(reply.mode!==(belt?beltMode:undefined))throw Error('Mismatched camera mode');
  const timing={frames:1,request_ms:reply.request_ms};
  if(!belt)return {...timing,point:reply.point};
  const {x,y}=reply.point;
  if(reply.response!==JSON.stringify({x,y}))throw Error('Invalid constrained response');
  return {...timing,point:fullPoint(reply.point),beltPoint:reply.point};
}
