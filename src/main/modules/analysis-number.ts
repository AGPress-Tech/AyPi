/** Display only: never round source values, calculations or exports. */
export function formatAnalysisNumber(value: unknown, digits = 3): string {
    const maximumFractionDigits = Math.max(0, Math.min(3, digits));
    const numeric = Number(value);
    return new Intl.NumberFormat("it-IT", { maximumFractionDigits }).format(
        Math.abs(numeric) < 0.5 * 10 ** -maximumFractionDigits ? 0 : numeric,
    );
}
