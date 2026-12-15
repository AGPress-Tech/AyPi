// Fault injection is scoped to module-local fs facades and temporary fixture files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {createRequire} = require('node:module');
const folder = fs.mkdtempSync(path.join(os.tmpdir(),'aypi-storage-failures-'));
function load(relative, overrides) {
    const file=path.resolve(__dirname,'../backend-dist',relative);
    const nativeRequire=createRequire(file),module={exports:{}};
    const fixtureRequire=name=>Object.hasOwn(overrides,name)?overrides[name]:nativeRequire(name);
    fixtureRequire.resolve=nativeRequire.resolve;
    vm.runInNewContext(fs.readFileSync(file,'utf8'),{
        module,exports:module.exports,Buffer,process,console,__dirname:path.dirname(file),
        require:fixtureRequire,
    },{filename:file});
    return module.exports;
}
function fault(code) {return Object.assign(new Error(`Injected ${code}`),{code});}
async function main() {try {
    const target=path.join(folder,'state.json');
    fs.writeFileSync(target,'original');
    const diskFull=fault('ENOSPC');
    const partial=load('shared/storage/json-files.js',{fs:{...fs,
        writeFileSync(file,value,...args) {
            if(String(file).endsWith('.tmp')) {fs.writeFileSync(file,'partial');throw diskFull;}
            return fs.writeFileSync(file,value,...args);
        },
    }});
    assert.throws(()=>partial.replaceFileAtomic(target,'next'),e=>e===diskFull);
    assert.equal(fs.readFileSync(target,'utf8'),'original');
    assert.deepEqual(fs.readdirSync(folder),['state.json'],
        'A partial temporary file must be cleaned after a failed write');

    let copies=0,directWrites=0;
    const lockedCleanup=load('shared/storage/json-files.js',{fs:{...fs,
        renameSync(){throw fault('EBUSY');},
        copyFileSync(...args){copies++;return fs.copyFileSync(...args);},
        unlinkSync(){throw fault('EPERM');},
        writeFileSync(file,...args){if(file===target)directWrites++;return fs.writeFileSync(file,...args);},
    }});
    assert.doesNotThrow(()=>lockedCleanup.replaceFileAtomic(target,'saved'),
        'Successful destination replacement must not fail because temporary cleanup is blocked');
    assert.equal(fs.readFileSync(target,'utf8'),'saved');
    assert.equal(copies,1,'Cleanup failure must not repeat a successful copy');
    assert.equal(directWrites,0,'Cleanup failure must not fall through to direct destination writes');
    for(const entry of fs.readdirSync(folder)) if(entry.endsWith('.tmp')) fs.unlinkSync(path.join(folder,entry));

    const noSpace=fault('ENOSPC');
    const failedRename=load('shared/storage/json-files.js',{fs:{...fs,renameSync(){throw noSpace;}}});
    assert.throws(()=>failedRename.replaceFileAtomic(target,'not-saved'),e=>e===noSpace);
    assert.equal(fs.readFileSync(target,'utf8'),'saved');
    assert.deepEqual(fs.readdirSync(folder),['state.json']);
    const normal=load('shared/storage/json-files.js',{fs});
    normal.replaceFileAtomic(target,'final');
    assert.equal(fs.readFileSync(target,'utf8'),'final');
    let renames=0;
    const transient=load('shared/storage/json-files.js',{fs:{...fs,
        renameSync(...args){if(++renames===1)throw fault('EBUSY');return fs.renameSync(...args);},
        copyFileSync(){throw fault('EACCES');},
    }});
    transient.replaceFileAtomic(target,'after-transient-lock');
    assert.equal(renames,2,'Retryable copy errors must preserve the rename retry');
    assert.equal(fs.readFileSync(target,'utf8'),'after-transient-lock');
    let finalWrites=0;
    const directFallback=load('shared/storage/json-files.js',{fs:{...fs,
        renameSync(){throw fault('EBUSY');},copyFileSync(){throw fault('EACCES');},
        writeFileSync(file,...args){if(file===target)finalWrites++;return fs.writeFileSync(file,...args);},
        unlinkSync(){throw fault('EPERM');},
    }});
    directFallback.replaceFileAtomic(target,'direct-fallback');
    assert.equal(finalWrites,1,'Retain the last-resort write, without duplicate attempts');
    assert.equal(fs.readFileSync(target,'utf8'),'direct-fallback');
    for(const entry of fs.readdirSync(folder)) if(entry.endsWith('.tmp'))fs.unlinkSync(path.join(folder,entry));
    const sqliteOverrides={
        '../../config':{backendConfig:{database:{path:path.join(folder,'fixture.db')}}},
        '../logging/logger':{logger:{info(){}}},
    };
    const sqlite=load('shared/db/sqlite.js',sqliteOverrides);
    let handles=[];
    try {
        handles=await Promise.all([sqlite.initializeSqliteDatabase(),sqlite.initializeSqliteDatabase()]);
        assert.equal(handles[0],handles[1],'Concurrent initialization must share the same database instance');
        assert.equal(sqlite.getSqliteDatabase(),handles[0]);
        sqlite.runSqliteTransaction(db=>db.exec('CREATE TABLE fixture(id INTEGER PRIMARY KEY, value TEXT); INSERT INTO fixture VALUES(1,\'saved\')'));
        assert.equal(sqlite.getSqliteDatabase().exec('SELECT value FROM fixture')[0].values[0][0],'saved');
        const bytes=fs.readFileSync(path.join(folder,'fixture.db'));
        const original=Buffer.from(bytes);
        const snapshot=sqlite.openSqliteSnapshot(bytes);
        try {snapshot.exec("UPDATE fixture SET value='snapshot-only'");} finally {snapshot.close();}
        assert(bytes.equals(original),'Opening/modifying a snapshot must preserve the supplied bytes');
        assert.equal(sqlite.getSqliteDatabase().exec('SELECT value FROM fixture')[0].values[0][0],'saved');
        sqlite.replaceSqliteSnapshot(bytes);
        handles=[]; // The replacement closes the previous database handle.
        assert(bytes.equals(original),'Replacing a snapshot must preserve caller-owned bytes');
        assert(fs.readFileSync(path.join(folder,'fixture.db')).equals(original),'Replacement must persist the exact supplied snapshot');
        assert.equal(sqlite.getSqliteDatabase().exec('SELECT value FROM fixture')[0].values[0][0],'saved');
    } finally {
        const current=sqlite.getSqliteDatabase();
        sqlite.closeSqliteDatabase();
        for(const handle of new Set(handles)) if(handle!==current)handle.close();
    }
    let failRead=true;
    const readFailure=fault('EACCES');
    const retry=load('shared/db/sqlite.js',{...sqliteOverrides,fs:{...fs,
        readFileSync(file,...args) {
            if(failRead && file===path.join(folder,'fixture.db')) {failRead=false;throw readFailure;}
            return fs.readFileSync(file,...args);
        },
    }});
    try {
        await assert.rejects(retry.initializeSqliteDatabase(),e=>e===readFailure);
        assert.throws(()=>retry.getSqliteDatabase(),e=>/not initialized/.test(e.message));
        const [left,right]=await Promise.all([retry.initializeSqliteDatabase(),retry.initializeSqliteDatabase()]);
        assert.equal(left,right,'Initialization must be retryable after I/O failure');
        assert.equal(left.exec('SELECT value FROM fixture')[0].values[0][0],'saved');
    } finally {retry.closeSqliteDatabase();}
    console.log('OK: partial writes, cleanup locks, rename retries, final write fallback, shared SQLite initialization/retry and immutable snapshot/restore buffers.');
} finally {fs.rmSync(folder,{recursive:true,force:true});}}
main().catch(error=>{console.error(error);process.exitCode=1;});
