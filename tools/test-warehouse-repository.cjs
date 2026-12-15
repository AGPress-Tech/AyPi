// Real sql.js repository on an isolated database, no server or company data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'aypi-warehouse-repository-'));
Object.assign(process.env, {AYPI_BACKEND_PROFILE:'dev', AYPI_DB_PATH:path.join(folder,'fixture.db'), AYPI_LOG_DIR:folder});
const sqlite = require('../backend-dist/shared/db/sqlite');
const repo = require('../backend-dist/modules/warehouse-inventory/repository');

async function main() {
    try {
        await sqlite.initializeSqliteDatabase();
        assert.equal(repo.loadWarehouseMovements({limit:20,offset:0}).total,0,
            'The standalone page entry must initialize a fresh warehouse schema');
        assert.equal(repo.loadWarehouseSnapshot().revision, 0);
        const movements = Array.from({length:125}, (_, i) => ({
            id:`movement-${String(i).padStart(3,'0')}`, type:i%2 ? 'load':'unload',
            timestamp: i<25 ? '2026-12-01T10:00:00.000Z':'2026-12-15T10:00:00.000Z',
            lines:[{article:'0001',locations:['A1a'],pieceCount:3,note:`fixture-${i}`}],
        }));
        const item = {id:'unit-1',location:'A1a',article:'0001',type:'crate',
            customer:'001',orderReference:'',receivedAt:'2026-12-01T10:00:00.000Z',
            tags:['fixture'],pieceCount:3,maxPieceCapacity:10};
        const result = repo.saveWarehouseSnapshot([item], movements, [], 0, 'Fixture');
        assert.equal(result.revision,1);
        assert.equal(result.movementsTotal,125);
        const db = sqlite.getSqliteDatabase();
        const exec = db.exec;
        let movementCounts = 0;
        let schemaInitializations = 0;
        db.exec = function(sql, ...args) {
            if (/SELECT COUNT\(\*\) FROM warehouse_movements\b/.test(sql)) movementCounts++;
            if (/CREATE TABLE IF NOT EXISTS warehouse_meta\b/.test(sql)) schemaInitializations++;
            return exec.call(this, sql, ...args);
        };
        let snapshot;
        try {snapshot = repo.loadWarehouseSnapshot();} finally {db.exec = exec;}
        assert.equal(snapshot.movementsTotal,125);
        assert.equal(snapshot.movements.length,100);
        assert.equal(snapshot.movements[0].id,'movement-124');
        assert.equal(snapshot.movements[0].lines[0].note,'fixture-124');
        assert.equal(snapshot.inventory[0].article,'0001');
        assert.equal(snapshot.inventory[0].pieceCount,3);
        assert.equal(movementCounts,1,'A snapshot must reuse the movement page total, with no duplicate count query');
        assert.equal(schemaInitializations,1,'Nested reads must not repeat warehouse schema initialization');
        const page = repo.loadWarehouseMovements({limit:20,offset:100});
        assert.equal(page.total,125);
        assert.equal(page.movements.length,20);
        assert.equal(page.movements[0].id,'movement-024');
        const filtered = repo.loadWarehouseMovements({limit:500,offset:0,from:'2026-12-15'});
        assert.equal(filtered.total,100);
        assert.equal(filtered.movements.length,100);
        const empty = repo.loadWarehouseMovements({limit:20,offset:200});
        assert.equal(empty.total,125);
        assert.equal(empty.movements.length,0);
        assert.throws(() => repo.saveWarehouseSnapshot([], [], [], 0, 'Stale'), e => e.statusCode===409);
        assert.equal(repo.loadWarehouseSnapshot().inventory.length,1);
        assert.throws(() => repo.saveWarehouseSnapshot([{...item,pieceCount:20}],[],[],1,'Invalid'),
            e => e.statusCode===400);
        assert.equal(repo.loadWarehouseSnapshot().revision,1);
        // Repeated occupancy violates SQLite constraints inside the transaction.
        assert.throws(() => repo.saveWarehouseSnapshot([item,{...item,id:'unit-2'}],[],[],1,'Invalid'));
        assert.equal(repo.loadWarehouseSnapshot().revision,1);
        assert.equal(repo.loadWarehouseSnapshot().inventory.length,1);
        sqlite.closeSqliteDatabase();
        await sqlite.initializeSqliteDatabase();
        assert.equal(repo.loadWarehouseSnapshot().movementsTotal,125);
        assert.equal(repo.loadWarehouseSnapshot().inventory[0].article,'0001');
        const service = require('../backend-dist/modules/warehouse-inventory/service');
        const results = await Promise.allSettled([
            service.saveWarehouseState({inventory:[item],movements:[],unloadZone:[],baseRevision:1},{actor:'First fixture'}),
            service.saveWarehouseState({inventory:[],movements:[],unloadZone:[],baseRevision:1},{actor:'Second fixture'}),
        ]);
        assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
        assert.equal(results.find(x=>x.status==='rejected').reason.statusCode,409);
        assert.equal(repo.loadWarehouseSnapshot().inventory.length,1);
        assert.equal(repo.loadWarehouseSnapshot().updatedBy,'First fixture');
        assert.equal(repo.loadWarehouseSnapshot().revision,2);
        await service.saveWarehouseState({inventory:[item],movements:[],unloadZone:[],baseRevision:2},{actor:'After conflict'});
        assert.equal(repo.loadWarehouseSnapshot().revision,3,'Conflict must not poison the central queue');
        console.log('OK: warehouse snapshot single count/schema init, 125 movements, pagination, dates, IDs, revisions, SQL rollback, reopen and concurrent central service saves.');
    } finally {
        sqlite.closeSqliteDatabase();
        fs.rmSync(folder,{recursive:true,force:true});
    }
}
main().catch(error => {console.error(error);process.exitCode=1;});
