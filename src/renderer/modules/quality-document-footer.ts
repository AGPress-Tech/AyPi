export type QualityDocumentFooter = {code:string;edition:string;date:string;issuedBy:string;approvedBy:string};
export function qualityDocumentFooterHtml(item: QualityDocumentFooter) {
    const escape=(value:unknown)=>String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]!);
    return `<table class="quality-document-footer" aria-label="Revisione del modello documentale"><thead><tr>${["DOCUMENTO","EDIZIONE","DATA","Firma Emissione","Firma Approvazione"].map(label=>`<th>${label}</th>`).join("")}</tr></thead><tbody><tr>${[item.code,item.edition,item.date.split("-").reverse().join("/"),item.issuedBy,item.approvedBy].map(value=>`<td>${escape(value)}</td>`).join("")}</tr></tbody></table>`;
}
