import * as XLSX from "xlsx";
import { createHash } from "crypto";

export const WORK_PLAN_SOURCE = "\\\\Dl360\\pubbliche\\TECH\\Programma di lavoro.xlsx";
const headers = ["Priorità", "Lavoro", "sbjct", "Check", "Info aggiuntive?", "Creazione", "Update", "Completamento"];
const statuses = ["Non Iniziato", "In Corso", "In Sospeso", "Completato"], priorities = ["ALTA", "MEDIA", "BASSA", "N.D."];
export function parseWorkPlan(bytes: Buffer, source: string) {
    if (bytes.length > 10 * 1024 * 1024) throw Error("Il file supera 10 MiB.");
    const book = XLSX.read(bytes, { type: "buffer", cellDates: false });
    const sheet = book.SheetNames.find(name => {
        const first = XLSX.utils.sheet_to_json<any[]>(book.Sheets[name], { header: 1, range: 0, defval: "", blankrows: false })[0];
        return headers.every((h, i) => String(first?.[i] ?? "").trim() === h);
    });
    if (!sheet) throw Error("Non trovo le otto colonne del programma di lavoro. Nessun dato importato.");
    const rows = XLSX.utils.sheet_to_json<any[]>(book.Sheets[sheet], { header: 1, defval: "", blankrows: true });
    const warnings: string[] = [], projects: any[] = [];
    const date = (v: any, row: number, label: string) => {
        if (v === "" || v == null) return "";
        if (typeof v === "number") { const d = XLSX.SSF.parse_date_code(v); if (d && d.y >= 1900 && d.y <= 9999) return `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`; }
        const s = String(v).trim(), m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
        const iso = m ? `${m[3]}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}` : s;
        if (/^\d{4}-\d{2}-\d{2}$/.test(iso) && Number.isFinite(Date.parse(iso + "T12:00:00Z")) && new Date(iso + "T12:00:00Z").toISOString().slice(0,10) === iso) return iso;
        throw Error(`Riga ${row}: ${label} non è una data riconosciuta. Correggere il file prima di importare.`);
    };
    rows.slice(1).forEach((row, i) => {
        if (row.every(v => v === "" || v == null)) return;
        const n = i + 2, [priority, title, subject, status, description, created, updated, completed] = row.map(v => typeof v === "string" ? v.trim() : v);
        if (!title || !priorities.includes(priority) || !statuses.includes(status)) throw Error(`Riga ${n}: titolo, stato o priorità non riconosciuti. Importazione interrotta senza scritture.`);
        const p = { row: n, priority, title, subject: String(subject || ""), status, description: String(description || ""), createdDate: date(created,n,"Creazione"), updatedDate: date(updated,n,"Update"), completedDate: date(completed,n,"Completamento"), dueDate: "", progress: null, nextStep: "", original: row };
        if (p.status === "Completato" && !p.completedDate) warnings.push(`Riga ${n}: completato senza data di completamento; la data resta vuota.`);
        if (p.completedDate && p.status !== "Completato") warnings.push(`Riga ${n}: data di completamento presente con stato ${p.status}; entrambi conservati.`);
        projects.push(p);
    });
    if (!projects.length || projects.length > 2000) throw Error("Il file deve contenere da 1 a 2000 progetti.");
    return { source, sheet, hash: createHash("sha256").update(bytes).digest("hex"), projects, warnings };
}
