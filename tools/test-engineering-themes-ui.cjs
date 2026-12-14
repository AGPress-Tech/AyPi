// Real engineering renderers and production window factories, with isolated IPC fixtures.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),ts=require('typescript'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),folder=fs.mkdtempSync(path.join(os.tmpdir(),'aypi-engineering-theme-'));app.setPath('userData',path.join(folder,'profile'));app.commandLine.appendSwitch('disable-gpu');process.env.AYPI_BACKEND_URL='http://127.0.0.1:1';
app.on('window-all-closed',()=>{});
let questions=0,closeResponse=null;const errors=[];
ipcMain.handle('show-message-box',(_event,payload)=>{if(payload.type==='question')questions++;else if(payload.type==='error')errors.push(payload);return {response:1}});
for(const channel of ['transfer-attrezzaggio-list','haas-attrezzaggio-list','registrazioni-progettazione-stampi-list','registrazioni-progetti-speciali-list'])ipcMain.handle(channel,()=>({ok:true,items:[]}));
ipcMain.on('attrezzaggio-window-close-response',(_event,payload)=>closeResponse=payload);
const source=fs.readFileSync(path.join(root,'src/main/modules/fileManager.ts'),'utf8'),parsed=ts.createSourceFile('fileManager.ts',source,ts.ScriptTarget.Latest,true);
const names=['isWindowAlive','showWindow','openTransferAttrezzaggioWindow','openRegistrazioniProgettazioneWindow'];
const declarations=`let transferAttrezzaggioWindow=null,registrazioniProgettazioneWindow=null,allowTransferAttrezzaggioWindowClose=false,transferAttrezzaggioClosePromptPending=false,isAppQuitting=false;let interfaceIconTheme='standard';`;
const code=ts.transpileModule(declarations+parsed.statements.filter(node=>ts.isFunctionDeclaration(node)&&names.includes(node.name?.text)).map(node=>node.getText(parsed)).join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText;
app.whenReady().then(async()=>{let win;try{
const {revealThemedWindow,setEngineeringWindowTheme}=require('../dist-ts/modules/file-manager/themed-window');
const {createHomePages}=require('../dist-ts/modules/home-pages');for(const theme of ['standard','bluearchive'])for(const channel of ['open-attrezzaggio-window','open-registrazioni-progettazione-window']){const action=Object.values(createHomePages(theme)).flatMap(page=>page.actions||[]).find(action=>action.channel===channel);assert.deepEqual(action.channelArgs,[{theme}]);}
for(const scenario of [
 {name:'transfer',factory:'openTransferAttrezzaggioWindow',actions:['openTransferTypeBtn','showListBtn'],back:'backFromListBtn',create:'showCreateBtn',view:'formView',field:'codiceArticolo'},
 {name:'centri',factory:'openTransferAttrezzaggioWindow',actions:['openHaasTypeBtn','showHaasListBtn'],back:'backFromHaasListBtn',create:'showCreateHaasBtn',view:'haasFormView',field:'haasCodiceArticolo'},
 {name:'stampi',factory:'openRegistrazioniProgettazioneWindow',actions:['openStampiBtn'],create:'createBtn',view:'createView',field:'progettoNumero'},
 {name:'speciali',factory:'openRegistrazioniProgettazioneWindow',actions:['openSpecialiBtn'],create:'createBtn',view:'createView',field:'specialProgettoNumero'}].filter(s=>!process.env.AYPI_THEME_CASE||s.name===process.env.AYPI_THEME_CASE)){
 const startup=[];class TestWindow extends BrowserWindow{constructor(options){super({...options,show:false});win=this;this.webContents.setBackgroundThrottling(false);this.webContents.on('did-finish-load',()=>startup.push('loaded'));this.on('show',()=>startup.push('show'));}maximize(){startup.push('maximize');return super.maximize()}}
 const context=vm.createContext({BrowserWindow:TestWindow,path,__dirname:path.join(root,'dist-ts/modules'),WINDOW_WEB_PREFERENCES:{nodeIntegration:true,contextIsolation:false},APP_ICON_PATH:undefined,revealThemedWindow,setEngineeringWindowTheme,showMainWindow(){}});vm.runInContext(code,context);
 const open=theme=>vm.runInContext(`${scenario.factory}(null,{theme:${JSON.stringify(theme)}})`,context);const run=js=>win.webContents.executeJavaScript(js,true);async function until(js){for(let i=0;i<180;i++){if(await run(js))return;await new Promise(r=>setTimeout(r,30));}throw Error('Timeout '+js)}
 const initialTheme=['transfer','stampi'].includes(scenario.name)?'standard':'bluearchive';open(initialTheme);await new Promise(resolve=>win.webContents.once('did-finish-load',resolve));await until(`document.readyState==='complete'&&document.documentElement.dataset.moduleTheme==='${initialTheme}'`);
 await until('true');for(let i=0;i<150&&!startup.includes('show');i++)await new Promise(r=>setTimeout(r,20));assert(startup.includes('show')&&startup.indexOf('loaded')<startup.indexOf('maximize')&&startup.indexOf('loaded')<startup.indexOf('show'),scenario.name+': '+startup);
 for(const id of scenario.actions)await run(`document.getElementById('${id}').click()`);await new Promise(r=>setTimeout(r,80));if(scenario.back)await run(`document.getElementById('${scenario.back}').click()`);await run(`document.getElementById('${scenario.create}').click()`);await until(`!document.getElementById('${scenario.view}').classList.contains('hidden')`);
 await run(`const field=document.getElementById('${scenario.field}');field.value='BOZZA-TEMA';field.dispatchEvent(new Event('input',{bubbles:true}));window.themeTestMarker=crypto.randomUUID()`);const marker=await run('window.themeTestMarker'),id=win.id;let navigations=0;win.webContents.on('did-navigate',()=>navigations++);
 for(const theme of ['standard','bluearchive']){
 open(theme);await until(`document.documentElement.dataset.moduleTheme==='${theme}'`);assert.equal(win.id,id);assert.equal(await run('window.themeTestMarker'),marker);assert.equal(await run(`document.getElementById('${scenario.field}').value`),'BOZZA-TEMA');assert.equal(navigations,0);
 for(const size of [[1520,960],[1000,680]]){
 win.setContentSize(...size);await win.webContents.capturePage();await new Promise(r=>setTimeout(r,80));
 const ui=await run(`(()=>{const view=document.getElementById('${scenario.view}'),field=document.getElementById('${scenario.field}'),r=field.getBoundingClientRect();return {accent:getComputedStyle(document.body).getPropertyValue('--accent').trim(),visible:!view.classList.contains('hidden'),fieldWidth:r.width,focusVisible:getComputedStyle(field).visibility,background:getComputedStyle(document.querySelector('.home-card')).backgroundImage}})()`);assert.equal(ui.accent,theme==='standard'?'#cc930e':'#168eea');assert(ui.visible&&ui.fieldWidth>40&&ui.focusVisible==='visible');if(theme==='standard')assert(!ui.background.includes('226, 247, 255'));
 fs.writeFileSync(path.join(folder,`${scenario.name}-${theme}-${size[0]}.png`),(await win.webContents.capturePage()).toPNG());
 }
 }
 // Print media must be identical in both interface palettes.
 win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{media:'print'});const printState=()=>run(`({body:getComputedStyle(document.body).backgroundColor,html:getComputedStyle(document.documentElement).backgroundColor,field:getComputedStyle(document.getElementById('${scenario.field}')).color})`);const bluePrint=await printState();open('standard');await until("document.documentElement.dataset.moduleTheme==='standard'");assert.deepEqual(await printState(),bluePrint);await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{media:''});win.webContents.debugger.detach();
 const before=questions;if(scenario.factory==='openTransferAttrezzaggioWindow'){closeResponse=null;win.emit('close',{preventDefault(){}});for(let i=0;i<80&&!closeResponse;i++)await new Promise(r=>setTimeout(r,30));assert.equal(closeResponse?.confirmed,false);}else{await run("document.querySelector('#backFromCreateBtn').click()");await until(`!document.getElementById('${scenario.view}').classList.contains('hidden')`);}assert(questions>before,'Unsaved-edit protection still prompts');
 assert.equal(await run(`document.getElementById('${scenario.field}').value`),'BOZZA-TEMA');win.destroy();win=null;console.log('OK '+scenario.name+': real factories/home payloads, both themes/sizes, window reuse/draft, print parity and unsaved checks');
}
assert.deepEqual(errors,[]);console.log('Artifacts: '+folder);
}catch(e){console.error(e,errors);process.exitCode=1}finally{win?.destroy();app.exit(process.exitCode||0)}});
