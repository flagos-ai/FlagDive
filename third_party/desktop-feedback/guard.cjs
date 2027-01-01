// Copyright 2026 FlagOS Contributors
// SPDX-License-Identifier: Apache-2.0
// Modified for FlagDive. CommonJS subset of FlagScale-Agent GuardRegistry
// resolution. Callers supply verdicts in priority order. No soft overrides.
'use strict';

function resolve(verdicts){
  if(!Array.isArray(verdicts))throw Error('Expected synchronous guard verdicts');
  let stop;
  const hints=[],seen=new Set();
  for(const v of verdicts){
    if(v===false||v==null)continue;
    if(!['block','escalate','inject'].includes(v.action)||!v.owner||!v.reason)
      throw Error('Invalid guard verdict');
    if(v.action==='inject'){
      if(v.category&&seen.has(v.category))continue;
      if(v.category)seen.add(v.category);
      hints.push(v);
    }else if(!stop||(v.action==='escalate'&&stop.action==='block'))stop=v;
  }
  return stop??(hints.length?{action:'inject',hints}:{action:'allow'});
}
module.exports={resolve};
