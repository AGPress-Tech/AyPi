// Actual DOM pointer gestures against the SCADA chart interaction controller.
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),ts=require('typescript'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aypi-forno-pointer-'));app.setPath('userData',path.join(dir,'profile'));app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async()=>{let win;try{
 win=new BrowserWindow({show:false,webPreferences:{nodeIntegration:true,contextIsolation:false}});await win.loadURL('about:blank');
 const compiled=ts.transpileModule(fs.readFileSync(path.resolve('src/renderer/scripts/forno/chart-interactions.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 const results=await win.webContents.executeJavaScript(`(()=>{const module={exports:{}};((exports)=>{${compiled}})(module.exports);
 document.body.innerHTML='<canvas width="400" height="250" style="width:400px;height:250px"></canvas>';
 const canvas=document.querySelector('canvas'),captured=new Set();canvas.setPointerCapture=id=>captured.add(id);canvas.hasPointerCapture=id=>captured.has(id);canvas.releasePointerCapture=id=>captured.delete(id);
 let continuous=true,pans=0,selects=0;
 const chart={canvas,width:400,height:250,chartArea:{left:20,right:380,top:20,bottom:230},scales:{x:{min:0,max:100,getValueForPixel:x=>(x-20)/3.6,getPixelForValue:x=>20+x*3.6}},draw(){},getActiveElements:()=>[],setActiveElements(){},data:{datasets:[]}};
 const controller=module.exports.attachChartInteractions(chart,{continuous:()=>continuous,full:()=>({start:0,end:100}),move(){},commit:()=>pans++,select:()=>selects++});
 const r=canvas.getBoundingClientRect(),event=(name,x=100,ctrlKey=false)=>canvas.dispatchEvent(new PointerEvent(name,{clientX:r.left+x,clientY:r.top+100,pointerId:1,button:0,ctrlKey,bubbles:true}));
 const out=[];for(const enabled of [true,false]){continuous=enabled;event('pointermove');out.push(canvas.style.cursor);event('pointermove',100,true);out.push(canvas.style.cursor);event('pointermove');event('pointerdown');out.push(canvas.style.cursor);event('pointermove',140);event('pointerup',140);out.push(canvas.style.cursor);event('pointerleave');out.push(canvas.style.cursor);}
 controller.dispose();return {out,pans,selects};})()`,true);
 assert.deepEqual(results.out,['pointer','crosshair','pointer','pointer','default','pointer','crosshair','pointer','pointer','default']);assert.equal(results.pans,2);assert.equal(results.selects,0);
 console.log('OK: native system pointer during continuous tooltip, hover and drag; Ctrl selection cursor and panning preserved.');
}catch(error){console.error(error);process.exitCode=1;}finally{win?.destroy();app.exit(process.exitCode||0);}});
