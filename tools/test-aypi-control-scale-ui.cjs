// Compare the actual compiled page styles in both themes, without live services.
const { app, BrowserWindow, session, ipcMain } = require('electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..'), runtime = path.join(root, 'dist-ts');
const out = path.join(root, '.tmp-control-scale');
fs.mkdirSync(out, { recursive: true });
app.setPath('userData', path.join(out, 'profile-' + Date.now()));
app.commandLine.appendSwitch('disable-gpu');
ipcMain.handle('login-preferences-read', () => ({}));
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : path.join(dir, e.name));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function measure() {
  const visible = e => !!e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  const header = document.querySelector('.topbar,.forge-header');
  const title = header.querySelector('h1,h2');
  const buttons = [...header.querySelectorAll('button')].filter(visible);
  const rect = e => { const r = e.getBoundingClientRect(); return { x:r.x,y:r.y,w:r.width,h:r.height }; };
  const css = e => { const s = getComputedStyle(e); return { font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,...rect(e) }; };
  const logo = header.querySelector('.aypi-module-logo');
  return { title:css(title), header:rect(header), buttons:buttons.map(css), logo:rect(logo),
    accent:getComputedStyle(document.body).getPropertyValue('--ops-accent').trim(),
    soft:getComputedStyle(document.body).getPropertyValue('--ops-soft').trim(),
    overflow:document.documentElement.scrollWidth > innerWidth,
    utilities:document.body.classList.contains('aypi-utilities'),
    utilityButtons:[...document.querySelectorAll('button')].filter(visible).filter(e=>!e.closest('.ba-utility-splash')&&!e.className.includes('folder-tree-native')).map(css),
    stats:[...document.querySelectorAll('.stats-panel > div')].map(e=>getComputedStyle(e).backgroundColor),
    compact:[...document.querySelectorAll('.chart-icon,.quality-ruler-handle,.rich-toolbar button,.panel-actions button,.panel-actions select,.analysis-html-legend button')].map(css),
    logins:[...document.querySelectorAll('.aypi-login-dialog input,.aypi-login-dialog select')].map(e=>({height:getComputedStyle(e).height,font:getComputedStyle(e).fontSize})),
    paper:[...document.querySelectorAll('.instruction-paper')].map(css)
  };
}
app.whenReady().then(async () => {
  let win; const results=[];
  try {
    session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_r,cb)=>cb({cancel:true}));
    win = new BrowserWindow({ show:false, webPreferences:{ nodeIntegration:true,contextIsolation:false,backgroundThrottling:false } });
    const files = [...walk(path.join(runtime,'pages')),...walk(path.join(runtime,'modules'))].filter(f=>f.endsWith('.html')&&fs.readFileSync(f,'utf8').includes('aypi-control-scale.css'));
    assert.equal(files.length,25,'All selected modules must be covered');
    for (const file of files) {
      const fixture=path.join(out,path.basename(file));
      const html=fs.readFileSync(file,'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,tag=>/src="[^"]*(utility-layout-bootstrap|engineering-theme-bootstrap)\.js"/.test(tag)?tag:'').replace('<head>',`<head><base href="${pathToFileURL(file).href}">`);
      fs.writeFileSync(fixture,html);
      for (const theme of ['standard','bluearchive']) {
        await win.loadFile(fixture,{query:{theme}});
        await win.webContents.executeJavaScript("document.querySelectorAll('.ba-utility-splash').forEach(e=>e.remove());void 0");
        for(const [w,h] of [[1520,960],[1000,680]]) {
          win.setContentSize(w,h); await pause(40);
          const m=await win.webContents.executeJavaScript(`(${measure.toString()})()`), id=path.basename(file,'.html')+'-'+theme+'-'+w;
          const scale=await win.webContents.executeJavaScript("(()=>{const s=[...document.styleSheets].find(s=>s.href?.endsWith('aypi-control-scale.css'));s.disabled=true;return true})()");
          assert(scale);
          const before=await win.webContents.executeJavaScript(`(${measure.toString()})()`);
          await win.webContents.executeJavaScript("[...document.styleSheets].find(s=>s.href?.endsWith('aypi-control-scale.css')).disabled=false");
          // Chromium reloads a disabled external sheet asynchronously.
          await pause(80);
          const restored=await win.webContents.executeJavaScript(`(${measure.toString()})()`);
          assert.deepEqual(restored,m,id+': stylesheet restored before screenshot');
          assert.equal(m.title.size,'23px',id+': title'); assert(m.title.font.includes('Segoe UI'),id+': title font');
          assert.equal(m.title.weight,'700',id+': title weight');
          assert.equal(m.accent,theme==='standard'?'#cc930e':'#168eea',id+': theme');
          assert(m.header.h>=70,id+': header'); assert(!m.overflow,id+': horizontal overflow');
          for(const b of m.buttons) { assert.equal(b.size,'13px',id+': action font'); assert(b.h>=34&&b.h<=35,id+': action height '+b.h); }
          assert.deepEqual(m.compact.map(e=>({w:e.w,h:e.h,size:e.size})),before.compact.map(e=>({w:e.w,h:e.h,size:e.size})),id+': compact editor/chart controls');
          assert.deepEqual(m.logins,before.logins,id+': shared login geometry');
          assert.deepEqual(m.paper.map(e=>({w:e.w,size:e.size})),before.paper.map(e=>({w:e.w,size:e.size})),id+': document geometry');
          if(m.utilities) {
            assert(m.logo.x<m.title.x,id+': brand before title');
            for(const b of m.utilityButtons)assert.equal(b.weight,'400',id+': utility weight');
            if(m.stats.length)assert(m.stats.every(c=>c=== (theme==='standard'?'rgb(255, 246, 226)':'rgb(232, 248, 255)')),id+': themed stats '+m.stats);
          }
          results.push({id,...m});
          fs.writeFileSync(path.join(out,id+'.png'),(await win.webContents.capturePage()).toPNG());
        }
      }
      console.log('OK '+path.basename(file)+': both themes/sizes, controls, typography, compact/login/document invariants');
    }
    console.log('OK '+results.length+' views; screenshots and measurements: '+out);
  } catch(error) {console.error(error);process.exitCode=1;}
  finally { fs.writeFileSync(path.join(out,'measurements.json'),JSON.stringify(results,null,2));win?.destroy();app.exit(process.exitCode||0); }
});
