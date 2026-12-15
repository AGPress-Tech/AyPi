// Real warehouse renderer/controller, HTTP fixture bound only to loopback.
const {app,BrowserWindow,ipcMain} = require('electron');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const folder = fs.mkdtempSync(path.join(os.tmpdir(),'aypi-warehouse-rules-ui-'));
app.setPath('userData',path.join(folder,'profile'));
app.commandLine.appendSwitch('disable-gpu');
let win,server,configuration,writes=0;
const failures=[];
function reset() {
    writes=0;
    configuration={rows:[{code:'A',capacity:96,invertedSides:false}],rowRestrictions:[],slotRestrictions:[]};
}
const run = code => win.webContents.executeJavaScript(code);
async function until(code) {
    const deadline=Date.now()+10000;
    while(Date.now()<deadline) {if(await run(code)) return;await new Promise(r=>setTimeout(r,40));}
    throw Error(`Timed out: ${code}`);
}
async function click(selector) {
    await run(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'nearest'})`);
    await new Promise(resolve=>setTimeout(resolve,200));
    const point=await run(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return {x,y,enabled:!e.disabled,hit:e.contains(document.elementFromPoint(x,y))};})()`);
    assert(point.enabled && point.hit,`Button must be enabled and reachable: ${selector}`);
    const x=Math.round(point.x),y=Math.round(point.y);
    win.webContents.sendInputEvent({type:'mouseMove',x,y});
    win.webContents.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1});
    win.webContents.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:1});
    await new Promise(resolve=>setTimeout(resolve,60));
}
async function enter(selector,value) {
    await run(`document.querySelector(${JSON.stringify(selector)}).value=${JSON.stringify(value)};document.querySelector(${JSON.stringify(selector)}).focus()`);
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});
    win.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});
    await new Promise(r=>setTimeout(r,60));
}
app.whenReady().then(async()=>{try{
    reset();
    server=http.createServer(async(req,res)=>{
        try {
            const pathname=new URL(req.url,'http://127.0.0.1').pathname;
            let result;
            if(pathname==='/api/warehouse-inventory/database-preferences' && req.method==='GET') result={visibleColumns:[],presets:[]};
            else if(pathname==='/api/warehouse-inventory/state' && req.method==='GET') result={
                revision:1,inventory:[],movements:[],unloadZone:[],configuration,
            };
            else if(pathname==='/api/warehouse-inventory/configuration') {
                if(req.method==='PUT') {
                    let body='';for await(const chunk of req) body+=chunk;
                    configuration=JSON.parse(body);writes++;
                }
                result=configuration;
            } else {failures.push(`${req.method} ${pathname}`);res.statusCode=404;result={error:'Unexpected fixture request'};}
            res.setHeader('content-type','application/json');res.end(JSON.stringify(result));
        } catch(e) {failures.push(e.message);res.statusCode=500;res.end('{}');}
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    process.env.AYPI_BACKEND_URL=`http://127.0.0.1:${server.address().port}`;
    ipcMain.handle('warehouse-inventory-focus-window',event=>{
        const owner=BrowserWindow.fromWebContents(event.sender);owner?.focus();return true;
    });
    ipcMain.handle('login-preferences-read',()=>({}));
    win=new BrowserWindow({show:true,width:1520,height:960,webPreferences:{nodeIntegration:true,contextIsolation:false,backgroundThrottling:false}});
    win.webContents.on('console-message',(_event,level,message)=>{if(level===3 && !message.includes('favicon')) failures.push(message);});
    for(const theme of ['standard','bluearchive']) for(const size of [[1520,960],[1000,680]]) {
        reset();win.setContentSize(...size);
        await win.loadFile(path.resolve(__dirname,'../dist-ts/pages/inventario-magazzino.html'),
            {query:{theme,warehouseSplash:'0',warehouseRequireLogin:'0'}});
        await until("document.body.classList.contains('warehouse-ready') && !document.querySelector('#openRestrictionsButton').disabled");
        assert.equal(await run('document.documentElement.dataset.moduleTheme'),theme);
        assert.equal(await run("document.body.classList.contains('warehouse-bluearchive')"),theme==='bluearchive');
        await click('#toolsDrawerHandle');await click('#openRestrictionsButton');
        await until("document.querySelector('#restrictionDialog').classList.contains('is-open')");
        await enter('#rowWhitelistEntry','001');
        await click('#saveRowRestriction');
        await until("document.querySelector('#rowRestrictionMessage').textContent.includes('salvata sul server')");
        assert.deepEqual(configuration.rowRestrictions,[{key:'A',whitelist:['001'],blacklist:[]}]);
        assert.equal(writes,1);
        await enter('#rowBlacklistEntry','001');
        assert.equal(await run("document.querySelector('#rowWhitelist').value"),'',
            'The existing editor moves a customer out of the opposite list');
        assert.equal(writes,1,'Draft edits must not be persisted before Save');
        await click('#saveRowRestriction');
        await until("document.querySelector('#rowRestrictionMessage').textContent.includes('salvata sul server')");
        assert.deepEqual(configuration.rowRestrictions,[{key:'A',whitelist:[],blacklist:['001']}]);
        await click('#closeRestrictionsButton');await click('#toolsDrawerHandle');await click('#openRestrictionsButton');
        assert.equal(await run("document.querySelector('#rowWhitelist').value"),'');
        assert.equal(await run("document.querySelector('#rowBlacklist').value"),'001','Reopened dialog must preserve the saved rule');
        await run("document.querySelector('#restrictionSlotSelect').value='A1a';document.querySelector('#restrictionSlotSelect').dispatchEvent(new Event('change',{bubbles:true}))");
        await enter('#slotBlacklistEntry','002');await click('#saveSlotRestriction');
        await until("document.querySelector('#slotRestrictionMessage').textContent.includes('salvata sul server')");
        assert.deepEqual(configuration.slotRestrictions[0],{key:'A1a',whitelist:[],blacklist:['002']});
        win.show();win.focus();
        await new Promise(resolve=>setTimeout(resolve,200));
        const geometry=await run(`(()=>{const e=document.querySelector('#restrictionDialog .restriction-dialog'),r=e.getBoundingClientRect();return {inside:r.width>100&&r.height>100&&r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,overflow:e.scrollWidth>e.clientWidth};})()`);
        assert(geometry.inside,`${theme} ${size}: dialog must remain in viewport`);assert(!geometry.overflow);
        const capture=await win.webContents.capturePage();
        assert(!capture.isEmpty(),'Visual verification needs a nonempty captured image');
        fs.writeFileSync(path.join(folder,`${theme}-${size[0]}.png`),capture.toPNG());
        await click('#closeRestrictionsButton');
    }
    assert.deepEqual(failures,[],'No renderer errors or unexpected network requests');
    console.log(`OK: real warehouse controller, row/slot rules, Enter tags, opposite-list exclusion, draft/save separation, stored state and both themes/sizes. Screenshots: ${folder}`);
}catch(error){console.error(error);process.exitCode=1;}finally{
    win?.destroy();if(server) await new Promise(resolve=>server.close(resolve));app.exit(process.exitCode||0);
}});
