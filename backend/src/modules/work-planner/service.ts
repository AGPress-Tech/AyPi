import { createHash, randomUUID } from "crypto";
import { getSqliteDatabase, runSqliteTransaction } from "../../shared/db/sqlite";
import { badRequest, HttpError, notFound } from "../../shared/http/errors";
import { Project, text, validateProject } from "./model";

function schema() {
    getSqliteDatabase().exec(`CREATE TABLE IF NOT EXISTS work_planner_projects(id TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS work_planner_events(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES work_planner_projects(id), request_id TEXT NOT NULL UNIQUE, recorded_at TEXT NOT NULL, payload TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS work_planner_events_project ON work_planner_events(project_id,recorded_at);
        CREATE TABLE IF NOT EXISTS work_planner_imports(hash TEXT PRIMARY KEY, payload TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS work_planner_preferences(actor TEXT PRIMARY KEY, payload TEXT NOT NULL);`);
}
export function initializeWorkPlanner() { schema(); }
function rows(sql: string, params: any[] = []) {
    const stmt = getSqliteDatabase().prepare(sql);
    try { stmt.bind(params); const out: any[] = []; while (stmt.step()) out.push(stmt.getAsObject()); return out; } finally { stmt.free(); }
}
function project(id: string): Project {
    const row = rows("SELECT payload FROM work_planner_projects WHERE id=?", [id])[0];
    if (!row) throw notFound("Progetto non trovato.");
    return JSON.parse(row.payload);
}
function requestId(raw: any) {
    const value = text(raw?.requestId, "Identificativo operazione", 100);
    if (!/^[\w-]{16,100}$/.test(value)) throw badRequest("Identificativo operazione non valido.");
    return value;
}
function event(entity: Project, request: string, kind: string, actor: string, note: string, previous: Project | null, extra: any = {}) {
    const entry = { id: randomUUID(), projectId: entity.id, revision: entity.revision, kind, actor, note, recordedAt: new Date().toISOString(), previous, snapshot: entity, ...extra };
    getSqliteDatabase().run("INSERT INTO work_planner_events VALUES (?,?,?,?,?)", [entry.id, entity.id, request, entry.recordedAt, JSON.stringify(entry)]);
    return entry;
}
function put(entity: Project) {
    getSqliteDatabase().run("INSERT INTO work_planner_projects VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload", [entity.id, entity.revision, JSON.stringify(entity)]);
}
export function snapshot() {
    schema();
    const activity=rows("SELECT id,project_id,recorded_at,payload FROM work_planner_events").flatMap(r=>{
        const kind=JSON.parse(r.payload).kind;
        return ["git","update","edit"].includes(kind)?[{id:r.id,projectId:r.project_id,kind,at:r.recorded_at}]:[];
    });
    return { projects: rows("SELECT payload FROM work_planner_projects").map(r => JSON.parse(r.payload)), imports: rows("SELECT payload FROM work_planner_imports").map(r => JSON.parse(r.payload)), activity };
}
export function history(id: string) {
    schema(); project(id);
    return rows("SELECT payload FROM work_planner_events WHERE project_id=? ORDER BY recorded_at DESC,rowid DESC", [id]).map(r => JSON.parse(r.payload));
}
export function preferences(actor:string,value?:any) {
    schema();
    if(value===undefined)return rows("SELECT payload FROM work_planner_preferences WHERE actor=?",[actor]).map(r=>JSON.parse(r.payload))[0]||{version:1,layout:{expanded:false,hidden:[],charts:[]},presets:[]};
    const id=(s:any)=>typeof s==="string"&&/^[\w-]{1,100}$/.test(s);
    const layout=(v:any)=>v&&typeof v.expanded==="boolean"&&Array.isArray(v.hidden)&&v.hidden.length<=100&&v.hidden.every(id)&&Array.isArray(v.charts)&&v.charts.length<=12&&v.charts.every((c:any)=>c&&id(c.id)&&c.id.startsWith("custom-")&&id(c.source)&&typeof c.title==="string"&&c.title.trim()&&c.title.length<=100&&["bar","line","doughnut"].includes(c.kind)&&Number.isInteger(c.limit)&&c.limit>=3&&c.limit<=240&&typeof c.metric==="string"&&c.metric.length<=100);
    if(!value||value.version!==1||!layout(value.layout)||!Array.isArray(value.presets)||value.presets.length>100||!value.presets.every((p:any)=>p&&typeof p.name==="string"&&p.name.trim()&&p.name.length<=100&&layout(p.layout))||JSON.stringify(value).length>1000000)throw badRequest("Preferenze grafici non valide.");
    runSqliteTransaction(()=>getSqliteDatabase().run("INSERT INTO work_planner_preferences VALUES (?,?) ON CONFLICT(actor) DO UPDATE SET payload=excluded.payload",[actor,JSON.stringify(value)]));return value;
}
export function saveProject(raw: any, actor: string) {
    schema(); const key = requestId(raw), fields = validateProject(raw?.project), note = text(raw?.note ?? "", "Nota", 20000);
    if (!["edit", "update"].includes(raw.kind)) throw badRequest("Tipo di aggiornamento non valido.");
    const requestFingerprint = createHash("sha256").update(JSON.stringify([raw.id ?? null, raw.revision ?? null, raw.kind, fields, note])).digest("hex");
    const duplicate = rows("SELECT project_id,payload FROM work_planner_events WHERE request_id=?", [key])[0];
    if (duplicate) {
        if (JSON.parse(duplicate.payload).requestFingerprint !== requestFingerprint) throw new HttpError(409, "Identificativo operazione già usato con dati diversi. Ricaricare la scheda prima di riprovare.");
        if (raw.id && raw.id !== duplicate.project_id) throw badRequest("Operazione già usata per un altro progetto.");
        const e=JSON.parse(duplicate.payload);
        return { project: project(duplicate.project_id), duplicate: true, activity:{id:e.id,projectId:e.projectId,kind:e.kind,at:e.recordedAt} };
    }
    const previous = raw.id ? project(text(raw.id, "ID", 100)) : null;
    if (previous?.managed === "aypi-git") Object.assign(fields,{title:"Aypi",priority:"ALTA",subject:"AyPi"});
    if (previous && raw.revision !== previous.revision) throw new HttpError(409, "Il progetto è stato aggiornato da un'altra finestra o postazione. Ricarica prima di salvare; il testo inserito è conservato.");
    if (!previous && raw.kind === "update") throw badRequest("Creare il progetto prima di registrare aggiornamenti.");
    if (raw.kind === "update" && !note) throw badRequest("Scrivi una nota per l'aggiornamento.");
    const now = new Date().toISOString();
    const entity: Project = { ...fields, id: previous?.id || randomUUID(), revision: (previous?.revision || 0) + 1, recordedAt: previous?.recordedAt || now, modifiedAt: now, ...(previous?.origin ? {origin: previous.origin} : {}), ...(previous?.managed?{managed:previous.managed}:{}) };
    const e=runSqliteTransaction(() => { put(entity); return event(entity, key, previous ? (raw.kind === "update" ? "update" : "edit") : "create", actor, note, previous, {requestFingerprint}); });
    return { project: entity, activity:{id:e.id,projectId:e.projectId,kind:e.kind,at:e.recordedAt} };
}
export function importWorkbook(raw: any, actor: string) {
    schema();
    if (!raw || !/^[a-f0-9]{64}$/.test(raw.hash || "") || !Array.isArray(raw.projects) || raw.projects.length < 1 || raw.projects.length > 2000) throw badRequest("Importazione non valida.");
    const existing = rows("SELECT payload FROM work_planner_imports WHERE hash=?", [raw.hash])[0];
    if (existing) return { ...JSON.parse(existing.payload), alreadyImported: true };
    if (rows("SELECT id FROM work_planner_projects WHERE id<>'aypi-git' LIMIT 1").length) throw new HttpError(409, "L'importazione iniziale richiede un archivio vuoto. I progetti esistenti non vengono sovrascritti.");
    const source = text(raw.source, "Fonte", 1000), sheet = text(raw.sheet, "Foglio", 200);
    const seen = new Set<number>();
    const projects = raw.projects.map((p: any) => {
        if (!Number.isSafeInteger(p.row) || p.row < 2 || seen.has(p.row)) throw badRequest("Riga di origine non valida o duplicata.");
        seen.add(p.row);
        return { fields: validateProject(p), row: p.row, original: p.original };
    });
    const meta = { hash: raw.hash, source, sheet, count: projects.length, importedAt: new Date().toISOString(), actor, warnings: Array.isArray(raw.warnings) ? raw.warnings.map((w: any) => text(w, "Avvertenza", 2000)) : [] };
    runSqliteTransaction(() => {
        for (const p of projects) {
            const entity: Project = { ...p.fields, id: randomUUID(), revision: 1, recordedAt: meta.importedAt, modifiedAt: meta.importedAt, origin: { sheet, row: p.row, hash: raw.hash } };
            put(entity); event(entity, `import-${raw.hash}-${p.row}`, "import", actor, entity.description, null, { original: p.original ?? null, source });
        }
        getSqliteDatabase().run("INSERT INTO work_planner_imports VALUES (?,?)", [meta.hash, JSON.stringify(meta)]);
    });
    return meta;
}
