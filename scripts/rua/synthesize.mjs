// Optional macOS fixtures. No microphone, speaker or network calls.
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmSync,copyFileSync,constants} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {clips,orderScopes,queueCases} from './redirects.mjs';

const dir=process.argv[2]||'experiments/rua/tts';
const fixtures=process.argv[3]==='--order-queue'?queueCases:process.argv[3]==='--order-scope'?orderScopes:null;
const prompts=fixtures?Object.fromEntries(Object.entries(fixtures).map(([k,v])=>[k,v.text])):
  process.argv[3]==='--redirects'?clips:
  {C:'这一件改放到 C 箱。',B:'这一件改放到 B 箱。',pause:'请暂停操作，等我确认。',resume:'请继续执行刚才的任务。'};
const scratch=mkdtempSync(join(tmpdir(),'rua-'));
try{
  mkdirSync(dir,{recursive:true});
  for(const [key,text] of Object.entries(prompts)){
    const base=join(scratch,key);
    execFileSync('/usr/bin/say',['-v','Tingting','-r','202','-o',base+'.aiff',text]);
    execFileSync('/usr/bin/afconvert',['-f','WAVE','-d','LEI16@16000','-c','1',base+'.aiff',base+'.wav']);
    copyFileSync(base+'.wav',join(dir,key+'.wav'),constants.COPYFILE_EXCL);
  }
}finally{rmSync(scratch,{recursive:true,force:true})}
