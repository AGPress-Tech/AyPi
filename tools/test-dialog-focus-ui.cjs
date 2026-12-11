// App-wide native/HTML modal focus regression, using isolated local documents and real keyboard input.
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFile}=require('node:child_process');
const dir=path.resolve('.tmp-dialog-focus');fs.mkdirSync(dir,{recursive:true});app.setPath('userData',path.join(dir,'profile-'+Date.now()));app.commandLine.appendSwitch('disable-gpu');
const fixture=path.join(dir,'focus.html');fs.writeFileSync(fixture,'<!doctype html><input id="field"><button id="open">Modifica</button><dialog id="edit"><form method="dialog"><input id="title"><textarea id="notes"></textarea><button>Annulla</button></form></dialog><script>document.querySelector("#open").onclick=()=>document.querySelector("#edit").showModal()</script>');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const sendKeys=keys=>new Promise((resolve,reject)=>execFile('powershell.exe',['-NoProfile','-Command',`Start-Sleep -Milliseconds 400; Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${keys}')`],{windowsHide:true,timeout:10000},e=>e?reject(e):resolve()));
if(!process.env.AYPI_TEST_WITHOUT_GLOBAL_FOCUS)app.on('browser-window-created',(_e,w)=>require('../dist-ts/modules/dialog-focus-recovery').installWindowDialogFocusRecovery(w));
app.whenReady().then(async()=>{const timer=setTimeout(()=>app.exit(1),45000);let w;try{
 w=new BrowserWindow({width:800,height:600,webPreferences:{nodeIntegration:true,contextIsolation:false}});await w.loadFile(fixture);w.focus();w.webContents.focus();const run=c=>w.webContents.executeJavaScript(c,true);
 const wait=async condition=>{for(let n=0;n<100;n++){if(await run(condition))return;await pause(20)}throw Error('Timeout: '+condition)};
 await wait('document.hasFocus()');
 for(const [code,keys,expected]of[['confirm("Scartare le modifiche?")','{ESC}',false],['confirm("Scartare le modifiche?")','{ENTER}',true],['alert("Operazione annullata")','{ENTER}',undefined]]){
  const dismiss=sendKeys(keys);const result=await run(code);await dismiss;assert.equal(result,expected);await wait('document.hasFocus()');assert(w.isFocused());
  await run('document.querySelector("#field").value="";document.querySelector("#field").focus()');await sendKeys('typed');assert.equal(await run('document.querySelector("#field").value'),'typed','OS keyboard works after native dialog without refocusing the window from the test');
 }
 for(let n=0;n<3;n++){
  await run('document.querySelector("#open").click();document.querySelector("#edit button").click()');await pause(50);
  await run('document.querySelector("#open").click();document.querySelector("#title").value="";document.querySelector("#title").focus()');await sendKeys('reopened');assert.equal(await run('document.querySelector("#title").value'),'reopened');await run('document.querySelector("#edit button").click()');await pause(50);
 }
 // A stale request from a background module must not take focus from another module.
 const other=new BrowserWindow({width:700,height:500,webPreferences:{nodeIntegration:true,contextIsolation:false}});await other.loadFile(fixture);other.focus();other.webContents.focus();await pause(100);assert(other.isFocused());
 await run('require("electron").ipcRenderer.send("aypi-dialog-focus-recovery")');await pause(100);assert(other.isFocused());assert(!w.isFocused());
 // Reproduce a stale Chromium editing focus while another native module owns
 // activation. Background/programmatic focusin must not initiate recovery.
 let backgroundRequests=0;const countRecovery=(_event,channel)=>{if(channel==='aypi-dialog-focus-recovery')backgroundRequests++;};w.webContents.on('ipc-message',countRecovery);
 await run('Object.defineProperty(document,"hasFocus",{configurable:true,value:()=>false});for(let i=0;i<30;i++)document.querySelector(i%2?"#field":"#title").dispatchEvent(new FocusEvent("focusin",{bubbles:true}));void 0');
 await pause(150);assert.equal(backgroundRequests,0,'Programmatic focus cannot feed a native activation loop');assert(other.isFocused());w.webContents.removeListener('ipc-message',countRecovery);await run('delete document.hasFocus;void 0');
 // A queued burst must cause at most one native blur/focus, not flickering.
 let nativeBlurs=0;const countBlur=()=>nativeBlurs++;other.on('blur',countBlur);
 await other.webContents.executeJavaScript('for(let i=0;i<30;i++)require("electron").ipcRenderer.send("aypi-dialog-focus-recovery");void 0',true);await pause(150);assert(nativeBlurs<=1,'Repeated recovery requests are coalesced');assert(other.isFocused());other.removeListener('blur',countBlur);
 other.destroy();w.focus();w.webContents.focus();
 // Installation survives reload and is idempotent when a module also installs its helper.
 await w.reload();await pause(200);await wait('document.hasFocus()');
 const dismiss=sendKeys('{ESC}');assert.equal(await run('confirm("Dopo reload")'),false);await dismiss;await wait('document.hasFocus()');
 console.log('OK: native confirm accept/cancel, alert, OS keyboard, repeated HTML cancel/reopen, reload, no focus stealing and app-wide installation.');
}catch(e){console.error(e);process.exitCode=1;}finally{clearTimeout(timer);for(const win of BrowserWindow.getAllWindows())win.destroy();app.exit(process.exitCode||0)}});
