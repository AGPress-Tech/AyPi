import { CalculatedColumn, compileCalculation } from "../../main/modules/turning-analysis/calculated-columns";
const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
export function openCalculatedEditor(options: {
    columns: { key: string; label: string }[];
    definitions: CalculatedColumn[];
    save: (definitions: CalculatedColumn[]) => Promise<void>;
}) {
    if (document.querySelector("#turningCalculatedDialog")) return;
    const origin = document.activeElement as HTMLElement;
    const dialog = document.createElement("dialog");
    dialog.id = "turningCalculatedDialog";
    dialog.innerHTML = `<form><div class="dialog-heading"><h2>Colonne calcolate</h2><button type="button" data-close aria-label="Chiudi">×</button></div><div data-list></div><div class="dialog-fields"><label>Nome<input name="label" maxlength="80" required></label><label>Inserisci un campo<select name="field"><option value="">Scegli una colonna…</option></select></label><label>Formula<input name="formula" maxlength="1000" required placeholder="[ricavo] / [ore]"></label></div><p class="dialog-note">Usa i campi fra parentesi quadre, + − * / ^ e parentesi. Funzioni: ABS, MIN, MAX, ROUND; decimali con punto, argomenti con ;. Solo valori numerici; dati mancanti e divisioni per zero restano vuoti. Nelle tabelle aggregate la formula usa i valori della riga, anche sui totali.</p><p data-error role="alert"></p><div class="dialog-actions"><button type="button" data-new>Nuova colonna</button><button type="submit" class="primary">Salva colonna</button></div></form>`;
    document.body.append(dialog);
    let definitions = options.definitions.map(c => ({...c})), editing = -1, busy = false;
    const form = dialog.querySelector("form")!;
    const label = form.elements.namedItem("label") as HTMLInputElement;
    const formula = form.elements.namedItem("formula") as HTMLInputElement;
    const field = form.elements.namedItem("field") as HTMLSelectElement;
    const error = (text = "") => { dialog.querySelector("[data-error]")!.textContent = text; };
    function draw() {
        dialog.querySelector("[data-list]")!.innerHTML = definitions.map((c,i) => `<p><button type="button" data-edit="${i}">${esc(c.label)}</button> <code>${esc(c.formula)}</code> <button type="button" data-delete="${i}">Elimina</button></p>`).join("");
        field.innerHTML = '<option value="">Scegli una colonna…</option>' + [...options.columns, ...definitions.slice(0, editing < 0 ? definitions.length : editing).map(c=>({key:c.id,label:c.label}))].map(c=>`<option value="${esc(c.key)}">${esc(c.label)} · [${esc(c.key)}]</option>`).join("");
    }
    async function persist(next: CalculatedColumn[]) {
        if (busy) return;
        busy = true; dialog.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>("button,input,select").forEach(b=>b.disabled=true);
        try { await options.save(next); definitions = next; editing = -1; form.reset(); draw(); error("Salvato su questo PC."); }
        catch(e) { error((e as Error).message); }
        finally { busy = false; dialog.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>("button,input,select").forEach(b=>b.disabled=false); }
    }
    field.onchange = () => {
        if (field.value) { formula.setRangeText(`[${field.value}]`, formula.selectionStart ?? formula.value.length, formula.selectionEnd ?? formula.value.length, "end"); formula.focus(); }
        field.value = "";
    };
    form.onsubmit = event => {
        event.preventDefault(); if(busy) return;
        try {
            const compiled = compileCalculation(formula.value);
            const available = new Set([...options.columns.map(c=>c.key), ...definitions.slice(0, editing < 0 ? definitions.length : editing).map(c=>c.id)]);
            if (compiled.references.some(key=>!available.has(key))) throw Error("La formula contiene una colonna assente o una dipendenza circolare. Usa il selettore dei campi.");
            const next = definitions.map(c=>({...c}));
            if (next.some((c,i)=>i!==editing && c.label.toLocaleLowerCase("it")===label.value.trim().toLocaleLowerCase("it"))) throw Error("Esiste già una colonna con questo nome.");
            if(options.columns.some(c=>c.label.toLocaleLowerCase("it")===label.value.trim().toLocaleLowerCase("it")))throw Error("Questo nome è già usato da una colonna di origine.");
            const column = {id:editing<0 ? `calc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,7)}` : next[editing].id,label:label.value.trim(),formula:formula.value};
            if(editing<0) next.push(column); else next[editing]=column;
            void persist(next);
        } catch(e) {error((e as Error).message);}
    };
    dialog.addEventListener("click",event=>{
        const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button"); if(!button || busy) return;
        if(button.hasAttribute("data-close")) dialog.close();
        else if(button.hasAttribute("data-new")) {editing=-1;form.reset();draw();error();label.focus();}
        else if(button.dataset.edit!==undefined) {editing=+button.dataset.edit;label.value=definitions[editing].label;formula.value=definitions[editing].formula;draw();error();formula.focus();}
        else if(button.dataset.delete!==undefined) {
            const index=+button.dataset.delete, id=definitions[index].id;
            if(definitions.some((c,i)=>i!==index&&compileCalculation(c.formula).references.includes(id))) error("La colonna è usata da un’altra formula: modifica prima quella formula.");
            else void persist(definitions.filter((_,i)=>i!==index));
        }
    });
    dialog.addEventListener("cancel",event=>{if(busy)event.preventDefault();});
    dialog.addEventListener("close",()=>{dialog.remove();if(origin?.isConnected)origin.focus();else document.querySelector<HTMLElement>("[data-calculated-open]")?.focus();},{once:true});
    draw();dialog.showModal();label.focus();
}
