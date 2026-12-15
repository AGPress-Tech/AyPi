const fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict'),{randomUUID}=require('crypto');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aypi-git-test-'));
Object.assign(process.env,{AYPI_BACKEND_PROFILE:'dev',AYPI_DB_PATH:path.join(dir,'backend-test.db'),AYPI_LOG_DIR:dir});
const db=require('../backend-dist/shared/db/sqlite'),svc=require('../backend-dist/modules/work-planner/service'),git=require('../backend-dist/modules/work-planner/git-history');
(async()=>{try{
await db.initializeSqliteDatabase();svc.snapshot();
const commits=await require('../dist-ts/modules/work-planner/git').readAypiCommits(path.resolve(__dirname,'..'));
assert(commits.length>0);assert.equal(new Set(commits.map(c=>c.hash)).size,commits.length);
assert.equal(git.syncGitHistory({commits}).added,commits.length);assert.equal(git.syncGitHistory({commits}).added,0);
let p=svc.snapshot().projects[0];assert.equal(p.title,'Aypi');assert.equal(p.priority,'ALTA');assert.equal(p.subject,'AyPi');
const history=svc.history(p.id),byHash=new Map(commits.map(c=>[c.hash,c]));assert.equal(history.length,commits.length);
assert.equal(svc.snapshot().activity.length,commits.length);assert(svc.snapshot().activity.every(e=>e.kind==='git'&&e.projectId==='aypi-git'));
for(const e of history){const c=byHash.get(e.commit.hash);assert.equal(e.recordedAt,new Date(c.date).toISOString());assert.equal(e.note,c.message);assert.equal(e.actor,c.author);}
const updated=svc.saveProject({id:p.id,revision:p.revision,kind:'update',requestId:randomUUID(),note:'Nota manuale',project:{...p,title:'Tentativo rinomina',priority:'BASSA',subject:'Altro'}},'Test').project;
assert.equal(updated.title,'Aypi');assert.equal(updated.priority,'ALTA');assert.equal(updated.subject,'AyPi');assert.equal(git.syncGitHistory({commits}).added,0);assert.equal(svc.history(p.id).length,commits.length+1);
const pref={version:1,layout:{expanded:true,hidden:[],charts:[]},presets:[]};svc.preferences('Test',pref);assert.deepEqual(svc.preferences('Test'),pref);assert.throws(()=>svc.preferences('Test',{bad:true}));
// Git project must not block the original Excel import.
svc.importWorkbook({hash:'a'.repeat(64),source:'fixture.xlsx',sheet:'Piano',projects:[{row:2,title:'Excel',subject:'IT',status:'Non Iniziato',priority:'MEDIA'}]},'Test');assert.equal(svc.snapshot().projects.length,2);
db.closeSqliteDatabase();await db.initializeSqliteDatabase();assert.equal(svc.history(p.id).length,commits.length+1);assert.deepEqual(svc.preferences('Test'),pref);
console.log('OK: '+commits.length+' actual Git commits, dates/messages/authors, deduplication, fixed fields, manual notes, Excel coexistence and backend preferences.');
}catch(e){console.error(e);process.exitCode=1;}finally{db.closeSqliteDatabase();assert.equal(path.dirname(dir),path.resolve(os.tmpdir()));fs.rmSync(dir,{recursive:true,force:true});}})();
