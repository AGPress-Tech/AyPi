import { badRequest,HttpError } from '../../shared/http/errors';
import { getSqliteDatabase } from '../../shared/db/sqlite';
import { moldHours,moldWorkTypes,moldConclusionDate } from './model';
import { moldStore,listMoldEntities,listMoldRequests,listMoldTimes } from './service';

const yearNumber=(value:any)=>{const year=Number(value);if(!Number.isInteger(year)||year<1900||year>2200)throw badRequest('Anno non valido.');return year;};
export function moldAnnualSettings(value:any){moldStore.schema();const year=yearNumber(value),row=moldStore.rows('SELECT payload FROM mold_annual WHERE year=?',[year])[0];return row?JSON.parse(row.payload):{year,revision:0,designThreshold:null,mechanicalThreshold:null,frozen:null};}
export function buildMoldAnnual(value:any){
 const config=moldAnnualSettings(value);if(config.frozen)return {...config,report:config.frozen,isFrozen:true};
 const entities=listMoldEntities(),times=listMoldTimes().filter(x=>!x.voided),requests=listMoldRequests(),jobs:any[]=[],undated:any[]=[];
 for(const item of entities){
  if(item.constructionStatus==='closed'){const date=moldConclusionDate(item.constructionClosedDate,item.constructionClosedAt)||item.data.createdDate||'';
   const ownTimes=times.filter(t=>t.entityId===item.id&&!t.requestId),equipmentTimes=ownTimes.filter(t=>t.scope==='equipment');
   const job={id:'construction:'+item.id,entityId:item.id,code:item.code,parentCode:entities.find(x=>x.id===item.parentId)?.code||'',kind:item.parentId?'component':'mold',type:'construction',date,times:ownTimes.filter(t=>t.scope!=='equipment')};
   if(date.startsWith(String(config.year)+'-'))jobs.push(job);else if(!date)undated.push({code:item.code,type:'construction'});
   if(equipmentTimes.length){const equipmentDate=item.constructionClosedAt?date:equipmentTimes.find(t=>t.date)?.date||'';const equipmentJob={...job,id:'equipment:'+item.id,kind:'equipment',date:equipmentDate,times:equipmentTimes};if(equipmentDate.startsWith(String(config.year)+'-'))jobs.push(equipmentJob);else if(!equipmentDate)undated.push({code:item.code,type:'construction-equipment'});}
  }
 }
 for(const request of requests.filter(x=>x.status==='closed')){const item=entities.find(x=>x.id===request.entityId),date=moldConclusionDate(request.closedDate,request.closedAt);
  const job={id:request.id,entityId:request.entityId,code:item?.code||request.sourceCode||'',parentCode:entities.find(x=>x.id===item?.parentId)?.code||'',kind:item?.parentId?'component':'mold',type:request.type,date,times:times.filter(t=>t.requestId===request.id)};
  if(date.startsWith(String(config.year)+'-'))jobs.push(job);else if(!date)undated.push({code:job.code,type:job.type});
 }
 const records=jobs.map(job=>({...job,times:undefined,design:job.times.filter((t:any)=>['design','simulation','cam'].includes(t.phase)).reduce((n:number,t:any)=>n+(t.hours||0),0),mechanical:job.times.filter((t:any)=>['center','lathe','wire'].includes(t.phase)).reduce((n:number,t:any)=>n+(t.hours||0),0),equipment:job.times.filter((t:any)=>t.scope==='equipment').reduce((n:number,t:any)=>n+(t.hours||0),0),total:job.times.reduce((n:number,t:any)=>n+(t.hours||0),0),missing:!job.times.length||job.times.some((t:any)=>t.hours==null||!t.phase)}));
 const group=(subset:any[],field:string,threshold:number|null)=>{
  const bands=Array.from({length:3},()=>({count:0,hours:0,share:0}));const total=subset.reduce((n,row)=>n+row[field],0);
  if(threshold!=null)for(const row of subset){const index=row[field]<threshold?0:row[field]===threshold?1:2;bands[index].count++;bands[index].hours+=row[field];}
  for(const band of bands)band.share=total?band.hours/total:0;
  return {threshold,bands,total,media:threshold==null?null:bands.reduce((n,b)=>n+b.hours,0)/3};
 };
 const groups=moldWorkTypes.flatMap(([type,label])=>['mold','component','equipment'].map(kind=>{const subset=records.filter(x=>x.type===type&&x.kind===kind);return {type,label,kind,count:subset.length,uniqueElements:new Set(subset.map(x=>x.entityId)).size,design:group(subset,'design',config.designThreshold),mechanical:group(subset,'mechanical',config.mechanicalThreshold),equipmentHours:subset.reduce((n,x)=>n+x.equipment,0)};}));
 return {...config,isFrozen:false,report:{year:config.year,records,groups,timeEntries:jobs.flatMap(job=>job.times.map((time:any)=>({...time,jobType:job.type,code:job.code,parentCode:job.parentCode,closedDate:job.date}))),undated,missingHours:records.filter(x=>x.missing).length,computedAt:new Date().toISOString()}};
}
export function saveMoldAnnual(input:any,actor:string){return moldStore.mutation(actor,name=>{
 const before=moldAnnualSettings(input.year);moldStore.revision(before,input);
 if(before.frozen&&input.operation!=='reopen')throw new HttpError(409,'L’analisi annuale è congelata. Riaprirla esplicitamente per modificarla.');
 const next={...before,revision:before.revision+1};
 if(input.operation==='reopen'){next.frozen=null;next.frozenAt=null;next.frozenBy=null;}
 else {next.designThreshold=moldHours(input.designThreshold);next.mechanicalThreshold=moldHours(input.mechanicalThreshold);}
 const write=()=>getSqliteDatabase().run('INSERT INTO mold_annual(year,revision,payload) VALUES(?,?,?) ON CONFLICT(year) DO UPDATE SET revision=excluded.revision,payload=excluded.payload',[next.year,next.revision,JSON.stringify(next)]);
 write();
 if(input.operation==='freeze'){if(next.designThreshold==null||next.mechanicalThreshold==null)throw badRequest('Impostare le due soglie annuali prima di congelare l’analisi.');next.frozen=buildMoldAnnual(next.year).report;next.frozenAt=new Date().toISOString();next.frozenBy=name;write();}
 moldStore.event(null,null,name,'annual_'+(input.operation||'save'),before,next);return buildMoldAnnual(next.year);
});}
