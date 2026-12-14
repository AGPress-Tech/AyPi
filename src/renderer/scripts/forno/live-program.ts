export type LiveProgram = {
    timestampMs: number;
    mode: number;
    status: number;
    program: string;
    segment: string;
    segmentType: number;
    programRemainingMs?: number | null;
    segmentRemainingMs?: number | null;
};

export function remainingTime(value: number | null | undefined) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
        return "—";
    const seconds = Math.ceil(value / 1000);
    const time = [
        Math.floor(seconds / 3600),
        Math.floor(seconds / 60) % 60,
        seconds % 60,
    ]
        .map((n) => String(n).padStart(2, "0"))
        .join(":");
    // The instrument caps its remaining-time indication at 500 hours.
    return (value >= 1800000000 ? "≥ " : "") + time;
}

export function renderLiveProgram(
    root: HTMLElement,
    value: LiveProgram | null,
    now: number,
) {
    const set = (id: string, text: string) => {
        root.querySelector<HTMLElement>("#" + id)!.textContent = text;
    };
    if (
        !value ||
        !Number.isFinite(value.timestampMs) ||
        now - value.timestampMs > 5000 ||
        now < value.timestampMs - 1000
    ) {
        set("live-program-name", "—");
        set("live-program-remaining", "—");
        set("live-program-phase", "—");
        set("live-phase-remaining", "—");
        return;
    }
    const reset = value.mode === 1 || !!(value.status & 1);
    const complete = !reset && !!(value.status & 32);
    const kind =
        ["Fine ciclo", "Rampa", "Stasi", "Gradino", "Attesa", "Ripetizione"][
            value.segmentType
        ] || "Fase";
    const state =
        value.status & 8
            ? "Holdback"
            : value.status & 16
              ? "Attesa"
              : value.mode === 4 || value.status & 4
                ? "In pausa"
                : "";
    const phase = value.segment ? `${value.segment} · ${kind}` : kind;
    set(
        "live-program-name",
        reset ? "Nessun programma in corso" : value.program || "—",
    );
    set(
        "live-program-remaining",
        reset ? "—" : remainingTime(complete ? 0 : value.programRemainingMs),
    );
    set(
        "live-program-phase",
        reset
            ? "—"
            : complete
              ? "Completato"
              : phase + (state ? ` · ${state}` : ""),
    );
    set(
        "live-phase-remaining",
        reset ? "—" : remainingTime(complete ? 0 : value.segmentRemainingMs),
    );
}
