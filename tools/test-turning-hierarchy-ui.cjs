// One focused Electron check: configurable grouping, ancestor scope, continuity and export.
const {app,BrowserWindow,dialog}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),XLSX=require('xlsx');
const root=path.resolve(__dirname,'..'),folder=path.join(root,'.tmp-turning-hierarchy');
fs.mkdirSync(folder,{recursive:true});app.setPath('userData',path.join(folder,'profile-'+Date.now()));app.commandLine.appendSwitch('disable-gpu');
let win,main;const errors=[];
const run=async code=>{try{return await win.webContents.executeJavaScript(code,true);}catch(error){throw Error(code+"\n"+error.message+"\n"+errors.join("\n"));}};
async function until(code){const end=Date.now()+10000;while(Date.now()<end){if(await run(code))return;await new Promise(r=>setTimeout(r,40));}throw Error('Timeout: '+code);}
const click=selector=>run(`document.querySelector(${JSON.stringify(selector)}).click()`);
const change=(selector,value)=>run(`document.querySelector(${JSON.stringify(selector)}).value=${JSON.stringify(value)};document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new Event('change',{bubbles:true}))`);
async function expand(depth){await click(`#turningTable tr[data-hierarchy-depth="${depth}"] [data-group-expand]`);}
async function capture(name){win.show();await new Promise(r=>setTimeout(r,150));const img=await win.webContents.capturePage();assert(!img.isEmpty());fs.writeFileSync(path.join(folder,name+'.png'),img.toPNG());}
const state=()=>run(`([...document.querySelectorAll('#turningTable tbody tr[data-hierarchy-depth]')].map(r=>({depth:+r.dataset.hierarchyDepth,dimension:r.querySelector('[data-pick-dimension]').dataset.pickDimension,entity:r.querySelector('[data-pick-value]').dataset.pickValue})))`);
app.whenReady().then(async()=>{
 const watchdog=setTimeout(()=>app.exit(1),90000);
 try{
  const headers=Array.from({length:28},(_,i)=>'Campo '+i);
  for(const [i,label] of [[0,'Cliente'],[1,"N' Ordine"],[2,'Articolo'],[5,'EUR/pezzo'],[6,'Pezzi'],[7,'Ore Att'],[8,'Ore Lav'],[9,'Ore Tot'],[10,'Ricavo Tot'],[11,'Resa oraria reale'],[12,'Mese/Anno'],[19,'Macchina']])headers[i]=label;
  const rows=[];
  for(const year of [2025,2026])for(const machine of [1,2])for(let a=0;a<132;a++)for(const customer of [1,2]){
   const row=Array(28).fill(null),revenue=machine*(a+1)*customer*1.01;
   Object.assign(row,{0:'Cliente '+customer,1:'ORD-'+rows.length,2:'ART-'+String(a).padStart(3,'0'),5:1.01,6:machine*(a+1)*customer,7:1,8:customer,9:1+customer,10:revenue,11:revenue/(1+customer),12:`${year}-0${a%3+1}-01`,19:'M'+machine});rows.push(row);
  }
  const book=XLSX.utils.book_new(),source=path.join(folder,'fixture.xlsm');
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([headers,...rows]),'COMPLETO');
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['Codice','','Descrizione','','Resa'],['M1','','Macchina 1','',10],['M2','','Macchina 2','',20]]),'VALORIZZAZIONE');
  XLSX.writeFile(book,source);const original=fs.readFileSync(source);
  require('../dist-ts/modules/turning-analysis/model').TURNING_SOURCE=source;
  main=new BrowserWindow({show:false,webPreferences:{nodeIntegration:true,contextIsolation:false}});await main.loadURL('about:blank');
  require('../dist-ts/modules/turning-analysis/ipc').registerTurningAnalysisIpc(main,()=> '');
  await main.webContents.executeJavaScript("require('electron').ipcRenderer.invoke('turning-analysis-open')");
  win=BrowserWindow.getAllWindows().find(w=>w!==main);win.unmaximize();win.webContents.setBackgroundThrottling(false);
  win.webContents.on('console-message',(_event,level,message)=>{if(level>=3)errors.push(message);});
  for(const theme of ['standard','bluearchive'])for(const size of [[1520,960],[1000,680]]){
   win.setContentSize(...size);await win.loadFile(path.join(root,'dist-ts/pages/turning-analysis.html'),{query:{theme}});await until("!!document.querySelector('#turningMonthly')");
   await click('[data-view=machines]');await until("!!document.querySelector('#hierarchyFirst')");
   // All six permutations; the same entity must stay inside its ancestor branch.
   for(const [view,dimension,first,second] of [['machines','machine','article','customer'],['machines','machine','customer','article'],['customers','customer','machine','article'],['customers','customer','article','machine'],['articles','article','machine','customer'],['articles','article','customer','machine']]){
    await click(`[data-view=${view}]`);await change('#hierarchyFirst',first);await change('#hierarchySecond',second);await click('#collapseHierarchy');
    await expand(0);await expand(1);const list=await state();
    assert(list.length>2,JSON.stringify({view,first,second,list}));assert.equal(list[0].dimension,dimension);assert.equal(list[1].dimension,first);assert.equal(list[2].dimension,second);assert.equal(list[2].depth,2);
    assert(await run("document.querySelector('[data-hierarchy-depth=\"1\"] [data-group-expand]').getAttribute('aria-expanded')==='true'"));
    await click('#collapseHierarchy');assert((await state()).every(r=>r.depth===0));
   }
   await click('[data-view=machines]');await change('#hierarchyFirst','article');await change('#hierarchySecond','customer');await click('#collapseHierarchy');await expand(0);await expand(1);
   // Weighted rate and parent/child sums use only M1/ART-000, not M2 or other articles.
   const rate=await run(`(()=>{const t=document.querySelector('#turningTable'),i=[...t.tHead.rows[0].cells].findIndex(c=>c.dataset.sortKey==='rate:2026');return [...t.querySelectorAll('tbody tr[data-hierarchy-depth]')].slice(0,4).map(r=>r.cells[i].textContent)})()`);
   assert.equal(rate[1],new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR',minimumFractionDigits:0,maximumFractionDigits:2}).format(3.03/5)+'/h');
   // Sorting preserves hierarchy and expand state.
   await click('th[data-sort-key="revenue:2026"]');const sorted=await state();assert.equal(sorted[0].depth,0);assert.equal(sorted[1].depth,1);assert(sorted.some(r=>r.depth===2));
   await capture(theme+'-'+size[0]);
   const geometry=await run(`(()=>{const c=document.querySelector('.hierarchy-controls'),r=c.getBoundingClientRect();return {inside:r.left>=0&&r.right<=innerWidth,overflow:c.scrollWidth>c.clientWidth}})()`);assert(geometry.inside&&!geometry.overflow);
   // Single-year mode uses the identical structure and year-specific indicators.
   await change('#periodMode','single');assert((await state()).some(r=>r.depth===2));await change('#periodMode','compare');
   await click('#collapseHierarchy');await expand(0);
   // A child detail retains the machine ancestor; Back keeps the open branch.
   await click('[data-hierarchy-depth="1"] .row-link');await until("!!document.querySelector('[data-detail-back]')");
   assert(await run("document.querySelector('.entity-detail-bar').textContent.includes('M1')"));
   await click('[data-detail-back]');assert((await state()).some(r=>r.depth===1));
   if(theme==='standard'&&size[0]===1520){
    await expand(1);
    assert.equal((await state()).filter(r=>r.depth===0).length,2);
    // Both branches exceed the initial 250 rows. Append cannot orphan children.
    await run("[...document.querySelectorAll('[data-hierarchy-depth=\"0\"] [data-group-expand]')][1].click()");
    assert.equal(await run("document.querySelectorAll('#turningTable tbody tr').length"),250);
    await run("document.querySelector('#turningTableScroll').scrollTop=1e7;document.querySelector('#turningTableScroll').dispatchEvent(new Event('scroll'))");
    await until("document.querySelectorAll('#turningTable tbody tr').length>250");
    const position=await run("(()=>{const e=document.querySelector('#turningTableScroll');e.scrollLeft=80;return {top:e.scrollTop,left:e.scrollLeft}})()");
    await run("document.querySelector('[data-hierarchy-depth=\"0\"] [data-group-expand]').click()");
    assert(await run(`document.querySelector('#turningTableScroll').scrollLeft===${position.left}`));
    // Export includes the complete configured hierarchy, even collapsed/unappended branches.
    const output=path.join(folder,'export.xlsx');dialog.showSaveDialog=async()=>({canceled:false,filePath:output});await click('#export');
    await until("!document.querySelector('#export').disabled");assert(fs.existsSync(output));
    const exported=XLSX.utils.sheet_to_json(XLSX.readFile(output).Sheets.Macchine,{header:1});
    assert.equal(exported.length,2+2+264+528);assert(exported.some(row=>String(row[0]).includes('Macchina: M2 → Articolo: ART-131 → Cliente: Cliente 2')));
   }
   // Disable/re-enable grouping; preference survives a real page reload.
   await change('#hierarchyFirst','');assert.equal(await run("document.querySelectorAll('[data-group-expand]').length"),0);
   await change('#hierarchyFirst','customer');await change('#hierarchySecond','article');
   await win.loadFile(path.join(root,'dist-ts/pages/turning-analysis.html'),{query:{theme}});await until("!!document.querySelector('#turningMonthly')");await click('[data-view=machines]');assert.equal(await run("document.querySelector('#hierarchyFirst').value"),'customer');
   console.log('OK hierarchy',theme,size.join('x'));
  }
  assert.deepEqual(fs.readFileSync(source),original);assert.deepEqual(errors,[]);console.log('OK: 6 orders, weighted context, sorting/append/detail/export, both themes/sizes; source unchanged.');
 }catch(error){console.error(error.stack||error);process.exitCode=1;}
 finally{clearTimeout(watchdog);BrowserWindow.getAllWindows().forEach(w=>w.destroy());app.exit(process.exitCode||0);}
});
