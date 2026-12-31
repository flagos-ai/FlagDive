'use strict';

// Local display boundary only. A tag, including a split tag, is never
// decoded as a tool call. Concurrent responses have independent buffers.
const tags=['<function','<param','<tool_call','</function','</param','</tool_call'];
class Transcript {
  #streams=new Map();
  push(id,delta){
    const pending=this.#streams.get(id);
    if(pending===null)return {text:'',blocked:true};
    const value=(pending??'')+delta;
    this.#streams.delete(id);
    for(let i=value.indexOf('<');i!==-1;i=value.indexOf('<',i+1)){
      const tail=value.slice(i,i+12).toLowerCase();
      if(tags.some(tag=>tail.startsWith(tag))){
        this.#streams.set(id,null);
        return {text:value.slice(0,i),blocked:true,first:true};
      }
      if(tags.some(tag=>tag.startsWith(tail))){
        this.#streams.set(id,value.slice(i));
        return {text:value.slice(0,i)};
      }
    }
    return {text:value};
  }
  end(id){this.#streams.delete(id)}
}
module.exports={Transcript};
