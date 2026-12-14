/** Identical typography and content width in the editable sheet and its PDF. */
export type QualityPageLayout = {
    top: number;
    right: number;
    bottom: number;
    left: number;
};
export const defaultQualityPageLayout: QualityPageLayout = {
    top: 16,
    right: 16,
    bottom: 34,
    left: 16,
};
export function normalizeQualityPageLayout(value: any): QualityPageLayout {
    if (value == null) return { ...defaultQualityPageLayout };
    const result = {} as QualityPageLayout;
    for (const key of ["top", "right", "bottom", "left"] as const) {
        const n = value[key];
        if (typeof n !== "number" || !Number.isFinite(n) || n < 5 || n > 60)
            throw Error("I margini devono essere compresi tra 5 e 60 mm.");
        result[key] = Math.round(n * 10) / 10;
    }
    return result;
}
export function qualityPageLayoutStyle(value?: QualityPageLayout) {
    return Object.entries(normalizeQualityPageLayout(value))
        .map(([key, n]) => "--quality-margin-" + key + ":" + n + "mm")
        .join(";");
}
export const qualityPageFlowCss = `
.quality-document-flow{box-sizing:border-box;display:flow-root;width:calc(210mm - var(--quality-margin-left,16mm) - var(--quality-margin-right,16mm));color:#111;font:11pt/1.15 Calibri,Arial,sans-serif;overflow-wrap:anywhere;position:relative}
.quality-document-flow [data-quality-body],.quality-document-flow .tiptap{display:flow-root;min-height:0!important;margin:0;padding:0;outline:none}
.quality-document-flow p{margin:0 0 8px}.quality-document-flow p:empty:before{content:'\\00a0'}
.quality-document-flow h1{font-size:18pt;line-height:1.15;margin:0 0 12px}.quality-document-flow h2{font-size:15pt;line-height:1.15;margin:18px 0 10px}.quality-document-flow h3{font-size:13pt;line-height:1.15;margin:16px 0 8px}
.quality-document-heading{position:absolute;top:calc(4mm - var(--quality-margin-top,16mm));left:0;right:0;display:grid;grid-template-columns:minmax(0,1fr) 50mm minmax(0,1fr);column-gap:3mm;align-items:center;min-height:14mm;border-bottom:1px solid #888;margin:0;color:#111;font:8pt/1.1 Calibri,Arial,sans-serif;user-select:none}.quality-heading-text{min-width:0;overflow-wrap:anywhere}.quality-document-heading .quality-heading-logo{display:block;grid-column:2;width:50mm;height:14mm;max-width:100%;max-height:14mm;object-fit:contain;margin:0;pointer-events:none}.quality-document-flow .quality-document-heading h1,.quality-document-heading h1{font:700 14pt/1.1 Calibri,Arial,sans-serif;margin:1px 0 3px}.quality-document-flow .quality-document-heading p,.quality-document-heading p{font:8pt/1.1 Calibri,Arial,sans-serif;margin:0}
.quality-document-flow table{font:inherit;width:100%;border-collapse:collapse;table-layout:fixed;margin:12px 0}.quality-document-flow :is(td,th){border:1px solid #888;padding:5px;vertical-align:top;position:relative;white-space:normal;overflow-wrap:anywhere;background:transparent;color:#111;font:inherit}.quality-document-flow th{background:#f3f3f3;font-weight:bold}
.quality-document-flow .tableWrapper{display:flow-root;margin:12px 0;overflow:visible}.quality-document-flow .tableWrapper table{margin:0}
.quality-document-flow blockquote{border-left:3px solid #aaa;padding-left:12px;margin:12px 0}
.quality-document-flow img{display:block;max-width:100%;max-height:var(--quality-content-height,247mm);object-fit:contain;height:auto;margin:8px auto}
.quality-document-flow .document-page-break{display:block;height:0!important;margin:0!important;padding:0!important;border:0!important;break-after:auto}.quality-document-flow .document-page-break:after{content:none!important}
.quality-measuring [data-quality-gap]{display:none!important}.quality-document-flow .quality-page-gap{padding:0!important;margin:0!important;border:0!important;background:transparent!important;user-select:none;pointer-events:none}.quality-document-flow tr.quality-page-gap>td{padding:0!important;border:0!important;min-width:0!important;background:transparent!important}
`;
