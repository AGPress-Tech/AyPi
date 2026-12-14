import {
    qualityDocumentFooterHtml,
    defaultFooterSettings,
    footerFonts,
    normalizeFooterSettings,
    installCertifiedFooterStyles,
    type FooterSettings,
} from "./quality-document-footer";
import { confirmDiscardChanges } from "./confirm-discard";

export function installQualityFooterSettings(
    api: (action: string, p?: any) => Promise<any>,
) {
    installCertifiedFooterStyles();
    const esc = (v: unknown) =>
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
    const dialog = document.createElement("dialog");
    dialog.id = "footerSettingsDialog";
    dialog.setAttribute("aria-labelledby", "footerSettingsTitle");
    dialog.innerHTML = `<form id="footerSettingsForm"><h2 id="footerSettingsTitle">Footer dei moduli</h2><p class="footer-settings-help">Impostazioni comuni ai documenti creati in AyPi. Codice, edizione, data e firme provengono dal singolo documento nel registro.</p><div class="footer-settings-scroll"><div class="form-grid"><label>Carattere<select name="footerFont">${footerFonts.map((font) => `<option>${font}</option>`).join("")}</select></label><label>Dimensione tabella (pt)<input name="footerSize" type="number" min="7" max="12" step="0.5" required></label><label>Formato data<select name="footerDate"><option value="long">30 Gennaio 2026</option><option value="numeric">30/01/2026</option></select></label><label class="footer-logo-toggle"><input name="footerShowLogo" type="checkbox">Mostra logo aziendale</label><label class="wide">Ragione sociale e contatti<textarea name="footerContact" maxlength="500" rows="2"></textarea></label><label class="wide">Nota di proprietà e riproduzione<textarea name="footerNotice" maxlength="1000" rows="3"></textarea></label><label class="wide">Sostituisci logo (PNG o JPEG, massimo 330 KB)<input type="file" id="footerLogoFile" accept="image/png,image/jpeg"></label></div><details class="footer-columns"><summary>Intestazioni e proporzioni delle colonne</summary><div class="footer-column-fields">${defaultFooterSettings.labels.map((label, i) => `<label>Intestazione ${i + 1}<input data-footer-label="${i}" maxlength="60" required aria-label="${esc(label)}"></label><label>Larghezza (%)<input type="number" data-footer-width="${i}" min="8" max="40" step="0.01" required aria-label="Larghezza ${esc(label)}"></label>`).join("")}</div><p>La somma delle cinque larghezze deve essere 100%.</p></details><div class="footer-preview-label">Anteprima · dati dimostrativi</div><div id="footerPreview" class="footer-preview"></div></div><p id="footerSettingsError" role="alert"></p><div class="dialog-actions"><button type="button" id="footerDefaults">Ripristina modello originale</button><button type="button" id="footerSettingsCancel">Annulla</button><button type="submit" id="footerSettingsSave" class="primary">Salva impostazioni</button></div></form>`;
    document.body.append(dialog);
    const form = dialog.querySelector<HTMLFormElement>("form")!,
        get = (name: string) =>
            form.elements.namedItem(name) as HTMLInputElement;
    const error = dialog.querySelector<HTMLElement>("#footerSettingsError")!,
        save = dialog.querySelector<HTMLButtonElement>("#footerSettingsSave")!;
    let settings: FooterSettings = structuredClone(defaultFooterSettings),
        baseline = "",
        busy = false;
    const collect = () => ({
        ...settings,
        fontFamily: get("footerFont").value,
        fontSize: Number(get("footerSize").value),
        dateFormat: get("footerDate").value as FooterSettings["dateFormat"],
        showLogo: get("footerShowLogo").checked,
        contact: get("footerContact").value,
        notice: get("footerNotice").value,
        labels: [
            ...dialog.querySelectorAll<HTMLInputElement>("[data-footer-label]"),
        ].map((e) => e.value),
        widths: [
            ...dialog.querySelectorAll<HTMLInputElement>("[data-footer-width]"),
        ].map((e) => Number(e.value)),
    });
    const preview = () => {
        try {
            const value = normalizeFooterSettings(collect());
            dialog.querySelector("#footerPreview")!.innerHTML =
                qualityDocumentFooterHtml(
                    {
                        code: "DS01-5",
                        edition: "4",
                        date: "2026-01-30",
                        issuedBy: "",
                        approvedBy: "",
                    },
                    value,
                );
            error.textContent = "";
        } catch (e) {
            error.textContent = (e as Error).message;
        }
    };
    function populate() {
        get("footerFont").value = settings.fontFamily;
        get("footerSize").value = String(settings.fontSize);
        get("footerDate").value = settings.dateFormat;
        get("footerShowLogo").checked = settings.showLogo;
        get("footerContact").value = settings.contact;
        get("footerNotice").value = settings.notice;
        dialog
            .querySelectorAll<HTMLInputElement>("[data-footer-label]")
            .forEach((input, i) => (input.value = settings.labels[i]));
        dialog
            .querySelectorAll<HTMLInputElement>("[data-footer-width]")
            .forEach((input, i) => (input.value = String(settings.widths[i])));
        (dialog.querySelector("#footerLogoFile") as HTMLInputElement).value =
            "";
        preview();
    }
    dialog.addEventListener("input", preview);
    dialog.querySelector<HTMLInputElement>("#footerLogoFile")!.onchange =
        async (e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (!file) return;
            if (
                !["image/png", "image/jpeg"].includes(file.type) ||
                file.size > 337500
            ) {
                error.textContent =
                    "Usare un logo PNG o JPEG di massimo 330 KB.";
                return;
            }
            const reader = new FileReader();
            reader.onload = () => {
                settings = { ...settings, logoDataUrl: String(reader.result) };
                preview();
            };
            reader.onerror = () =>
                (error.textContent = "Impossibile leggere il logo.");
            reader.readAsDataURL(file);
        };
    dialog.querySelector<HTMLButtonElement>("#footerDefaults")!.onclick =
        () => {
            settings = {
                ...structuredClone(defaultFooterSettings),
                revision: settings.revision,
            };
            populate();
        };
    const close = async () => {
        if (busy) return;
        if (
            JSON.stringify(collect()) !== baseline &&
            !(await confirmDiscardChanges(
                "Scartare le modifiche alle impostazioni del footer?",
            ))
        )
            return;
        dialog.close();
    };
    dialog.querySelector<HTMLButtonElement>("#footerSettingsCancel")!.onclick =
        () => void close();
    dialog.addEventListener("cancel", (e) => {
        e.preventDefault();
        void close();
    });
    window.addEventListener("beforeunload", (e) => {
        if (dialog.open && JSON.stringify(collect()) !== baseline) {
            e.preventDefault();
            e.returnValue = false;
        }
    });
    form.onsubmit = async (e) => {
        e.preventDefault();
        if (busy) return;
        busy = true;
        save.disabled = true;
        try {
            settings = normalizeFooterSettings(collect());
            const result = await api("save-footer-settings", { settings });
            settings = result.settings;
            baseline = JSON.stringify(collect());
            dialog.close();
        } catch (e) {
            error.textContent = (e as Error).message;
        } finally {
            busy = false;
            save.disabled = false;
        }
    };
    return async () => {
        const result = await api("footer-settings");
        settings = normalizeFooterSettings(result.settings);
        populate();
        baseline = JSON.stringify(collect());
        dialog.showModal();
    };
}
