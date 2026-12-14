import crypto from "crypto";
import fs from "fs";
import path from "path";
import { backendConfig } from "../../config";
import {
    getSqliteDatabase,
    runSqliteTransaction,
} from "../../shared/db/sqlite";
import { badRequest, HttpError, notFound } from "../../shared/http/errors";
import { ensureAgpressDailyBackup } from "../../shared/storage/agpress-backups";
import { cleanInstructionHtml } from "./content";
import { normalizeQualityPageLayout } from "./page-layout-model";

function cleanPageLayout(value: any) {
    try {
        return normalizeQualityPageLayout(value);
    } catch (error) {
        throw badRequest((error as Error).message);
    }
}
export const documentFields = [
    "code",
    "title",
    "category",
    "edition",
    "date",
    "issuedBy",
    "approvedBy",
    "inUse",
    "notes",
    "source",
    "destinationType",
    "destinationValue",
    "instructionHtml",
    "pageLayout",
];
function cleanInUse(value: any): boolean {
    if (value === undefined) return true;
    if (typeof value !== "boolean")
        throw badRequest("Lo stato In uso deve essere una spunta valida.");
    return value;
}
export function withQualityDestination(item: any) {
    item = { ...item, inUse: cleanInUse(item.inUse) };
    // Historical records remain intact; the removed destination is no longer actionable.
    if (item.destinationType === "planned")
        return {
            ...item,
            destinationType: "none",
            destinationValue: "",
            instructionHtml: cleanInstructionHtml(item.instructionHtml),
            pageLayout: cleanPageLayout(item.pageLayout),
        };
    const defaults: Record<string, [string, string]> = {
        "M02-6": ["module", "maintenance"],
        "M03-6": ["module", "maintenance"],
        "M08-7": ["module", "processing-cycles"],
        "IL54-7": ["instruction", ""],
    };
    const fallback = defaults[item.code] || ["none", ""];
    return {
        ...item,
        destinationType: item.destinationType || fallback[0],
        destinationValue: item.destinationType
            ? item.destinationValue || ""
            : fallback[1],
        instructionHtml: cleanInstructionHtml(item.instructionHtml),
        pageLayout: cleanPageLayout(item.pageLayout),
    };
}
const clean = (value: any) => {
    if (value == null) return "";
    if (
        !["string", "number"].includes(typeof value) ||
        String(value).length > 10000
    )
        throw badRequest("Campo non valido.");
    return String(value).trim();
};
function schema() {
    getSqliteDatabase()
        .exec(`CREATE TABLE IF NOT EXISTS quality_documents(id TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload_json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS quality_document_audit(id INTEGER PRIMARY KEY AUTOINCREMENT, document_id TEXT NOT NULL, payload_json TEXT NOT NULL);`);
}
export function listQualityDocuments() {
    schema();
    return (
        getSqliteDatabase().exec(
            "SELECT payload_json FROM quality_documents",
        )?.[0]?.values || []
    )
        .map((row) => withQualityDestination(JSON.parse(String(row[0]))))
        .sort(
            (a, b) =>
                a.code.localeCompare(b.code, "it", { numeric: true }) ||
                a.title.localeCompare(b.title, "it"),
        );
}
export function qualityHistory(id: string) {
    schema();
    return (
        getSqliteDatabase().exec(
            "SELECT payload_json FROM quality_document_audit WHERE document_id=? ORDER BY id DESC",
            [id],
        )?.[0]?.values || []
    ).map((row, index, rows) => ({
        ...JSON.parse(String(row[0])),
        version: rows.length - index - 1,
    }));
}
/** Explicit, one-time cleanup of setup history. Never runs as an automatic migration. */
export function resetQualitySetupHistory(actor: string) {
    actor = actorName(actor);
    schema();
    const db = getSqliteDatabase(),
        operation = "quality-import-baseline-2026-12-02";
    db.exec(
        "CREATE TABLE IF NOT EXISTS quality_document_history_resets(operation TEXT PRIMARY KEY,payload_json TEXT NOT NULL)",
    );
    const completed = db.exec(
        "SELECT payload_json FROM quality_document_history_resets WHERE operation=?",
        [operation],
    )?.[0]?.values[0]?.[0];
    if (completed)
        return { ...JSON.parse(String(completed)), alreadyApplied: true };
    const documents = (
        db.exec("SELECT payload_json FROM quality_documents ORDER BY id")?.[0]
            ?.values || []
    ).map((row) => JSON.parse(String(row[0])));
    if (!documents.length)
        throw badRequest(
            "Nessun documento importato: la pulizia non è applicabile.",
        );
    const audit =
        db.exec(
            "SELECT id,document_id,payload_json FROM quality_document_audit ORDER BY id",
        )?.[0]?.values || [];
    const at = new Date().toISOString(),
        folder = path.join(
            path.dirname(backendConfig.database.path),
            "quality-history-backups",
        );
    fs.mkdirSync(folder, { recursive: true });
    const backupPath = path.join(
        folder,
        `${operation}-${crypto.randomUUID()}.json`,
    );
    // The cleanup must fail before deleting anything if its dedicated recovery copy cannot be written.
    fs.writeFileSync(
        backupPath,
        JSON.stringify({ operation, actor, at, documents, audit }, null, 2),
        { encoding: "utf8", flag: "wx" },
    );
    return runSqliteTransaction(() => {
        db.exec("DELETE FROM quality_document_audit");
        for (const item of documents)
            db.exec(
                "INSERT INTO quality_document_audit(document_id,payload_json) VALUES(?,?)",
                [
                    item.id,
                    JSON.stringify({
                        action: "baseline",
                        actor,
                        at,
                        description:
                            "Punto 0: importazione e configurazione iniziale",
                        reason: "Pulizia degli storici precedenti all'avvio operativo",
                        before: null,
                        after: item,
                    }),
                ],
            );
        const result = {
            documents: documents.length,
            removedRevisions: audit.length,
            baselineAt: at,
            backupPath,
        };
        db.exec(
            "INSERT INTO quality_document_history_resets(operation,payload_json) VALUES(?,?)",
            [operation, JSON.stringify(result)],
        );
        return { ...result, alreadyApplied: false };
    });
}
function normalize(input: any) {
    if (!input || typeof input !== "object")
        throw badRequest("Documento non valido.");
    if (input.destinationType === "planned")
        throw badRequest("Tipo di collegamento non valido.");
    const next: any = Object.fromEntries(
        documentFields.map((key) => [
            key,
            key === "inUse"
                ? cleanInUse(input[key])
                : key === "instructionHtml"
                  ? cleanInstructionHtml(input[key])
                  : key === "pageLayout"
                    ? cleanPageLayout(input[key])
                    : clean(input[key]),
        ]),
    );
    next.code = next.code.toUpperCase().replace(/\s+/g, "");
    Object.assign(
        next,
        withQualityDestination({
            ...next,
            destinationType: input.destinationType,
        }),
    );
    if (
        !["none", "network", "module", "instruction"].includes(
            next.destinationType,
        )
    )
        throw badRequest("Tipo di collegamento non valido.");
    if (
        next.destinationType === "network" &&
        (!/^\\\\[^\\/\s]+\\[^\\/]+/.test(next.destinationValue) ||
            /[\x00-\x1f<>"|?*]/.test(next.destinationValue))
    )
        throw badRequest(
            "Inserire un percorso di rete UNC valido (\\\\server\\cartella\\file).",
        );
    if (
        next.destinationType === "module" &&
        !/^[a-z][a-z0-9-]{0,79}$/.test(next.destinationValue)
    )
        throw badRequest("Selezionare un modulo interno valido.");
    if (["none", "instruction"].includes(next.destinationType))
        next.destinationValue = "";
    if (!next.code || !next.title || !next.category)
        throw badRequest("Codice, denominazione e tipologia sono obbligatori.");
    if (
        next.date &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(next.date) ||
            !Number.isFinite(Date.parse(next.date)) ||
            new Date(next.date).toISOString().slice(0, 10) !== next.date)
    )
        throw badRequest("Data di emissione non valida.");
    return next;
}
function actorName(actor: string) {
    if (!actor?.trim() || ["unknown", "guest"].includes(actor))
        throw badRequest("Selezionare un operatore.");
    return actor.trim();
}
function write(input: any, actor: string, action: string, correction = false) {
    if (!input || typeof input !== "object" || Array.isArray(input))
        throw badRequest("Documento non valido.");
    const db = getSqliteDatabase(),
        id = clean(input.id) || crypto.randomUUID();
    const previous = listQualityDocuments().find((item) => item.id === id);
    if (input.id && !previous) throw notFound("Documento non trovato.");
    if (correction && !previous)
        throw badRequest(
            "Le correzioni amministrative riguardano documenti già esistenti.",
        );
    if (!previous && ["archive", "restore"].includes(action))
        throw badRequest("Selezionare un documento esistente.");
    if (previous && previous.revision !== input.revision)
        throw new HttpError(
            409,
            "Documento modificato da un altro operatore. Aggiornare i dati prima di riprovare.",
        );
    if (previous?.archived && action !== "restore")
        throw badRequest("Il documento è archiviato.");
    if (previous && !previous.archived && action === "restore")
        throw badRequest("Il documento è già attivo.");
    const description = clean(input.description),
        reason = clean(input.reason);
    const value =
        action === "archive" || action === "restore"
            ? Object.fromEntries(documentFields.map((k) => [k, previous[k]]))
            : normalize({ ...previous, ...input });
    if (previous && value.code !== previous.code && !correction)
        throw badRequest(
            "Il codice identifica il documento e non può essere cambiato.",
        );
    if (
        ((!previous && action !== "import") || correction) &&
        listQualityDocuments().some(
            (item) =>
                item.id !== id &&
                item.code === value.code &&
                item.title === value.title,
        )
    )
        throw badRequest("Documento già presente.");
    const now = new Date().toISOString();
    const next = {
        ...value,
        id,
        revision: (previous?.revision || 0) + 1,
        archived: action === "archive",
        updatedAt: now,
        updatedBy: actor,
    };
    db.exec(
        "INSERT INTO quality_documents(id,revision,payload_json) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,payload_json=excluded.payload_json",
        [id, next.revision, JSON.stringify(next)],
    );
    if (!correction)
        db.exec(
            "INSERT INTO quality_document_audit(document_id,payload_json) VALUES(?,?)",
            [
                id,
                JSON.stringify({
                    action,
                    actor,
                    at: now,
                    description,
                    reason,
                    before: previous || null,
                    after: next,
                }),
            ],
        );
    return next;
}
export function saveQualityDocument(
    input: any,
    actor: string,
    action = "save",
) {
    actor = actorName(actor);
    if (!["save", "archive", "restore"].includes(action))
        throw badRequest("Operazione non valida.");
    schema();
    ensureAgpressDailyBackup("auto", 30);
    return runSqliteTransaction(() => write(input, actor, action));
}
/** Called only by the password-protected correction endpoint. Existing history is untouched. */
export function correctQualityDocument(input: any, actor: string) {
    actor = actorName(actor);
    schema();
    ensureAgpressDailyBackup("auto", 30);
    return runSqliteTransaction(() => write(input, actor, "save", true));
}
export function importQualityDocuments(input: any, actor: string) {
    actor = actorName(actor);
    schema();
    if (
        !Array.isArray(input?.items) ||
        !input.items.length ||
        input.items.length > 2000
    )
        throw badRequest("Elenco di importazione non valido.");
    if (!clean(input.reason))
        throw badRequest("Motivazione di importazione obbligatoria.");
    ensureAgpressDailyBackup("auto", 30);
    return runSqliteTransaction(() => {
        let imported = 0,
            skipped = 0;
        for (const raw of input.items) {
            const item = normalize(raw);
            if (
                listQualityDocuments().some(
                    (v) => v.code === item.code && v.title === item.title,
                )
            ) {
                skipped++;
                continue;
            }
            write(
                {
                    ...item,
                    description: "Importazione iniziale da elenco documentale",
                    reason: input.reason,
                },
                actor,
                "import",
            );
            imported++;
        }
        return { imported, skipped };
    });
}
export function qualityFooter(code: string) {
    const matches = listQualityDocuments().filter(
        (item) => item.code === code.toUpperCase() && !item.archived,
    );
    if (matches.length !== 1)
        throw badRequest(
            matches.length
                ? "Codice documentale ambiguo: verificare il registro Qualità."
                : "Documento assente o archiviato: completare il registro Qualità.",
        );
    const item = matches[0];
    if (
        ![item.edition, item.date, item.issuedBy, item.approvedBy].every(
            Boolean,
        )
    )
        throw badRequest(
            "Completare edizione, data, emissione e approvazione nel registro Qualità prima di stampare.",
        );
    return item;
}
export function loadQualityDocument(id: string) {
    const item = listQualityDocuments().find((item) => item.id === id);
    if (!item || item.archived)
        throw notFound("Documento assente o archiviato.");
    return item;
}
export function loadQualityInstruction(code: string) {
    const matches = listQualityDocuments().filter(
        (item) =>
            item.code === code.toUpperCase() &&
            !item.archived &&
            item.destinationType === "instruction",
    );
    if (matches.length !== 1)
        throw badRequest(
            matches.length
                ? "Codice istruzione ambiguo nel registro Qualità."
                : "Istruzione assente, archiviata o non configurata come istruzione scritta.",
        );
    return matches[0];
}
