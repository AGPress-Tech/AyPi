import { createQualityRichEditor } from "./quality-rich-editor";
import {
    qualityPageFlowCss,
    qualityPageLayoutStyle,
} from "../../../backend/src/modules/quality-documents/page-layout-model";

const escape = (value: unknown) =>
    String(value ?? "").replace(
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
const date = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value || "")
        ? value.split("-").reverse().join("/")
        : value || "—";
const connection = (item: any) =>
    item.destinationType === "network"
        ? "Percorso di rete"
        : item.destinationType === "module"
          ? "Modulo AyPi"
          : item.destinationType === "instruction"
            ? "Istruzione scritta in AyPi"
            : "Non collegato";

/** The registry and the open document show the same readable, immutable version snapshots. */
export function renderQualityDocumentHistory(
    container: HTMLElement,
    entries: any[],
) {
    if (!document.getElementById("qualityHistoryFlowStyles")) {
        const style = document.createElement("style");
        style.id = "qualityHistoryFlowStyles";
        style.textContent = qualityPageFlowCss;
        document.head.append(style);
    }
    const editors: ReturnType<typeof createQualityRichEditor>[] = [],
        listeners: (() => void)[] = [];
    container.innerHTML =
        entries
            .map((entry, index) => {
                const item = entry.after || {},
                    layout = item.pageLayout;
                const fields = [
                    ["Documento", item.code],
                    ["Denominazione", item.title],
                    ["Tipologia", item.category],
                    ["Edizione", item.edition],
                    ["Data di emissione", date(item.date)],
                    ["Firma emissione", item.issuedBy],
                    ["Firma approvazione", item.approvedBy],
                    ["Stato", item.archived ? "Archiviato" : "Attivo"],
                    [
                        "In uso",
                        item.inUse === undefined
                            ? "Non registrato in questa versione"
                            : item.inUse
                              ? "In uso"
                              : "In disuso",
                    ],
                    ["Collegamento", connection(item)],
                    ...(item.destinationValue
                        ? [["Destinazione", item.destinationValue]]
                        : []),
                    ...(item.notes ? [["Note", item.notes]] : []),
                    ...(layout
                        ? [
                              [
                                  "Margini",
                                  `Superiore ${layout.top} mm · Inferiore ${layout.bottom} mm · Sinistro ${layout.left} mm · Destro ${layout.right} mm`,
                              ],
                          ]
                        : []),
                    ...(item.source ? [["Origine", item.source]] : []),
                ];
                const text =
                    item.destinationType === "instruction" ||
                    !!item.instructionHtml;
                return `<article class="history-entry quality-history-entry"><h3>Versione ${escape(entry.version ?? entries.length - index - 1)} · ${escape(entry.actor)} · ${escape(new Date(entry.at).toLocaleString("it-IT", { timeZone: "Europe/Rome" }))}</h3><p><strong>Cosa:</strong> ${escape(entry.description)}<br><strong>Perché:</strong> ${escape(entry.reason)}</p><p class="quality-history-edition">Edizione ${escape(item.edition || "—")}${item.date ? " · " + escape(date(item.date)) : ""}</p><details class="quality-history-metadata"><summary>Dati del documento</summary><dl>${fields.map(([label, value]) => `<dt>${escape(label)}</dt><dd>${escape(value ?? "—")}</dd>`).join("")}</dl></details>${text ? `<details class="quality-history-text" data-history-index="${index}"><summary>Leggi il testo di questa versione</summary><div class="instruction-paper quality-document-flow quality-history-paper" data-history-version="${escape(item.revision)}" style="${qualityPageLayoutStyle(layout)}"></div></details>` : ""}</article>`;
            })
            .join("") || "<p>Nessuna revisione.</p>";
    for (const details of container.querySelectorAll<HTMLDetailsElement>(
        "[data-history-index]",
    )) {
        let loaded = false;
        const open = () => {
            if (!details.open || loaded) return;
            loaded = true;
            const item = entries[Number(details.dataset.historyIndex)].after,
                host = details.querySelector<HTMLElement>(
                    "[data-history-version]",
                )!;
            const editor = createQualityRichEditor(
                host,
                document.createElement("div"),
                () => {},
            );
            editor.commands.setContent(item.instructionHtml || "<p></p>");
            editors.push(editor);
            if (editor.isEmpty) {
                const message = document.createElement("p");
                message.className = "quality-history-empty";
                message.textContent =
                    "Nessun testo salvato in questa versione.";
                host.prepend(message);
            }
        };
        details.addEventListener("toggle", open);
        listeners.push(() => details.removeEventListener("toggle", open));
    }
    return () => {
        listeners.forEach((remove) => remove());
        editors.forEach((editor) => editor.destroy());
    };
}
