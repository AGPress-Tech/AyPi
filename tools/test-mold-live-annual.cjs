const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aypi-mold-live-'));
Object.assign(process.env,{AYPI_BACKEND_PROFILE:'dev',AYPI_DB_PATH:path.join(dir,'molds.db'),AYPI_FP_GENERAL_DIR:path.join(dir,'General'),AYPI_LOG_DIR:dir});
const db=require('../backend-dist/shared/db/sqlite'),service=require('../backend-dist/modules/mold-management/service'),annual=require('../backend-dist/modules/mold-management/annual'),model=require('../backend-dist/modules/mold-management/model');
(async()=>{try{
 await db.initializeSqliteDatabase();
 let settings=annual.saveMoldAnnual({year:2024,revision:0,designThreshold:30,mechanicalThreshold:35},'Tecnico');
 // Simulate an old frozen year; current results must ignore its obsolete snapshot.
 const stored={...settings,frozen:{records:[{code:'OBSOLETE'}],groups:[]},frozenAt:'2025-01-01',frozenBy:'Old operator'};
 db.getSqliteDatabase().run('UPDATE mold_annual SET payload=? WHERE year=?',[JSON.stringify(stored),2024]);
 const folder='\\\\Dl360\\pubbliche\\TECNICO\\Stampi\\Stampo 001 - disegni';
 let mold=service.saveMoldEntity({code:'LATE',data:{createdDate:'2024-02-01',folderPath:folder},constructionClosedDate:'2024-06-01',constructionEntries:[{phase:'design',hours:10,date:'2024-02-01'},{phase:'center',hours:20,date:'2024-02-02'}]},'Inserimento successivo');
 assert(mold.updatedAt>'2024');assert.equal(mold.data.folderPath,folder);assert.equal(mold.constructionStatus,'closed');
 let report=annual.buildMoldAnnual(2024);assert.equal(report.mode,'live');assert(!('frozen' in report)&&!('isFrozen' in report));assert(report.report.records.some(r=>r.code==='LATE'));assert(!report.report.records.some(r=>r.code==='OBSOLETE'));
 const group=r=>r.report.groups.find(g=>g.type==='construction'&&g.kind==='mold');assert.equal(group(report).design.average,10);assert.equal(group(report).mechanical.average,20);
 const time=service.listMoldTimes().find(t=>t.entityId===mold.id&&t.phase==='design');service.saveMoldTime({...time,hours:12},'Correzione');assert.equal(group(annual.buildMoldAnnual(2024)).design.average,12);
 // Correcting conclusion moves the job to its real year, never the entry timestamp.
 mold=service.saveMoldEntity({...mold,constructionClosedDate:'2023-12-31'},'Tecnico');assert(!annual.buildMoldAnnual(2024).report.records.some(r=>r.code==='LATE'));assert(annual.buildMoldAnnual(2023).report.records.some(r=>r.code==='LATE'));
 assert.throws(()=>service.saveMoldEntity({...mold,data:{folderPath:'C:\\bad'},constructionClosedDate:'2022-01-01'},'Tecnico'),/cartella di rete/);assert.equal(service.listMoldEntities()[0].constructionClosedDate,'2023-12-31');
 let open=service.saveMoldEntity({code:'IN-CORSO',data:{createdDate:'2024-03-01'},constructionEntries:[{phase:'cam',hours:3,date:'2024-03-02'}]},'Primo');
 assert(annual.buildMoldAnnual(2024).report.inProgress.records.some(r=>r.code==='IN-CORSO'));assert(!annual.buildMoldAnnual(2024).report.records.some(r=>r.code==='IN-CORSO'));
 service.saveMoldTime({entityId:open.id,phase:'cam',hours:2,date:'2024-03-03'},'Secondo');assert.equal(annual.buildMoldAnnual(2024).report.inProgress.records.find(r=>r.code==='IN-CORSO').design,5);
 open=service.finishMoldConstruction({...open,operation:'close',date:'2025-01-03'},'Tecnico');assert(!annual.buildMoldAnnual(2024).report.inProgress.records.some(r=>r.code==='IN-CORSO'));assert.equal(annual.buildMoldAnnual(2025).report.records.find(r=>r.code==='IN-CORSO').design,5);
 let work=service.saveMoldRequest({entityId:mold.id,type:'rework'},'Tecnico');service.saveMoldTime({entityId:mold.id,requestId:work.id,phase:'wire',hours:4,date:'2024-12-30'},'Tecnico');assert(annual.buildMoldAnnual(2024).report.inProgress.records.some(r=>r.id===work.id));work=service.listMoldRequests().find(r=>r.id===work.id);service.closeMoldRequest({...work,status:'closed',date:'2025-01-05'},'Tecnico');assert.equal(annual.buildMoldAnnual(2025).report.records.find(r=>r.id===work.id).mechanical,4);
 settings=annual.saveMoldAnnual({...annual.buildMoldAnnual(2024),designThreshold:31,mechanicalThreshold:36},'Tecnico');assert.equal(settings.designThreshold,31);assert.equal(annual.buildMoldAnnual(2025).designThreshold,null,'No invented thresholds in other years');
 for(const bad of ['C:\\folder','https://server/folder','\\\\server\\share\\..\\file','\\\\?\\C:\\test','\\\\server\\share\\bad\u0000'])assert.throws(()=>model.moldFolderPath(bad));
 assert.equal(model.moldFolderPath(folder+'\\'),folder);
 mold=service.saveMoldEntity({...mold,data:{folderPath:''}},'Tecnico');assert.equal(mold.data.folderPath,'');
 db.closeSqliteDatabase();await db.initializeSqliteDatabase();assert.equal(annual.buildMoldAnnual(2024).designThreshold,31);assert(annual.buildMoldAnnual(2023).report.records.some(r=>r.code==='LATE'));
 console.log('OK: live historical years despite obsolete frozen snapshots, late entries, conclusion correction, separate progressing work, annual means and thresholds, network folder validation/removal and persistence. '+dir);
}finally{db.closeSqliteDatabase();}})().catch(error=>{console.error(error);process.exitCode=1;});
