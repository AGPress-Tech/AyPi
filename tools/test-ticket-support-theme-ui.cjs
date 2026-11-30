const {app,BrowserWindow,ipcMain,session}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os');
const root=path.resolve(__dirname,'..'),folder=fs.mkdtempSync(path.join(os.tmpdir(),'aypi-ticket-theme-'));
app.setPath('userData',path.join(folder,'profile'));app.commandLine.appendSwitch('disable-gpu');
const tickets=['Da prendere in carico','Presa in carico','In Attesa','Risolto','Chiuso'].map((status,i)=>({id:'TS-'+(100+i),requester:{name:'Operatore Test',department:'IT'},createdByKey:'it|operatore test',issueType:'Assistenza',area:'Mail',priority:'Media',description:'Richiesta di prova '+status,status,createdAt:'2026-11-30T09:00:00.000Z',updatedAt:'2026-11-30T10:00:00.000Z',history:[{at:'2026-11-30T09:00:00.000Z',event:'Creazione',actor:'Operatore Test',toStatus:status,note:'Verifica interfaccia'}]}));
let writes=0,actor={role:'admin',adminName:'Operatore Test',department:'',employee:''};
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');if(req.method!=='GET')writes++;const url=req.url;
const value=url.includes('ticket-support/store')?{version:1,tickets}:url.includes('/admins')?{admins:[{name:'Operatore Test',accessPurchasing:true}]}:url.includes('/assignees')?{groups:{IT:['Operatore Test']},emails:{}}:url.includes('/categories')?{issueTypes:['Assistenza','Bug'],areas:['Mail','MES']}:{};res.end(JSON.stringify(value));});
for(const [channel,handler] of Object.entries({'pm-session-get':()=>actor,'pm-session-set':(_e,p)=>{actor=p;return p},'login-preferences-read':()=>({}),'show-message-box':()=>({response:0})}))ipcMain.handle(channel,handler);
app.whenReady().then(async()=>{let win;try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));process.env.AYPI_BACKEND_URL='http://127.0.0.1:'+server.address().port;
 session.defaultSession.webRequest.onBeforeRequest({urls:['https://*/*']},(_req,cb)=>cb({cancel:true}));
 win=new BrowserWindow({show:false,webPreferences:{nodeIntegration:true,contextIsolation:false,backgroundThrottling:false}});
 const errors=[];win.webContents.on('console-message',(_e,level,msg)=>{if(level>=3&&!/ERR_BLOCKED_BY_CLIENT/.test(msg))errors.push(msg)});
 const run=code=>win.webContents.executeJavaScript(code,true);async function until(code){for(let i=0;i<160;i++){if(await run(code))return;await new Promise(r=>setTimeout(r,40));}throw Error('Timeout '+code)}
 for(const theme of ['standard','bluearchive'])for(const view of ['form','admin']){
  actor=view==='form'?{role:'employee',employee:'Operatore Test',department:'IT'}:{role:'admin',adminName:'Operatore Test'};
  await win.loadFile(path.join(root,'dist-ts/pages/utilities/ticket-support'+(view==='admin'?'-admin':'')+'.html'),{query:{theme,tsView:view}});
  await until("document.querySelector('.ts-history-open') && document.querySelector('#pm-login-department option')");
  for(const size of [[1520,960],[980,680]]){
   win.setContentSize(...size);await new Promise(r=>setTimeout(r,550));
   const ui=await run(`(()=>{const body=getComputedStyle(document.body),header=document.querySelector('.pm-header'),field=document.querySelector('${view==='form'?'#ts-description':'#ts-admin-filter-search'}');return {amber:document.body.classList.contains('agpress-ticket-support'),accent:body.getPropertyValue('--pm-accent').trim(),header:getComputedStyle(header).backgroundImage,title:header.textContent,field:getComputedStyle(field).backgroundColor,overflow:document.documentElement.scrollWidth>innerWidth,rows:document.querySelectorAll('.ts-history-open').length}})()`);
   assert.equal(ui.amber,theme==='standard');assert.equal(ui.accent,theme==='standard'?'#cc930e':'#168eea');assert(!ui.overflow,JSON.stringify(ui));assert(ui.rows>0);if(view==='form'){const titleDelta=await run(`document.querySelector('#ts-form-section h2').getBoundingClientRect().top-document.querySelector('#ts-list-title').getBoundingClientRect().top`);assert(Math.abs(titleDelta)<=1,'Form/feed titles must align: '+titleDelta);}if(view==='form')assert(await run(`(()=>{const card=document.querySelector('.ts-ticket-card'),desc=card.querySelector('.ts-ticket-card__desc');return desc.getBoundingClientRect().bottom<card.getBoundingClientRect().bottom})()`),'Ticket description must not be clipped');if(theme==='standard'){assert(!ui.title.includes('SCHALE'));assert(ui.header.includes('255, 246, 226'));}
   await win.webContents.capturePage();fs.writeFileSync(path.join(folder,`${theme}-${view}-${size[0]}.png`),(await win.webContents.capturePage()).toPNG());
   await run("document.querySelector('.ts-history-open').click()");await until("!document.querySelector('#ts-history-modal').classList.contains('is-hidden')");
   await new Promise(r=>setTimeout(r,350));
   const history=await run("getComputedStyle(document.querySelector('#ts-history-modal .pm-modal__card')).backgroundImage");if(theme==='standard')assert(!history.includes('226, 246, 255'));
   await run("document.querySelector('#ts-history-close').click();document.querySelector('#ts-settings').click()");await until("!document.querySelector('#ts-settings-modal').classList.contains('is-hidden')");
   await new Promise(r=>setTimeout(r,350));
   await win.webContents.capturePage();await new Promise(r=>setTimeout(r,100));
   const settings=await run(`(()=>{const card=document.querySelector('#ts-settings-modal .fp-modal__card'),r=card.getBoundingClientRect();return {visible:r.width>0&&r.height>0,hit:card.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}})()`);assert(settings.visible&&settings.hit,'Settings dialog must receive pointer');
   fs.writeFileSync(path.join(folder,`${theme}-${view}-settings-${size[0]}.png`),(await win.webContents.capturePage()).toPNG());
   await run("document.querySelector('#ts-settings-modal').classList.add('is-hidden');document.querySelector('#ts-settings-modal').setAttribute('aria-hidden','true')");
   console.log('OK '+theme+' '+view+' '+size.join('x')+', data, history/settings, no horizontal overflow');
  }
 }
 assert.equal(writes,0);assert.deepEqual(errors,[]);console.log('Artifacts: '+folder);
}catch(e){console.error(e);process.exitCode=1}finally{win?.destroy();server.close();app.exit(process.exitCode||0)}});
