// Real Torneria window + IPC + worker, with a synthetic workbook and private profile.
const {app,BrowserWindow,dialog}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),XLSX=require('xlsx');
const root=path.resolve(__dirname,'..'),folder=path.join(root,'.tmp-turning-advanced');
fs.mkdirSync(folder,{recursive:true});app.setPath('userData',path.join(folder,'profile-'+Date.now()));app.commandLine.appendSwitch('disable-gpu');
app.on('browser-window-created',(_e,win)=>{
    require('../dist-ts/modules/form-enter-navigation').installWindowFormEnterNavigation(win);
    require('../dist-ts/modules/dialog-focus-recovery').installWindowDialogFocusRecovery(win);
});
let win,main;
const errors=[];
const run=code=>win.webContents.executeJavaScript(code,true);
async function until(code) {const end=Date.now()+15000;while(Date.now()<end){if(await run(code))return;await new Promise(r=>setTimeout(r,40));}throw Error('Timeout: '+code);}
const click=selector=>run(`document.querySelector(${JSON.stringify(selector)}).click()`);
const change=(selector,value)=>run(`document.querySelector(${JSON.stringify(selector)}).value=${JSON.stringify(value)};document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new Event('change',{bubbles:true}))`);
async function escape() {win.focus();win.webContents.focus();await new Promise(r=>setTimeout(r,40));win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await new Promise(r=>setTimeout(r,100));}
async function capture(name) {
    if(win.isMinimized())win.restore();win.show();
    await new Promise(r=>setTimeout(r,450));
    let image=await win.webContents.capturePage();
    for(let i=0;image.isEmpty()&&i<5;i++){await new Promise(r=>setTimeout(r,100));image=await win.webContents.capturePage();}
    assert(!image.isEmpty());fs.writeFileSync(path.join(folder,name+'.png'),image.toPNG());
}
async function calculation(button,label,formula,screenshot) {
    await click(button);await until("!!document.querySelector('#turningCalculatedDialog[open]')");
    await change('#turningCalculatedDialog [name=label]',label);
    await change('#turningCalculatedDialog [name=formula]',formula);
    if(screenshot) {
        const bounds=await run("(()=>{const e=document.querySelector('#turningCalculatedDialog'),r=e.getBoundingClientRect();return {inside:r.width>0&&r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,overflow:e.scrollWidth>e.clientWidth};})()");
        assert(bounds.inside&&!bounds.overflow,JSON.stringify(bounds));await capture(screenshot);
    }
    await run("document.querySelector('#turningCalculatedDialog [name=formula]').focus()");
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});
    await until("document.querySelector('#turningCalculatedDialog [data-error]').textContent.includes('Salvato su questo PC')");
    await escape();await until("!document.querySelector('#turningCalculatedDialog')");
}
app.whenReady().then(async()=>{
    const watchdog=setTimeout(()=>{console.error('Timeout advanced Torneria');app.exit(1);},120000);
    try {
        const headers=Array.from({length:28},(_,i)=>'Campo '+i);
        for(const [i,label] of [[0,'Cliente'],[1,"N' Ordine"],[2,'Articolo'],[5,'EUR/pezzo'],[6,'Pezzi'],[7,'Ore Att'],[8,'Ore Lav'],[9,'Ore Tot'],[10,'Ricavo Tot'],[11,'Resa oraria reale'],[12,'Mese/Anno'],[13,'mese esatto'],[14,'Anno'],[15,'Resa oraria predefinita'],[19,'Macchina'],[20,'Rapporto formattazione']])headers[i]=label;
        const rows=Array.from({length:360},(_,i)=>{
            const row=Array(28).fill(null),machine=i%2?'M2':'M1',year=i<180?2025:2026;
            Object.assign(row,{0:i%3?'Cliente A':'Cliente B',1:'ORD-'+i,2:'ART-'+String(i).padStart(4,'0'),5:2,6:i+2,7:1,8:2,9:3,10:(i+2)*2,11:[5,20,30,null][i%4],12:`${year}-${String(i%3+1).padStart(2,'0')}-01`,15:machine==='M1'?10:20,19:machine});return row;
        });
        const book=XLSX.utils.book_new(),source=path.join(folder,'fixture.xlsm');
        XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([headers,...rows]),'COMPLETO');
        XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['Codice','x','Descrizione','x','Resa'],['M1','','Macchina 1','',10],['M2','','Macchina 2','',20]]),'VALORIZZAZIONE');
        XLSX.writeFile(book,source);const original=fs.readFileSync(source);
        require('../dist-ts/modules/turning-analysis/model').TURNING_SOURCE=source;
        const tables=require('../dist-ts/modules/turning-analysis/workbook-table').buildWorkbookTables(XLSX.readFile(source,{dense:true,cellNF:true}));
        assert.deepEqual({...tables.machineRates},{M1:10,M2:20});
        main=new BrowserWindow({show:false,webPreferences:{nodeIntegration:true,contextIsolation:false}});await main.loadURL('about:blank');
        require('../dist-ts/modules/turning-analysis/ipc').registerTurningAnalysisIpc(main,()=> '');
        await main.webContents.executeJavaScript("require('electron').ipcRenderer.invoke('turning-analysis-open')");
        win=BrowserWindow.getAllWindows().find(w=>w!==main);win.unmaximize();win.webContents.setBackgroundThrottling(false);
        win.webContents.on('console-message',(_event,level,message)=>{if(level>=3)errors.push(message);});
        let sequence=0;
        for(const theme of ['standard','bluearchive']) for(const size of [[1520,960],[1000,680]]) {
            sequence++;win.setContentSize(...size);
            await win.loadFile(path.join(root,'dist-ts/pages/turning-analysis.html'),{query:{theme}});
            await until("!!document.querySelector('#turningMonthly')");
            assert.equal(await run('document.documentElement.dataset.forgeTheme'),theme);
            await click('button[data-view=workbook]');await until("!!document.querySelector('#workbookTable tbody tr td')");
            const rates=await run("[...document.querySelectorAll('#workbookTable tbody tr:first-child td[data-rate-status]')].map(e=>({status:e.dataset.rateStatus,color:getComputedStyle(e).backgroundColor}))");
            assert.equal(rates[0].status,'below');
            assert.equal(await run("document.querySelector('#workbookTable tbody tr:nth-child(2) [data-rate-status]').dataset.rateStatus"),'above');
            assert.equal(await run("document.querySelector('#workbookTable tbody tr:nth-child(3) [data-rate-status]').dataset.rateStatus"),'above');
            assert.equal(await run("document.querySelector('#workbookTable tbody tr:nth-child(4) [data-rate-status]')===null"),true);
            if(sequence===1) {
                for(const value of ['M1','M2'])await run(`document.querySelector('#workbookTable [data-workbook-entity=machine][data-workbook-value=${value}]').dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true}))`);
                assert.equal(await run('document.body.dataset.view'),'workbook');
                for(const value of ['M1','M2'])assert.equal(await run(`document.querySelector('#workbookTable [data-workbook-entity=machine][data-workbook-value=${value}]').getAttribute('aria-pressed')`),'true');
                for(const value of ['M1','M2'])await run(`document.querySelector('#workbookTable [data-workbook-entity=machine][data-workbook-value=${value}]').dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true}))`);
            }
            const name='Pezzi doppi '+sequence;
            await calculation('#workbookCalculated',name,'[G] * 2',`${theme}-${size[0]}-formula`);
            assert(await run(`document.querySelector('#workbookTable thead').textContent.includes(${JSON.stringify(name)})`));
            assert.equal(await run("document.querySelector('#workbookTable tbody tr:first-child td:last-child').textContent"),'4');
            if(sequence===1) {
                await click('#workbookTable thead tr:first-child th:last-child .sort-header-button');
                await click('#workbookTable thead tr:first-child th:last-child .sort-header-button');
                assert.equal(await run("document.querySelector('#workbookTable tbody tr:first-child td:last-child').textContent"),'722');
                await run("[...document.querySelectorAll('#workbookTable button, .sorting-bar button')].find(b=>b.textContent.includes('Rimuovi ordinamenti')).click()");
                await run("(()=>{const input=document.querySelector('#workbookTable .workbook-column-search td:last-child input');input.value='722';input.dispatchEvent(new Event('input',{bubbles:true}))})()");
                assert((await run("document.querySelector('#workbookCount').textContent")).includes('1 di 1'));
                await run("(()=>{const input=document.querySelector('#workbookTable .workbook-column-search td:last-child input');input.value='';input.dispatchEvent(new Event('input',{bubbles:true}))})()");
                const personalFile=path.join(app.getPath('userData'),'turning-analysis.charts.json'),before=fs.readFileSync(personalFile);
                await click('#workbookCalculated');await change('#turningCalculatedDialog [name=label]','Non valida');await change('#turningCalculatedDialog [name=formula]','process.exit()');
                await run("document.querySelector('#turningCalculatedDialog form').requestSubmit()");
                assert(await run("document.querySelector('#turningCalculatedDialog').open&&document.querySelector('#turningCalculatedDialog [data-error]').textContent.length>0"));assert(fs.readFileSync(personalFile).equals(before));await escape();
            }
            await capture(`${theme}-${size[0]}-excel`);
            await run("document.querySelector('#workbookTable tbody tr:first-child [data-rate-status]').scrollIntoView({block:'nearest',inline:'center'})");
            await capture(`${theme}-${size[0]}-rate`);
            const exportPath=path.join(folder,`export-${sequence}.xlsx`);fs.rmSync(exportPath,{force:true});dialog.showSaveDialog=async()=>({canceled:false,filePath:exportPath});
            await click('#export');await until(`require('fs').existsSync(${JSON.stringify(exportPath)})`);
            const exported=XLSX.readFile(exportPath),values=XLSX.utils.sheet_to_json(exported.Sheets.COMPLETO,{header:1});
            assert.equal(values.length,361,'Export must include rows beyond progressive rendering');
            const column=values[0].indexOf(name);assert.equal(values[360][column],722);assert.equal(exported.Sheets.COMPLETO[XLSX.utils.encode_cell({r:1,c:column})].t,'n');
            const sourcePosition=await run("(()=>{const scroll=document.querySelector('#content .table-scroll');scroll.scrollTop=220;scroll.scrollLeft=150;const area=scroll.getBoundingClientRect(),header=document.querySelector('#workbookTable thead').getBoundingClientRect();const button=[...document.querySelectorAll('#workbookTable [data-workbook-entity=machine][data-workbook-value=M1]')].find(e=>{const r=e.getBoundingClientRect();return r.top>=header.bottom&&r.bottom<=area.bottom});if(!button)throw Error('Visible M1 row required');button.scrollIntoView({block:'nearest',inline:'center'});const position={top:scroll.scrollTop,left:scroll.scrollLeft};button.click();return position;})()");
            assert(sourcePosition.top>0,'Navigation must start from a scrolled, visible source row');
            await until("document.body.dataset.view==='machines' && !!document.querySelector('.entity-detail-bar')");
            assert(await run("document.querySelector('.entity-detail-bar').textContent.includes('M1')"));
            await run("const checkbox=document.querySelector('[data-dimension=machines] .picker-options input[value=M2]');checkbox.checked=true;checkbox.dispatchEvent(new Event('change',{bubbles:true}))");
            await until("document.querySelector('#entityMonthly').getAttribute('aria-label')?.includes('M2')");
            assert(await run("document.querySelector('#entityMonthly').getAttribute('aria-label').includes('totale contesto in grigio')"));
            assert(await run("[...document.querySelectorAll('#entityMonthly')][0].closest('.panel').querySelectorAll('[data-series-index]').length>=3"));
            await run("(()=>{const picker=document.querySelector('#entityMonthly').closest('.panel').querySelector('.entity-series-picker');picker.open=true;const last=[...picker.querySelectorAll('input')].at(-1);last.scrollIntoView({block:'nearest'});})()");
            await until("document.querySelector('#entityMonthly').closest('.panel').querySelector('[popover]').matches(':popover-open')");
            await run("document.querySelector('#entityMonthly').closest('.panel').querySelector('.entity-series-picker summary').focus({preventScroll:true})");
            const seriesGeometry=await run("(()=>{const last=[...document.querySelector('#entityMonthly').closest('.panel').querySelectorAll('[data-series-index]')].at(-1),r=last.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return {inside:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,hit:last.contains(document.elementFromPoint(x,y))};})()");
            assert(seriesGeometry.inside&&seriesGeometry.hit,JSON.stringify(seriesGeometry));
            assert.equal(await run("document.querySelector('#entityMonthly').closest('.panel').scrollTop"),0,'Opening the popup must not scroll/clip its chart panel');
            await capture(`${theme}-${size[0]}-series`);await escape();
            if(sequence===1) {
                await run("document.querySelector('#entityMonthly').closest('.panel').querySelector('.entity-series-picker').open=true");
                await until("document.querySelector('#entityMonthly').closest('.panel').querySelector('[popover]').matches(':popover-open')");
                await run("document.querySelector('#entityMonthly').closest('.panel').querySelector('[data-series-index]').focus()");
                win.focus();win.webContents.focus();win.webContents.sendInputEvent({type:'keyDown',keyCode:'Space'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Space'});await new Promise(r=>setTimeout(r,80));
                assert.equal(await run("document.querySelector('#entityMonthly').closest('.panel').querySelector('[data-series-index]').checked"),false);
                win.webContents.sendInputEvent({type:'keyDown',keyCode:'Space'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Space'});await new Promise(r=>setTimeout(r,80));
                assert.equal(await run("document.querySelector('#entityMonthly').closest('.panel').querySelector('[data-series-index]').checked"),true);
                await escape();assert.equal(await run("document.querySelector('#entityMonthly').closest('.panel').querySelector('.entity-series-picker').open"),false);
            }
            await capture(`${theme}-${size[0]}-machines`);
            await click('#chartsMenu');await until("document.querySelector('#chartsDialog').open");
            await change('#customChartTitle','Confronto mensile '+sequence);await change('#customChartKind','line');await change('#customChartDimension','month');await change('#customChartSeries','machine');await change('#customChartMetric','rate');
            await run("document.querySelector('#chartBuilder').requestSubmit()");
            await until("document.querySelector('.custom-chart-grid canvas')!==null");
            await escape();
            await calculation('#tableCalculated','Costante confronto '+sequence,'2');
            const draftFile=path.join(app.getPath('userData'),'turning-analysis.charts.json');
            assert(!JSON.parse(fs.readFileSync(draftFile,'utf8')).pages.machines?.charts.some(c=>c.title==='Confronto mensile '+sequence),'Saving a column must preserve the separate Save page action for chart previews');
            await click('#chartsMenu');await until("document.querySelector('#chartsDialog').open");
            await run("[...document.querySelectorAll('#chartsDialog button')].find(b=>b.textContent.trim()==='Salva pagina').click()");
            const chartFile=path.join(app.getPath('userData'),'turning-analysis.charts.json');
            await until(`require('fs').readFileSync(${JSON.stringify(chartFile)},'utf8').includes('Confronto mensile ${sequence}')`);
            await escape();
            await click('[data-detail-back]');await until("document.body.dataset.view==='workbook' && !!document.querySelector('#workbookTable')");
            await new Promise(r=>setTimeout(r,100));assert.equal(await run("document.querySelector('#content .table-scroll').scrollTop"),sourcePosition.top);
            assert.equal(await run("document.querySelector('#content .table-scroll').scrollLeft"),sourcePosition.left);
            await click('#workbookTable [data-workbook-entity=customer]');await until("document.body.dataset.view==='customers'");assert(await run("document.querySelector('.entity-detail-bar').textContent.includes('Cliente B')"));
            await click('[data-detail-back]');await until("!!document.querySelector('#workbookTable')");
            await click('#workbookTable [data-workbook-entity=article]');await until("document.body.dataset.view==='articles' && !!document.querySelector('#turningTable tbody tr')");
            await calculation('#tableCalculated','Rapporto '+sequence,'[quantity] / 3');
            assert(await run("document.querySelector('#turningTable thead').textContent.includes('Rapporto')"));
            win.show();await new Promise(r=>setTimeout(r,200));
            const screenshot=await win.webContents.capturePage();assert(!screenshot.isEmpty());fs.writeFileSync(path.join(folder,`${theme}-${size[0]}.png`),screenshot.toPNG());
            const geometry=await run("({width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth+1,header:[...document.querySelectorAll('.header-actions button')].every(e=>e.getBoundingClientRect().right<=innerWidth+1)})");
            assert(!geometry.overflow,JSON.stringify(geometry));assert(geometry.header);
            const preferences=JSON.parse(fs.readFileSync(chartFile,'utf8'));assert(preferences.pages.machines.charts.some(c=>c.title==='Confronto mensile '+sequence&&c.series==='machine'));assert(preferences.calculatedColumns.workbook.some(c=>c.label===name));
        }
        assert(fs.readFileSync(source).equals(original),'Source workbook must remain byte-identical');assert.deepEqual(errors,[]);
        console.log('OK: rate colors, safe persistent calculated columns/export, machine/customer/article details + Back scroll, multiple machine series, presets, two themes/sizes, source unchanged. '+folder);
    }catch(error){console.error(error);console.error(errors);if(win)console.error(await run("JSON.stringify({view:document.body.dataset.view,error:document.querySelector('[role=alert]')?.textContent})" ).catch(()=>''));process.exitCode=1;}
    finally{clearTimeout(watchdog);win?.destroy();main?.destroy();app.exit(process.exitCode||0);}
});
