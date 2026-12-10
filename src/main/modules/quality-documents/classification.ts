export const qualityDocumentCategories = [
    "Procedura Operativa",
    "Istruzione di Lavoro",
    "Documento di Sistema",
    "Modulo di Registrazione",
    "Sezione MQ",
    "Flussi di processo",
    "Manuale e rischi",
];

/** Only normalizes known prefix punctuation; never changes numeric document identities. */
export function classifyQualityCode(
    value: unknown,
): { code: string; category: string } | null {
    const raw = String(value ?? "").trim();
    const match = raw.match(
        /^(PR[\s.\-_]*OP|SEZ|IL|DS|M|FL)[\s.\-_]*(\d+(?:\s*[-/]\s*\d+)*)\s*$/i,
    );
    if (!match) return null;
    const prefix = match[1].toUpperCase().replace(/[\s.\-_]/g, "");
    const suffix = match[2].replace(/\s+/g, "");
    const categories: Record<string, string> = {
        PROP: "Procedura Operativa",
        IL: "Istruzione di Lavoro",
        DS: "Documento di Sistema",
        M: "Modulo di Registrazione",
        SEZ: "Sezione MQ",
        FL: "Flussi di processo",
    };
    return { code: prefix + suffix, category: categories[prefix] };
}

/** Keeps records from earlier imports usable in the same category filters. */
export function qualityCategoryLabel(category: string) {
    const previous: Record<string, string> = {
        "Procedure operative": "Procedura Operativa",
        "Istruzioni di lavoro": "Istruzione di Lavoro",
        "Documenti di sistema": "Documento di Sistema",
        "Moduli di registrazione": "Modulo di Registrazione",
        "Sezioni manuale qualità": "Sezione MQ",
    };
    return previous[category] || category;
}
