'use strict';

// Resolve named key tokens against the adapter's existing permissions.
// Literal characters, typed text, chord order and modifiers are never inferred.
function keyName(input,allowed){
  if(typeof input!=='string'||!/^[A-Za-z0-9]+(?:\+[A-Za-z0-9]+)*$/.test(input))return;
  if(input.length===1)return allowed.includes(input)?input:undefined;
  const lower=input.toLowerCase();
  return allowed.find(k=>k.toLowerCase()===lower);
}
// Normalize explicit Linux key names before applying each driver's existing
// permissions. Never translate platform modifiers or infer a missing key.
const linuxNames=new Map(Object.entries({
  control:'ctrl',escape:'esc',return:'enter',del:'delete',spacebar:'space',
  arrowleft:'left',arrowright:'right',arrowup:'up',arrowdown:'down',
  pgup:'pageup',pgdn:'pagedown'
}));
function linuxChord(raw){
  if(typeof raw!=='string'||raw.length>64||!/^[A-Za-z0-9]+(?:\+[A-Za-z0-9]+){0,2}$/.test(raw))return;
  const keys=raw.toLowerCase().split('+').map(k=>linuxNames.get(k)??k);
  if(new Set(keys).size!==keys.length)return;
  return keys.join('+');
}
module.exports={keyName,linuxChord};
