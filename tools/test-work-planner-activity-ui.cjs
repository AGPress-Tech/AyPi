const {app,BrowserWindow,ipcMain}=require('electron'),fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict');
const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'aypi-work-activity-ui-'));
app.setPath('userData',path.join(dir,'profile'));app.commandLine.appendSwitch('disable-gpu');app.on('window-all-closed',()=>{});
const base={revision:400,subject:'AyPi',priority:'ALTA',status:'In Corso',description:'Progetto di prova',nextStep:'Prossimo passo',progress:null,dueDate:'',createdDate:'2025-01-01',updatedDate:'2026-04-01',completedDate:'',recordedAt:'2025-01-01T10:00:00Z',modifiedAt:'2026-04-01T10:00:00Z'};
const projects=[{...base,id:'aypi-git',title:'Aypi',managed:'aypi-git'},{...base,id:'other',title:'Altro lavoro',subject:'IT'}];
const events=Array.from({length:400},(_,i)=>({id:'event-'+i,projectId:'aypi-git',kind:i===399?'update':'git',at:i<200?'2026-02-01T10:00:00Z':'2026-04-01T10:00:00Z'}));
events.push({id:'other-edit',projectId:'other',kind:'edit',at:'2026-02-02T10:00:00Z'});
const preferences={version:1,layout:{expanded:false,hidden:[],charts:[]},presets:[]};
ipcMain.handle('work-planner-load',()=>({ok:true,projects,imports:[],activity:events}));
ipcMain.handle('work-planner-history',()=>({ok:true,events:events.filter(e=>e.projectId==='aypi-git').map((e,i)=>({...e,recordedAt:e.at,revision:400-i,actor:'Operatore Test',note:('Nota di prova dello storico.\n').repeat(12),commit:e.kind==='git'?{hash:'a'.repeat(40)}:undefined,snapshot:projects[0]}))}));
ipcMain.handle('work-planner-preferences-load',()=>({ok:true,preferences}));ipcMain.handle('work-planner-preferences-save',(_e,p)=>({ok:true,preferences:p}));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{let win;try{
win=new BrowserWindow({show:false,webPreferences:{nodeIntegration:true,contextIsolation:false,backgroundThrottling:false}});const run=s=>win.webContents.executeJavaScript(s,true);
async function until(s){for(let i=0;i<150;i++){if(await run(s))return;await delay(30);}throw Error('Timeout '+s);}
await win.loadFile(path.join(root,'dist-ts/pages/work-planner.html'),{query:{theme:'bluearchive'}});await until("document.querySelectorAll('.planner-card').length===2");
for(const [w,h] of [[1520,960],[1000,680]]){
win.setContentSize(w,h);await run("document.querySelector('[data-view=list]').click()");await delay(80);
const headers=await run("[...document.querySelectorAll('#projectsTable th')].map(e=>e.textContent)");assert(!headers.some(t=>t.includes('Avanzamento')||t.includes('Scadenza')));assert(headers.some(t=>t.includes('Aggiornamenti')));
await run("document.querySelector('[data-view=dashboard]').click()");await until("document.querySelectorAll('.analysis-workspace-panel').length===4");await delay(100);
assert.deepEqual(await run("[...document.querySelectorAll('#kpis strong')].map(e=>e.textContent)"),['2','401','400','2']);
assert(await run("document.querySelector('.topbar').contains(document.getElementById('chartsMenu'))&&document.querySelector('.topbar').contains(document.getElementById('layoutToggle'))"));
await run("document.getElementById('dashboard').scrollTop=1e5");const toolbar=await run("(()=>{const a=document.getElementById('chartsMenu').getBoundingClientRect();return {y:a.top,h:a.height,header:document.querySelector('.topbar').getBoundingClientRect().bottom,overflow:document.documentElement.scrollWidth>innerWidth}})()");assert(toolbar.y>=0&&toolbar.y+toolbar.h<=toolbar.header&&!toolbar.overflow,JSON.stringify(toolbar));
fs.writeFileSync(path.join(dir,'dashboard-'+w+'.png'),(await win.webContents.capturePage()).toPNG());
await run("document.getElementById('subject').value='IT';document.getElementById('subject').dispatchEvent(new Event('change'))");assert.deepEqual(await run("[...document.querySelectorAll('#kpis strong')].map(e=>e.textContent)"),['1','1','0','1']);await run("document.getElementById('resetFilters').click();document.querySelector('[data-view=board]').click();document.querySelector('[data-project=aypi-git]').click()");await until("document.querySelectorAll('#history article').length===400");
const before=await run("(()=>{const d=document.getElementById('projectDialog'),f=document.getElementById('projectForm'),b=document.getElementById('saveProject'),n=document.getElementById('updateNote'),s=document.getElementById('history');return {dialogOverflow:d.scrollHeight>d.clientHeight+1,formOverflow:f.scrollHeight>f.clientHeight+1,button:b.getBoundingClientRect().bottom,bottom:d.getBoundingClientRect().bottom,note:n.getBoundingClientRect().top,history:s.getBoundingClientRect().top,scrollable:s.scrollHeight>s.clientHeight}})()");assert(!before.dialogOverflow&&!before.formOverflow&&before.scrollable&&before.button<before.bottom,JSON.stringify(before));
await run("document.getElementById('history').scrollTop=800");const after=await run("({scroll:document.getElementById('history').scrollTop,dialog:document.getElementById('projectDialog').scrollTop,note:document.getElementById('updateNote').getBoundingClientRect().top})");assert(after.scroll>0&&after.dialog===0&&after.note===before.note,JSON.stringify(after));
fs.writeFileSync(path.join(dir,'history-'+w+'.png'),(await win.webContents.capturePage()).toPNG());await run("document.getElementById('closeProject').click()");await until("!document.getElementById('projectDialog').open");
}
console.log('OK: removed columns, update/AyPi KPIs and filtering, header controls during scroll, 400-entry independent history, stationary form/note at both sizes. '+dir);
}catch(e){console.error(e);process.exitCode=1;}finally{win?.destroy();app.exit(process.exitCode||0)}});
