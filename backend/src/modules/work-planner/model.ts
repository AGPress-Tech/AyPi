import { badRequest } from "../../shared/http/errors";

export const statuses = ["Non Iniziato", "In Corso", "In Sospeso", "Completato"] as const;
export const priorities = ["ALTA", "MEDIA", "BASSA", "N.D."] as const;
export type Project = {
    id: string; revision: number; title: string; subject: string; status: string;
    priority: string; description: string; nextStep: string; progress: number | null;
    createdDate: string; updatedDate: string; completedDate: string; dueDate: string;
    recordedAt: string; modifiedAt: string; managed?: "aypi-git"; origin?: { sheet: string; row: number; hash: string };
};
export function text(value: unknown, name: string, limit = 2000) {
    if (typeof value !== "string" || value.length > limit || value.includes("\0")) throw badRequest(`${name}: testo non valido (massimo ${limit} caratteri).`);
    return value.trim();
}
export function date(value: unknown, name: string) {
    const s = text(value ?? "", name, 10);
    if (s && (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(s + "T12:00:00Z")) || new Date(s + "T12:00:00Z").toISOString().slice(0, 10) !== s)) throw badRequest(`${name}: data non valida.`);
    return s;
}
export function validateProject(raw: any) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw badRequest("Progetto non valido.");
    const title = text(raw.title, "Titolo");
    if (!title) throw badRequest("Inserire il titolo del progetto.");
    if (!(statuses as readonly string[]).includes(raw.status)) throw badRequest("Stato non valido.");
    if (!(priorities as readonly string[]).includes(raw.priority)) throw badRequest("Priorità non valida.");
    const progress = raw.progress === null || raw.progress === "" || raw.progress === undefined ? null : raw.progress;
    if (progress !== null && (typeof progress !== "number" || !Number.isFinite(progress) || progress < 0 || progress > 100)) throw badRequest("Avanzamento: inserire un numero tra 0 e 100, oppure lasciare vuoto.");
    return {
        title, subject: text(raw.subject ?? "", "Ambito"), status: raw.status as string, priority: raw.priority as string,
        description: text(raw.description ?? "", "Descrizione", 20000), nextStep: text(raw.nextStep ?? "", "Prossimo passo", 20000), progress,
        createdDate: date(raw.createdDate, "Creazione"), updatedDate: date(raw.updatedDate, "Aggiornamento"),
        completedDate: date(raw.completedDate, "Completamento"), dueDate: date(raw.dueDate, "Scadenza"),
    };
}
export function todayRome() { return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date()); }
