export type CalculatedColumn = { id: string; label: string; formula: string };
type Node = { kind: string; value?: string | number; children?: Node[] };
function roundDecimal(value:number, digits:number) {
    if(!Number.isInteger(digits))return NaN;
    if(digits>308)return value;
    if(digits< -308)return 0;
    const shift=(number:number, exponent:number)=>{
        const [coefficient,power="0"]=String(number).split("e");
        return Number(`${coefficient}e${Number(power)+exponent}`);
    };
    const shifted=shift(Math.abs(value),digits);
    if(!Number.isFinite(shifted))return value;
    // Decimal half away from zero; avoid 1.005 * 100 binary rounding errors.
    return (value<0?-1:1)*shift(Math.round(shifted),-digits);
}
// Closed arithmetic grammar: no JavaScript, property access, SQL or workbook execution.
export function compileCalculation(formula: string) {
    if (typeof formula !== "string" || !formula.trim() || formula.length > 1000)
        throw Error("Inserire una formula, massimo 1000 caratteri.");
    const text = formula.replace(/^\s*=/, ""), tokens: string[] = [];
    let offset = 0;
    while (offset < text.length) {
        const match = /^\s*(\[[^\]\r\n]+\]|(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[A-Za-z]+|[+*/^(),;-])/i.exec(text.slice(offset));
        if (!match) { if (!text.slice(offset).trim()) break; throw Error("Simbolo non valido nella formula."); }
        tokens.push(match[1]); offset += match[0].length;
    }
    let position = 0, depth = 0;
    const references = new Set<string>();
    const functions = new Set(["ABS", "MIN", "MAX", "ROUND"]);
    function expression(minimum = 0): Node {
        if (++depth > 40) throw Error("Formula troppo annidata.");
        const token = tokens[position++]; let left: Node;
        if (token === "+" || token === "-") left = { kind: "unary", value: token, children: [expression(2)] };
        else if (token === "(") {
            left = expression(); if (tokens[position++] !== ")") throw Error("Parentesi non chiusa.");
        } else if (token?.startsWith("[")) {
            const key = token.slice(1, -1); references.add(key); left = { kind: "field", value: key };
        } else if (token && /^\d|^\./.test(token)) left = { kind: "number", value: Number(token) };
        else if (token && functions.has(token.toUpperCase())) {
            if (tokens[position++] !== "(") throw Error("Funzione senza parentesi.");
            const args: Node[] = [expression()];
            while ([",", ";"].includes(tokens[position])) { position++; args.push(expression()); }
            if (tokens[position++] !== ")") throw Error("Argomenti non validi.");
            const name = token.toUpperCase();
            if ((name === "ABS" && args.length !== 1) || (name === "ROUND" && args.length !== 2)) throw Error("Numero di argomenti non valido.");
            left = { kind: "call", value: name, children: args };
        } else throw Error("Valore o colonna attesi. Usare [chiave colonna].");
        const priority: Record<string, number> = { "+": 1, "-": 1, "*": 2, "/": 2, "^": 3 };
        while ((priority[tokens[position]] || 0) > minimum) {
            const operator = tokens[position++], precedence = priority[operator];
            left = { kind: "binary", value: operator, children: [left, expression(operator === "^" ? precedence - 1 : precedence)] };
        }
        depth--; return left;
    }
    const tree = expression();
    if (position !== tokens.length) throw Error("Formula incompleta o simboli non ammessi.");
    function evaluate(node: Node, values: Record<string, unknown>): number | null {
        if (node.kind === "number") return Number.isFinite(node.value) ? node.value as number : null;
        if (node.kind === "field") {
            const value = values[String(node.value)];
            return typeof value === "number" && Number.isFinite(value) ? value : null;
        }
        const args = node.children!.map(child => evaluate(child, values));
        if (args.some(value => value === null)) return null;
        const [a, b] = args as number[];
        let result: number;
        if (node.kind === "unary") result = node.value === "-" ? -a : a;
        else if (node.kind === "call") {
            if (node.value === "ABS") result = Math.abs(a);
            else if (node.value === "MIN") result = Math.min(...args as number[]);
            else if (node.value === "MAX") result = Math.max(...args as number[]);
            else result = roundDecimal(a,b);
        } else result = node.value === "+" ? a + b : node.value === "-" ? a - b : node.value === "*" ? a * b : node.value === "/" ? (b === 0 ? NaN : a / b) : a ** b;
        return Number.isFinite(result) ? result : null;
    }
    return { references: [...references], evaluate: (values: Record<string, unknown>) => evaluate(tree, values) };
}
export function validateCalculatedColumns(input: unknown): Record<string, CalculatedColumn[]> {
    if (input === undefined) return {};
    if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length > 40) throw Error("Colonne calcolate non valide.");
    const result: Record<string, CalculatedColumn[]> = {};
    for (const [scope, definitions] of Object.entries(input)) {
        if (!/^[\w:-]{1,80}$/.test(scope) || ["__proto__", "constructor", "prototype"].includes(scope) || !Array.isArray(definitions) || definitions.length > 30) throw Error("Ambito o numero di colonne non valido.");
        const ids = new Set<string>();
        result[scope] = definitions.map(column => {
            if (!column || Object.keys(column).some(key => !["id", "label", "formula"].includes(key)) || !/^calc-[\w-]{1,80}$/.test(column.id) || ids.has(column.id) || typeof column.label !== "string" || !column.label.trim() || column.label.length > 80) throw Error("Nome o identificatore colonna non valido.");
            const compiled=compileCalculation(column.formula);
            if(compiled.references.some(key=>key.startsWith("calc-")&&!ids.has(key))) throw Error("Dipendenza fra colonne calcolate non valida o circolare.");
            ids.add(column.id);
            return { id: column.id, label: column.label.trim(), formula: column.formula };
        });
    }
    return result;
}
export function applyCalculations(values: Record<string, unknown>, definitions: CalculatedColumn[]) {
    return prepareCalculations(definitions)(values);
}
export function prepareCalculations(definitions: CalculatedColumn[]) {
    const compiled = definitions.map(column => ({ id: column.id, ...compileCalculation(column.formula) }));
    return (values: Record<string, unknown>) => {
        const next = { ...values };
        for (const column of compiled) next[column.id] = column.evaluate(next);
        return next;
    };
}
