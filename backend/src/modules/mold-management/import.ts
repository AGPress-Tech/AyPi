import { randomUUID, createHash } from "crypto";
import { getSqliteDatabase } from "../../shared/db/sqlite";
import { badRequest } from "../../shared/http/errors";
import { moldStore, listMoldEntities } from "./service";
import {
    moldEntityData,
    moldHours,
    moldPriorities,
    text,
    validMoldDate,
} from "./model";

function attachOperation(row: any, entity: any, actor: string) {
    if (!["modification", "rework", "reconstruction"].includes(row.type))
        throw badRequest("Tipo storico non valido.");
    const id = randomUUID(),
        date = validMoldDate(row.date),
        work = {
            id,
            entityId: entity.id,
            type: row.type,
            priority: "",
            status: "closed",
            revision: 1,
            notes: text(row.notes),
            closedDate: date,
            closedAt: "",
            closedBy: text(row.operator) || actor,
            createdAt: "",
            createdBy: text(row.operator) || actor,
            source: row.source,
            sourceCode: row.code,
        };
    moldStore.putRequest(work);
    for (const value of row.hours || []) {
        const item = {
            id: randomUUID(),
            entityId: entity.id,
            requestId: id,
            phase: text(value.phase),
            hours: moldHours(value.hours),
            clock: "",
            scope: entity.parentId ? "component" : "mold",
            date,
            operator: text(row.operator) || actor,
            notes: "",
            revision: 1,
            voided: false,
            source: row.source,
        };
        getSqliteDatabase().run(
            "INSERT INTO mold_times(id,entity_id,request_id,revision,payload) VALUES(?,?,?,?,?)",
            [item.id, item.entityId, id, 1, JSON.stringify(item)],
        );
    }
    return work;
}
export function importMoldWorkbook(input: any, actor: string) {
    return moldStore.mutation(actor, (name) => {
        if (
            !Array.isArray(input?.entities) ||
            !Array.isArray(input?.operations) ||
            input.entities.length > 10000 ||
            input.operations.length > 20000 ||
            !input.source?.sha256
        )
            throw badRequest("Anteprima di importazione non valida.");
        const db = getSqliteDatabase(),
            sourceFile = text(input.source.file),
            sourceId = createHash("sha256")
                .update(sourceFile.toLowerCase())
                .digest("hex"),
            existing = new Map(
                listMoldEntities()
                    .filter((x) => !x.parentId)
                    .map((x) => [x.code, x]),
            );
        let imported = 0,
            skipped = 0,
            issues = 0,
            operations = 0;
        const previousSource = moldStore.rows(
            "SELECT payload FROM mold_imports WHERE id LIKE ? LIMIT 1",
            [sourceId + ":%"],
        )[0];
        if (
            previousSource &&
            JSON.parse(previousSource.payload).source?.sha256 !==
                input.source.sha256
        )
            throw badRequest(
                "Il file Excel è cambiato dopo l’importazione iniziale. Nessun dato modificato: confrontare la nuova versione prima di un’ulteriore importazione.",
            );
        const issue = (id: string, data: any) => {
            db.run(
                "INSERT INTO mold_import_issues(id,payload) VALUES(?,?) ON CONFLICT(id) DO NOTHING",
                [id, JSON.stringify({ id, ...data })],
            );
            issues++;
        };
        const marked = (key: string) =>
            moldStore.rows("SELECT id FROM mold_imports WHERE id=?", [
                sourceId + ":" + key,
            ]).length > 0;
        const mark = (key: string) =>
            db.run("INSERT INTO mold_imports(id,payload) VALUES(?,?)", [
                sourceId + ":" + key,
                JSON.stringify({
                    at: new Date().toISOString(),
                    actor: name,
                    source: input.source,
                }),
            ]);
        for (const row of input.entities) {
            const key = text(row.source?.key, 100),
                code = text(row.code, 128).toUpperCase();
            if (!code || !key)
                throw badRequest("Codice o provenienza mancanti.");
            if (marked(key)) {
                skipped++;
                continue;
            }
            if (existing.has(code)) {
                issue(sourceId + ":" + key, {
                    type: "existing",
                    code,
                    description:
                        "Codice già presente: dati Excel conservati per confronto, senza sovrascrittura.",
                    raw: row,
                });
                mark(key);
                continue;
            }
            const data = moldEntityData(row.data),
                item = {
                    id: randomUUID(),
                    parentId: "",
                    code,
                    data,
                    revision: 1,
                    archived: false,
                    source: row.source,
                    legacy: row.legacy,
                    constructionStatus: "closed",
                    constructionClosedDate: data.createdDate || "",
                    constructionClosedAt: "",
                    updatedAt: new Date().toISOString(),
                    updatedBy: name,
                };
            moldStore.putEntity(item);
            existing.set(code, item);
            imported++;
            for (const value of row.hours || []) {
                const id = randomUUID(),
                    entry = {
                        id,
                        entityId: item.id,
                        requestId: "",
                        phase: text(value.phase),
                        hours: moldHours(value.hours),
                        clock: "",
                        scope:
                            value.scope === "equipment" ? "equipment" : "mold",
                        date: validMoldDate(value.date),
                        operator:
                            value.phase === "design"
                                ? data.designedBy || "Non indicato (Excel)"
                                : value.phase === "cam"
                                  ? data.camBy || "Non indicato (Excel)"
                                  : "Non indicato (Excel)",
                        notes: "",
                        revision: 1,
                        voided: false,
                        source: row.source,
                    };
                db.run(
                    "INSERT INTO mold_times(id,entity_id,revision,payload) VALUES(?,?,?,?)",
                    [id, item.id, 1, JSON.stringify(entry)],
                );
            }
            if (row.flags?.length === 1) {
                const flag = row.flags[0];
                if (
                    !["modification", "rework", "reconstruction"].includes(
                        flag.type,
                    )
                )
                    throw badRequest("Segnalazione importata non valida.");
                const work = {
                    id: randomUUID(),
                    entityId: item.id,
                    type: flag.type,
                    priority: moldPriorities.includes(flag.priority)
                        ? flag.priority
                        : "",
                    notes: text(flag.notes),
                    status: "open",
                    revision: 1,
                    createdBy: name,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                    source: row.source,
                };
                moldStore.putRequest(work);
            } else if (row.flags?.length > 1)
                issue(sourceId + ":" + key + ":flags", {
                    type: "flags",
                    code,
                    entityId: item.id,
                    description:
                        "Più segnalazioni nella scheda storica: attribuire a stampo e componenti.",
                    raw: row.flags,
                });
            moldStore.event(item.id, null, name, "import", null, item);
            mark(key);
        }
        for (const row of input.operations) {
            const key = text(row.source?.key, 100);
            if (!key) throw badRequest("Provenienza intervento mancante.");
            if (marked(key)) {
                skipped++;
                continue;
            }
            const item = existing.get(text(row.code, 128).toUpperCase());
            if (!item)
                issue(sourceId + ":" + key, {
                    type: "operation",
                    code: row.code,
                    description:
                        "Intervento storico senza anagrafica esatta. Selezionare manualmente stampo o componente.",
                    raw: row,
                });
            else {
                attachOperation(row, item, name);
                operations++;
            }
            mark(key);
        }
        const annual = input.annual;
        if (
            Number.isInteger(annual?.year) &&
            annual.year >= 1900 &&
            annual.year <= 2200 &&
            !moldStore.rows("SELECT year FROM mold_annual WHERE year=?", [
                annual.year,
            ]).length
        ) {
            const config = {
                year: annual.year,
                revision: 1,
                designThreshold: moldHours(annual.designThreshold),
                mechanicalThreshold: moldHours(annual.mechanicalThreshold),
                frozen: null,
                reference: annual.reference || null,
                source: input.source,
            };
            db.run(
                "INSERT INTO mold_annual(year,revision,payload) VALUES(?,?,?)",
                [config.year, 1, JSON.stringify(config)],
            );
        }
        return { imported, operations, skipped, issues };
    });
}
export function resolveMoldImportIssue(input: any, actor: string) {
    moldStore.schema();
    const row = moldStore.rows(
        "SELECT payload FROM mold_import_issues WHERE id=?",
        [text(input.id)],
    )[0];
    if (!row) throw badRequest("Anomalia non trovata.");
    const initial = JSON.parse(row.payload);
    return moldStore.mutation(actor, (name) => {
        const current = moldStore.rows(
            "SELECT payload FROM mold_import_issues WHERE id=?",
            [initial.id],
        )[0];
        if (!current) throw badRequest("Anomalia già risolta.");
        const issue = JSON.parse(current.payload),
            db = getSqliteDatabase();
        if (issue.type === "operation") {
            const target = moldStore.entity(text(input.entityId)),
                work = attachOperation(issue.raw, target, name);
            db.run("DELETE FROM mold_import_issues WHERE id=?", [issue.id]);
            moldStore.event(
                target.id,
                work.id,
                name,
                "import_reconcile",
                issue,
                work,
            );
            return work;
        }
        if (issue.type === "flags") {
            const index = Number(input.flagIndex);
            if (!Number.isInteger(index) || !issue.raw[index])
                throw badRequest("Selezionare la segnalazione da associare.");
            const target = moldStore.entity(text(input.entityId)),
                root = target.parentId || target.id;
            if (root !== issue.entityId)
                throw badRequest(
                    "Selezionare lo stampo originale o uno dei suoi componenti.",
                );
            const flag = issue.raw[index],
                work = {
                    id: randomUUID(),
                    entityId: target.id,
                    type: flag.type,
                    priority: moldPriorities.includes(flag.priority)
                        ? flag.priority
                        : "",
                    notes: text(flag.notes),
                    status: "open",
                    revision: 1,
                    createdBy: name,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                };
            moldStore.putRequest(work);
            const remaining = {
                ...issue,
                raw: issue.raw.filter((_flag: any, i: number) => i !== index),
            };
            if (remaining.raw.length)
                db.run("UPDATE mold_import_issues SET payload=? WHERE id=?", [
                    JSON.stringify(remaining),
                    issue.id,
                ]);
            else
                db.run("DELETE FROM mold_import_issues WHERE id=?", [issue.id]);
            moldStore.event(
                target.id,
                work.id,
                name,
                "import_reconcile",
                issue,
                work,
            );
            return work;
        }
        if (issue.type === "existing" && input.keepCurrent === true) {
            db.run("DELETE FROM mold_import_issues WHERE id=?", [issue.id]);
            moldStore.event(null, null, name, "import_keep_current", issue, {
                code: issue.code,
            });
            return { kept: true };
        }
        throw badRequest(
            "Scegliere come risolvere la verifica di importazione.",
        );
    });
}
