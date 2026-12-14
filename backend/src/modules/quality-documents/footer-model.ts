import logo from "./footer-logo.json";

export type FooterDocument = {
    code: string;
    edition: string;
    date: string;
    issuedBy: string;
    approvedBy: string;
};
export type FooterSettings = {
    revision: number;
    labels: string[];
    widths: number[];
    fontFamily: string;
    fontSize: number;
    dateFormat: "long" | "numeric";
    logoDataUrl: string;
    showLogo: boolean;
    contact: string;
    notice: string;
};
export const defaultFooterSettings: FooterSettings = {
    revision: 0,
    labels: [
        "DOCUMENTO",
        "EDIZIONE",
        "DATA",
        "Firma Emissione",
        "Firma Approvazione",
    ],
    widths: [18.31, 12.68, 18.31, 23.94, 26.76],
    fontFamily: "Century Gothic",
    fontSize: 10,
    dateFormat: "long",
    logoDataUrl: logo,
    showLogo: true,
    contact:
        "A.G. PRESS s.r.l. · Via E. Capra, 11 · 28891 Cesara - VB · tel. +39 0323 827052 · fax +39 0323 827107 · e-mail: agpress@libero.it",
    notice: "Questo documento è di proprietà della A.G. PRESS s.r.l. ne è pertanto vietata la riproduzione e l'uso sia in parte che per intero, secondo quanto previsto dal COPYRIGHT.",
};
export const footerFonts = [
    "Century Gothic",
    "Calibri",
    "Arial",
    "Cambria",
    "Times New Roman",
];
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
export function validDocumentImage(value: unknown): value is string {
    return (
        typeof value === "string" &&
        value.length <= 450000 &&
        /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
    );
}
export function normalizeFooterSettings(value: any): FooterSettings {
    if (!value || !Number.isInteger(value.revision) || value.revision < 0)
        throw Error("Configurazione footer non valida.");
    const text = (v: any, max: number) => {
        if (typeof v !== "string" || v.length > max)
            throw Error("Testo del footer non valido.");
        return v.trim();
    };
    if (
        !Array.isArray(value.labels) ||
        value.labels.length !== 5 ||
        !Array.isArray(value.widths) ||
        value.widths.length !== 5
    )
        throw Error("Il footer richiede cinque colonne.");
    const labels = value.labels.map((v) => text(v, 60)),
        widths = value.widths.map(Number);
    if (
        labels.some((v) => !v) ||
        widths.some((v) => !Number.isFinite(v) || v < 8 || v > 40) ||
        Math.abs(widths.reduce((a, b) => a + b, 0) - 100) > 0.05
    )
        throw Error(
            "Le cinque larghezze devono sommare 100% (da 8% a 40% ciascuna).",
        );
    if (
        !footerFonts.includes(value.fontFamily) ||
        !Number.isFinite(Number(value.fontSize)) ||
        Number(value.fontSize) < 7 ||
        Number(value.fontSize) > 12 ||
        !["long", "numeric"].includes(value.dateFormat)
    )
        throw Error("Carattere, dimensione o formato data non valido.");
    if (
        typeof value.showLogo !== "boolean" ||
        !validDocumentImage(value.logoDataUrl)
    )
        throw Error(
            "Usare un logo PNG o JPEG di dimensioni contenute (massimo 330 KB).",
        );
    return {
        revision: value.revision,
        labels,
        widths,
        fontFamily: value.fontFamily,
        fontSize: Number(value.fontSize),
        dateFormat: value.dateFormat,
        showLogo: value.showLogo,
        logoDataUrl: value.logoDataUrl,
        contact: text(value.contact, 500),
        notice: text(value.notice, 1000),
    };
}
export function footerDate(
    value: string,
    format: FooterSettings["dateFormat"],
) {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value || "";
    const [year, month, day] = value.split("-");
    const months = [
        "Gennaio",
        "Febbraio",
        "Marzo",
        "Aprile",
        "Maggio",
        "Giugno",
        "Luglio",
        "Agosto",
        "Settembre",
        "Ottobre",
        "Novembre",
        "Dicembre",
    ];
    return format === "numeric"
        ? `${day}/${month}/${year}`
        : `${Number(day)} ${months[Number(month) - 1]} ${year}`;
}
/** Neutral document styling, deliberately independent of the application's screen theme. */
export const certifiedFooterCss = `
.certified-footer{box-sizing:border-box;width:100%;color:#000!important;background:#fff!important;break-inside:avoid;line-height:1.05;font-weight:400;text-align:left}
.certified-footer .quality-document-footer{width:100%;table-layout:fixed;border-collapse:collapse;border-spacing:0;margin:0;color:#000!important;font:inherit;background:#fff!important}
.certified-footer .quality-document-footer :is(th,td){position:static!important;box-shadow:none!important;border:.5pt solid #000!important;background:#fff!important;color:#000!important;font:inherit;font-weight:400;text-align:center;padding:0 2pt;overflow-wrap:normal;word-break:normal;white-space:normal;vertical-align:top;min-width:0;max-width:none;z-index:auto}
.certified-footer .quality-document-footer th{height:13pt;line-height:12pt}.certified-footer .quality-document-footer td{height:24pt;padding-top:1pt}
.certified-footer .footer-company{display:flex;align-items:center;gap:4pt;margin-top:1pt;font:5.5pt/1.12 Arial,sans-serif;color:#000}
.certified-footer .footer-logo{display:block;width:83pt;max-height:24pt;object-fit:contain;flex:0 0 83pt;margin:0}
.certified-footer .footer-legal{flex:1;min-width:0}.certified-footer .footer-contact{white-space:pre-wrap}.certified-footer .footer-notice{font-style:italic;white-space:pre-wrap}
`;
export function certifiedFooterHtml(
    item: FooterDocument,
    settings: FooterSettings = defaultFooterSettings,
) {
    const values = [
        item.code,
        item.edition,
        footerDate(item.date, settings.dateFormat),
        item.issuedBy,
        item.approvedBy,
    ];
    return `<footer class="certified-footer" style="font-family:'${escape(settings.fontFamily)}',Arial,sans-serif;font-size:${settings.fontSize}pt" aria-label="Footer documentale"><table class="quality-document-footer" aria-label="Revisione del modello documentale"><colgroup>${settings.widths.map((width) => `<col style="width:${width}%">`).join("")}</colgroup><thead><tr>${settings.labels.map((label) => `<th scope="col">${escape(label)}</th>`).join("")}</tr></thead><tbody><tr>${values.map((value) => `<td>${escape(value)}</td>`).join("")}</tr></tbody></table><div class="footer-company">${settings.showLogo ? `<img class="footer-logo" src="${escape(settings.logoDataUrl)}" alt="A.G. PRESS">` : ""}<div class="footer-legal"><div class="footer-contact">${escape(settings.contact)}</div><div class="footer-notice">${escape(settings.notice)}</div></div></div></footer>`;
}
/** Chromium prints this isolated template in the reserved bottom margin of every page. */
export function certifiedFooterTemplate(
    item: FooterDocument,
    settings: FooterSettings = defaultFooterSettings,
    sideMarginMm = 16,
) {
    return `<style>${certifiedFooterCss}</style><div style="box-sizing:border-box;width:100%;padding:0 ${sideMarginMm}mm 4mm">${certifiedFooterHtml(item, settings)}</div>`;
}
