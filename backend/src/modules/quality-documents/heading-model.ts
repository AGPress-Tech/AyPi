import { defaultFooterSettings, type FooterSettings } from "./footer-model";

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

/** Automatic document chrome shared by the A4 view and the printed document. */
export function qualityDocumentHeadingContent(
    item: { code: string; title?: string },
    settings: FooterSettings = defaultFooterSettings,
) {
    return `<div class="quality-heading-text"><p>${escape(item.code)}</p><h1 class="document-title">${escape(item.title)}</h1></div><img class="quality-heading-logo" src="${escape(settings.logoDataUrl)}" alt="A.G. PRESS" draggable="false">`;
}
