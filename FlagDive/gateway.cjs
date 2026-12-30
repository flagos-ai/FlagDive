'use strict';
// No implicit service or Internet fallback. Prefer an explicit local config
// so a Finder-launched app can use the same gateway as the benchmark.
const fs=require('node:fs');
const path=require('node:path');
const {isIPv4}=require('node:net');

function validate(value){
  if(!isIPv4(value)||!/^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(value))
    throw Error('Set FLAGDIVE_GATEWAY to the private IPv4 address of your gateway');
  return value;
}
// Keep existing installations working during migration.
function setting(key,env=process.env){
  return env['FLAGDIVE_'+key]??env['SKY_'+key];
}
function gateway(){
  const file=path.join(__dirname,'gateway.local');
  return validate(setting('GATEWAY')??(fs.existsSync(file)?fs.readFileSync(file,'utf8').trim():''));
}
module.exports={gateway,validate,setting};
