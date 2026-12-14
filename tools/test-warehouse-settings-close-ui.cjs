const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aypi-warehouse-settings-')),root=path.resolve(__dirname,'..');app.setPath('userData',path.join(dir,'profile'));app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async()=>{let win;try{
 const original=path.join(root,'dist-ts/pages/warehouse-3d.html'),fixture=path.join(dir,'settings.html');
 fs.writeFileSync(fixture,fs.readFileSync(original,'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace('<head>',`<head><base href="${pathToFileURL(original).href}">`));
 win=new BrowserWindow({show:false});
 for(const theme of ['standard','bluearchive'])for(const size of [[1520,960],[1000,680]]){
  win.setContentSize(...size);await win.loadFile(fixture,{query:{theme}});
  await win.webContents.executeJavaScript(`document.querySelector('#viewerSettings').hidden=false;document.querySelector('#closeViewSettings').onclick=()=>document.querySelector('#viewerSettings').hidden=true;void 0`);
  const ui=await win.webContents.executeJavaScript(`(()=>{const b=document.querySelector('#closeViewSettings'),r=b.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(b);const text=range.getBoundingClientRect();return {width:r.width,height:r.height,dx:Math.abs(text.x+text.width/2-r.x-r.width/2),dy:Math.abs(text.y+text.height/2-r.y-r.height/2),padding:getComputedStyle(b).padding}})()`);
  assert.equal(ui.width,29);assert.equal(ui.height,29);assert(ui.dx<1&&ui.dy<3,JSON.stringify(ui));assert.equal(ui.padding,'0px');
  fs.writeFileSync(path.join(dir,theme+'-'+size[0]+'.png'),(await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript(`document.querySelector('#closeViewSettings').click()`);assert(await win.webContents.executeJavaScript(`document.querySelector('#viewerSettings').hidden`));
 }
 console.log('OK: warehouse settings close centered at normal/minimum sizes. Artifacts: '+dir);
}catch(e){console.error(e);process.exitCode=1}finally{win?.destroy();app.exit(process.exitCode||0)}});
