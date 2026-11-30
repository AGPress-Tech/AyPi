// Compare live operator logins with the established Measurement Instruments UI.
const {app,BrowserWindow,ipcMain}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'.tmp-quality-login');fs.mkdirSync(dir,{recursive:true});app.setPath('userData',path.join(dir,'profile-'+Date.now()));app.commandLine.appendSwitch('disable-gpu');
let groups={Qualità:['Operatore Uno','Operatore Due'],Torneria:['Operatore Tre']},failEmployees=false,failLogin=false,logins=0;
ipcMain.handle('measurement-employees',()=>({ok:true,groups}));
ipcMain.handle('quality-request',(_e,p)=>{
 if(p.action==='employees')return failEmployees?{ok:false,error:'Elenco dipendenti non disponibile.'}:{ok:true,groups};
 if(p.action==='login'){logins++;return failLogin?{ok:false,error:'Accesso non riuscito.'}:{ok:true,actor:p.name,items:[]};}
 if(p.action==='list')return {ok:true,items:[]};return {ok:true};
});
app.whenReady().then(async()=>{let win;const timer=setTimeout(()=>app.exit(1),60000);try{
 require('../dist-ts/modules/login-preferences').registerLoginPreferencesIpc();
 win=new BrowserWindow({show:false,width:1520,height:960,webPreferences:{nodeIntegration:true,contextIsolation:false,offscreen:true,backgroundThrottling:false}});
 const errors=[];win.webContents.on('console-message',(_e,level,message)=>{if(level>=3)errors.push(message);});
 const run=code=>win.webContents.executeJavaScript(code,true),until=async code=>{const t=Date.now();while(Date.now()-t<10000){if(await run(code))return;await new Promise(r=>setTimeout(r,25));}throw Error('Timeout '+code);};
 const load=async(page,theme)=>{await win.loadFile(path.join(root,'dist-ts/pages/'+page+'.html'),{query:{theme}});await until("document.querySelector('#loginDialog').open && document.querySelectorAll('#loginDepartment option').length===2");};
 const signature=()=>run(`(()=>{const dialog=document.querySelector('#loginDialog'),origin=dialog.getBoundingClientRect();const selectors=['#loginDialog','#loginForm','.aypi-login-header','.aypi-module-logo','#loginDescription','label:has(#loginDepartment)','#loginDepartment','label:has(#loginEmployee)','#loginEmployee','#loginClose','.dialog-actions','#loginRetry','#loginSubmit'];return Object.fromEntries(selectors.map(selector=>{const e=selector==='#loginDialog'?dialog:dialog.querySelector(selector),s=getComputedStyle(e),r=e.getBoundingClientRect();return [selector,{x:Math.round(r.x-origin.x),y:Math.round(r.y-origin.y),width:Math.round(r.width),height:Math.round(r.height),font:s.fontFamily,fontSize:s.fontSize,fontWeight:s.fontWeight,padding:s.padding,gap:s.gap,borderRadius:s.borderRadius,background:s.backgroundColor,backgroundImage:s.backgroundImage,color:s.color,border:s.borderTopColor,display:s.display}]}));})()`);
 for(const theme of ['standard','bluearchive'])for(const [width,height] of [[1520,960],[1000,680]]){
  win.setContentSize(width,height);await load('measurement-instruments',theme);await new Promise(r=>setTimeout(r,100));const expected=await signature();fs.writeFileSync(path.join(dir,`reference-${theme}-${width}.png`),(await win.webContents.capturePage()).toPNG());
  await load('quality-documents',theme);await new Promise(r=>setTimeout(r,100));const actual=await signature();
  assert.deepEqual(actual,expected,`Operator login layout and styles must match Measurement Instruments (${theme}, ${width})`);
  fs.writeFileSync(path.join(dir,`quality-${theme}-${width}.png`),(await win.webContents.capturePage()).toPNG());
  assert.equal(await run("document.querySelectorAll('#loginDialog label').length"),2);assert.equal(logins,0,'Opening the login must not log in automatically');
 }
 await run("document.querySelector('#loginDepartment').value='Torneria';document.querySelector('#loginDepartment').dispatchEvent(new Event('change'));document.querySelector('#loginEmployee').value='Operatore Tre';document.querySelector('#loginForm').requestSubmit()");await until("!document.querySelector('#loginDialog').open");
 await until("require('electron').ipcRenderer.invoke('login-preferences-read').then(v=>v.employee?.name==='Operatore Tre'&&v.employee?.department==='Torneria')");
 const successfulLogins=logins;await load('quality-documents','standard');await until("document.querySelector('#loginEmployee').value==='Operatore Tre'");assert.equal(logins,successfulLogins);
 await run("document.querySelector('#loginDepartment').value='Qualità';document.querySelector('#loginDepartment').dispatchEvent(new Event('change'));document.querySelector('#loginEmployee').value='Operatore Due';document.querySelector('#loginEmployee').dispatchEvent(new Event('change'))");await new Promise(r=>setTimeout(r,80));assert.equal(await run("document.querySelector('#loginEmployee').value"),'Operatore Due');
 failLogin=true;await run("document.querySelector('#loginForm').requestSubmit()");await until("document.querySelector('#loginError').textContent.includes('Accesso non riuscito')");assert(await run("document.querySelector('#loginDialog').open"));assert.equal((JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'login-preferences.json'),'utf8'))).employee.name,'Operatore Tre');
 failEmployees=true;await run("document.querySelector('#loginRetry').click()");await until("document.querySelector('#loginError').textContent.includes('Elenco dipendenti')");failEmployees=false;await run("document.querySelector('#loginRetry').click()");await until("document.querySelector('#loginError').textContent===''");
 const original=fs.readFileSync(path.join(root,'src/renderer/pages/quality-documents.html'),'utf8');assert(original.indexOf('quality-documents.css')<original.indexOf('aypi-login.css'));assert.deepEqual(errors,[]);
 console.log('OK: login Modulistica matches Strumenti di Misura in both themes at 1520×960/1000×680, departments, employees, remembered selection, manual choices, failed access and retry. Screenshots: '+dir);
}catch(e){console.error(e);process.exitCode=1;}finally{clearTimeout(timer);win?.destroy();app.exit(process.exitCode||0);}});
