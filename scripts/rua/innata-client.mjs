import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {project} from './camera.mjs';

export const digest=jpeg=>createHash('sha256').update(jpeg,'base64').digest('hex');
export async function innata(adapter,{jpeg,color}){
  const output=await new Promise((resolve,reject)=>{
    const child=execFile(adapter,[],{timeout:15000,maxBuffer:8192},(error,text)=>error?reject(error):resolve(text));
    child.stdin.on('error',reject);
    child.stdin.end(JSON.stringify({jpeg,color}));
  });
  const reply=JSON.parse(output);
  if(reply.sha!==digest(jpeg)||reply.color!==color)throw Error('Mismatched prediction');
  if(!reply.point)throw Error('No camera point');
  project(reply.point);
  return {point:reply.point,frames:1,request_ms:reply.request_ms};
}
