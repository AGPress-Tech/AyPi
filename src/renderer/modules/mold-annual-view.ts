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
const number = (n: any) =>
    n == null
        ? "—"
        : Number(n).toLocaleString("it-IT", { maximumFractionDigits: 2 });
export function renderMoldAnnualView(annual: any, kind: string, scope: string) {
    const progress = scope === "in-progress",
        report = progress ? annual.report.inProgress : annual.report;
    if (!report)
        return "<p>Per questa analisi occorre aggiornare il backend AyPi.</p>";
    const target = (title: string, value: any) =>
        `<section class="mold-annual-target"><span>Soglia annuale · ${annual.year}</span><strong>${title}</strong><b>${value == null ? "Da impostare" : number(value) + " h"}</b></section>`;
    const targets = `<div class="mold-annual-targets">${target("Progettazione, simulazione e CAM", annual.designThreshold)}${target("Lavorazione meccanica", annual.mechanicalThreshold)}</div>`;
    const panel = (name: string, group: any) =>
        `<section><h3>${name}</h3><div class="mold-annual-average"><div><span>Tempo medio per lavorazione${progress ? " · provvisorio" : ""}</span><strong>${number(group.average)} h</strong></div><div><span>Soglia annuale</span><strong>${group.threshold == null ? "Da impostare" : number(group.threshold) + " h"}</strong></div><div><span>Scostamento dalla soglia</span><strong>${group.threshold == null || group.average == null ? "—" : (group.average > group.threshold ? "+" : "") + number(group.average - group.threshold) + " h"}</strong></div></div><p class="mold-note">${group.averageCount ?? 0} lavorazioni con tempi compilati</p><table><thead><tr><th>Indicatore</th><th>Sotto soglia</th><th>In soglia</th><th>Sopra soglia</th></tr></thead><tbody><tr><td>Numero</td>${group.bands.map((b: any) => `<td>${group.threshold == null ? "—" : b.count}</td>`).join("")}</tr><tr><td>Totale ore</td>${group.bands.map((b: any) => `<td>${group.threshold == null ? "—" : number(b.hours)}</td>`).join("")}</tr><tr><td>% ore</td>${group.bands.map((b: any) => `<td>${group.threshold == null ? "—" : number(b.share * 100) + "%"}</td>`).join("")}</tr><tr><td>Media dei totali delle tre fasce</td><td colspan="3">${number(group.media)} h</td></tr></tbody></table></section>`;
    const pending = (annual.report.inProgress?.records || []).filter(
            (r: any) => r.kind === kind,
        ),
        pendingHours = pending.reduce((n: number, r: any) => n + r.total, 0);
    const notice = progress
        ? '<p class="mold-note">Dati provvisori: le lavorazioni aperte sono mostrate nell’anno della data di creazione o della prima registrazione ore. Alla conclusione, tutte le ore rientreranno nell’anno di conclusione.</p>'
        : `<p class="mold-note">Risultati conclusi · In corso nell’anno: ${pending.length} lavorazioni, ${number(pendingHours)} h già registrate.</p>`;
    return (
        targets +
        notice +
        (report.undated.length
            ? `<p class="mold-note">${report.undated.length} lavorazioni senza una data utile: anno non determinabile.</p>`
            : "") +
        report.groups
            .filter((g: any) => g.kind === kind)
            .map(
                (g: any) =>
                    `<h3>${esc(g.label)} · ${g.count} ${g.type === "construction" ? "elementi" : "interventi su " + g.uniqueElements + " elementi"}</h3><div class="mold-annual-grid" data-view-anchor="${kind}:${g.type}">${panel("Progettazione, simulazione e CAM", g.design)}${panel("Lavorazione meccanica", g.mechanical)}</div>`,
            )
            .join("") +
        (!progress && annual.report.missingHours
            ? `<p class="mold-note">${annual.report.missingHours} lavorazioni con tempi da completare.</p>`
            : "")
    );
}
