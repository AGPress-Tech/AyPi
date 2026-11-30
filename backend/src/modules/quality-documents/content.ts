import sanitizeHtml from "./html-runtime";
import { badRequest } from "../../shared/http/errors";

export function cleanInstructionHtml(value: unknown) {
    if (value == null) return "";
    if (typeof value !== "string" || value.length > 200000) throw badRequest("Il testo dell’istruzione supera la dimensione consentita.");
    return sanitizeHtml(value, {
        allowedTags: ["p","br","h1","h2","h3","strong","b","em","i","u","s","span","ul","ol","li","blockquote","hr","table","tbody","thead","tr","th","td","colgroup","col"],
        allowedAttributes: {"*": ["style"], ol:["start"], td:["colspan","rowspan","colwidth"], th:["colspan","rowspan","colwidth"]},
        allowedStyles: {"*": {
            "text-align": [/^(left|center|right|justify)$/],
            "font-family": [/^['"]?(Arial|Calibri|Cambria|Georgia|Verdana|Times New Roman|Segoe UI)['"]?(,\s*(sans-serif|serif))?$/i],
            "font-size": [/^(8|9|10|11|12|14|16|18|20|24|28|32|36|48|72)(px|pt)$/],
            color: [/^#[0-9a-f]{3,8}$/i,/^rgb\(\d{1,3},\s*\d{1,3},\s*\d{1,3}\)$/],
            "background-color": [/^#[0-9a-f]{3,8}$/i,/^rgb\(\d{1,3},\s*\d{1,3},\s*\d{1,3}\)$/],
        }},
        disallowedTagsMode: "discard",
    });
}
const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]!);
export function instructionPrintHtml(item: any) {
    const html=cleanInstructionHtml(item.instructionHtml);
    return `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>
    @page{size:A4;margin:16mm}*{box-sizing:border-box}body{font:11pt Calibri,Arial,sans-serif;color:#111;margin:0;overflow-wrap:anywhere}h1{font-size:18pt}h2{font-size:15pt}h3{font-size:13pt}table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{border:1px solid #888;padding:5px;vertical-align:top}p{margin:0 0 8px}blockquote{border-left:3px solid #aaa;padding-left:12px}header{border-bottom:1px solid #888;margin-bottom:18px}footer{font-size:8pt;margin-top:20px;break-inside:avoid}footer td,footer th{text-align:center;font-weight:400}.document-title{margin:0 0 8px}
    </style></head><body><header><p>${escape(item.code)}</p><h1 class="document-title">${escape(item.title)}</h1></header>${html}<footer><table><tr><th>DOCUMENTO</th><th>EDIZIONE</th><th>DATA</th><th>Firma Emissione</th><th>Firma Approvazione</th></tr><tr>${[item.code,item.edition,item.date?item.date.split("-").reverse().join("/"):"",item.issuedBy,item.approvedBy].map(v=>`<td>${escape(v)}</td>`).join("")}</tr></table></footer></body></html>`;
}
