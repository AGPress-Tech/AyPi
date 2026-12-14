import sanitizeHtml from "./html-runtime";
import { badRequest } from "../../shared/http/errors";
import {
    certifiedFooterCss,
    certifiedFooterHtml,
    defaultFooterSettings,
    validDocumentImage,
    type FooterSettings,
} from "./footer-model";
import {
    qualityPageFlowCss,
    qualityPageLayoutStyle,
} from "./page-layout-model";
import { qualityDocumentHeadingContent } from "./heading-model";

export function cleanInstructionHtml(value: unknown) {
    if (value == null) return "";
    if (typeof value !== "string" || value.length > 2000000)
        throw badRequest(
            "Il documento supera la dimensione consentita (2 MB).",
        );
    return sanitizeHtml(value, {
        allowedTags: [
            "p",
            "br",
            "h1",
            "h2",
            "h3",
            "strong",
            "b",
            "em",
            "i",
            "u",
            "s",
            "sub",
            "sup",
            "span",
            "ul",
            "ol",
            "li",
            "blockquote",
            "hr",
            "table",
            "tbody",
            "thead",
            "tr",
            "th",
            "td",
            "colgroup",
            "col",
            "img",
            "div",
        ],
        allowedAttributes: {
            "*": ["style"],
            ol: ["start"],
            td: ["colspan", "rowspan", "colwidth"],
            th: ["colspan", "rowspan", "colwidth"],
            img: ["src", "alt", "width"],
            div: ["data-page-break", "class"],
        },
        allowedClasses: { div: ["document-page-break"] },
        allowedSchemesByTag: { img: ["data"] },
        exclusiveFilter: (frame) =>
            frame.tag === "img" && !validDocumentImage(frame.attribs.src),
        transformTags: {
            img: (_tag, attributes) => ({
                tagName: "img",
                attribs: {
                    src: attributes.src,
                    alt: String(attributes.alt || "").slice(0, 200),
                    width: ["25%", "50%", "75%", "100%"].includes(
                        attributes.width,
                    )
                        ? attributes.width
                        : "100%",
                },
            }),
        },
        allowedStyles: {
            col: {
                width: [/^\d{1,4}(\.\d+)?px$/],
                "min-width": [/^\d{1,4}(\.\d+)?px$/],
            },
            table: {
                width: [/^\d{1,4}(\.\d+)?px$/, /^100%$/],
                "min-width": [/^\d{1,4}(\.\d+)?px$/],
            },
            "*": {
                "text-align": [/^(left|center|right|justify)$/],
                "font-family": [
                    /^['"]?(Arial|Calibri|Cambria|Georgia|Verdana|Times New Roman|Segoe UI|Century Gothic)['"]?(,\s*(sans-serif|serif))?$/i,
                ],
                "font-size": [
                    /^(8|9|10|11|12|14|16|18|20|24|28|32|36|48|72)(px|pt)$/,
                ],
                color: [
                    /^#[0-9a-f]{3,8}$/i,
                    /^rgb\(\d{1,3},\s*\d{1,3},\s*\d{1,3}\)$/,
                ],
                "background-color": [
                    /^#[0-9a-f]{3,8}$/i,
                    /^rgb\(\d{1,3},\s*\d{1,3},\s*\d{1,3}\)$/,
                ],
                "line-height": [/^(1|1\.15|1\.5|2|2\.5|3)$/],
                "margin-left": [/^(0|10|20|30|40|50|60)mm$/],
                "margin-bottom": [/^(0|6|8|12|18)pt$/],
            },
        },
        disallowedTagsMode: "discard",
    });
}
export function instructionPrintHtml(
    item: any,
    settings: FooterSettings = defaultFooterSettings,
) {
    const html = cleanInstructionHtml(item.instructionHtml);
    return `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>
    @page{size:A4;margin:16mm 16mm 34mm}*{box-sizing:border-box}body{font:11pt Calibri,Arial,sans-serif;color:#111;margin:0;overflow-wrap:anywhere}h1{font-size:18pt}h2{font-size:15pt}h3{font-size:13pt}table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{border:1px solid #888;padding:5px;vertical-align:top}p{margin:0 0 8px}blockquote{border-left:3px solid #aaa;padding-left:12px}header{border-bottom:1px solid #888;margin-bottom:18px}.document-title{margin:0 0 8px}img{max-width:100%;height:auto}.document-page-break{break-after:page}
    ${certifiedFooterCss}
    ${qualityPageFlowCss}
    body{width:calc(210mm - var(--quality-margin-left,16mm) - var(--quality-margin-right,16mm))}.certified-footer{margin-top:8mm}@media print{.certified-footer{display:none}}
    </style></head><body style="${qualityPageLayoutStyle(item.pageLayout)}"><div class="quality-document-flow" data-quality-flow><header class="quality-document-heading">${qualityDocumentHeadingContent(item, settings)}</header><main data-quality-body>${html}</main></div>${certifiedFooterHtml(item, settings)}</body></html>`;
}
