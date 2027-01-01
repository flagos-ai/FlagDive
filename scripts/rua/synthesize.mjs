// Optional macOS fixtures. No microphone, speaker or network calls.
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmSync,copyFileSync,constants} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {clips} from './redirects.mjs';

const dir=process.argv[2]||'experiments/rua/tts';
const prompts=process.argv[3]==='--redirects'?clips:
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
