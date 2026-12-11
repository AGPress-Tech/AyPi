import {
    moldFields,
    moldMachines,
    moldPhases,
    moldPriorities,
    moldStates,
} from "../../../backend/src/modules/mold-management/model";

const esc = (v: any) =>
    String(v ?? "").replace(
        /[&<>"']/g,
        (c) =>
            ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;",
            })[c]!,
    );
const hours = (n: number | null) =>
    n == null ? "—" : n.toLocaleString("it-IT", { maximumFractionDigits: 3 });
export function moldConstructionPhases(item: any, entries: any[]) {
    return Object.fromEntries(
        moldPhases.map(([phase]) => {
            const matches = entries.filter(
                (t) =>
                    t.entityId === item.id &&
                    !t.requestId &&
                    !t.voided &&
                    t.scope !== "equipment" &&
                    t.phase === phase &&
                    t.hours != null,
            );
            return [
                phase,
                matches.length
                    ? matches.reduce((n, t) => n + t.hours, 0)
                    : null,
            ];
        }),
    );
}
/** Same field order and grouping in consultation and progressive compilation. */
export function renderMoldSheet(options: {
    item: any;
    entries: any[];
    edit?: boolean;
    field?: Function;
    parentCode?: string;
    components?: string;
    summary?: string;
}) {
    const { item, entries, edit = false, field } = options,
        data = item.data || {},
        phases = moldConstructionPhases(item, entries);
    const component = !!(item.parentId || options.parentCode);
    function value(key: string, title?: string) {
        const definition = moldFields.find(([name]) => name === key);
        const label = title || definition?.[1] || key;
        const type = definition?.[2];
        if (edit)
            return field!(
                "data:" + key,
                label,
                data[key] || "",
                type === "state" || type === "priority"
                    ? "select"
                    : type || "text",
                type === "state"
                    ? [
                          "",
                          ...moldStates,
                          ...(data.state && !moldStates.includes(data.state)
                              ? [data.state]
                              : []),
                      ]
                    : type === "priority"
                      ? ["", ...moldPriorities]
                      : [],
            );
        const result =
            type === "date" && data[key]
                ? data[key].split("-").reverse().join("/")
                : data[key];
        return `<div class="mold-value ${key === "notes" ? "wide" : ""}" data-sheet-field="${key}"><strong>${esc(label)}</strong><span>${esc(result) || "—"}</span></div>`;
    }
    const group = (id: string, title: string, html: string, columns = 4) =>
        `<section class="mold-sheet-group" data-sheet-group="${id}"><h3>${title}</h3><div class="mold-sheet-grid mold-grid-${columns}">${html}</div></section>`;
    const code = edit
        ? field!(
              "code",
              component ? "Codice componente" : "Codice stampo",
              item.code || "",
              "text",
              [],
              true,
          )
        : `<div class="mold-value"><strong>${component ? "Codice componente" : "Codice stampo"}</strong><span>${esc(item.code)}</span></div>`;
    const folder = edit
        ? `<div class="mold-folder-field wide">${field!("data:folderPath", "Cartella documenti sul server", data.folderPath || "")}<button type="button" data-folder-browse>Scegli cartella</button></div>`
        : `<div class="mold-value wide"><strong>Documenti e disegni</strong>${data.folderPath ? `<button class="mold-link" type="button" data-folder-open="${esc(item.id)}" title="${esc(data.folderPath)}">Apri cartella dello stampo</button>` : "<span>Nessuna cartella collegata</span>"}</div>`;
    const identity = group(
        "identity",
        "1 · Identificazione",
        code +
            value("customer") +
            value("location") +
            value("priority") +
            value("title") +
            (component
                ? (edit
                      ? field!(
                            "data:componentType",
                            "Tipologia componente",
                            data.componentType || "",
                        )
                      : `<div class="mold-value" data-sheet-field="componentType"><strong>Tipologia componente</strong><span>${esc(data.componentType) || "—"}</span></div>`) +
                  `<div class="mold-value"><strong>Stampo</strong><span>${esc(options.parentCode) || "—"}</span></div>`
                : "") +
            folder,
    );
    const physical = group(
        "physical",
        "2 · Materiale, dimensioni e stato",
        value("material") +
            value("state") +
            value("ownership") +
            '<div class="mold-grid-break"></div>' +
            value("rawWeight", "Peso grezzo") +
            value("rawSize", "Dimensioni grezzo") +
            value("finishedWeight", "Peso finito") +
            value("finishedSize", "Dimensioni finito"),
    );
    const phaseCells = moldPhases
        .map(
            ([phase, title]) =>
                `<div class="mold-phase-value"><strong>${title}</strong><span>${hours(phases[phase])} h</span>${edit && item.constructionStatus !== "closed" ? field!("hours:" + phase, "Ore da aggiungere", "", "number") : ""}</div>`,
        )
        .join("");
    const conclusion = edit
        ? field!(
              "constructionClosedDate",
              "Data conclusione costruzione · anno analisi",
              item.constructionClosedDate || "",
              "date",
          )
        : `<div class="mold-value"><strong>Conclusione costruzione</strong><span>${item.constructionClosedDate ? esc(item.constructionClosedDate.split("-").reverse().join("/")) : "In corso"}</span></div>`;
    const development = group(
        "development",
        "3 · Progettazione e costruzione",
        value("createdDate") +
            value("designedDate") +
            value("designedBy") +
            value("camDate") +
            value("camBy") +
            value("thermal") +
            conclusion +
            `<div class="mold-phase-grid wide">${phaseCells}</div>` +
            (edit && item.constructionStatus !== "closed"
                ? `<p class="mold-note wide">Inserisci soltanto le nuove ore. Compila la conclusione se la costruzione è terminata, anche in un anno precedente.</p>` +
                  field!("hoursDate", "Data delle nuove ore", "", "date") +
                  field!("hoursClock", "Tipo delle nuove ore", "", "select", [
                      ["", "Non specificato"],
                      ["operator", "Operatore"],
                      ["machine", "Macchina"],
                  ])
                : edit
                  ? '<p class="mold-note wide">Costruzione conclusa. Per registrare nuove ore usa Riapri costruzione dalla scheda.</p>'
                  : ""),
        3,
    );
    const machines = moldMachines
        .slice(0, 5)
        .map((machine) =>
            edit
                ? field!(
                      "machine:" + machine,
                      machine,
                      data.machines?.[machine] || "",
                      "select",
                      ["", "Ottimale", "Possibile", "Impossibile"],
                  )
                : `<div class="mold-value"><strong>${machine}</strong><span>${esc(data.machines?.[machine]) || "—"}</span></div>`,
        )
        .join("");
    const arms = ["1", "2", "3", "4"]
        .map((n) =>
            edit
                ? field!(
                      "arm:" + n,
                      "Posizione braccio " + n,
                      data.arms?.[n] || "",
                  )
                : `<div class="mold-value"><strong>Posizione braccio ${n}</strong><span>${esc(data.arms?.[n]) || "—"}</span></div>`,
        )
        .join("");
    // The existing Tipo 1–4 marks are configurations, not known positions of individual arms.
    const configurations = moldMachines
        .slice(5)
        .filter((name) => data.machines?.[name]);
    const plants = group(
        "plants",
        "5 · Impianti e compilazione",
        `<div class="mold-machine-grid wide">${machines}</div>${configurations.length ? `<div class="mold-value wide"><strong>Configurazioni impianto già registrate</strong><span>${configurations.map(esc).join(" · ")}</span></div>` : ""}${arms}${value("setupDate")}${value("setupBy")}`,
    );
    const steps = [
        ["identity", "1 · Identificazione"],
        ["physical", "2 · Dati fisici"],
        ["development", "3 · Sviluppo"],
        ["components", "4 · Componenti"],
        ["plants", "5 · Impianti"],
        ["notes", "6 · Note"],
    ];
    const components =
        options.components ||
        group(
            "components",
            "4 · Componenti e attrezzature",
            `<p class="mold-note wide">${component ? "Questo componente dispone di una propria scheda tecnica e di tempi di sviluppo distinti." : item.id ? "I componenti si registrano singolarmente dalla scheda dello stampo con + Componente." : "Salva lo stampo per aggiungere le schede dei singoli componenti."}</p>`,
        );
    return `<div class="mold-sheet"><nav class="mold-sheet-steps" aria-label="Gruppi della scheda">${steps.map(([key, title]) => `<button type="button" data-sheet-step="${key}">${title}</button>`).join("")}</nav>${options.summary || ""}${identity}${physical}${development}${components}${plants}${group("notes", "6 · Note", value("notes"), 1)}</div>`;
}
