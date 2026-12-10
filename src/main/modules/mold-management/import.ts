import fs from "fs";
import { createHash } from "crypto";
import * as XLSX from "xlsx";
export const moldWorkbook =
    "\\\\Dl360\\pubbliche\\TECNICO\\MODULO STAMPI\\S1 - Scheda Montaggio Stampi.xlsm";
export function readMoldWorkbook(file = moldWorkbook) {
    const bytes = fs.readFileSync(file),
        book = XLSX.read(bytes, {
            type: "buffer",
            cellDates: false,
            cellFormula: true,
        }),
        source = {
            file,
            sha256: createHash("sha256").update(bytes).digest("hex"),
        };
    for (const name of [
        "Stampi",
        "Modifiche",
        "Rilavorazioni",
        "Ricostruzioni",
        "Analisi Annua",
    ])
        if (!book.Sheets[name]) throw Error("Foglio mancante: " + name);
    const date = (v: any) => {
        if (v == null || v === "") return "";
        if (typeof v === "number") {
            const d = XLSX.SSF.parse_date_code(v);
            return d
                ? `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`
                : "";
        }
        return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : "";
    };
    const str = (v: any) => (v == null ? "" : String(v).trim()),
        phaseKeys = ["design", "simulation", "cam", "center", "lathe", "wire"];
    const header = XLSX.utils.sheet_to_json<any[]>(book.Sheets.Stampi, {
        header: 1,
        raw: true,
        defval: null,
    })[1];
    const entities = XLSX.utils
        .sheet_to_json<any[]>(book.Sheets.Stampi, {
            header: 1,
            raw: true,
            defval: null,
        })
        .slice(2)
        .flatMap((row, index) => {
            if (row[1] == null || row[1] === "") return [];
            const cell = book.Sheets.Stampi["B" + (index + 3)],
                code = str(
                    cell?.t === "n" ? XLSX.utils.format_cell(cell) : row[1],
                ),
                data: any = {};
            const fields: any = {
                customer: 2,
                location: 3,
                material: 4,
                rawWeight: 5,
                rawSize: 6,
                finishedWeight: 7,
                finishedSize: 8,
                state: 10,
                createdDate: 18,
                designedDate: 20,
                designedBy: 21,
                camDate: 22,
                camBy: 23,
                thermal: 24,
                revisedDate: 25,
                revisedBy: 26,
                setupDate: 68,
                setupBy: 69,
                ownership: 83,
                notes: 86,
            };
            for (const [key, column] of Object.entries(fields))
                data[key] = key.endsWith("Date")
                    ? date(row[column as number])
                    : str(row[column as number]);
            data.machines = Object.fromEntries(
                [
                    "SEO36",
                    "SEO2L",
                    "SEO4",
                    "SOV2",
                    "CVE36",
                    "Tipo 1",
                    "Tipo 2",
                    "Tipo 3",
                    "Tipo 4",
                ].map((name, i) => [name, str(row[59 + i])]),
            );
            const hours = phaseKeys.flatMap((phase, i) =>
                row[11 + i] == null || row[11 + i] === ""
                    ? []
                    : [
                          {
                              phase,
                              hours: row[11 + i],
                              scope: "mold",
                              date: data.createdDate,
                          },
                      ],
            );
            for (const [i, phase] of [
                "cam",
                "center",
                "lathe",
                "wire",
            ].entries())
                if (row[46 + i] != null && row[46 + i] !== "")
                    hours.push({
                        phase,
                        hours: row[46 + i],
                        scope: "equipment",
                        date: date(row[51]),
                    });
            const flags = [
                ["modification", 70, 71],
                ["rework", 73, 74],
                ["reconstruction", 76, 77],
            ]
                .filter(([, col]) => str(row[col as number]))
                .map(([type, , note]) => ({
                    type,
                    notes: str(row[note as number]),
                    priority: str(row[82]),
                }));
            return [
                {
                    code,
                    data,
                    hours,
                    flags,
                    legacy: Object.fromEntries(
                        header.map((label, i) => [
                            str(label) || "Colonna " + (i + 1),
                            row[i],
                        ]),
                    ),
                    source: {
                        ...source,
                        sheet: "Stampi",
                        row: index + 3,
                        key: "Stampi:" + (index + 3),
                    },
                },
            ];
        });
    const operations = ["Modifiche", "Rilavorazioni", "Ricostruzioni"].flatMap(
        (sheet, i) =>
            XLSX.utils
                .sheet_to_json<any[]>(book.Sheets[sheet], {
                    header: 1,
                    raw: true,
                    defval: null,
                })
                .slice(1)
                .flatMap((row, index) =>
                    row[0] == null || row[0] === ""
                        ? []
                        : [
                              {
                                  code: str(
                                      book.Sheets[sheet]["A" + (index + 2)]
                                          ?.t === "n"
                                          ? XLSX.utils.format_cell(
                                                book.Sheets[sheet][
                                                    "A" + (index + 2)
                                                ],
                                            )
                                          : row[0],
                                  ),
                                  type: [
                                      "modification",
                                      "rework",
                                      "reconstruction",
                                  ][i],
                                  date: date(row[1]),
                                  operator: str(row[2]),
                                  notes: str(row[9]),
                                  hours: phaseKeys.flatMap((phase, j) =>
                                      row[3 + j] == null || row[3 + j] === ""
                                          ? []
                                          : [
                                                {
                                                    phase,
                                                    hours: row[3 + j],
                                                    scope: "mold",
                                                },
                                            ],
                                  ),
                                  source: {
                                      ...source,
                                      sheet,
                                      row: index + 2,
                                      key: sheet + ":" + (index + 2),
                                  },
                                  raw: row,
                              },
                          ],
                ),
    );
    const annual = book.Sheets["Analisi Annua"];
    const year = annual.F2?.v,
        designThreshold = annual.D6?.v,
        mechanicalThreshold = annual.G6?.v;
    const codes = new Set(entities.map((x) => x.code.toUpperCase()));
    const warnings = operations
        .filter((x) => !codes.has(x.code.toUpperCase()))
        .map(
            (x) =>
                `${x.source.sheet}, riga ${x.source.row}: codice ${x.code} assente dall’anagrafica; da associare manualmente.`,
        );
    for (const item of entities) {
        if (item.flags.length > 1)
            warnings.push(
                `${item.code}: più segnalazioni legacy; scegliere a quale elemento si riferiscono.`,
            );
        if (Number(item.legacy["Copie Stampo"]) > 1)
            warnings.push(
                `${item.code}: quantità legacy Copie Stampo conservata come riferimento; nessuna copia creata.`,
            );
    }
    for (const item of entities)
        if (
            item.data.createdDate &&
            Number(item.legacy["Anno"]) !==
                Number(item.data.createdDate.slice(0, 4))
        )
            warnings.push(
                `${item.code}: colonna Anno Excel assente o diversa dalla data di creazione; il ricalcolo usa la data di creazione. Il valore originale rimane consultabile.`,
            );
    const reference = {
        count: annual.B6?.v,
        designTotal: ["B10", "C10", "D10"].reduce(
            (n, key) => n + (Number(annual[key]?.v) || 0),
            0,
        ),
        mechanicalTotal: ["F10", "G10", "H10"].reduce(
            (n, key) => n + (Number(annual[key]?.v) || 0),
            0,
        ),
        cells: Object.fromEntries(
            Object.entries(annual)
                .filter(([key]) => !key.startsWith("!"))
                .map(([key, cell]) => [
                    key,
                    { value: cell.v, formula: cell.f },
                ]),
        ),
    };
    return {
        source,
        entities,
        operations,
        annual: { year, designThreshold, mechanicalThreshold, reference },
        warnings,
        summary: {
            molds: entities.length,
            operations: operations.length,
            unresolved: operations.filter(
                (x) => !codes.has(x.code.toUpperCase()),
            ).length,
        },
    };
}
