'use strict';

// Resolve named key tokens against the adapter's existing permissions.
// Literal characters, typed text, chord order and modifiers are never inferred.
function keyName(input,allowed){
  if(typeof input!=='string'||!/^[A-Za-z0-9]+(?:\+[A-Za-z0-9]+)*$/.test(input))return;
  if(input.length===1)return allowed.includes(input)?input:undefined;
  const lower=input.toLowerCase();
  return allowed.find(k=>k.toLowerCase()===lower);
}
module.exports={keyName};
