import fs from "fs";
import path from "path";
import os from "os";
import { writeAttachmentData } from "../../shared/storage/upload-store";
import { randomUUID, createHash } from "crypto";
import {
    getSqliteDatabase,
    runSqliteTransaction,
} from "../../shared/db/sqlite";
import { ensureAgpressDailyBackup } from "../../shared/storage/agpress-backups";
import { HttpError, notFound } from "../../shared/http/errors";
import { analyticsService } from "../analytics/service";
import { validateMaintenancePreferences } from "../maintenance/preferences";
import {
    defaultSupplierSettings,
    validateSupplierSettings,
    validateEvaluation,
    supplierText,
    supplierDate,
    dimensions,
    SupplierSettings,
} from "./model";
type Entity = { id: string; revision: number; [key: string]: any };
const norm = (v: any) =>
    String(v || "")
        .normalize("NFKC")
        .trim()
        .toLocaleLowerCase("it")
        .replace(/\s+/g, " ");
function attachmentData(value: string) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "aypi-supplier-")),
        file = path.join(folder, "attachment");
    try {
        const size = writeAttachmentData(value, file);
        if (size > 20 * 1024 * 1024)
            throw Error("Il singolo allegato supera 20 MiB.");
        return fs.readFileSync(file).toString("base64");
    } finally {
        if (fs.existsSync(file)) fs.unlinkSync(file);
        fs.rmdirSync(folder);
    }
}
let directoryProvider = () => analyticsService.supplierDirectory(),
    directoryCache: any = null,
    directoryUntil = 0,
    directoryPending: Promise<any> | null = null;
export function setSupplierDirectoryProvider(provider: () => Promise<any>) {
    directoryProvider = provider;
    directoryCache = null;
    directoryUntil = 0;
}
async function directory(force = false) {
    if (!force && directoryCache && Date.now() < directoryUntil)
        return directoryCache;
    if (directoryPending) return directoryPending;
    directoryPending = directoryProvider()
        .then((value) => {
            directoryCache = value;
            directoryUntil = Date.now() + 300000;
            return value;
        })
        .finally(() => (directoryPending = null));
    return directoryPending;
}
function schema() {
    getSqliteDatabase().exec(
        `CREATE TABLE IF NOT EXISTS supplier_evaluation_entities(kind TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,deleted INTEGER NOT NULL DEFAULT 0,payload TEXT NOT NULL,PRIMARY KEY(kind,id));CREATE TABLE IF NOT EXISTS supplier_evaluation_attachments(id TEXT PRIMARY KEY,record_id TEXT NOT NULL,name TEXT NOT NULL,path TEXT,data TEXT,removed INTEGER NOT NULL DEFAULT 0);CREATE TABLE IF NOT EXISTS supplier_evaluation_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT,entity_id TEXT,actor TEXT,at TEXT,before_json TEXT,after_json TEXT);CREATE TABLE IF NOT EXISTS supplier_evaluation_meta(key TEXT PRIMARY KEY,payload TEXT NOT NULL);`,
    );
}
function stored(kind: string, id: string) {
    return getSqliteDatabase().exec(
        "SELECT revision,deleted,payload FROM supplier_evaluation_entities WHERE kind=? AND id=?",
        [kind, id],
    )?.[0]?.values?.[0];
}
function values(kind: string) {
    return (
        getSqliteDatabase().exec(
            "SELECT payload FROM supplier_evaluation_entities WHERE kind=? AND deleted=0",
            [kind],
        )?.[0]?.values || []
    ).map((r) => JSON.parse(String(r[0])));
}
function put(db: any, kind: string, item: any, deleted = 0) {
    db.exec(
        "INSERT INTO supplier_evaluation_entities(kind,id,revision,deleted,payload) VALUES(?,?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET revision=excluded.revision,deleted=excluded.deleted,payload=excluded.payload",
        [kind, item.id, item.revision, deleted, JSON.stringify(item)],
    );
}
function audit(
    db: any,
    kind: string,
    id: string,
    actor: string,
    before: any,
    after: any,
) {
    db.exec(
        "INSERT INTO supplier_evaluation_audit(kind,entity_id,actor,at,before_json,after_json) VALUES(?,?,?,?,?,?)",
        [
            kind,
            id,
            actor,
            new Date().toISOString(),
            before ? JSON.stringify(before) : null,
            after ? JSON.stringify(after) : null,
        ],
    );
}
function check(kind: string, id: string, revision: any) {
    const row = stored(kind, id);
    if (!row || row[1] || row[0] !== revision)
        throw new HttpError(
            409,
            "La scheda è stata modificata o eliminata da un altro operatore. Aggiorna i dati prima di salvare.",
        );
    return JSON.parse(String(row[2]));
}
export function supplierSettings(): SupplierSettings {
    schema();
    const row = stored("settings", "global");
    return row
        ? validateSupplierSettings(JSON.parse(String(row[2])))
        : defaultSupplierSettings();
}
function meta(key: string) {
    const row = getSqliteDatabase().exec(
        "SELECT payload FROM supplier_evaluation_meta WHERE key=?",
        [key],
    )?.[0]?.values?.[0];
    return row ? JSON.parse(String(row[0])) : null;
}
function setMeta(db: any, key: string, value: any) {
    db.exec(
        "INSERT INTO supplier_evaluation_meta(key,payload) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload",
        [key, JSON.stringify(value)],
    );
}
function catalog(erp: any[], profiles: any[]) {
    const all = new Map<string, any>(
        erp.map((s) => [
            "erp:" + s.code,
            {
                ...s,
                id: "erp:" + s.code,
                erpCode: s.code,
                criticality: "",
                notes: "",
                revision: 0,
                legacy: false,
            },
        ]),
    );
    for (const p of [...profiles].sort(
        (a, b) =>
            Number(a.id.startsWith("erp:")) - Number(b.id.startsWith("erp:")),
    )) {
        const id = p.erpCode ? "erp:" + p.erpCode : p.id,
            base = all.get(id) || {
                id,
                code: p.erpCode || "",
                name: p.name,
                legacy: true,
            };
        all.set(id, {
            ...base,
            profileId: p.id,
            revision: p.revision,
            criticality: p.criticality,
            notes: p.notes || "",
            legacyName: p.name,
            erpCode: p.erpCode || "",
            legacy: !erp.some((s) => "erp:" + s.code === id),
        });
    }
    return [...all.values()].sort((a, b) =>
        a.name.localeCompare(b.name, "it", { numeric: true }),
    );
}
export async function supplierSnapshot(force = false) {
    schema();
    let erp: any[] = [];
    let erpError = "",
        queriedAt = "";
    try {
        const result = await directory(force);
        erp = result.suppliers;
        queriedAt = result.queriedAt;
    } catch (error) {
        erp = directoryCache?.suppliers || [];
        erpError =
            "Elenco gestionale non aggiornato: " + (error as Error).message;
    }
    const profiles = values("profile"),
        suppliers = catalog(erp, profiles),
        aliases = new Map(
            profiles.map((p) => [p.id, p.erpCode ? "erp:" + p.erpCode : p.id]),
        );
    const attachments = (
        getSqliteDatabase().exec(
            "SELECT id,record_id,name,path FROM supplier_evaluation_attachments WHERE removed=0",
        )?.[0]?.values || []
    ).map((r) => ({ id: r[0], recordId: r[1], name: r[2], path: r[3] || "" }));
    const records = values("record").map((r) => ({
        ...r,
        supplierId: aliases.get(r.supplierId) || r.supplierId,
        attachmentIds: attachments
            .filter((a) => a.recordId === r.id)
            .map((a) => a.id),
    }));
    return {
        settings: supplierSettings(),
        suppliers,
        profiles,
        records,
        attachments,
        erpError,
        erpAvailable: !erpError,
        queriedAt,
        importInfo: meta("importInfo"),
    };
}
export async function saveSupplierRecord(input: any, actor: string) {
    schema();
    const settings = supplierSettings(),
        value = validateEvaluation(input, settings),
        snapshot = await supplierSnapshot();
    const supplier = snapshot.suppliers.find((s) => s.id === value.supplierId);
    if (!supplier) throw Error("Fornitore non trovato.");
    if (!input.id && (!snapshot.erpAvailable || supplier.legacy))
        throw Error(
            "Per nuove valutazioni selezionare un fornitore del gestionale aggiornato.",
        );
    const attachmentIds = Array.isArray(input.attachmentIds)
        ? input.attachmentIds
        : [];
    if (
        attachmentIds.some((id) => typeof id !== "string") ||
        attachmentIds.length > 50
    )
        throw Error("Elenco allegati non valido.");
    const added = Array.isArray(input.newAttachments)
        ? input.newAttachments
        : [];
    if (added.length + attachmentIds.length > 50)
        throw Error("Massimo 50 allegati.");
    const prepared = added.map((a) => {
        const name = supplierText(a.name, 255),
            network = supplierText(a.path, 2000),
            raw = typeof a.dataBase64 === "string" ? a.dataBase64 : "";
        if (
            !name ||
            (!network && !raw) ||
            (network && !network.startsWith("\\\\")) ||
            raw.length > 28 * 1024 * 1024 ||
            (raw &&
                !raw.startsWith("aypi-upload:") &&
                !/^[A-Za-z0-9+/]*={0,2}$/.test(raw))
        )
            throw Error("Allegato non valido o superiore a 20 MiB.");
        return {
            id: randomUUID(),
            name,
            path: network,
            data: raw ? attachmentData(raw) : "",
        };
    });
    ensureAgpressDailyBackup("auto", 30);
    const id = input.id ? supplierText(input.id, 200) : randomUUID();
    return runSqliteTransaction((db) => {
        const previous = input.id ? check("record", id, input.revision) : null;
        for (const attachmentId of attachmentIds) {
            const row = db.exec(
                "SELECT record_id FROM supplier_evaluation_attachments WHERE id=? AND removed=0",
                [attachmentId],
            )?.[0]?.values?.[0];
            if (!row || row[0] !== id)
                throw Error("Allegato non appartenente alla valutazione.");
        }
        db.exec(
            "UPDATE supplier_evaluation_attachments SET removed=1 WHERE record_id=?",
            [id],
        );
        for (const attachmentId of attachmentIds)
            db.exec(
                "UPDATE supplier_evaluation_attachments SET removed=0 WHERE id=?",
                [attachmentId],
            );
        for (const a of prepared)
            db.exec(
                "INSERT INTO supplier_evaluation_attachments(id,record_id,name,path,data) VALUES(?,?,?,?,?)",
                [a.id, id, a.name, a.path, a.data],
            );
        const originalProfile = previous
            ? values("profile").find((p) => p.id === previous.supplierId)
            : null;
        const storedSupplierId =
            originalProfile?.erpCode &&
            "erp:" + originalProfile.erpCode === value.supplierId
                ? previous.supplierId
                : value.supplierId;
        const now = new Date().toISOString(),
            next = {
                ...previous,
                ...value,
                supplierId: storedSupplierId,
                id,
                revision: (previous?.revision || 0) + 1,
                supplierName: supplier.name,
                attachmentIds: [...attachmentIds, ...prepared.map((a) => a.id)],
                createdAt: previous?.createdAt || now,
                createdBy: previous?.createdBy || actor,
                updatedAt: now,
                updatedBy: actor,
            };
        put(db, "record", next);
        audit(db, "record", id, actor, previous, next);
        return next;
    });
}
export function deleteSupplierRecord(input: any, actor: string) {
    schema();
    ensureAgpressDailyBackup("auto", 30);
    return runSqliteTransaction((db) => {
        const previous = check(
            "record",
            supplierText(input.id, 200),
            input.revision,
        );
        put(db, "record", { ...previous, revision: previous.revision + 1 }, 1);
        audit(db, "record", previous.id, actor, previous, null);
        return {};
    });
}
export async function saveSupplierProfile(input: any, actor: string) {
    schema();
    const settings = supplierSettings(),
        criticality = supplierText(input.criticality, 100);
    if (criticality && !settings.levels.some((l) => l.id === criticality))
        throw Error("Livello non valido.");
    const current = await supplierSnapshot();
    const id = supplierText(input.profileId || input.id, 200),
        known = current.suppliers.find(
            (s) => s.id === input.id || s.profileId === id,
        );
    if (!known) throw Error("Fornitore non trovato.");
    const erpCode = supplierText(input.erpCode, 128);
    if (
        erpCode &&
        !current.suppliers.some((s) => s.code === erpCode && !s.legacy)
    )
        throw Error("Collegamento gestionale non valido.");
    ensureAgpressDailyBackup("auto", 30);
    return runSqliteTransaction((db) => {
        const row = stored("profile", id),
            previous = row ? check("profile", id, input.revision) : null;
        if (!row && input.revision !== 0)
            throw new HttpError(
                409,
                "Classificazione aggiornata da un altro operatore.",
            );
        const next = {
            id,
            revision: (previous?.revision || 0) + 1,
            name: previous?.name || known.name,
            erpCode:
                erpCode ||
                (id.startsWith("legacy:")
                    ? ""
                    : !known.legacy
                      ? known.code
                      : ""),
            criticality,
            notes: supplierText(input.notes, 10000),
        };
        put(db, "profile", next);
        audit(db, "profile", id, actor, previous, next);
        return next;
    });
}
export function saveSupplierSettings(input: any, actor: string) {
    schema();
    const previous = supplierSettings(),
        value = validateSupplierSettings({
            ...input,
            criticalLevels:
                input?.criticalLevels === undefined
                    ? previous.criticalLevels
                    : input.criticalLevels,
        });
    if (value.revision !== previous.revision)
        throw new HttpError(
            409,
            "Configurazione modificata da un altro operatore.",
        );
    // Retire referenced labels instead of deleting or silently changing historical records.
    for (const p of values("profile"))
        if (p.criticality && !value.levels.some((l) => l.id === p.criticality))
            throw Error(
                "Un livello utilizzato non può essere eliminato: disattivalo.",
            );
    for (const r of values("record"))
        for (const d of dimensions)
            if (r[d] && !value.options[d].some((v) => v.id === r[d]))
                throw Error(
                    "Un esito utilizzato non può essere eliminato: disattivalo.",
                );
    const next = { ...value, id: "global", revision: previous.revision + 1 };
    ensureAgpressDailyBackup("auto", 30);
    runSqliteTransaction((db) => {
        put(db, "settings", next);
        audit(db, "settings", "global", actor, previous, next);
    });
    return next;
}
export function supplierAttachment(id: string) {
    schema();
    const row = getSqliteDatabase().exec(
        "SELECT record_id,name,path,data FROM supplier_evaluation_attachments WHERE id=? AND removed=0",
        [id],
    )?.[0]?.values?.[0];
    if (
        !row ||
        !stored("record", String(row[0])) ||
        stored("record", String(row[0]))![1]
    )
        throw notFound("Allegato non trovato.");
    return { name: row[1], path: row[2] || "", dataBase64: row[3] || "" };
}
export function supplierPreferences(actor: string, input?: any) {
    schema();
    const id = norm(actor),
        row = stored("preferences", id);
    if (input === undefined)
        return row
            ? JSON.parse(String(row[2]))
            : { workspace: undefined, filterPresets: [], columns: {} };
    if (!input || JSON.stringify(input).length > 500000)
        throw Error("Preferenze troppo estese.");
    const workspace = validateMaintenancePreferences({
        workspace: input.workspace,
    }).workspace;
    if (!Array.isArray(input.filterPresets) || input.filterPresets.length > 10)
        throw Error("Massimo 10 preset filtri.");
    const filterPresets = input.filterPresets.map((p) => {
        if (
            !p ||
            typeof p.name !== "string" ||
            !p.name.trim() ||
            p.name.length > 60 ||
            !p.filters ||
            JSON.stringify(p.filters).length > 50000
        )
            throw Error("Preset filtri non valido.");
        return { name: p.name.trim(), filters: p.filters };
    });
    const supplierWorkspace = validateMaintenancePreferences({
        workspace:
            input.supplierWorkspace === undefined
                ? row
                    ? JSON.parse(String(row[2])).supplierWorkspace
                    : undefined
                : input.supplierWorkspace,
    }).workspace;
    const columns: any = {};
    for (const [key, ids] of Object.entries(input.columns || {})) {
        if (
            !["records", "suppliers", "critical"].includes(key) ||
            !Array.isArray(ids) ||
            ids.some((id) => typeof id !== "string" || id.length > 100) ||
            ids.length > 100
        )
            throw Error("Colonne non valide.");
        columns[key] = ids;
    }
    const next = {
        id,
        revision: Number(row?.[0] || 0) + 1,
        workspace,
        supplierWorkspace,
        filterPresets,
        columns,
    };
    runSqliteTransaction((db) => put(db, "preferences", next));
    return next;
}
export function importSupplierSource(
    source: any,
    actor: string,
    apply: boolean,
    erp?: any[],
) {
    schema();
    if (
        source?.version !== 1 ||
        !Array.isArray(source.records) ||
        source.records.length > 100000 ||
        !Array.isArray(source.suppliers) ||
        source.suppliers.length > 100000
    )
        throw Error("Importazione Access non valida.");
    const settings = supplierSettings(),
        nameIndex = new Map<string, any[]>();
    for (const s of erp || [])
        nameIndex.set(norm(s.name), [
            ...(nameIndex.get(norm(s.name)) || []),
            s,
        ]);
    const supplierMap = new Map<string, string>(),
        profiles: any[] = [];
    const issues: string[] = [];
    for (const p of source.suppliers) {
        const matches = nameIndex.get(norm(p.name)) || [],
            code = erp
                ? matches.length === 1
                    ? matches[0].code
                    : ""
                : p.erpCode || "",
            id = code ? "erp:" + code : "legacy:" + p.id,
            level = settings.levels.find(
                (l) => norm(l.name) === norm(p.criticality),
            );
        supplierMap.set(norm(p.name), id);
        profiles.push({
            id,
            revision: 1,
            name: supplierText(p.name, 255),
            erpCode: code,
            criticality: level?.id || "",
            notes: "",
        });
    }
    for (const r of source.records)
        if (!supplierMap.has(norm(r.supplier))) {
            const name =
                    supplierText(r.supplier, 255) || "Fornitore non indicato",
                matches = nameIndex.get(norm(r.supplier)) || [],
                code = matches.length === 1 ? matches[0].code : "",
                id = code
                    ? "erp:" + code
                    : "legacy:orphan:" +
                      createHash("sha256")
                          .update(norm(r.supplier))
                          .digest("hex")
                          .slice(0, 20);
            supplierMap.set(norm(r.supplier), id);
            profiles.push({
                id,
                revision: 1,
                name,
                erpCode: code,
                criticality: "",
                notes: "Voce storica non presente nel catalogo Access: verificare il collegamento al gestionale.",
            });
            issues.push("Fornitore storico da verificare: " + name);
        }
    const records = source.records.map((r: any) => {
        let date = "";
        try {
            date = supplierDate(r.date);
        } catch {
            issues.push("Data da verificare, ID " + r.id);
        }
        const supplierId = supplierMap.get(norm(r.supplier));
        if (!supplierId) throw Error("Fornitore storico mancante, ID " + r.id);
        const grades = Object.fromEntries(
            dimensions.map((d) => {
                const value = settings.options[d].find(
                    (v) => norm(v.name) === norm(r[d]),
                );
                if (r[d] && !value)
                    issues.push("Esito sconosciuto, ID " + r.id);
                return [d, value?.id || ""];
            }),
        );
        return {
            id: "access:" + r.id,
            revision: 1,
            date,
            supplierId,
            supplierName: r.supplier,
            ...grades,
            ddt: supplierText(r.ddt, 255),
            notes: supplierText(r.notes, 20000),
            extra: supplierText(r.extra, 1000),
            attachmentIds: (source.attachments || [])
                .filter((a) => String(a.recordId) === String(r.id))
                .map((a) => "access:" + a.id),
            createdBy: actor,
            updatedBy: actor,
            createdAt: source.readAt || new Date().toISOString(),
            updatedAt: source.readAt || new Date().toISOString(),
            legacyId: String(r.id),
            legacyDate: r.date || "",
            legacyGrades: Object.fromEntries(
                dimensions.map((d) => [d, r[d] || ""]),
            ),
        };
    });
    const uniqueProfiles = new Map<string, any>();
    for (const p of profiles)
        if (
            !uniqueProfiles.has(p.id) ||
            (!uniqueProfiles.get(p.id).criticality && p.criticality)
        )
            uniqueProfiles.set(p.id, p);
    const pendingProfiles = [...uniqueProfiles.values()].filter(
        (p) => !stored("profile", p.id),
    );
    const pendingRecords = records.filter((r) => !stored("record", r.id));
    const differences = records
        .filter((r) => {
            const row = stored("record", r.id);
            if (!row || row[1]) return false;
            const current = JSON.parse(String(row[2]));
            return [
                "date",
                "ddt",
                "punctuality",
                "condition",
                "conformity",
                "notes",
                "extra",
            ].some((k) => current[k] !== r[k]);
        })
        .map((r) => {
            const current = JSON.parse(String(stored("record", r.id)![2]));
            return {
                id: r.id,
                ddt: r.ddt,
                supplier: r.supplierName,
                changes: [
                    "date",
                    "ddt",
                    "punctuality",
                    "condition",
                    "conformity",
                    "notes",
                    "extra",
                ]
                    .filter((k) => current[k] !== r[k])
                    .map((field) => ({
                        field,
                        existing: current[field] || "",
                        incoming: r[field] || "",
                    })),
            };
        });
    const pendingAttachments = (source.attachments || []).filter(
        (a) =>
            !getSqliteDatabase().exec(
                "SELECT id FROM supplier_evaluation_attachments WHERE id=?",
                ["access:" + a.id],
            )?.[0]?.values?.length &&
            stored("record", "access:" + a.recordId)?.[1] !== 1,
    );
    const report = {
        records: pendingRecords.length,
        profiles: pendingProfiles.length,
        attachments: pendingAttachments.length,
        differences,
        issues,
        readAt: source.readAt,
        unlinked: profiles.filter((p) => !p.erpCode).length,
    };
    if (apply) {
        ensureAgpressDailyBackup("auto", 30);
        runSqliteTransaction((db) => {
            for (const p of pendingProfiles) put(db, "profile", p);
            for (const r of pendingRecords) put(db, "record", r);
            for (const a of pendingAttachments) {
                if (
                    !a.name ||
                    typeof a.dataBase64 !== "string" ||
                    a.dataBase64.length > 28 * 1024 * 1024
                )
                    throw Error("Allegato storico non valido.");
                db.exec(
                    "INSERT INTO supplier_evaluation_attachments(id,record_id,name,path,data) VALUES(?,?,?,?,?)",
                    [
                        "access:" + a.id,
                        "access:" + a.recordId,
                        a.name,
                        "",
                        attachmentData(a.dataBase64),
                    ],
                );
            }
            if (!meta("importInfo")) {
                const firstSettings = {
                    ...settings,
                    rules: settings.rules.map((r) => ({
                        ...r,
                        count: Math.max(
                            1,
                            Math.trunc(
                                Number(
                                    source.config?.find(
                                        (c) => c.name === "LimiteSegnalazioni",
                                    )?.value,
                                ) || 3,
                            ),
                        ),
                    })),
                };
                put(db, "settings", { ...firstSettings, id: "global" });
            }
            setMeta(db, "importInfo", report);
            audit(db, "import", "access", actor, null, report);
        });
    }
    return report;
}
/** Startup prepares the schema only. Access import is an explicit operation in the module. */
export function initializeSupplierEvaluation() {
    schema();
}
export async function supplierImportPreview(source: any) {
    const erp = (await directory(true)).suppliers;
    return importSupplierSource(source, "", false, erp);
}
export async function supplierImportApply(source: any, actor: string) {
    const erp = (await directory()).suppliers;
    return importSupplierSource(source, actor, true, erp);
}
