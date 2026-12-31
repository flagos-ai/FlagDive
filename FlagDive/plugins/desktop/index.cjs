'use strict';
const {definitions}=require('../../solo/tools.cjs');
const {quickTools}=require('../../solo/early.cjs');
const {guardedTools}=require('../../solo/guarded.cjs');
const {tableTools}=require('../../solo/table.cjs');

// Only the selected desktop profile is advertised. Bind its driver once,
// so the caller cannot swap the executor on an individual tool request.
async function createDesktopRuntime({actions,table,guarded,quick,remember,note,overlap}){
  const {createRuntime}=await import('../../pi/runtime.mjs');
  const plugin={id:'desktop',label:'Desktop',
    tools:()=>overlap?require('../../solo/overlap.cjs').overlapTools(actions):
      table?tableTools():guarded?guardedTools():quick?quickTools():definitions(remember)};
  const runtime=createRuntime({plugins:[plugin],note});
  return {
    declarations:runtime.declarations,
    dispatch({id,name,args,signal,model}){
      return runtime.dispatch({id,name,args,signal,model,
        execute:validated=>actions.call(name,validated,signal)});
    }
  };
}
module.exports={createDesktopRuntime};
