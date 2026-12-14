import {
    SqlSpecialFilter,
    validateSqlSpecialFilters,
    specialFilterSql,
} from "./special-filters";
type TextRule = {
    exclude?: boolean;
    op: "exact" | "contains" | "prefix" | "range";
    value: string;
    to?: string;
};
type Range = {
    exclude?: boolean;
    from?: number | string;
    to?: number | string;
};
export type DocumentSort = { key: string; direction: "asc" | "desc" };
export const ORDER_SORT_COLUMNS = [
    "article",
    "description",
    "netWeight",
    "grossWeight",
    "orderNo",
    "line",
    "orderDate",
    "deliveryDate",
    "quantity",
    "unit",
    "deliveredQuantity",
    "residual",
    "delivered",
    "unitPrice",
    "netPrice",
    "currency",
    "customerCode",
    "customerName",
    "cancelled",
];
export function validateDocumentSort(
    value: unknown,
    columns: readonly string[],
): DocumentSort[] {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > columns.length)
        throw new Error("Ordinamento non valido.");
    const seen = new Set<string>();
    return value.map((item) => {
        if (
            !item ||
            typeof item !== "object" ||
            Array.isArray(item) ||
            Object.keys(item).some((k) => !["key", "direction"].includes(k)) ||
            !columns.includes(item.key) ||
            !["asc", "desc"].includes(item.direction) ||
            seen.has(item.key)
        )
            throw new Error("Colonna o direzione di ordinamento non valida.");
        seen.add(item.key);
        return { key: item.key, direction: item.direction };
    });
}
export type ArticleOrderFilters = {
    special?: SqlSpecialFilter[];
    excludeFields?: string[];
    articles: TextRule[];
    customers?: TextRule[];
    orders?: TextRule[];
    units?: TextRule[];
    orderDates?: Range[];
    deliveryDates?: Range[];
    quantities?: Range[];
    prices?: Range[];
    residuals?: Range[];
    delivered?: "all" | "yes" | "no";
    includeCancelled?: boolean;
    offset?: number;
    limit?: number;
    sort?: DocumentSort[];
    documentId?: number;
};
const textKeys = ["articles", "customers", "orders", "units"];
const dateKeys = ["orderDates", "deliveryDates"];
const numberKeys = ["quantities", "prices", "residuals"];
export function validateArticleOrderFilters(
    input: unknown,
    specialColumns: readonly string[] = ORDER_SORT_COLUMNS,
): ArticleOrderFilters {
    if (!input || typeof input !== "object" || Array.isArray(input))
        throw new Error("Filtri non validi.");
    const value = input as any;
    if (
        Object.keys(value).some(
            (k) =>
                ![
                    ...textKeys,
                    ...dateKeys,
                    ...numberKeys,
                    "delivered",
                    "excludeFields",
                    "special",
                    "includeCancelled",
                    "offset",
                    "limit",
                    "sort",
                    "documentId",
                ].includes(k),
        )
    )
        throw new Error("Filtro non previsto.");
    if (
        value.excludeFields !== undefined &&
        (!Array.isArray(value.excludeFields) ||
            value.excludeFields.some(
                (key: unknown) =>
                    !["delivered", "cancelled"].includes(String(key)),
            ))
    )
        throw Error("Modalità filtro non valida.");
    const clean: any = value.excludeFields
        ? { excludeFields: [...new Set(value.excludeFields)] }
        : {};
    if (value.special !== undefined)
        clean.special = validateSqlSpecialFilters(
            value.special,
            specialColumns,
        );
    for (const key of [...textKeys, ...dateKeys, ...numberKeys]) {
        const rules = value[key] ?? [];
        if (!Array.isArray(rules) || rules.length > 20)
            throw new Error("Sono ammessi al massimo 20 filtri per tipo.");
        clean[key] = rules.map((rule) => {
            if (!rule || typeof rule !== "object" || Array.isArray(rule))
                throw new Error("Condizione non valida.");
            if (rule.exclude !== undefined && typeof rule.exclude !== "boolean")
                throw Error("Modalità filtro non valida.");
            if (textKeys.includes(key)) {
                if (
                    Object.keys(rule).some(
                        (k) => !["op", "value", "to", "exclude"].includes(k),
                    ) ||
                    !["exact", "contains", "prefix", "range"].includes(
                        rule.op,
                    ) ||
                    typeof rule.value !== "string" ||
                    !rule.value.trim() ||
                    rule.value.length > 128
                )
                    throw new Error("Inserire un codice o un testo valido.");
                if (
                    rule.op === "range" &&
                    (typeof rule.to !== "string" ||
                        !rule.to.trim() ||
                        rule.to.length > 128)
                )
                    throw new Error("Completare l’intervallo di codici.");
                return {
                    ...(rule.exclude ? { exclude: true } : {}),
                    op: rule.op,
                    value: rule.value.trim(),
                    ...(rule.op === "range" ? { to: rule.to.trim() } : {}),
                };
            }
            if (
                Object.keys(rule).some(
                    (k) => !["from", "to", "exclude"].includes(k),
                ) ||
                (rule.from === undefined && rule.to === undefined)
            )
                throw new Error("Completare l’intervallo.");
            const result: any = rule.exclude ? { exclude: true } : {};
            for (const edge of ["from", "to"])
                if (rule[edge] !== undefined) {
                    const val = rule[edge];
                    if (dateKeys.includes(key)) {
                        if (
                            typeof val !== "string" ||
                            !/^\d{4}-\d{2}-\d{2}$/.test(val) ||
                            val < "1900-01-01" ||
                            val > "9998-12-31" ||
                            !Number.isFinite(Date.parse(`${val}T00:00:00Z`)) ||
                            new Date(`${val}T00:00:00Z`)
                                .toISOString()
                                .slice(0, 10) !== val
                        )
                            throw new Error("Data non valida.");
                    } else if (
                        typeof val !== "number" ||
                        !Number.isFinite(val) ||
                        Math.abs(val) > 1e14
                    )
                        throw new Error("Valore numerico non valido.");
                    result[edge] = val;
                }
            if (
                result.from !== undefined &&
                result.to !== undefined &&
                result.from > result.to
            )
                throw new Error(
                    "L’inizio dell’intervallo deve precedere la fine.",
                );
            return result;
        });
    }
    if (value.documentId !== undefined) {
        if (
            !Number.isInteger(value.documentId) ||
            value.documentId < 1 ||
            value.documentId > 2147483647
        )
            throw Error("Identificativo documento non valido.");
        clean.documentId = value.documentId;
    }
    if (
        value.delivered !== undefined &&
        !["all", "yes", "no"].includes(value.delivered)
    )
        throw new Error("Stato consegna non valido.");
    if (
        value.includeCancelled !== undefined &&
        typeof value.includeCancelled !== "boolean"
    )
        throw new Error("Stato annullamento non valido.");
    for (const [key, min, max, defaultValue] of [
        ["offset", 0, 1000000, 0],
        ["limit", 1, 1000, 250],
    ] as const) {
        const n = value[key] ?? defaultValue;
        if (!Number.isInteger(n) || n < min || n > max)
            throw new Error("Limite risultati non valido.");
        clean[key] = n;
    }
    clean.delivered = value.delivered ?? "all";
    clean.includeCancelled = value.includeCancelled ?? false;
    clean.sort = validateDocumentSort(value.sort, ORDER_SORT_COLUMNS);
    return clean;
}
const validDate = (col: string) =>
    `CASE WHEN ${col} >= '19000101' THEN CONVERT(date,${col}) END`;
export const ARTICLE_ORDER_SOURCE = `SELECT d.Item AS article,d.Description AS description,g.NetWeight AS netWeight,g.GrossWeight AS grossWeight,h.InternalOrdNo AS orderNo,
 h.SaleOrdId AS orderId,d.Line AS line,${validDate("h.OrderDate")} AS orderDate,
 COALESCE(${validDate("d.ExpectedDeliveryDate")},${validDate("h.ExpectedDeliveryDate")}) AS deliveryDate,
 h.Customer AS customerCode,c.CompanyName AS customerName,d.UoM AS unit,d.Qty AS quantity,
 d.DeliveredQty AS deliveredQuantity,
 CASE WHEN d.Cancelled='1' OR h.Cancelled='1' OR d.Delivered='1' THEN 0
      WHEN COALESCE(d.Qty,0)-COALESCE(d.DeliveredQty,0)>0 THEN COALESCE(d.Qty,0)-COALESCE(d.DeliveredQty,0) ELSE 0 END AS residual,
 d.UnitValue AS unitPrice,d.NetPrice AS netPrice,h.Currency AS currency,
 CASE WHEN d.Delivered='1' THEN 1 ELSE 0 END AS delivered,
 CASE WHEN d.Cancelled='1' OR h.Cancelled='1' THEN 1 ELSE 0 END AS cancelled
 FROM dbo.MA_SaleOrdDetails d JOIN dbo.MA_SaleOrd h ON h.SaleOrdId=d.SaleOrdId
 LEFT JOIN dbo.MA_CustSupp c ON c.CustSupp=h.Customer AND c.CustSuppType=h.CustSuppType
 LEFT JOIN dbo.MA_ItemsGoodsData g ON g.Item=d.Item
 WHERE NULLIF(LTRIM(RTRIM(d.Item)),'') IS NOT NULL AND LTRIM(d.Item) NOT LIKE '*%'`;
export function buildArticleOrderQuery(input: unknown) {
    const filters = validateArticleOrderFilters(input);
    return buildArticleDocumentQuery(filters, {
        source: ARTICLE_ORDER_SOURCE,
        text: {
            articles: ["article"],
            customers: ["customerCode", "customerName"],
            orders: ["orderNo"],
            units: ["unit"],
        },
        ranges: {
            orderDates: "orderDate",
            deliveryDates: "deliveryDate",
            quantities: "quantity",
            prices: "unitPrice",
            residuals: "residual",
        },
        dates: dateKeys,
        conditions: [
            ...(filters.excludeFields?.includes("cancelled")
                ? [filters.includeCancelled ? "0=1" : "cancelled=1"]
                : !filters.includeCancelled
                  ? ["cancelled=0"]
                  : []),
            ...(filters.delivered !== "all"
                ? [
                      `delivered=${(filters.delivered === "yes") !== !!filters.excludeFields?.includes("delivered") ? 1 : 0}`,
                  ]
                : filters.excludeFields?.includes("delivered")
                  ? ["0=1"]
                  : []),
        ],
        order: "article,orderDate DESC,orderId DESC,line",
        sortable: ORDER_SORT_COLUMNS,
        idColumn: "orderId",
    });
}
// Descrittori definiti nel codice: nessun nome di colonna o frammento SQL proviene dal client.
export function buildArticleDocumentQuery(
    filters: Record<string, any>,
    definition: {
        source: string;
        text: Record<string, string[]>;
        ranges: Record<string, string>;
        dates: string[];
        conditions: string[];
        order: string;
        sortable: readonly string[];
        idColumn?: string;
    },
) {
    const bindings: {
        name: string;
        type: "text" | "number" | "date" | "int";
        value: unknown;
    }[] = [];
    const bind = (value: unknown, type: "text" | "number" | "date" | "int") => {
        const name = `p${bindings.length}`;
        bindings.push({ name, type, value });
        return "@" + name;
    };
    const conditions: string[] = [];
    const combine = <T extends { exclude?: boolean }>(
        rules: T[],
        render: (r: T) => string,
    ) => {
        const include: string[] = [],
            exclude: string[] = [];
        for (const rule of rules) {
            const predicate = render(rule);
            if (rule.exclude)
                exclude.push(`CASE WHEN ${predicate} THEN 1 ELSE 0 END=0`);
            else include.push(predicate);
        }
        return [
            include.length ? "(" + include.join(" OR ") + ")" : "1=1",
            ...exclude,
        ].join(" AND ");
    };
    for (const [key, columns] of Object.entries(definition.text)) {
        const rules = filters[key] as TextRule[];
        if (rules.length)
            conditions.push(
                "(" +
                    combine(rules, (rule) => {
                        const escaped = rule.value.replace(
                            /[\[\]%_\\]/g,
                            "\\$&",
                        );
                        const first = bind(
                            rule.op === "contains"
                                ? `%${escaped}%`
                                : rule.op === "prefix"
                                  ? `${escaped}%`
                                  : rule.value,
                            "text",
                        );
                        const last =
                            rule.op === "range" ? bind(rule.to, "text") : null;
                        return (
                            "(" +
                            columns
                                .map((col) =>
                                    rule.op === "range"
                                        ? `${col} BETWEEN ${first} AND ${last}`
                                        : rule.op === "exact"
                                          ? `${col}=${first}`
                                          : `${col} LIKE ${first} ESCAPE '\\'`,
                                )
                                .join(" OR ") +
                            ")"
                        );
                    }) +
                    ")",
            );
    }
    for (const [key, col] of Object.entries(definition.ranges)) {
        const rules = filters[key] as Range[];
        if (rules.length)
            conditions.push(
                "(" +
                    combine(rules, (rule) => {
                        const edges: string[] = [];
                        const type = definition.dates.includes(key)
                            ? "date"
                            : "number";
                        if (rule.from !== undefined)
                            edges.push(`${col}>=${bind(rule.from, type)}`);
                        if (rule.to !== undefined)
                            edges.push(`${col}<=${bind(rule.to, type)}`);
                        return "(" + edges.join(" AND ") + ")";
                    }) +
                    ")",
            );
    }
    conditions.push(
        ...specialFilterSql(filters.special, definition.sortable, bind),
    );
    conditions.push(...definition.conditions);
    if (filters.documentId !== undefined) {
        if (!definition.idColumn)
            throw Error("Filtro documento non disponibile.");
        conditions.push(
            `${definition.idColumn}=${bind(filters.documentId, "int")}`,
        );
    }
    const offset = bind(filters.offset, "int"),
        limit = bind(filters.limit, "int");
    const sorting = validateDocumentSort(filters.sort, definition.sortable);
    const orderedKeys = new Set(sorting.map((item) => item.key));
    const order = [
        ...sorting.flatMap((item) => [
            `CASE WHEN ${item.key} IS NULL THEN 1 ELSE 0 END ASC`,
            `${item.key} ${item.direction.toUpperCase()}`,
        ]),
        ...definition.order
            .split(",")
            .filter((part) => !orderedKeys.has(part.trim().split(/\s+/)[0])),
    ].join(",");
    return {
        filters,
        bindings,
        sql: `WITH Orders AS (${definition.source}) SELECT *,COUNT_BIG(*) OVER() AS totalRows FROM Orders
 WHERE ${conditions.length ? conditions.join(" AND ") : "1=1"} ORDER BY ${order} OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`,
    };
}
