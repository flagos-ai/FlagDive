'use strict';
const {Navigation}=require('./browser-options.cjs');
const {linuxChord}=require('../FlagDive/plugins/computer/key-name.cjs');

// Only for a disposable, operator-owned text field. No global shortcuts,
// characters, focus traversal, clipboard, or user-supplied command strings.
function localKey(call){
  if(call?.name!=='key'||!call.args||Object.keys(call.args).length!==1)return false;
  const key=linuxChord(call.args.key);
  return /^(?:(?:ctrl|shift)\+){0,2}(?:left|right|up|down|home|end|pageup|pagedown)$/.test(key)||
    /^(?:ctrl\+)?(?:backspace|delete)$/.test(key)||/^ctrl\+(?:[azy]|shift\+z)$/.test(key);
}

// Two explicit proposals at most. The first must visibly move the
// selection without changing text. The browser can veto but never act.
class EditBatch extends Navigation {
  begin(calls){super.begin(calls);this.held=false}
  hold(first,next){
    if(!this.valid||this.tail.length||!localKey(first)||!localKey(next)||!first.id||!next.id||first.id===next.id){
      this.invalidate();
      return false;
    }
    this.tail.push(next);
    return true;
  }
  take(){
    const pending=super.take();
    this.held=!!pending;
    return pending;
  }
  clear(){this.held=false;return super.clear()}
}
module.exports={EditBatch};
