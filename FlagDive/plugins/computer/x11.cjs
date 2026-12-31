'use strict';
// No app names, clipboard reads, observation tools or implicit saves.
const keys=['ctrl+a','ctrl+z','ctrl+s','backspace'];
function tools(){
  const make=(name,description,properties={})=>({name,description:description+' 根据当前桌面画面直接调用工具，不要口述操作。',
    parameters:{type:'object',properties,additionalProperties:false,required:Object.keys(properties)}});
  return [
    make('click','单击屏幕。左上角 (0,0)，右下角 (1000,1000)。',{x:{type:'integer'},y:{type:'integer'}}),
    make('switch_app','按 Alt+Tab 切换到上个窗口。'),
    make('type','向已聚焦的编辑区键入一行英文、数字或标点。',{text:{type:'string'}}),
    make('key','在编辑器按快捷键，ctrl+s 保存，ctrl+a 全选，ctrl+z 撤销，backspace 删除。',{key:{type:'string'}}),
    make('finish','看新画面确认用户要求都完成后结束。')
  ];
}
function command(name,data){
  if(name==='click'&&[data.x,data.y].every(x=>Number.isInteger(x)&&x>=0&&x<=1000))
    return {action:name,x:data.x,y:data.y};
  if(name==='switch_app')return {action:'key',key:'alt+tab'};
  if(name==='key'&&keys.includes(data.key))return {action:name,key:data.key};
  if(name==='type'&&typeof data.text==='string'&&/^[A-Za-z0-9 .,;:_+\-/]{1,64}$/.test(data.text))
    return {action:name,text:data.text};
  throw Error('Unsupported X11 input');
}
function receipt(action,changed,denied=false){
  return {action,posted:!denied,window_changed:changed,
    request:denied?'未执行。看当前画面重新选择可用操作。':'查看新画面，任务未完成就立即调用下一步工具，已完成则调用 finish。'};
}
module.exports={tools,command,receipt};
