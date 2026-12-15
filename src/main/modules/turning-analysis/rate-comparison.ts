export function rateComparison(actual: unknown, reference: unknown) {
    if(typeof actual!=="number" || !Number.isFinite(actual) || typeof reference!=="number" || !Number.isFinite(reference) || reference<=0) return null;
    const difference=actual-reference;
    return { below:difference<0, difference, intensity:Math.min(1,Math.abs(difference)/Math.max(Math.abs(actual),reference)) };
}
