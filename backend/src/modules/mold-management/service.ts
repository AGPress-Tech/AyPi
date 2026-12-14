import { randomUUID } from "crypto";
import {
    getSqliteDatabase,
    runSqliteTransaction,
} from "../../shared/db/sqlite";
import { badRequest, HttpError, notFound } from "../../shared/http/errors";
import { ensureAgpressDailyBackup } from "../../shared/storage/agpress-backups";
import { loadWorkstationProfiles } from "../shared/repository";
import {
    moldEntityData,
    moldHours,
    moldPhases,
    moldPriorities,
    moldWorkTypes,
    text,
    validMoldDate,
} from "./model";

type Row = Record<string, any>;
function schema() {
    getSqliteDatabase().exec(`
 CREATE TABLE IF NOT EXISTS mold_entities(id TEXT PRIMARY KEY,parent_id TEXT,code TEXT NOT NULL,revision INTEGER NOT NULL,archived INTEGER NOT NULL DEFAULT 0,payload TEXT NOT NULL);
 CREATE UNIQUE INDEX IF NOT EXISTS mold_root_code ON mold_entities(code COLLATE NOCASE) WHERE parent_id IS NULL;
 CREATE UNIQUE INDEX IF NOT EXISTS mold_component_code ON mold_entities(parent_id,code COLLATE NOCASE) WHERE parent_id IS NOT NULL;
 CREATE TABLE IF NOT EXISTS mold_requests(id TEXT PRIMARY KEY,entity_id TEXT NOT NULL,status TEXT NOT NULL,revision INTEGER NOT NULL,payload TEXT NOT NULL);
 DROP INDEX IF EXISTS mold_one_open_request;
 CREATE INDEX IF NOT EXISTS mold_requests_entity_status ON mold_requests(entity_id,status);
 CREATE TABLE IF NOT EXISTS mold_times(id TEXT PRIMARY KEY,entity_id TEXT NOT NULL,request_id TEXT,revision INTEGER NOT NULL,voided INTEGER NOT NULL DEFAULT 0,payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS mold_events(id INTEGER PRIMARY KEY AUTOINCREMENT,entity_id TEXT,request_id TEXT,at TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS mold_settings(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS mold_annual(year INTEGER PRIMARY KEY,revision INTEGER NOT NULL,payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS mold_imports(id TEXT PRIMARY KEY,payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS mold_import_issues(id TEXT PRIMARY KEY,payload TEXT NOT NULL);
 `);
}
function rows(sql: string, args: any[] = []): Row[] {
    const query = getSqliteDatabase().prepare(sql);
    try {
        query.bind(args);
        const result: Row[] = [];
        while (query.step()) result.push(query.getAsObject());
        return result;
    } finally {
        query.free();
    }
}
const decode = (row: Row) => JSON.parse(row.payload);
function actorName(actor: unknown) {
    const name = text(actor, 200);
    if (!name || ["unknown", "guest"].includes(name))
        throw badRequest("Selezionare un dipendente.");
    return name;
}
function fail(message: string): never {
    throw badRequest(message);
}
function checked<T>(run: () => T): T {
    try {
        return run();
    } catch (error) {
        if (error instanceof HttpError) throw error;
        throw badRequest((error as Error).message);
    }
}
function mutation<T>(actor: unknown, run: (actor: string) => T): T {
    const name = actorName(actor);
    schema();
    ensureAgpressDailyBackup();
    return checked(() => runSqliteTransaction(() => run(name)));
}
function revision(item: any, input: any) {
    if (item.revision !== input.revision)
        throw new HttpError(
            409,
            "Dati modificati da un altro operatore. Aggiornare prima di salvare.",
        );
}
function event(
    entityId: string | null,
    requestId: string | null,
    actor: string,
    action: string,
    before: any,
    after: any,
) {
    getSqliteDatabase().run(
        "INSERT INTO mold_events(entity_id,request_id,at,actor,action,payload) VALUES(?,?,?,?,?,?)",
        [
            entityId,
            requestId,
            new Date().toISOString(),
            actor,
            action,
            JSON.stringify({ before, after }),
        ],
    );
}
export function listMoldEntities() {
    schema();
    return rows(
        "SELECT payload FROM mold_entities ORDER BY code COLLATE NOCASE",
    ).map(decode);
}
export function listMoldRequests() {
    schema();
    return rows("SELECT payload FROM mold_requests ORDER BY rowid DESC").map(
        decode,
    );
}
export function listMoldTimes() {
    schema();
    return rows("SELECT payload FROM mold_times ORDER BY rowid DESC").map(
        decode,
    );
}
function entity(id: string, active = true) {
    const value = rows("SELECT payload FROM mold_entities WHERE id=?", [id])[0];
    if (!value) throw notFound("Stampo o componente non trovato.");
    const result = decode(value);
    if (active && result.archived) fail("Elemento archiviato.");
    return result;
}
function request(id: string, active = false) {
    const value = rows("SELECT payload FROM mold_requests WHERE id=?", [id])[0];
    if (!value) throw notFound("Richiesta non trovata.");
    const result = decode(value);
    if (active && !["open", "in_progress"].includes(result.status))
        fail("La richiesta non è aperta.");
    return result;
}
function putEntity(item: any) {
    getSqliteDatabase().run(
        "INSERT INTO mold_entities(id,parent_id,code,revision,archived,payload) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET code=excluded.code,revision=excluded.revision,archived=excluded.archived,payload=excluded.payload",
        [
            item.id,
            item.parentId || null,
            item.code,
            item.revision,
            item.archived ? 1 : 0,
            JSON.stringify(item),
        ],
    );
}
function putRequest(item: any) {
    getSqliteDatabase().run(
        "INSERT INTO mold_requests(id,entity_id,status,revision,payload) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,revision=excluded.revision,payload=excluded.payload",
        [
            item.id,
            item.entityId,
            item.status,
            item.revision,
            JSON.stringify(item),
        ],
    );
}
export function saveMoldEntity(input: any, actor: string) {
    return mutation(actor, (name) => {
        if (!input || typeof input !== "object") fail("Scheda non valida.");
        const before = input.id ? entity(text(input.id), false) : null;
        if (before) revision(before, input);
        const parentId = before?.parentId ?? text(input.parentId, 100);
        if (parentId) {
            const parent = entity(parentId);
            if (parent.parentId)
                fail("Un componente deve appartenere a uno stampo.");
        }
        const code = text(input.code, 128).toUpperCase();
        if (!code) fail("Il codice è obbligatorio.");
        if (
            rows(
                "SELECT id FROM mold_entities WHERE code=? COLLATE NOCASE AND COALESCE(parent_id,'')=? AND id<>?",
                [code, parentId, before?.id || ""],
            ).length
        )
            fail(
                "Codice già presente. Non sono ammesse copie dello stesso elemento.",
            );
        const data = moldEntityData({ ...before?.data, ...input.data });
        const next = {
            ...before,
            id: before?.id || randomUUID(),
            parentId: parentId || "",
            code,
            data,
            revision: (before?.revision || 0) + 1,
            archived: before?.archived || false,
            updatedAt: new Date().toISOString(),
            updatedBy: name,
        };
        putEntity(next);
        event(
            next.id,
            null,
            name,
            before ? "entity_edit" : "entity_create",
            before,
            next,
        );
        if (input.constructionEntries !== undefined) {
            if (
                !Array.isArray(input.constructionEntries) ||
                input.constructionEntries.length > 6
            )
                fail("Registrazioni di sviluppo non valide.");
            const phases = new Set<string>();
            for (const entry of input.constructionEntries) {
                if (
                    !entry ||
                    !moldPhases.some(([key]) => key === entry.phase) ||
                    phases.has(entry.phase)
                )
                    fail("Fase di sviluppo non valida o ripetuta.");
                phases.add(entry.phase);
                saveTime(
                    {
                        phase: entry.phase,
                        hours: entry.hours,
                        date: entry.date,
                        clock: entry.clock,
                        notes: entry.notes,
                        entityId: next.id,
                        requestId: "",
                        scope: parentId ? "component" : "mold",
                    },
                    name,
                );
            }
        }
        if (input.constructionClosedDate !== undefined) {
            const date = validMoldDate(input.constructionClosedDate);
            if (date && date !== before?.constructionClosedDate) {
                const previous = { ...next };
                Object.assign(next, {
                    constructionStatus: "closed",
                    constructionClosedDate: date,
                    constructionClosedAt:
                        before?.constructionClosedAt ||
                        new Date().toISOString(),
                });
                putEntity(next);
                event(
                    next.id,
                    null,
                    name,
                    before?.constructionStatus === "closed"
                        ? "construction_date"
                        : "construction_close",
                    previous,
                    next,
                );
            }
        }
        return next;
    });
}
export function archiveMoldEntity(input: any, actor: string) {
    return mutation(actor, (name) => {
        const before = entity(text(input.id), false);
        revision(before, input);
        const ids = [
            before.id,
            ...listMoldEntities()
                .filter((x) => x.parentId === before.id)
                .map((x) => x.id),
        ];
        if (
            listMoldRequests().some(
                (x) =>
                    ids.includes(x.entityId) &&
                    ["open", "in_progress"].includes(x.status),
            )
        )
            fail("Chiudere o annullare prima le richieste aperte.");
        if (typeof input.archived !== "boolean")
            fail("Stato di archiviazione non valido.");
        const next = {
            ...before,
            archived: input.archived,
            revision: before.revision + 1,
            updatedAt: new Date().toISOString(),
            updatedBy: name,
        };
        putEntity(next);
        event(
            next.id,
            null,
            name,
            input.archived ? "entity_archive" : "entity_restore",
            before,
            next,
        );
        return next;
    });
}
export function saveMoldRequest(input: any, actor: string) {
    return mutation(actor, (name) => {
        const before = input.id ? request(text(input.id), true) : null;
        if (before) revision(before, input);
        const target = entity(before?.entityId || text(input.entityId, 100));
        if (target.parentId) entity(target.parentId);
        const type = text(input.type || before?.type, 30);
        if (
            !moldWorkTypes.some(
                ([key]) => key === type && key !== "construction",
            )
        )
            fail("Tipo di intervento non valido.");
        if (before && before.type !== type)
            fail("Annullare la richiesta prima di cambiarne il tipo.");
        const priority = text(input.priority, 30);
        if (priority && !moldPriorities.includes(priority))
            fail("Priorità non valida.");
        const at = new Date().toISOString(),
            next = {
                ...before,
                id: before?.id || randomUUID(),
                entityId: target.id,
                type,
                priority,
                notes: text(input.notes),
                status: before?.status || "open",
                revision: (before?.revision || 0) + 1,
                createdAt: before?.createdAt || at,
                createdBy: before?.createdBy || name,
                updatedAt: at,
                updatedBy: name,
            };
        putRequest(next);
        event(
            target.id,
            next.id,
            name,
            before ? "request_edit" : "request_create",
            before,
            next,
        );
        return next;
    });
}
export function solicitMoldRequest(input: any, actor: string) {
    return mutation(actor, (name) => {
        const target = request(text(input.id), true);
        event(target.entityId, target.id, name, "request_solicit", null, {
            note: text(input.note),
        });
        return target;
    });
}
export function saveMoldTime(input: any, actor: string) {
    return mutation(actor, (name) => saveTime(input, name));
}
function saveTime(input: any, name: string) {
    const before = input.id
        ? rows("SELECT payload FROM mold_times WHERE id=?", [text(input.id)])[0]
        : null;
    if (input.id && !before) throw notFound("Registrazione ore non trovata.");
    const old = before ? decode(before) : null;
    if (old) revision(old, input);
    const target = entity(old?.entityId || text(input.entityId, 100));
    if (target.parentId) entity(target.parentId);
    const requestId = old?.requestId ?? text(input.requestId, 100),
        work = requestId ? request(requestId, !old) : null;
    if (work && work.entityId !== target.id)
        fail("La richiesta appartiene a un altro elemento.");
    const phase = text(input.phase, 30);
    if (phase && !moldPhases.some(([key]) => key === phase))
        fail("Fase non valida.");
    const clock = text(input.clock, 30);
    if (clock && !["operator", "machine"].includes(clock))
        fail("Tipo di ore non valido.");
    if (!old && !requestId && target.constructionStatus === "closed")
        fail(
            "La costruzione è conclusa. Riaprirla prima di aggiungere altre ore.",
        );
    const scope = target.parentId
        ? "component"
        : input.scope === "equipment"
          ? "equipment"
          : "mold";
    const next = {
        ...old,
        id: old?.id || randomUUID(),
        entityId: target.id,
        requestId,
        phase,
        clock,
        scope,
        hours: moldHours(input.hours),
        date: validMoldDate(input.date),
        notes: text(input.notes),
        operator: old?.operator || name,
        revision: (old?.revision || 0) + 1,
        voided: old?.voided || false,
        updatedAt: new Date().toISOString(),
        updatedBy: name,
    };
    getSqliteDatabase().run(
        "INSERT INTO mold_times(id,entity_id,request_id,revision,voided,payload) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,voided=excluded.voided,payload=excluded.payload",
        [
            next.id,
            target.id,
            requestId || null,
            next.revision,
            next.voided ? 1 : 0,
            JSON.stringify(next),
        ],
    );
    if (work && work.status === "open")
        putRequest({
            ...work,
            status: "in_progress",
            revision: work.revision + 1,
            updatedAt: next.updatedAt,
            updatedBy: name,
        });
    event(
        target.id,
        requestId || null,
        name,
        old ? "time_edit" : "time_create",
        old,
        next,
    );
    return next;
}
export function voidMoldTime(input: any, actor: string) {
    return mutation(actor, (name) => {
        const row = rows("SELECT payload FROM mold_times WHERE id=?", [
            text(input.id),
        ])[0];
        if (!row) throw notFound("Registrazione non trovata.");
        const before = decode(row);
        revision(before, input);
        const after = {
            ...before,
            voided: true,
            revision: before.revision + 1,
            updatedAt: new Date().toISOString(),
            updatedBy: name,
        };
        getSqliteDatabase().run(
            "UPDATE mold_times SET voided=1,revision=?,payload=? WHERE id=?",
            [after.revision, JSON.stringify(after), after.id],
        );
        event(
            after.entityId,
            after.requestId || null,
            name,
            "time_void",
            before,
            after,
        );
        return after;
    });
}
export function closeMoldRequest(input: any, actor: string) {
    return mutation(actor, (name) => {
        const before = request(text(input.id), true);
        revision(before, input);
        if (!["closed", "cancelled"].includes(input.status))
            fail("Stato finale non valido.");
        const target = entity(before.entityId),
            changes = moldEntityData(input.changes || {});
        if (input.status === "closed" && Object.keys(changes).length) {
            const after = {
                ...target,
                data: { ...target.data, ...changes },
                revision: target.revision + 1,
                updatedAt: new Date().toISOString(),
                updatedBy: name,
            };
            putEntity(after);
            event(
                target.id,
                before.id,
                name,
                "intervention_updates",
                target,
                after,
            );
        }
        const after = {
            ...before,
            status: input.status,
            closedDate: validMoldDate(input.date),
            closeNotes: text(input.notes),
            closedAt: new Date().toISOString(),
            closedBy: name,
            revision: before.revision + 1,
            updatedAt: new Date().toISOString(),
            updatedBy: name,
        };
        putRequest(after);
        event(
            target.id,
            before.id,
            name,
            input.status === "closed" ? "request_close" : "request_cancel",
            before,
            after,
        );
        return after;
    });
}
export function reopenMoldRequest(input: any, actor: string) {
    return mutation(actor, (name) => {
        const before = request(text(input.id));
        revision(before, input);
        if (!["closed", "cancelled"].includes(before.status))
            fail("La richiesta è già aperta.");
        const target = entity(before.entityId);
        if (target.parentId) entity(target.parentId);
        const after = {
            ...before,
            status: "open",
            closedDate: "",
            closedAt: "",
            closedBy: "",
            revision: before.revision + 1,
            updatedAt: new Date().toISOString(),
            updatedBy: name,
        };
        putRequest(after);
        event(target.id, before.id, name, "request_reopen", before, after);
        return after;
    });
}
export function moldHistory(id: string) {
    schema();
    const target = entity(id, false),
        ids = target.parentId
            ? [id]
            : [
                  id,
                  ...listMoldEntities()
                      .filter((item) => item.parentId === id)
                      .map((item) => item.id),
              ];
    return rows(
        `SELECT * FROM mold_events WHERE entity_id IN (${ids.map(() => "?").join(",")}) ORDER BY id DESC`,
        ids,
    ).map((row) => ({
        ...row,
        ...JSON.parse(row.payload),
        payload: undefined,
    }));
}
export function moldTotals(entityId?: string) {
    const entities = listMoldEntities(),
        times = listMoldTimes().filter((x) => !x.voided),
        requests = new Map(listMoldRequests().map((x) => [x.id, x]));
    const totals = (id: string) => {
        const ids = [
                id,
                ...entities.filter((x) => x.parentId === id).map((x) => x.id),
            ],
            items = times.filter((t) => ids.includes(t.entityId)),
            byType: any = Object.fromEntries(
                moldWorkTypes.map(([key]) => [key, 0]),
            );
        for (const time of items)
            byType[
                time.requestId
                    ? requests.get(time.requestId)?.type || "unknown"
                    : "construction"
            ] += time.hours || 0;
        return {
            byType,
            lifetime: Object.values(byType).reduce(
                (sum: number, n: any) => sum + n,
                0,
            ),
            operator: items
                .filter((x) => x.clock === "operator")
                .reduce((n, x) => n + (x.hours || 0), 0),
            machine: items
                .filter((x) => x.clock === "machine")
                .reduce((n, x) => n + (x.hours || 0), 0),
            unclassified: items.filter(
                (x) => !x.phase || !x.clock || !x.date || x.hours == null,
            ).length,
        };
    };
    return entityId
        ? totals(entityId)
        : Object.fromEntries(
              entities.map((item) => [item.id, totals(item.id)]),
          );
}
export function moldNotificationSettings() {
    schema();
    const row = rows(
        "SELECT revision,payload FROM mold_settings WHERE id='notifications'",
    )[0];
    return row
        ? { ...decode(row), revision: row.revision }
        : { revision: 0, recipients: [] };
}
export function saveMoldNotificationSettings(input: any, actor: string) {
    return mutation(actor, (name) => {
        const before = moldNotificationSettings();
        revision(before, input);
        const profiles = (loadWorkstationProfiles() as any).profiles || [];
        if (
            !Array.isArray(input.recipients) ||
            input.recipients.some(
                (id: any) =>
                    typeof id !== "string" ||
                    !profiles.some((p: any) => p.id === id),
            )
        )
            fail("Selezionare postazioni esistenti.");
        const next = {
            revision: before.revision + 1,
            recipients: [...new Set(input.recipients)],
        };
        getSqliteDatabase().run(
            "INSERT INTO mold_settings(id,revision,payload) VALUES('notifications',?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload",
            [next.revision, JSON.stringify(next)],
        );
        event(null, null, name, "notification_settings", before, next);
        return next;
    });
}
export function moldNotifications(profileId: string) {
    schema();
    if (!moldNotificationSettings().recipients.includes(profileId))
        return { items: [], token: "" };
    const entities = new Map(listMoldEntities().map((x) => [x.id, x]));
    const items = listMoldRequests()
        .filter((x) => ["open", "in_progress"].includes(x.status))
        .map((item) => {
            const target = entities.get(item.entityId),
                solicits = rows(
                    "SELECT id,at,actor,payload FROM mold_events WHERE request_id=? AND action='request_solicit' ORDER BY id DESC",
                    [item.id],
                );
            return {
                ...item,
                code: target?.code || "",
                parentCode: entities.get(target?.parentId)?.code || "",
                solicits: solicits.map((row) => ({
                    ...row,
                    ...JSON.parse(row.payload).after,
                    payload: undefined,
                })),
            };
        })
        .sort(
            (a, b) =>
                (moldPriorities.indexOf(a.priority) < 0
                    ? 3
                    : moldPriorities.indexOf(a.priority)) -
                    (moldPriorities.indexOf(b.priority) < 0
                        ? 3
                        : moldPriorities.indexOf(b.priority)) ||
                b.solicits.length - a.solicits.length,
        );
    for (const issue of rows("SELECT payload FROM mold_import_issues")
        .map(decode)
        .filter((x) => x.type === "flags")) {
        const priority =
            moldPriorities.find((p) =>
                issue.raw.some((f: any) => f.priority === p),
            ) || "";
        items.push({
            id: "import-issue:" + issue.id,
            entityId: issue.entityId,
            revision: issue.raw.length,
            code: issue.code,
            parentCode: "",
            type: "legacy-flags",
            priority,
            status: "open",
            createdBy: "Importazione Excel",
            notes:
                issue.raw.length +
                " segnalazioni da attribuire a stampo e componenti. Aprire Verifiche importazione: " +
                issue.raw
                    .map(
                        (f: any) =>
                            (moldWorkTypes.find(
                                ([key]) => key === f.type,
                            )?.[1] || f.type) +
                            (f.notes ? " · " + f.notes : ""),
                    )
                    .join("; "),
            solicits: [],
        });
    }
    items.sort(
        (a, b) =>
            (moldPriorities.indexOf(a.priority) < 0
                ? 3
                : moldPriorities.indexOf(a.priority)) -
            (moldPriorities.indexOf(b.priority) < 0
                ? 3
                : moldPriorities.indexOf(b.priority)),
    );
    return {
        items,
        token: items
            .map((x) => `${x.id}:${x.revision}:${x.solicits[0]?.id || 0}`)
            .join("|"),
    };
}
export function moldSnapshot() {
    return {
        capabilities: { progressiveSheet: 1, moldFolders: 1, liveAnnual: 1 },
        entities: listMoldEntities(),
        requests: listMoldRequests(),
        times: listMoldTimes(),
        totals: moldTotals(),
        solicitCounts: Object.fromEntries(
            rows(
                "SELECT request_id,COUNT(*) AS total FROM mold_events WHERE action='request_solicit' GROUP BY request_id",
            ).map((row) => [row.request_id, row.total]),
        ),
        notificationSettings: moldNotificationSettings(),
        profiles: (loadWorkstationProfiles() as any).profiles || [],
        importIssues: rows("SELECT payload FROM mold_import_issues").map(
            decode,
        ),
    };
}
export function finishMoldConstruction(input: any, actor: string) {
    return mutation(actor, (name) => {
        const before = entity(text(input.id));
        revision(before, input);
        if (!["close", "reopen"].includes(input.operation))
            fail("Operazione non valida.");
        const next = {
            ...before,
            constructionStatus: input.operation === "close" ? "closed" : "open",
            constructionClosedDate:
                input.operation === "close" ? validMoldDate(input.date) : "",
            constructionClosedAt:
                input.operation === "close" ? new Date().toISOString() : "",
            revision: before.revision + 1,
            updatedBy: name,
            updatedAt: new Date().toISOString(),
        };
        putEntity(next);
        event(
            next.id,
            null,
            name,
            "construction_" + input.operation,
            before,
            next,
        );
        return next;
    });
}
/** Module-private storage helpers for annual snapshots and atomic Excel import. */
export const moldStore = {
    schema,
    rows,
    mutation,
    event,
    entity,
    putEntity,
    putRequest,
    decode,
    revision,
};
