import { badRequest } from "../../shared/http/errors";
import { getSqliteDatabase } from "../../shared/db/sqlite";
import { moldHours, moldWorkTypes, moldConclusionDate } from "./model";
import {
    moldStore,
    listMoldEntities,
    listMoldRequests,
    listMoldTimes,
} from "./service";

const yearNumber = (value: any) => {
    const year = Number(value);
    if (!Number.isInteger(year) || year < 1900 || year > 2200)
        throw badRequest("Anno non valido.");
    return year;
};
export function moldAnnualSettings(value: any) {
    moldStore.schema();
    const year = yearNumber(value),
        row = moldStore.rows("SELECT payload FROM mold_annual WHERE year=?", [
            year,
        ])[0];
    return row
        ? JSON.parse(row.payload)
        : {
              year,
              revision: 0,
              designThreshold: null,
              mechanicalThreshold: null,
              frozen: null,
          };
}
export function buildMoldAnnual(value: any) {
    const stored = moldAnnualSettings(value);
    // Old snapshots remain stored as historical evidence, but never block recalculation.
    const { frozen, frozenAt, frozenBy, isFrozen, ...config } = stored;
    const entities = listMoldEntities(),
        times = listMoldTimes().filter((x) => !x.voided),
        requests = listMoldRequests(),
        jobs: any[] = [],
        pending: any[] = [],
        undated: any[] = [],
        pendingUndated: any[] = [];
    const firstDate = (entries: any[]) =>
        entries
            .map((t) => t.date)
            .filter(Boolean)
            .sort()[0] || "";
    const add = (job: any, closed: boolean) => {
        if (job.date.startsWith(String(config.year) + "-"))
            (closed ? jobs : pending).push({
                ...job,
                status: closed ? "closed" : "in_progress",
            });
        else if (!job.date)
            (closed ? undated : pendingUndated).push({
                code: job.code,
                type: job.type,
            });
    };
    for (const item of entities) {
        const closed = item.constructionStatus === "closed",
            ownTimes = times.filter(
                (t) => t.entityId === item.id && !t.requestId,
            ),
            equipmentTimes = ownTimes.filter((t) => t.scope === "equipment");
        const date = closed
            ? moldConclusionDate(
                  item.constructionClosedDate,
                  item.constructionClosedAt,
              ) ||
              item.data.createdDate ||
              ""
            : item.data.createdDate || firstDate(ownTimes);
        const job = {
            id: "construction:" + item.id,
            entityId: item.id,
            code: item.code,
            parentCode:
                entities.find((x) => x.id === item.parentId)?.code || "",
            kind: item.parentId ? "component" : "mold",
            type: "construction",
            date,
            times: ownTimes.filter((t) => t.scope !== "equipment"),
        };
        add(job, closed);
        if (equipmentTimes.length) {
            const equipmentDate =
                closed && !equipmentTimes.some((t) => t.source)
                    ? date
                    : firstDate(equipmentTimes);
            add(
                {
                    ...job,
                    id: "equipment:" + item.id,
                    kind: "equipment",
                    date: equipmentDate,
                    times: equipmentTimes,
                },
                closed,
            );
        }
    }
    for (const work of requests.filter((x) =>
        ["closed", "open", "in_progress"].includes(x.status),
    )) {
        const item = entities.find((x) => x.id === work.entityId),
            closed = work.status === "closed",
            ownTimes = times.filter((t) => t.requestId === work.id),
            date = closed
                ? moldConclusionDate(work.closedDate, work.closedAt)
                : firstDate(ownTimes);
        add(
            {
                id: work.id,
                entityId: work.entityId,
                code: item?.code || work.sourceCode || "",
                parentCode:
                    entities.find((x) => x.id === item?.parentId)?.code || "",
                kind: item?.parentId ? "component" : "mold",
                type: work.type,
                date,
                times: ownTimes,
            },
            closed,
        );
    }
    const recordsFor = (items: any[]) =>
        items.map((job) => ({
            ...job,
            times: undefined,
            design: job.times
                .filter((t: any) =>
                    ["design", "simulation", "cam"].includes(t.phase),
                )
                .reduce((n: number, t: any) => n + (t.hours || 0), 0),
            mechanical: job.times
                .filter((t: any) =>
                    ["center", "lathe", "wire"].includes(t.phase),
                )
                .reduce((n: number, t: any) => n + (t.hours || 0), 0),
            equipment: job.times
                .filter((t: any) => t.scope === "equipment")
                .reduce((n: number, t: any) => n + (t.hours || 0), 0),
            total: job.times.reduce(
                (n: number, t: any) => n + (t.hours || 0),
                0,
            ),
            designKnown: job.times.some(
                (t: any) =>
                    ["design", "simulation", "cam"].includes(t.phase) &&
                    t.hours != null,
            ),
            mechanicalKnown: job.times.some(
                (t: any) =>
                    ["center", "lathe", "wire"].includes(t.phase) &&
                    t.hours != null,
            ),
            missing:
                !job.times.length ||
                job.times.some((t: any) => t.hours == null || !t.phase),
        }));
    const group = (subset: any[], field: string, threshold: number | null) => {
        const bands = Array.from({ length: 3 }, () => ({
            count: 0,
            hours: 0,
            share: 0,
        }));
        const total = subset.reduce((n, row) => n + row[field], 0);
        if (threshold != null)
            for (const row of subset) {
                const index =
                    row[field] < threshold
                        ? 0
                        : row[field] === threshold
                          ? 1
                          : 2;
                bands[index].count++;
                bands[index].hours += row[field];
            }
        for (const band of bands) band.share = total ? band.hours / total : 0;
        return {
            threshold,
            bands,
            total,
            average: subset.some((row) => row[field + "Known"])
                ? total / subset.filter((row) => row[field + "Known"]).length
                : null,
            averageCount: subset.filter((row) => row[field + "Known"]).length,
            media:
                threshold == null
                    ? null
                    : bands.reduce((n, b) => n + b.hours, 0) / 3,
        };
    };
    const records = recordsFor(jobs),
        pendingRecords = recordsFor(pending);
    const groupsFor = (records: any[]) =>
        moldWorkTypes.flatMap(([type, label]) =>
            ["mold", "component", "equipment"].map((kind) => {
                const subset = records.filter(
                    (x) => x.type === type && x.kind === kind,
                );
                return {
                    type,
                    label,
                    kind,
                    count: subset.length,
                    uniqueElements: new Set(subset.map((x) => x.entityId)).size,
                    design: group(subset, "design", config.designThreshold),
                    mechanical: group(
                        subset,
                        "mechanical",
                        config.mechanicalThreshold,
                    ),
                    equipmentHours: subset.reduce((n, x) => n + x.equipment, 0),
                };
            }),
        );
    const groups = groupsFor(records),
        pendingGroups = groupsFor(pendingRecords);
    return {
        ...config,
        mode: "live",
        report: {
            year: config.year,
            records,
            groups,
            inProgress: {
                records: pendingRecords,
                groups: pendingGroups,
                undated: pendingUndated,
                timeEntries: pending.flatMap((job) =>
                    job.times.map((time: any) => ({
                        ...time,
                        jobType: job.type,
                        code: job.code,
                        parentCode: job.parentCode,
                        startedDate: job.date,
                    })),
                ),
            },
            timeEntries: jobs.flatMap((job) =>
                job.times.map((time: any) => ({
                    ...time,
                    jobType: job.type,
                    code: job.code,
                    parentCode: job.parentCode,
                    closedDate: job.date,
                })),
            ),
            undated,
            missingHours: records.filter((x) => x.missing).length,
            computedAt: new Date().toISOString(),
        },
    };
}
export function saveMoldAnnual(input: any, actor: string) {
    return moldStore.mutation(actor, (name) => {
        const before = moldAnnualSettings(input.year);
        moldStore.revision(before, input);
        if (input.operation && input.operation !== "save")
            throw badRequest(
                "Le analisi annuali si aggiornano sempre: è possibile salvare soltanto le soglie.",
            );
        const next = { ...before, revision: before.revision + 1 };
        next.designThreshold = moldHours(input.designThreshold);
        next.mechanicalThreshold = moldHours(input.mechanicalThreshold);
        const write = () =>
            getSqliteDatabase().run(
                "INSERT INTO mold_annual(year,revision,payload) VALUES(?,?,?) ON CONFLICT(year) DO UPDATE SET revision=excluded.revision,payload=excluded.payload",
                [next.year, next.revision, JSON.stringify(next)],
            );
        write();
        moldStore.event(
            null,
            null,
            name,
            "annual_" + (input.operation || "save"),
            before,
            next,
        );
        return buildMoldAnnual(next.year);
    });
}
