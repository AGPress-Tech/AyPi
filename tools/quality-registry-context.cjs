// Exercise the real renderer contextmenu handler and main Menu template without OS menu automation.
const {Menu}=require('electron');
module.exports=async function registryContext(win,action,selector='#documents tbody tr[data-id]'){
 const labels={open:'Apri documento / modulo',edit:'Modifica',history:'Storico revisioni',archive:'Elimina (archivia)',restore:'Ripristina'},original=Menu.prototype.popup;
 let chosen=false;Menu.prototype.popup=function(){const item=this.items.find(item=>item.label===labels[action]);if(!item||!item.enabled)throw Error('Missing/disabled context action '+action);chosen=true;setTimeout(()=>item.click(item,win),20);};
 try{
  await win.webContents.executeJavaScript(`(()=>{const row=document.querySelector(${JSON.stringify(selector)});if(!row)throw Error('Missing context row');row.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))})()`,true);
  const dialog=action==='history'?'historyDialog':['edit','archive','restore'].includes(action)?'editDialog':null;
  for(let n=0;n<250;n++){if(chosen&&(!dialog||await win.webContents.executeJavaScript(`document.querySelector('#${dialog}').open`,true)))return;await new Promise(r=>setTimeout(r,25));}throw Error('Context action timed out: '+action);
 }finally{Menu.prototype.popup=original;}
};
