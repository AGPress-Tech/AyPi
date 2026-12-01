// Isolated Modbus fixture + actual Electron renderer. Never connects to the furnace.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..'), dir = path.join(root, '.tmp-forno-live-program');
fs.mkdirSync(dir, { recursive: true });
app.setPath('userData', path.join(dir, 'profile-' + Date.now()));
app.commandLine.appendSwitch('disable-gpu');
let state = { mode: 2, status: 2, program: 'TEMPRA 640', segment: 'Mantenimento', segmentType: 2,
    programRemainingMs: 100000000, segmentRemainingMs: 4500000 };
let fail = false, stuck = false, reads = 0;
ipcMain.handle('forno-view-settings-load', () => ({ settings: {}, path: '' }));
ipcMain.handle('forno-view-settings-save', () => ({}));
ipcMain.handle('forno-live-start', () => ({ started: false }));
ipcMain.handle('forno-status', () => {
    reads++;
    if (fail) throw Error('Fixture offline');
    if (stuck) return new Promise(() => {});
    const now = Date.now();
    const channels = [1,2,3,4].map(id => ({ id, temperature: 640 + id / 10, timestampMs: now, quality: 'good' }));
    return { enabled: true, running: true, serverTimeMs: now, channels, lastSample: channels[0],
        events: { running: true }, programmer: state && { ...state, timestampMs: now } };
});
ipcMain.handle('forno-history', (_e, q) => ({ ...q, snapshotMs: Date.now(), effectiveIntervalMs: q.intervalMs,
    channels: [1,2,3,4].map(id => ({ id, buckets: Array.from({ length: 100 }, (_, i) => {
        const fromMs = q.fromMs + (q.toMs - q.fromMs) * i / 100, v = 620 + i / 5 + id / 10;
        return { fromMs, toMs: fromMs + (q.toMs-q.fromMs)/100-1, samples: 1, valid: 1, missing: 0,
            min: v, max: v, mean: v, first: v, last: v, firstTime: fromMs, lastTime: fromMs };
    }) })) }));
ipcMain.handle('forno-messages', () => ({ notes: [], events: [], revision: 1, truncated: false }));
app.whenReady().then(async () => {
    let win;
    const timer = setTimeout(() => app.exit(1), 60000);
    try {
        const { readProgrammer } = require('../backend-dist/modules/forno/events');
        const names = s => [...s.padEnd(21, '\0')].map(c => c.charCodeAt(0));
        let nativeFailure = false, transition = false, invalid = false;
        const calls = [];
        const reader = { async readWords(address, count) {
            calls.push([address,count]);
            if (address === 62634) {
                if (nativeFailure) return { words: null, q: 1 };
                const ms = invalid ? 0xffffffff : 100000000;
                return { words: [68,43552,0,20,Math.floor(ms/65536),ms%65536] };
            }
            if (address === 27302) return { words: [...names('Mantenimento'), ...names('TEMPRA 640')] };
            if (address === 4256) return { words: [3] };
            const words = Array(count).fill(0);
            words[0] = 2; words[1] = transition && count === 7 ? 8 : 2; words[2] = 2; words[6] = 20;
            return { words };
        } };
        let snapshot = await readProgrammer(reader);
        assert.equal(snapshot.segmentRemainingMs, 4500000);
        assert.equal(snapshot.programRemainingMs, 100000000, 'Native timing must preserve more than 65535 seconds');
        assert.equal(snapshot.program, 'TEMPRA 640');
        assert(calls.some(([address,count]) => address === 62634 && count === 6));
        nativeFailure = true;
        snapshot = await readProgrammer(reader);
        assert.equal(snapshot.programRemainingMs, null);
        assert.equal(snapshot.segmentRemainingMs, null);
        assert.equal(snapshot.mode, 2, 'Missing timing must preserve event acquisition');
        nativeFailure = false; invalid = true;
        assert.equal((await readProgrammer(reader)).programRemainingMs, null);
        transition = true;
        await assert.rejects(readProgrammer(reader), e => e.code === 'EVENT_TRANSITION');

        win = new BrowserWindow({ show: false, width: 1520, height: 960,
            webPreferences: { nodeIntegration: true, contextIsolation: false, offscreen: true, backgroundThrottling: false } });
        const errors = [];
        win.webContents.on('console-message', (_e, level, message) => { if (level >= 3 && !message.includes('Fixture offline')) errors.push(message); });
        const run = code => win.webContents.executeJavaScript(code, true);
        const until = async code => {
            const start = Date.now();
            while (Date.now() - start < 8000) {
                if (await run(code)) return;
                await new Promise(resolve => setTimeout(resolve, 40));
            }
            throw Error('Timeout: ' + code);
        };
        for (const theme of ['standard','bluearchive']) for (const [width,height] of [[1520,960],[900,650]]) {
            win.setContentSize(width,height);
            await win.loadFile(path.join(root,'dist-ts/pages/forno.html'), { query: { theme } });
            await until("document.querySelector('#live-program-remaining').textContent === '27:46:40'");
            assert.equal(await run("document.querySelector('#live-phase-remaining').textContent"), '01:15:00');
            await new Promise(resolve => setTimeout(resolve, 400));
            const geometry = await run(`(() => {
                const selectors = ['.brand','#open-programs','.live-channels','#live-program','#refresh-view','#open-options'];
                const boxes = selectors.map(s => {const e=document.querySelector(s),r=e.getBoundingClientRect();return {selector:s,x:r.x,y:r.y,right:r.right,bottom:r.bottom};});
                return {boxes,width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth,
                    height:document.querySelector('.chart-panel').getBoundingClientRect().height};
            })()`);
            assert(!geometry.overflow, JSON.stringify(geometry));
            assert(geometry.height > 250, JSON.stringify(geometry));
            for (const box of geometry.boxes) assert(box.x >= 0 && box.right <= width, JSON.stringify(box));
            for (let i=0;i<geometry.boxes.length;i++) for(let j=i+1;j<geometry.boxes.length;j++) {
                const a=geometry.boxes[i], b=geometry.boxes[j];
                assert(!(a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom), JSON.stringify({a,b}));
            }
            fs.writeFileSync(path.join(dir,`${theme}-${width}.png`),(await win.webContents.capturePage()).toPNG());
        }
        await run("document.querySelector('#live').checked=false;document.querySelector('#resolution').value='3600000'");
        state = { ...state, programRemainingMs: 99999000, segmentRemainingMs: 4499000, mode: 4, status: 4 };
        await until("document.querySelector('#live-program-remaining').textContent === '27:46:39'");
        assert.match(await run("document.querySelector('#live-program-phase').textContent"), /In pausa/);
        state = { ...state, mode: 2, status: 8 };
        await until("document.querySelector('#live-program-phase').textContent.includes('Holdback')");
        state = { ...state, status: 16 };
        await until("document.querySelector('#live-program-phase').textContent.includes('Attesa')");
        state = { ...state, status: 32 };
        await until("document.querySelector('#live-program-phase').textContent === 'Completato'");
        assert.equal(await run("document.querySelector('#live-program-remaining').textContent"), '00:00:00');
        state = { ...state, mode: 1, status: 1 };
        await until("document.querySelector('#live-program-name').textContent === 'Nessun programma in corso'");
        assert.equal(await run("document.querySelector('#live-program-remaining').textContent"), '—');
        state = { ...state, program: '<script>unsafe</script>', mode: 2, status: 2, programRemainingMs: null, segmentRemainingMs: 1800000000 };
        await until("document.querySelector('#live-program-name').textContent === '<script>unsafe</script>'");
        assert.equal(await run("document.querySelector('#live-program-name').children.length"), 0);
        assert.equal(await run("document.querySelector('#live-program-remaining').textContent"), '—');
        assert.equal(await run("document.querySelector('#live-phase-remaining').textContent"), '≥ 500:00:00');
        stuck = true;
        const before = reads;
        await new Promise(resolve => setTimeout(resolve, 6200));
        assert(reads > before);
        assert.equal(await run("document.querySelector('#live-program-name').textContent"), '—', 'Stalled requests must clear stale data');
        stuck = false; fail = true;
        await run("document.querySelector('#refresh-view').click()");
        await until("document.querySelector('#module-state').dataset.state === 'offline'");
        assert.deepEqual(errors, []);
        console.log('OK: native total/phase timing, missing timing, transition, actual renderer in both themes at 1520x960/900x650, independent live updates, pause/holdback/wait/end/reset, unavailable/capped times, safe text and stale/offline states. Screenshots: ' + dir);
    } catch (error) { console.error(error); process.exitCode = 1; }
    finally { clearTimeout(timer); win?.destroy(); app.exit(process.exitCode || 0); }
});
