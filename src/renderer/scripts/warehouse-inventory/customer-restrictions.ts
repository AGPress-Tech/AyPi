// Existing customer restriction rules; no DOM, persistence or implicit warehouse state.
export type CustomerRestriction = { whitelist: string[]; blacklist: string[] };

export function normalizeCustomer(value: unknown) {
    return String(value || "")
        .trim()
        .toUpperCase();
}

export function parseCustomerList(value: unknown) {
    return Array.from(
        new Set(
            String(value || "")
                .split(/[,;\n]+/)
                .map(normalizeCustomer)
                .filter(Boolean),
        ),
    );
}

export function hasRestriction(rule: CustomerRestriction | null | undefined) {
    return Boolean(rule && (rule.whitelist.length || rule.blacklist.length));
}

export function restrictionLabel(rule: CustomerRestriction | null | undefined) {
    if (!hasRestriction(rule)) return "—";
    const parts = [];
    if (rule.whitelist.length) parts.push(`Solo: ${rule.whitelist.join(", ")}`);
    if (rule.blacklist.length)
        parts.push(`Esclusi: ${rule.blacklist.join(", ")}`);
    return parts.join(" · ");
}

export function ruleAllowsCustomer(rule: CustomerRestriction | null | undefined, customer: unknown) {
    if (!hasRestriction(rule)) return true;
    const normalized = normalizeCustomer(customer);
    if (rule.whitelist.length && !rule.whitelist.includes(normalized))
        return false;
    if (rule.blacklist.includes(normalized)) return false;
    return true;
}

export function validateRestriction(rule: CustomerRestriction) {
    const overlap = rule.whitelist.filter((customer) =>
        rule.blacklist.includes(customer),
    );
    return overlap.length
        ? `Cliente presente sia in whitelist sia in blacklist: ${overlap.join(", ")}`
        : "";
}

export function storeRestriction(collection: Map<string, CustomerRestriction>, key: string, rule: CustomerRestriction) {
    if (hasRestriction(rule)) collection.set(key, rule);
    else collection.delete(key);
}
