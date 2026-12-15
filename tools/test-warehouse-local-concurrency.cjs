// Isolated IPC registrar with real sql.js and a temporary database; no Electron/server.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {createRequire} = require('node:module');
const {transformSync} = require('esbuild');

async function main() {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'aypi-warehouse-concurrency-'));
    try {
        const file = path.resolve(__dirname, '../src/main/modules/file-manager/warehouse-inventory-ipc.ts');
        const nativeRequire = createRequire(file);
        const fixtureRequire = name => name === 'electron' ? {BrowserWindow: {}} : nativeRequire(name);
        fixtureRequire.resolve = nativeRequire.resolve;
        const context = {exports: {}, module: {exports: {}}, Buffer, process, console, require: fixtureRequire};
        vm.runInNewContext(transformSync(fs.readFileSync(file, 'utf8'), {loader:'ts', format:'cjs'}).code,
            context, {filename: file});
        const handlers = new Map();
        context.module.exports.registerWarehouseInventoryIpc({handle: (name, fn) => handlers.set(name, fn), on() {}},
            {getPath: () => folder, on() {}});
        const load = () => handlers.get('warehouse-inventory-local-load')();
        const save = payload => handlers.get('warehouse-inventory-local-save')({}, payload);
        assert.equal((await load()).revision, 0);
        const results = await Promise.allSettled([
            save({baseRevision:0, inventory:[], movements:[{id:'first'}]}),
            save({baseRevision:0, inventory:[], movements:[{id:'second'}]}),
        ]);
        assert.equal(results.filter(x => x.status === 'fulfilled').length, 1,
            'Concurrent writes with the same revision must have exactly one winner');
        assert.equal(results.filter(x => x.status === 'rejected').length, 1);
        assert.match(results.find(x => x.status === 'rejected').reason.message, /Revisione/);
        assert.equal((await load()).revision, 1);
        assert.equal((await load()).movements[0].id, 'first');
        await assert.rejects(save({baseRevision:1, inventory:[{id:'invalid',pieceCount:0}]}), /Quantità/);
        assert.equal((await load()).revision, 1, 'Invalid input must not advance revision');
        await save({baseRevision:1, inventory:[], movements:[{id:'after-error'}]});
        assert.equal((await load()).revision, 2, 'A rejected write must not poison the queue');
        assert.equal((await load()).movements[0].id, 'after-error');
        console.log('OK: local warehouse concurrent revision conflict, validation and recovery on isolated SQLite.');
    } finally {
        fs.rmSync(folder, {recursive:true, force:true});
    }
}
main().catch(error => {console.error(error); process.exitCode = 1;});
