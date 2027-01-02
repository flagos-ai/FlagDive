'use strict';
const keys={up:'ArrowUp',down:'ArrowDown',left:'ArrowLeft',right:'ArrowRight',ctrl:'Control',alt:'Alt',
  shift:'Shift',space:'Space',esc:'Escape',pageup:'PageUp',pagedown:'PageDown',backspace:'Backspace'};
const key=k=>keys[k]??(k.length===1?k:k[0].toUpperCase()+k.slice(1));

async function post(page,{action,x,y,text,dy,...params}){
  switch(action){
    case 'CLICK':return page.mouse.click(x,y);
    case 'DOUBLE_CLICK':return page.mouse.dblclick(x,y);
    case 'RIGHT_CLICK':return page.mouse.click(x,y,{button:'right'});
    case 'MOVE_TO':return page.mouse.move(x,y);
    case 'DRAG_TO':
      await page.mouse.down();
      try{await page.mouse.move(x,y,{steps:4})}finally{await page.mouse.up()}
      return;
    case 'SCROLL':return page.mouse.wheel(0,-dy*100);
    case 'PRESS':return page.keyboard.press(key(params.key));
    case 'HOTKEY':return page.keyboard.press(params.keys.map(key).join('+'));
    case 'TYPING':return page.keyboard.type(text);
    case 'WAIT':return page.waitForTimeout(250);
    default:throw Error('unknown input');
  }
}

module.exports={key,post};
