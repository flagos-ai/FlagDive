// SPDX-License-Identifier: Apache-2.0 AND MIT
// Modified excerpts for FlagDive. See README.md for sources and changes.
'use strict';
const {setTimeout:delay}=require('node:timers/promises');

// Valen-Skydive, session.mjs observeAfterInput (Apache-2.0). Use the
// existing native observer. Never replay an input to obtain evidence.
async function observeAfterInput(signal,capture,sufficient,pauses=[0,50,150]){
  for(const pause of pauses){
    if(pause)await delay(pause,undefined,{signal});
    signal.throwIfAborted();
    const sample=await capture();
    signal.throwIfAborted();
    if(sufficient(sample))return sample;
  }
}

// Freefall, recover.py _same_actions (MIT, Freefall contributors).
// One canonical key per completed, non-progressing action.
function sameActions(history){
  const h=history.slice(-4);
  if(h.length>=3&&h.at(-1)&&h.slice(-3).every(x=>x===h.at(-1)))return true;
  return h.length===4&&!!(h[0]&&h[1])&&h[0]!==h[1]&&h[0]===h[2]&&h[1]===h[3];
}

module.exports={observeAfterInput,sameActions};
