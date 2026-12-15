import { getSqliteDatabase, runSqliteTransaction } from "../../shared/db/sqlite";
import { badRequest } from "../../shared/http/errors";
import { Project, text } from "./model";
export const AYPI_GIT_ID = "aypi-git";
const civil = (stamp: string) => new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome"}).format(new Date(stamp));

export function syncGitHistory(raw: any) {
    if (!Array.isArray(raw?.commits) || !raw.commits.length || raw.commits.length>20000) throw badRequest("Storico Git non valido.");
    const seen=new Set<string>();
    const commits=raw.commits.map((c:any)=>{
        if(!/^[a-f0-9]{40,64}$/.test(c?.hash||"") || seen.has(c.hash) || typeof c.date!=="string" || !/^\d{4}-\d\d-\d\dT/.test(c.date) || !Number.isFinite(Date.parse(c.date)))throw badRequest("Commit non valido o duplicato.");
        seen.add(c.hash);return {hash:c.hash,date:c.date,author:text(c.author,"Autore",1000),message:text(c.message,"Messaggio commit",200000)};
    }).sort((a:any,b:any)=>Date.parse(a.date)-Date.parse(b.date)||a.hash.localeCompare(b.hash));
    const db=getSqliteDatabase();
    const query=(sql:string,params:any[]=[])=>{const s=db.prepare(sql);try{s.bind(params);const result:any[]=[];while(s.step())result.push(s.getAsObject());return result;}finally{s.free();}};
    const existing=query("SELECT payload FROM work_planner_projects WHERE id=?",[AYPI_GIT_ID])[0];
    let entity:Project|undefined=existing?JSON.parse(existing.payload):undefined;
    const known=new Set(query("SELECT request_id FROM work_planner_events WHERE project_id=? AND request_id LIKE 'git-%'",[AYPI_GIT_ID]).map(r=>r.request_id));
    const fresh=commits.filter((c:any)=>!known.has("git-"+c.hash));
    if(!fresh.length)return {added:0,total:known.size};
    runSqliteTransaction(()=>{
        for(const commit of fresh){
            const stamp=new Date(commit.date).toISOString(),previous=entity||null,now=new Date().toISOString();
            entity={...(entity||{status:"In Corso",description:"Sviluppo del progetto AyPi",nextStep:"",progress:null,completedDate:"",dueDate:""}),id:AYPI_GIT_ID,title:"Aypi",subject:"AyPi",priority:"ALTA",revision:(entity?.revision||0)+1,createdDate:entity?.createdDate&&entity.createdDate<civil(stamp)?entity.createdDate:civil(stamp),updatedDate:entity?.updatedDate&&entity.updatedDate>civil(stamp)?entity.updatedDate:civil(stamp),recordedAt:entity?.recordedAt||now,modifiedAt:now,managed:"aypi-git"};
            db.run("INSERT INTO work_planner_projects VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload",[AYPI_GIT_ID,entity.revision,JSON.stringify(entity)]);
            const event={id:"git-"+commit.hash,projectId:AYPI_GIT_ID,revision:entity.revision,kind:"git",actor:commit.author,note:commit.message,recordedAt:stamp,importedAt:now,commit,previous,snapshot:entity};
            db.run("INSERT INTO work_planner_events VALUES (?,?,?,?,?)",[event.id,AYPI_GIT_ID,event.id,stamp,JSON.stringify(event)]);
        }
    });
    return {added:fresh.length,total:known.size+fresh.length};
}
