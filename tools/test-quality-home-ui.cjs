// Compare Qualita and Analisi in the actual home renderer, with isolated IPC and profile.
const {app,BrowserWindow,ipcMain,session}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'.tmp-quality-home');fs.mkdirSync(dir,{recursive:true});app.setPath('userData',path.join(dir,'profile-'+Date.now()));app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async()=>{let win,registry;const timer=setTimeout(()=>app.exit(1),60000);try{
 session.defaultSession.webRequest.onBeforeRequest({urls:['https://*/*']},(_d,cb)=>cb({cancel:true}));
 win=new BrowserWindow({show:false,width:1520,height:960,webPreferences:{nodeIntegration:true,contextIsolation:false,offscreen:true}});
 win.webContents.setBackgroundThrottling(false);
 const admin=require('../dist-ts/modules/file-manager/admin-state-ipc').registerAdminStateIpc({ipcMain,browserWindow:BrowserWindow});
 require('../dist-ts/modules/workstations').registerWorkstations(win,admin.canAccessManagement,{request:async()=>({version:1,revision:0,profiles:[{id:'default',name:'Standard',rules:{}}]})});
 ipcMain.handle('get-app-version',()=> 'test');
 ipcMain.handle('mold-alerts',()=>({ok:true,items:[],token:''}));
 let launches=0,measurement=0,qualityLaunches=0;
 ipcMain.on('quality-register',()=>launches++);ipcMain.on('quality-open',()=>qualityLaunches++);ipcMain.on('open-address',(_e,p)=>{if(p?.key==='moduli.openTarature')measurement++;});
 const run=code=>win.webContents.executeJavaScript(code,true),until=async code=>{const t=Date.now();while(Date.now()-t<12000){if(await run(code))return;await new Promise(r=>setTimeout(r,30));}throw Error('Timeout '+code);};
 const settle=async()=>{await until("!document.querySelector('.page-enter,.page-leave') && +getComputedStyle(document.querySelector('.modules-section')).opacity>.99 && +getComputedStyle(document.querySelector('.hero-copy')).opacity>.99");await run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');};
 const style=()=>run(`(()=>{const card=document.querySelector('#pageContent .module-card'),cs=getComputedStyle(card);return {font:cs.fontFamily,size:cs.fontSize,padding:cs.padding,radius:cs.borderRadius,background:cs.backgroundImage,border:cs.borderColor,icon:!!card.querySelector('.card-icon'),code:!!card.querySelector('.card-code'),arrow:!!card.querySelector('.card-arrow'),title:getComputedStyle(card.querySelector('.card-title')).fontSize}})()`);
 for(const theme of ['agpress','bluearchive']){
  await win.loadFile(path.join(root,'dist-ts/pages/bluearchive-preview.html'),{query:{theme}});await until("document.querySelectorAll('#pageContent .module-card').length>0");await run("document.querySelector('#startupSequence')?.click()");
  for(const [width,height] of [[1520,960],[1000,680]]){
   win.setContentSize(width,height);await run("document.querySelector('[data-page=analisi]').click()");await until("document.querySelector('#heroTitle').textContent==='Analisi.'");await settle();const reference=await style();
   await new Promise(r=>setTimeout(r,180));fs.writeFileSync(path.join(dir,`analisi-${theme}-${width}.png`),(await win.webContents.capturePage()).toPNG());
   await run("document.querySelector('[data-page=moduli]').click()");await until("document.querySelector('#heroTitle').textContent==='Moduli.'");await run("document.querySelector('[data-label=\"Qualità e Modulistica\"]').click()");await until("document.querySelector('#heroTitle').textContent==='Qualità e Modulistica.'");await settle();
   assert.deepEqual(await style(),reference,'Quality must use the same card geometry, typography and visuals as Analisi');
   assert.deepEqual(await run("[...document.querySelectorAll('#pageContent .card-title')].map(e=>e.textContent)"),['Gestione Modulistica','Strumenti di Misura']);assert.equal(await run("document.querySelectorAll('#pageContent .module-card').length"),2);
   assert(await run("(()=>{const c=[...document.querySelectorAll('#pageContent .module-card')].map(e=>e.getBoundingClientRect());return c[0].left<c[1].left&&Math.abs(c[0].top-c[1].top)<1})()"));
   assert(!await run('document.documentElement.scrollWidth>innerWidth'));
   await new Promise(r=>setTimeout(r,180));fs.writeFileSync(path.join(dir,`qualita-${theme}-${width}.png`),(await win.webContents.capturePage()).toPNG());
   await run("document.querySelector('[data-label=\"Gestione Modulistica\"]').click();document.querySelector('[data-label=\"Strumenti di Misura\"]').click()");await new Promise(r=>setTimeout(r,40));
  }
 }
 assert.equal(launches,4);assert.equal(measurement,4);assert.equal(qualityLaunches,0,'Quality selection stays in the home');
 console.log('OK: Qualità uses the same real home renderer as Analisi; two themes, 1520×960 and 1000×680, matching card styles, ordered actions and navigation. Screenshots: '+dir);
}catch(e){console.error(e);process.exitCode=1;}finally{clearTimeout(timer);win?.destroy();registry?.destroy();app.exit(process.exitCode||0);}});
