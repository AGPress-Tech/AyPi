import { BrowserWindow,ipcMain,Menu,dialog,shell } from 'electron';
import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { requestAypiBackend } from '../file-manager/backend-client';
import { canAccessStationEntry,currentStationProfileId,isDevStation } from '../workstations';
import { getAddressEntry } from '../file-manager/address-book';
import { openNetworkFile } from '../file-manager/network-files';
import { registerAnalysisTarget } from '../analysis-navigation';
import { installUnsavedWindowClose } from '../file-manager/unsaved-window-close';
import { registerLoginPreferencesIpc } from '../login-preferences';
const moldFolderPath=(value:unknown)=>{
 if(typeof value!=='string')throw Error('Percorso cartella non valido.');
 const folder=value.trim().replace(/\\+$/,'');
 if(folder&&(!/^\\\\[^\\]+\\[^\\]+(?:\\[^\\]+)*$/.test(folder)||/[<>:"|?*\x00-\x1f/]/.test(folder)||folder.split('\\').some(part=>part==='.'||part==='..')))throw Error('Selezionare una cartella di rete nel formato \\\\server\\condivisione\\cartella.');
 return folder;
};
export function registerMoldManagementIpc(main:BrowserWindow,icon:()=>string){
 registerLoginPreferencesIpc();let window:BrowserWindow|null=null,actor='',groups:Record<string,string[]>={},alerts:any={items:[],token:''},polling=false;
 const owns=(e:any)=>!!window&&!window.isDestroyed()&&e.sender===window.webContents;
 const request=(suffix='',options:any={})=>requestAypiBackend('/api/mold-management'+suffix,{...options,headers:{'x-aypi-actor':encodeURIComponent(actor||'AyPi'),'x-aypi-user':encodeURIComponent(actor||'AyPi'),'x-aypi-actor-encoding':'uri',...options.headers}});
 const safe=async(fn:()=>Promise<any>)=>{try{return {ok:true,...await fn()};}catch(error){return {ok:false,error:(error as Error).message.includes('(404)')?'Aggiornare il backend AyPi per abilitare Gestione Stampi.':(error as Error).message};}};
 async function open(){
  if(!canAccessStationEntry('moduli.openModuloStampi'))throw Error('Gestione Stampi non accessibile su questa postazione.');
  if(!isDevStation()){
   const entry=getAddressEntry('moduli.openModuloStampi');
   if(!entry?.path)throw Error('Il percorso Excel di Gestione Stampi non e disponibile.');
   openNetworkFile(main,entry.path);return main;
  }
  if(window&&!window.isDestroyed()){if(window.isMinimized())window.restore();window.maximize();window.show();window.focus();return window;}
  actor='';const theme=/[?&]theme=bluearchive(?:&|$)/.test(main.webContents.getURL())?'bluearchive':'standard';
  const win=new BrowserWindow({width:1520,height:960,minWidth:1000,minHeight:680,show:false,title:'AyPi · Gestione Stampi',icon:icon(),webPreferences:{nodeIntegration:true,contextIsolation:false}});window=win;win.setMenu(null);win.maximize();
  installUnsavedWindowClose(win,'Chiudere Gestione Stampi e scartare le modifiche non salvate?');win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());
  win.once('ready-to-show',()=>win.show());win.on('closed',()=>{window=null;actor='';});
  await win.loadFile(path.join(__dirname,'..','..','pages','mold-management.html'),{query:{theme}});return win;
 }
 async function poll(){if(polling||main.isDestroyed())return;polling=true;try{alerts=await request('/notifications/'+encodeURIComponent(currentStationProfileId()),{timeoutMs:5000});}catch{alerts={...alerts,stale:true,error:'Notifiche non aggiornate: collegamento al backend non disponibile. Sono mostrati gli ultimi dati ricevuti.'};}finally{polling=false;for(const win of [main,window])if(win&&!win.isDestroyed())win.webContents.send('mold-notifications',alerts);}}
 const timer=setInterval(()=>void poll(),15000);timer.unref();main.once('closed',()=>clearInterval(timer));main.webContents.on('did-finish-load',()=>void poll());main.on('focus',()=>void poll());void poll();
 ipcMain.handle('mold-alerts',async e=>e.sender===main.webContents||owns(e)?safe(async()=>{await poll();return alerts;}):{ok:false,error:'Finestra non autorizzata.'});
 ipcMain.handle('mold-management-open',async e=>e.sender===main.webContents?safe(async()=>{await open();return {};}):{ok:false});
 ipcMain.on('mold-close',e=>{if(owns(e))window?.close();});
 ipcMain.handle('mold-request',async(e,p)=>!owns(e)?{ok:false,error:'Finestra non autorizzata.'}:safe(async()=>{
  if(!canAccessStationEntry('moduli.openModuloStampi')||!isDevStation())throw Error('Modulo AyPi Gestione Stampi disponibile solo nella postazione Dev.');
  if(p.action==='employees'){const result=await requestAypiBackend('/api/measurement-instruments/employees');groups=result.groups||{};return {groups};}
  if(p.action==='login'){if(!Object.values(groups).flat().includes(p.name))throw Error('Selezionare un dipendente dall’elenco.');actor=p.name;return {actor,...await request()};}
  if(!actor)throw Error('Selezionare un dipendente.');
  if(p.action==='list')return request();
  if(p.action==='history')return request('/history/'+encodeURIComponent(p.id));
  if(p.action==='annual-get')return request('/annual/'+encodeURIComponent(p.year));
  if(p.action==='choose-folder'){
   const current=moldFolderPath(p.path||'');
   const selected=await dialog.showOpenDialog(window!,{title:'Collega cartella dello stampo',properties:['openDirectory'],...(current?{defaultPath:current}:{})});
   return selected.canceled?{canceled:true}:{path:moldFolderPath(selected.filePaths[0])};
  }
  if(p.action==='open-folder'){
   const snapshot=await request(),item=snapshot.entities.find((e:any)=>e.id===p.id);
   if(!item)throw Error('Stampo o componente non trovato.');
   const folder=moldFolderPath(item.data.folderPath);
   if(!folder)throw Error('Nessuna cartella collegata.');
   let directory=false;try{directory=(await fs.promises.stat(folder)).isDirectory();}catch{throw Error('Cartella non disponibile. Verificare il collegamento al server e il percorso.');}
   if(!directory)throw Error('Il collegamento deve indicare una cartella.');
   const error=await shell.openPath(folder);if(error)throw Error(error);return {};
  }
  if(p.action==='context'){
   const snapshot=await request(),item=(p.kind==='entity'?snapshot.entities:p.kind==='request'?snapshot.requests:snapshot.times).find((entry:any)=>entry.id===p.id);if(!item)throw Error('Elemento non trovato.');
   const send=(action:string)=>()=>window?.webContents.send('mold-command',{action,id:p.id,kind:p.kind});
   const labels=p.kind==='entity'?[['detail','Apri scheda'],['edit','Modifica'],['folder','Collega / cambia cartella'],['open-folder','Apri cartella'],['component','Nuovo componente'],['request','Segnala lavorazione'],['time','Registra ore costruzione'],['construction','Concludi / riapri costruzione'],['history','Storico']]:p.kind==='request'?[['edit-request','Modifica segnalazione'],['work-time','Registra ore intervento'],['solicit','Sollecita'],['close-work','Concludi intervento'],['cancel-work','Annulla richiesta'],['reopen-work','Riapri intervento']]:[['edit-time','Modifica ore'],['void-time','Annulla registrazione']];
   Menu.buildFromTemplate(labels.map(([action,label])=>({label,enabled:p.kind==='request'?(action==='reopen-work'?!['open','in_progress'].includes(item.status):['open','in_progress'].includes(item.status)):p.kind==='entity'?(action==='open-folder'?!!item.data.folderPath:['detail','history'].includes(action)||!item.archived):!item.voided,click:send(action)}))).popup({window:window!});return {};
  }
  if(p.action==='export'){
   const result=await dialog.showSaveDialog(window!,{defaultPath:p.year?'Gestione Stampi '+p.year+'.xlsx':'Gestione Stampi.xlsx',filters:[{name:'Excel',extensions:['xlsx']}]});if(result.canceled||!result.filePath)return {canceled:true};
   const book=XLSX.utils.book_new();if(p.year){const annual=await request('/annual/'+encodeURIComponent(p.year)),types:any={construction:'Costruzione',modification:'Modifica',rework:'Ripasso / rilavorazione',reconstruction:'Ricostruzione'};
    XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(annual.report.records.map((r:any)=>({Codice:r.code,Stampo:r.parentCode,Elemento:r.kind==='mold'?'Stampo':r.kind==='component'?'Componente':'Attrezzature storiche',Lavorazione:types[r.type],'Data conclusione':r.date,'Ore progettazione e simulazione (CAM incluso)':r.design,'Ore meccanica':r.mechanical,'Ore attrezzature generali':r.equipment,'Ore totali':r.total,'Dati incompleti':r.missing?'Sì':'No'}))),'Lavorazioni');
    XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(annual.report.groups.flatMap((g:any)=>g.design.bands.map((b:any,i:number)=>({Tipo:g.label,Elemento:g.kind==='mold'?'Stampo':g.kind==='component'?'Componente':'Attrezzature storiche',Numero:g.count,Elementi:g.uniqueElements??g.count,Fascia:['Minori','Uguali','Maggiori'][i],'Soglia progettazione':g.design.threshold,'Numero progettazione':b.count,'Ore progettazione':b.hours,'Quota ore progettazione':b.share,'MEDIA progettazione':g.design.media,'Soglia meccanica':g.mechanical.threshold,'Numero meccanica':g.mechanical.bands[i].count,'Ore meccanica':g.mechanical.bands[i].hours,'Quota ore meccanica':g.mechanical.bands[i].share,'MEDIA meccanica':g.mechanical.media,'Ore attrezzature generali':g.equipmentHours,'Tempo medio progettazione':g.design.average,'Tempo medio meccanica':g.mechanical.average})))),'Riepilogo');
    XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet((annual.report.timeEntries||[]).map((t:any)=>({Codice:t.code,Stampo:t.parentCode,Lavorazione:types[t.jobType],Fase:({design:'Progettazione',simulation:'Simulazione',cam:'CAM',center:'Centro',lathe:'Tornio',wire:'Filo'} as any)[t.phase]||'',Ore:t.hours,'Tipo ore':t.clock==='machine'?'Macchina':t.clock==='operator'?'Operatore':'','Data lavoro':t.date,'Data conclusione':t.closedDate,Operatore:t.operator,Note:t.notes}))),'Ore e operatori');
    XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet((annual.report.inProgress?.records||[]).map((r:any)=>({Codice:r.code,Stampo:r.parentCode,Lavorazione:types[r.type],'Anno di avvio':r.date,'Ore progettazione':r.design,'Ore meccanica':r.mechanical,'Ore totali':r.total,Stato:'In corso - provvisorio'}))),'In corso');
    XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet((annual.report.inProgress?.timeEntries||[]).map((t:any)=>({Codice:t.code,Stampo:t.parentCode,Lavorazione:types[t.jobType],Fase:t.phase,Ore:t.hours,'Data lavoro':t.date,'Data avvio':t.startedDate,Operatore:t.operator}))),'Ore in corso');
    XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet([{Anno:annual.year,'Soglia progettazione':annual.designThreshold,'Soglia meccanica':annual.mechanicalThreshold,'Aggiornato al':annual.report.computedAt}]),'Parametri');
   }
   else XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(p.rows||[]),'Registro');XLSX.writeFile(book,result.filePath.replace(/(?:\.xlsx)?$/i,'.xlsx'));return {saved:true};
  }
  if(!['entities','requests','request-close','request-reopen','solicit','times','time-void','construction','notification-settings','annual','resolve-import'].includes(p.action))throw Error('Operazione non valida.');
  const result=await request('/'+p.action,{method:'POST',body:p.item});await poll();return result;
 }));
 registerAnalysisTarget('mold-management',open,owns,async()=>false);return {open,poll};
}
