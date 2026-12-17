const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aypi-mold-continuity-'));
Object.assign(process.env,{AYPI_BACKEND_PROFILE:'dev',AYPI_DB_PATH:path.join(dir,'molds.db'),AYPI_FP_GENERAL_DIR:path.join(dir,'General'),AYPI_LOG_DIR:dir});
app.setPath('userData',path.join(dir,'profile'));app.commandLine.appendSwitch('disable-gpu');
fs.mkdirSync(app.getPath('userData'),{recursive:true});fs.writeFileSync(path.join(app.getPath('userData'),'workstations.json'),JSON.stringify({version:1,activeId:'dev-fixture',profiles:[{id:'dev-fixture',name:'Dev',rules:{}}]}));
app.on('browser-window-created',(_e,w)=>{
 require('../dist-ts/modules/dialog-focus-recovery').installWindowDialogFocusRecovery(w);
 require('../dist-ts/modules/table-column-resize').installWindowTableColumnResize(w);
});
const db=require('../backend-dist/shared/db/sqlite'),service=require('../backend-dist/modules/mold-management/service');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{let server,win;const timer=setTimeout(()=>{console.error('Timeout continuity');app.exit(1);},100000);try{
 await db.initializeSqliteDatabase();
 let mold=service.saveMoldEntity({code:'MOLD-001',data:{customer:'Cliente',material:'Materiale originale',notes:'Note originali',createdDate:'2026-01-01'}},'Tecnico');
 for(let i=0;i<350;i++)service.saveMoldTime({entityId:mold.id,phase:i%2?'cam':'center',hours:.25,date:'2026-12-01',notes:'Registrazione '+i},'Tecnico');
 let request=service.saveMoldRequest({entityId:mold.id,type:'modification',notes:'Lavorazione da eseguire'},'Tecnico');
 const {Router}=require('../backend-dist/shared/http/router'),{sendJson,sendError}=require('../backend-dist/shared/http/response'),router=new Router();
 require('../backend-dist/modules/mold-management/routes').registerMoldManagementRoutes(router);
 router.register('GET','/api/measurement-instruments/employees',async(_q,res)=>sendJson(res,200,{groups:{Tecnico:['Operatore UI']}}));
 server=http.createServer((q,res)=>router.handle(q,res).catch(e=>sendError(res,e)));await new Promise(r=>server.listen(0,'127.0.0.1',r));process.env.AYPI_FP_BACKEND_URL=`http://127.0.0.1:${server.address().port}/api/ferie-permessi`;
 const main=new BrowserWindow({show:false,webPreferences:{nodeIntegration:true,contextIsolation:false}});await main.loadURL('about:blank');
 win=await require('../dist-ts/modules/mold-management/ipc').registerMoldManagementIpc(main,()=> '').open();win.webContents.setBackgroundThrottling(false);if(win.isMaximized())win.unmaximize();win.setContentSize(1520,960);win.focus();
 win.webContents.on('console-message',(_event,level,message)=>{if(level>=3)console.error('Renderer: '+message);});
 const run=code=>win.webContents.executeJavaScript(code,true).catch(error=>{console.error('Failed script: '+code);throw error;}),until=async(code,timeout=10000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(await run(code))return;await pause(30);}throw Error('Timeout '+code);};
 const click=selector=>run(`document.querySelector(${JSON.stringify(selector)}).click()`);
 await until('document.querySelectorAll("#loginEmployee option").length===2');await run('document.querySelector("#loginEmployee").value="Operatore UI";document.querySelector("#loginForm").requestSubmit()');await until('!document.querySelector("#workspace").hidden');await click('[data-detail]');
 assert(await run('!document.querySelector("#detailBody details,#detailBody summary")&&!!document.querySelector("#detailRequests")&&!!document.querySelector("#detailTimes")'),'Requests and hours are always expanded');
 for(const theme of ['standard','bluearchive'])for(const [width,height]of[[1520,960],[1000,680]]){
  win.setContentSize(width,height);await run(`document.documentElement.dataset.moduleTheme='${theme}';document.querySelector('#detailBody').scrollTop=450`);await pause(70);
  const geometry=await run('(()=>{const nav=document.querySelector("#detailNavigation").getBoundingClientRect(),body=document.querySelector("#detailBody").getBoundingClientRect();return {apart:nav.bottom<=body.top,inside:body.bottom<=innerHeight,navOutside:!document.querySelector("#detailBody .mold-sheet-steps")}})()');assert(Object.values(geometry).every(Boolean),JSON.stringify(geometry));
  fs.writeFileSync(path.join(dir,`sheet-${theme}-${width}.png`),(await win.webContents.capturePage()).toPNG());
 }
 win.setContentSize(1000,680);
 // Load all rows, then stop in the middle of the hours ledger and focus an actual row.
 for(let i=0;i<4;i++){await run('(()=>{const s=document.querySelector("#detailTimes").closest(".table-scroll");s.scrollTop=s.scrollHeight})()');await pause(100);}
 await until('document.querySelectorAll("#detailTimes tbody tr").length===350');
 await run('document.querySelector("#detailTimes .aypi-column-resizer").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}));(()=>{const s=document.querySelector("#detailTimes").closest(".table-scroll");s.scrollIntoView({block:"end"});s.scrollTop=3000;s.scrollLeft=70;const r=s.getBoundingClientRect(),row=[...document.querySelectorAll("#detailTimes tbody tr")].find(e=>e.getBoundingClientRect().top>=r.top+30);row.focus({preventScroll:true});window.before={row,table:document.querySelector("#detailTimes"),head:document.querySelector("#detailTimes thead"),material:document.querySelector("[data-sheet-field=material] span"),body:document.querySelector("#detailBody"),scroll:s,width:document.querySelector("#detailTimes th").getBoundingClientRect().width,top:row.getBoundingClientRect().top,left:s.scrollLeft,loaded:document.querySelectorAll("#detailTimes tbody tr").length}})()');
 mold=service.saveMoldEntity({...mold,data:{material:'Materiale aggiornato',notes:'Nuove note\n'.repeat(12)}},'Altra postazione');
 service.saveMoldTime({entityId:mold.id,phase:'cam',hours:1,date:'2026-12-02'},'Altra postazione');
 await until('document.querySelector("[data-sheet-field=material] span").textContent==="Materiale aggiornato"',22000);await pause(100);
 const continuity=await run('({row:before.row.isConnected,focus:document.activeElement===before.row,table:before.table===document.querySelector("#detailTimes"),head:before.head===document.querySelector("#detailTimes thead"),value:before.material===document.querySelector("[data-sheet-field=material] span"),offset:Math.abs(before.row.getBoundingClientRect().top-before.top),width:document.querySelector("#detailTimes th").getBoundingClientRect().width===before.width,left:before.scroll.scrollLeft===before.left,loaded:document.querySelectorAll("#detailTimes tbody tr").length})');
 assert(continuity.row&&continuity.focus&&continuity.table&&continuity.head&&continuity.value&&continuity.left&&continuity.width,JSON.stringify(continuity));assert(continuity.offset<2,JSON.stringify(continuity));assert.equal(continuity.loaded,351,'New rows must not evict already loaded rows');
 // Unchanged snapshots and notification polls must not replace the row or steal focus either.
 await click('#refresh');await until('document.querySelector("#workspace").getAttribute("aria-busy")==="false"');assert(await run('document.activeElement===before.row&&Math.abs(before.row.getBoundingClientRect().top-before.top)<2'));
 win.webContents.send('mold-notifications',{items:[{id:request.id,solicits:[{note:'Sollecito'}]}]});await pause(100);assert(await run('document.activeElement===before.row&&before.row.isConnected'));
 // A passive refresh of the registry retains its filter, caret and sorting header node.
 await click('[data-close=detailDialog]');await pause(100);await run('document.querySelector("#search").value="MOLD";document.querySelector("#search").dispatchEvent(new Event("input"));document.querySelector("#search").focus();document.querySelector("#search").setSelectionRange(1,3);window.filterBefore=document.querySelector("#search");window.sortBefore=document.querySelector("#entities .sort-header-button")');
 mold=service.saveMoldEntity({...mold,data:{customer:'Cliente aggiornato'}},'Altra postazione');await click('#refresh');await until('document.querySelector("#workspace").getAttribute("aria-busy")==="false"');const filterState=await run('({focus:document.activeElement===filterBefore,value:filterBefore.value,start:filterBefore.selectionStart,end:filterBefore.selectionEnd,header:sortBefore===document.querySelector("#entities .sort-header-button")})');assert(filterState.focus&&filterState.value==="MOLD"&&filterState.start===1&&filterState.end===3&&filterState.header,JSON.stringify(filterState));
 // Editing is never overwritten by background data or notification refreshes.
 await click('#new');await run('document.querySelector("#editNavigation [data-sheet-step=notes]").click();window.draftNotesField=document.getElementsByName("data:notes")[0];draftNotesField.value="Bozza operatore";draftNotesField.focus();draftNotesField.setSelectionRange(3,8);window.editBefore={field:draftNotesField,top:document.querySelector("#fields").scrollTop}');
 win.webContents.send('mold-notifications',{items:[{id:request.id,solicits:[{},{}]}]});await pause(100);assert(await run('editBefore.field===document.activeElement&&editBefore.field.value==="Bozza operatore"&&editBefore.field.selectionStart===3&&editBefore.field.selectionEnd===8&&document.querySelector("#fields").scrollTop===editBefore.top'));
 assert(await run('document.querySelector("#editNavigation").getBoundingClientRect().bottom<=document.querySelector("#fields").getBoundingClientRect().top'));
 await click('#cancelEdit');await until('document.querySelector("#discardChangesDialog").open');await click('#discardChangesDialog [value=discard]');await until('!document.querySelector("#editDialog").open');
 // Annual tables update in place as well, retaining the current reading surface.
 service.finishMoldConstruction({...mold,operation:'close',date:'2026-12-09'},'Tecnico');await click('[data-tab=annual]');await until('document.querySelector("#annualBody table")');
 await run('window.annualSurface=document.querySelector("#annualBody");annualSurface.scrollTop=500;document.querySelector("#annualScope").focus();window.annualBefore={body:annualSurface,table:annualSurface.querySelector("table"),top:annualSurface.scrollTop,focus:document.activeElement};void 0');
 const time=service.listMoldTimes().find(t=>t.entityId===mold.id);service.saveMoldTime({...time,hours:2},'Altra postazione');await click('#refresh');await until('document.querySelector("#workspace").getAttribute("aria-busy")==="false"');
 assert(await run('annualBefore.table===document.querySelector("#annualBody table")&&annualBefore.focus===document.activeElement&&Math.abs(annualBefore.body.scrollTop-annualBefore.top)<2'));
 console.log('OK: docked navigation in both themes/sizes, always-expanded requests/hours, real automatic refresh preserves DOM/focus/reading anchor/loaded rows, registry caret and sorting, draft fields and annual view. '+dir);
}catch(error){console.error(error);if(win&&!win.isDestroyed()){fs.writeFileSync(path.join(dir,'failure.png'),(await win.webContents.capturePage()).toPNG());console.error(await win.webContents.executeJavaScript('({status:document.querySelector("#status")?.textContent,error:document.querySelector("#editError")?.textContent})'));}process.exitCode=1;}
finally{clearTimeout(timer);for(const w of BrowserWindow.getAllWindows())w.destroy();server?.close();db.closeSqliteDatabase();app.exit(process.exitCode||0);}});
