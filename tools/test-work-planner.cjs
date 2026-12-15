// Isolated SQLite + HTTP; never opens the company workbook or production DB.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),XLSX=require('xlsx');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aypi-work-planner-'));
Object.assign(process.env,{AYPI_BACKEND_PROFILE:'dev',AYPI_DB_PATH:path.join(dir,'archive.db'),AYPI_LOG_DIR:dir});
const db=require('../backend-dist/shared/db/sqlite'),svc=require('../backend-dist/modules/work-planner/service'),model=require('../backend-dist/modules/work-planner/model');
const {parseWorkPlan}=require('../dist-ts/modules/work-planner/import');
const headers=['Priorit\u00e0','Lavoro','sbjct','Check','Info aggiuntive?','Creazione','Update','Completamento'];
function workbook(rows){const b=XLSX.utils.book_new();XLSX.utils.book_append_sheet(b,XLSX.utils.aoa_to_sheet([headers,...rows]),'Piano di Lavoro');return XLSX.write(b,{type:'buffer',bookType:'xlsx'});}
const row=['ALTA','Progetto con zeri 001','AyPi','In Corso','Nota originale',45657,45658,''];
const bytes=workbook([row,['MEDIA','Completato senza data','IT','Completato','','2026-12-15','','']]);
(async()=>{let server;try{
await db.initializeSqliteDatabase();
const parsed=parseWorkPlan(bytes,'fixture.xlsx');assert.equal(parsed.projects.length,2);assert.equal(parsed.warnings.length,1);assert.equal(parsed.projects[0].createdDate,'2024-12-31');assert.equal(parsed.projects[0].progress,null);assert.equal(parsed.projects[1].completedDate,'');
assert.throws(()=>parseWorkPlan(workbook([[...row.slice(0,3),'Sconosciuto',...row.slice(4)]]),'bad.xlsx'));
assert.throws(()=>parseWorkPlan(workbook([[...row.slice(0,5),'31/02/2026','','']]),'bad-date.xlsx'));
assert.throws(()=>model.validateProject({...parsed.projects[0],dueDate:'2026-99-99'}));
assert.throws(()=>model.validateProject({...parsed.projects[0],progress:101}));
const imported=svc.importWorkbook(parsed,'Admin Test');assert.equal(imported.count,2);assert.equal(svc.importWorkbook(parsed,'Admin Test').alreadyImported,true);assert.equal(svc.snapshot().projects.length,2);
assert.throws(()=>svc.importWorkbook({...parsed,hash:'a'.repeat(64)},'Admin'),e=>e.statusCode===409);
const p=svc.snapshot().projects.find(p=>p.title===row[1]),requestId=crypto.randomUUID();
const update={id:p.id,revision:p.revision,kind:'update',note:'Prima nota di avanzamento',requestId,project:{...p,progress:35,nextStep:'Collaudo',updatedDate:'2026-12-15'}};
const saved=svc.saveProject(update,'Admin Test').project;
assert.equal(saved.revision,2);assert.equal(svc.history(p.id).length,2);assert.equal(svc.history(p.id)[1].note,'Nota originale');
assert.equal(svc.saveProject(update,'Admin Test').duplicate,true);
assert.throws(()=>svc.saveProject({...update,note:'Dati diversi'},'Admin Test'),e=>e.statusCode===409);
assert.throws(()=>svc.saveProject({id:p.id,revision:1,kind:'update',note:'Concorrenza',requestId:crypto.randomUUID(),project:p},'Altro PC'),e=>e.statusCode===409);
assert.throws(()=>svc.saveProject({id:p.id,revision:2,kind:'update',note:'',requestId:crypto.randomUUID(),project:saved},'Admin Test'));
db.closeSqliteDatabase();await db.initializeSqliteDatabase();assert.equal(svc.snapshot().projects.find(x=>x.id===p.id).progress,35);assert.equal(svc.history(p.id).length,2);
const {analyticsService}=require('../backend-dist/modules/analytics/service');analyticsService.config=async()=>({accessPassword:'test-planner-secret'});
const {Router}=require('../backend-dist/shared/http/router'),{sendError}=require('../backend-dist/shared/http/response');const router=new Router();require('../backend-dist/modules/work-planner/routes').registerWorkPlannerRoutes(router);
server=http.createServer((req,res)=>router.handle(req,res).catch(e=>sendError(res,e)));await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/api/work-planner';
assert.equal((await fetch(url)).status,403);assert.equal((await fetch(url,{headers:{'x-aypi-theme':'bluearchive','x-aypi-admin-password':'wrong'}})).status,401);
const auth={'x-aypi-theme':'bluearchive','x-aypi-admin-password':'test-planner-secret','x-aypi-user':'Admin Test'};
const response=await fetch(url,{headers:auth});assert.equal(response.status,200);assert.equal((await response.json()).projects.length,2);assert.equal(response.headers.get('cache-control'),'no-store');
const hist=await fetch(url+'/projects/'+p.id+'/history',{headers:auth});assert.equal((await hist.json()).events.length,2);
console.log('OK: import atomic/idempotent, civil dates, missing dates, original notes, revisions/conflicts, immutable history, persistence after reopen and HTTP admin/theme access. '+dir);
}catch(e){console.error(e);process.exitCode=1;}finally{server?.close();db.closeSqliteDatabase();}})();
