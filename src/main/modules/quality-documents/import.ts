import * as XLSX from "xlsx";
import { classifyQualityCode } from "./classification";
export const certificationFolder =
    "\\\\Dl360\\pubbliche\\QUALITA'\\CERTIFICAZIONE ISO 9001-2015\\Documenti Certificazione per Anno\\Documenti Certificazione 2026";
export const certificationWorkbook =
    certificationFolder +
    "\\DS01-4 Struttura della documentazione_anno_2026_REVISIONATA.xls";
export function readQualityWorkbook(file: string) {
    return inspectQualityWorkbook(file).items;
}

export function inspectQualityWorkbook(file: string) {
    const book = XLSX.readFile(file),
        items: any[] = [],
        seen = new Map<string, string>(),
        warnings: string[] = [];
    const text = (value: unknown) =>
        String(value ?? "")
            .trim()
            .replace(/\s+/g, " ");
    for (const sheet of book.SheetNames) {
        const source = book.Sheets[sheet];
        const rows: any[][] = XLSX.utils.sheet_to_json(source, {
            header: 1,
            defval: "",
            blankrows: true,
            range: 0,
        });
        // A merged description can span several rows or columns. Read its anchor without repeating it.
        const cell = (r: number, c: number) => {
            const merge = source["!merges"]?.find(
                (m) => r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c,
            );
            return text(merge ? rows[merge.s.r]?.[merge.s.c] : rows[r]?.[c]);
        };
        const codeCell = (r: number, c: number) => {
            const continuation = source["!merges"]?.some(
                (m) => r > m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c,
            );
            return continuation ? "" : cell(r, c);
        };
        const header = (value: string) =>
            /^(SEZIONE\s*M\.?\s*Q\.?|PROCEDURA\s*OPERATIVA|PR[\s.\-_]*OP|M\.?\s*Q\.?|RBA)$/i.test(
                value,
            );
        const descriptionBelow = (r: number, c: number) => {
            const fragments: string[] = [];
            for (let index = r + 1; index < rows.length; index++) {
                if (cell(index, c) && !codeCell(index, c)) continue;
                const value = cell(index, c);
                if (!value) continue;
                if (classifyQualityCode(value) || header(value)) break;
                if (value !== fragments[fragments.length - 1])
                    fragments.push(value);
            }
            return fragments.join(" ");
        };
        for (let r = 0; r < rows.length; r++) {
            const add = (
                rawCode: unknown,
                rawTitle: unknown,
                edition: unknown,
                category: string,
                column: number,
            ) => {
                const classification = classifyQualityCode(rawCode);
                const code =
                    classification?.code ||
                    text(rawCode).toUpperCase().replace(/\s+/g, "");
                let title = text(rawTitle);
                const location = `${sheet}!${XLSX.utils.encode_cell({ r, c: column })}`;
                const notes: string[] = [];
                if (!title) {
                    title = `Denominazione da completare (${code})`;
                    notes.push("Denominazione assente nel file sorgente.");
                }
                if (!text(edition))
                    notes.push("Edizione assente nel file sorgente.");
                const key = code + "|" + title;
                if (seen.has(key)) {
                    if (seen.get(key) !== text(edition))
                        throw Error(
                            `Edizioni discordanti per ${code} (${title}), ${location}. Verificare il file prima di importare.`,
                        );
                    return;
                }
                seen.set(key, text(edition));
                if (notes.length)
                    warnings.push(`${code} · ${location}: ${notes.join(" ")}`);
                items.push({
                    code,
                    title,
                    edition: text(edition),
                    category: classification?.category || category,
                    date: "",
                    issuedBy: "",
                    approvedBy: "",
                    notes: notes.join(" "),
                    source: `${file} · ${sheet} · riga ${r + 1}`,
                });
            };
            for (const [column, prefix] of [
                [0, "SEZ"],
                [2, "PROP"],
            ] as const) {
                const rawCode = codeCell(r, column),
                    classification = classifyQualityCode(rawCode);
                if (classification?.code.startsWith(prefix))
                    add(
                        rawCode,
                        descriptionBelow(r, column),
                        cell(r, column + 1),
                        classification.category,
                        column,
                    );
            }
            if (["M.Q.", "RBA"].includes(codeCell(r, 0)) && cell(r, 1) !== "")
                add(
                    cell(r, 0),
                    cell(r, 0) === "RBA"
                        ? "Analisi rischi e opportunità"
                        : "Manuale qualità",
                    cell(r, 1),
                    "Manuale e rischi",
                    0,
                );
            for (const [title, code, edition, category] of [
                [4, 5, 6, "Flussi di processo"],
                [7, 8, 9, "Documenti di sistema"],
                [10, 11, 12, "Istruzioni di lavoro"],
                [13, 14, 15, "Moduli di registrazione"],
            ] as const) {
                if (classifyQualityCode(codeCell(r, code))) {
                    add(
                        cell(r, code),
                        cell(r, title),
                        cell(r, edition),
                        category,
                        code,
                    );
                }
            }
        }
    }
    if (!items.length)
        throw Error(
            "Il file non contiene la struttura documentale prevista (codici ed edizioni).",
        );
    const counts: Record<string, number> = {};
    for (const item of items)
        counts[item.category] = (counts[item.category] || 0) + 1;
    return { items, warnings, counts };
}
