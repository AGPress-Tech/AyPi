const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..'), dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'aypi-column-resize-'));
app.setPath('userData', path.join(dir, 'profile')); app.commandLine.appendSwitch('disable-gpu');
app.on('browser-window-created', (_e, win) => require('../dist-ts/modules/table-column-resize').installWindowTableColumnResize(win));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
app.whenReady().then(async () => {
    const timer = setTimeout(() => { console.error('Timeout column resize'); app.exit(1); }, 120000);
    let win;
    try {
        const fixture = path.join(dir, 'tables.html');
        fs.writeFileSync(fixture, `<!doctype html><style>
        body{font:14px Arial;margin:20px}.scroll{width:700px;height:220px;overflow:auto}table{width:100%;border-spacing:0;border-collapse:separate}th{position:sticky;top:0;background:#eee}td,th{padding:9px;border:1px solid #bbb;white-space:nowrap}th:first-child,td:first-child{position:sticky;left:0;min-width:105px}th:nth-child(2),td:nth-child(2){position:sticky;left:180px}#data td{max-width:320px;overflow:hidden}#data thead{position:sticky;top:0}
        </style><div class="scroll"><table id="data"><colgroup><col style="width:30%"><col style="width:40%"><col style="width:30%"></colgroup><thead><tr><th>Codice</th><th>Descrizione</th><th>Importo</th></tr></thead><tbody>${Array.from({ length: 60 }, (_, i) => `<tr><td>A${i}</td><td>Una descrizione piuttosto lunga del componente ${i}</td><td>${i * 3}</td></tr>`).join('')}</tbody></table></div>
        <div id="dynamic"></div><dialog id="detail"><table id="dialogTable"><thead><tr><th>Operatore</th><th>Ore</th></tr></thead><tbody><tr><td>Dipendente</td><td>4</td></tr></tbody></table></dialog>
        <table id="grouped"><thead><tr><th rowspan="2">Codice</th><th colspan="2">Tempi</th></tr><tr><th>Previsto</th><th>Effettivo</th></tr></thead><tbody><tr><td>A</td><td>1</td><td>2</td></tr></tbody></table>
        <div class="ProseMirror"><table id="editorTable"><thead><tr><th>Testo documento</th></tr></thead></table></div>
        <div class="quality-document-footer"><table id="footerTable"><thead><tr><th>Documento</th></tr></thead></table></div>
        <script>window.sorts=[];document.querySelector('#data thead').addEventListener('click',e=>sorts.push(e.ctrlKey));</script>`);
        win = new BrowserWindow({ width: 1100, height: 900, show: true, webPreferences: { nodeIntegration: true, contextIsolation: false } });
        const errors = []; win.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message); });
        const run = code => win.webContents.executeJavaScript(code, true);
        const until = async code => { for (let i = 0; i < 150; i++) { if (await run(code)) return; await pause(20); } throw Error('Timeout ' + code); };
        const widths = selector => run(`[...document.querySelectorAll(${JSON.stringify(selector)}+' thead tr:first-child>*')].map(e=>e.getBoundingClientRect().width)`);
        const drag = async (selector, index, delta) => {
            const p = await run(`(()=>{const e=document.querySelectorAll(${JSON.stringify(selector)}+' .aypi-column-resizer')[${index}],r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
            const x = Math.round(p.x), y = Math.round(p.y);
            win.webContents.sendInputEvent({ type: 'mouseMove', x, y });
            win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
            win.webContents.sendInputEvent({ type: 'mouseMove', x: x + delta, y, movementX: delta, movementY: 0 });
            win.webContents.sendInputEvent({ type: 'mouseUp', x: x + delta, y, button: 'left', clickCount: 1 });
            await pause(100);
        };
        await win.loadFile(fixture); await until('document.querySelectorAll("#data .aypi-column-resizer").length===3');
        assert.equal(await run('document.querySelectorAll("#editorTable .aypi-column-resizer,#footerTable .aypi-column-resizer").length'), 0);
        const initial = await widths('#data');
        await drag('#data', 0, 100); const larger = await widths('#data');
        assert(Math.abs(larger[0] - initial[0] - 100) < 3, JSON.stringify({ initial, larger }));
        assert(Math.abs(larger[1] - initial[1]) < 3 && Math.abs(larger[2] - initial[2]) < 3, 'Other columns remain unchanged');
        assert.deepEqual(await run('sorts'), [], 'Dragging never sorts');
        assert(Math.abs(await run('parseFloat(getComputedStyle(document.querySelector("#data tbody td:nth-child(2)")).left)') - larger[0]) < 2, 'Pinned offsets follow the resized column');
        await drag('#data', 0, -160); const smaller = await widths('#data');
        assert(Math.abs(smaller[0] - larger[0] + 160) < 3, JSON.stringify({ larger, smaller }));
        await run('document.querySelector("#data th").dispatchEvent(new MouseEvent("click",{bubbles:true,ctrlKey:true}));document.querySelector("#data tbody").insertAdjacentHTML("beforeend","<tr><td>Long long long long long long code</td><td>Append</td><td>1</td></tr>")');
        await pause(100); assert.deepEqual(await widths('#data'), smaller); assert.deepEqual(await run('sorts'), [true]);
        await run('document.querySelector(".scroll").scrollTop=150'); await pause(80);
        assert(await run('document.querySelector("#data th").getBoundingClientRect().top>=document.querySelector(".scroll").getBoundingClientRect().top-2'), 'Header remains fixed');
        await run('document.querySelector(".scroll").scrollTop=0;document.querySelector("#data th").innerHTML="<button>Codice</button>"');
        await until('document.querySelector("#data th .aypi-column-resizer")'); assert.deepEqual(await widths('#data'), smaller);
        await run('document.querySelector("#data").outerHTML=document.querySelector("#data").outerHTML.replace(/<colgroup[\\s\\S]*?<\\/colgroup>/,"").replace(/ style="[^"]*"/g,"")');
        await until('document.querySelector("#data colgroup[data-aypi-columns]")'); assert.deepEqual(await widths('#data'), smaller);
        // Natural fit is triggered by an actual Chromium double click, not a synthetic width update.
        const p = await run('(()=>{const r=document.querySelectorAll("#data .aypi-column-resizer")[1].getBoundingClientRect();return{x:Math.round(r.left+3),y:Math.round(r.top+10)}})()');
        for (const count of [1, 2]) { win.webContents.sendInputEvent({ type: 'mouseDown', ...p, button: 'left', clickCount: count }); win.webContents.sendInputEvent({ type: 'mouseUp', ...p, button: 'left', clickCount: count }); }
        await pause(100); const fitted = await widths('#data'); assert(fitted[1] > 300, JSON.stringify(fitted)); assert.equal(await run('sorts.length'), 1);
        win.focus(); win.webContents.focus(); await run('document.querySelector("#data th .aypi-column-resizer").focus()');
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Right' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Right' }); await pause(80);
        const keyboard = await widths('#data'); assert(Math.abs(keyboard[0] - fitted[0] - 10) < 2, JSON.stringify({keyboard,fitted}));
        await win.loadFile(fixture); await until('document.querySelector("#data[data-aypi-resized]")'); assert.deepEqual(await widths('#data'), keyboard, 'Widths survive reload');
        await drag('#data', 0, -600); assert(Math.abs((await widths('#data'))[0] - 36) < 3, 'Columns can shrink below original CSS minimums');
        await drag('#data', 0, Math.round(keyboard[0] - 36));
        const restored = await widths('#data');
        await run('document.querySelector("#detail").showModal()'); await until('document.querySelector("#dialogTable .aypi-column-resizer")'); await drag('#dialogTable', 0, 70); assert(await run('document.querySelector("#dialogTable").hasAttribute("data-aypi-resized")')); await run('document.querySelector("#detail").close()');
        const groupedBefore = await widths('#grouped'); await drag('#grouped', 2, 45); const groupedAfter = await widths('#grouped'); assert(Math.abs(groupedAfter[1] - groupedBefore[1] - 45) < 3, 'Grouped headings preserve leaf columns');
        await run('document.querySelector("#dynamic").innerHTML="<table id=late><thead><tr><th>Nuova</th><th>Tabella</th></tr></thead><tbody><tr><td>A</td><td>B</td></tr></tbody></table>"'); await until('document.querySelectorAll("#late .aypi-column-resizer").length===2');
        await run('dispatchEvent(new Event("beforeprint"))'); assert.equal(await run('document.querySelector("#data").hasAttribute("data-aypi-resized")'), false); await run('dispatchEvent(new Event("afterprint"))'); assert.deepEqual(await widths('#data'), restored);
        const embedded = path.join(dir, 'embedded.html'); fs.writeFileSync(embedded, '<table><thead><tr><th>MES incorporato</th><th>Ore</th></tr></thead><tbody><tr><td>Ordine</td><td>10</td></tr></tbody></table>');
        await run(`(()=>{const f=document.createElement('iframe');f.id='embedded';f.src=${JSON.stringify(pathToFileURL(embedded).href)};document.body.append(f)})()`);
        await until('document.querySelector("#embedded").contentDocument?.querySelectorAll(".aypi-column-resizer").length===2');
        // Audit every static module table using its original markup and styles (controllers disabled).
        const pages = path.join(root, 'dist-ts/pages');
        const files = fs.readdirSync(pages, { recursive: true }).filter(file => file.endsWith('.html') && fs.readFileSync(path.join(pages, file), 'utf8').includes('<table'));
        let tables = 0;
        for (const file of files) {
            let html = fs.readFileSync(path.join(pages, file), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<meta[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi, '');
            html = html.replace(/<head[^>]*>/i, `<head><base href="${pathToFileURL(path.join(pages, file)).href}">`);
            const target = path.join(dir, 'module.html'); fs.writeFileSync(target, html);
            await win.loadFile(target);
            await run('document.querySelectorAll("[hidden]").forEach(e=>e.hidden=false);document.querySelectorAll("dialog").forEach(e=>e.setAttribute("open",""));document.querySelectorAll("table").forEach(t=>{if(t.tHead&&!t.tHead.rows.length)t.tHead.innerHTML="<tr><th>Codice</th><th>Descrizione</th><th>Valore</th></tr>";let e=t;while(e&&e!==document.body){if(getComputedStyle(e).display==="none")e.style.display="block";e=e.parentElement}})');
            await pause(35);
            const coverage = await run('(()=>{const all=[...document.querySelectorAll("table")].filter(t=>t.getBoundingClientRect().width&&!t.closest(".ProseMirror,.quality-document-footer,.quality-document-heading,.cycle-sheet,[data-aypi-column-resize=off]")&&(t.tHead?.rows.length||t.rows[0]?.querySelector("th")));return {count:all.length,missing:all.filter(t=>!t.querySelector(".aypi-column-resizer")).map(t=>t.id||t.className)}})()');
            assert.deepEqual(coverage.missing, [], file + ': all tabular views are resizable'); tables += coverage.count;
            const resized = await run(`(()=>{const t=[...document.querySelectorAll('table')].find(t=>t.getBoundingClientRect().width&&t.querySelector('th[colspan="1"] .aypi-column-resizer,th:not([colspan]) .aypi-column-resizer'));if(!t)return null;const g=t.querySelector('th[colspan="1"] .aypi-column-resizer,th:not([colspan]) .aypi-column-resizer'),cell=g.parentElement,before=cell.getBoundingClientRect().width;g.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));return {before,after:cell.getBoundingClientRect().width}})()`);
            if (resized) assert(Math.abs(resized.after-resized.before-10)<4, file+': '+JSON.stringify(resized));
            if (['quality-documents.html', 'mold-management.html', 'article-orders.html'].includes(file)) {
                for (const [theme, width] of [['standard', 1520], ['bluearchive', 1000]]) {
                    win.setContentSize(width, 800); await run(`document.documentElement.dataset.theme=${JSON.stringify(theme === 'standard' ? 'classic' : 'blue')};document.documentElement.dataset.moduleTheme=${JSON.stringify(theme)};document.querySelectorAll('dialog').forEach(e=>e.removeAttribute('open'));document.querySelectorAll('table').forEach(t=>{if(t.tBodies[0]&&!t.tBodies[0].rows.length){const r=t.tBodies[0].insertRow();for(let i=0;i<(t.tHead?.rows[0]?.cells.length||3);i++)r.insertCell().textContent=i===0?'TEST-001':i===1?'Descrizione di esempio':'Dato'}})`); await pause(80);
                    fs.writeFileSync(path.join(dir, `${path.basename(file, '.html')}-${theme}.png`), (await win.webContents.capturePage()).toPNG());
                }
            }
        }
        assert(tables >= 30, `Coverage ${tables}`);
        console.log(`OK: mouse drag/shrink, double click, keyboard, Ctrl sorting, append/rerender/reload, sticky columns/header, grouped headers, dialogs, printing; ${tables} tables across ${files.length} original module pages. Artifacts: ${dir}`);
    } catch (error) { console.error(error); process.exitCode = 1; }
    finally { clearTimeout(timer); for (const window of BrowserWindow.getAllWindows()) window.destroy(); app.exit(process.exitCode || 0); }
});
