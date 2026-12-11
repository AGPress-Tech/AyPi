// @ts-nocheck
require("./shared/dev-guards");
const { ipcRenderer, webUtils } = require("electron");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const XLSX = require("xlsx");
const { createAsyncGuard } = require("./shared/async-guard");
const { withAttachmentSaveUi } = require("./shared/attachment-save-ui");
const { resolveBackendRootUrl } = require("./shared/backend-client");
const {
    showInfo,
    showWarning,
    showError,
    confirmDialog,
} = require("./shared/dialogs");

const REQUIRED_TOOL_FIELDS = ["nrUnita", "iso", "descrizione"];
const TOOL_ICON_COLUMNS = [1, 2, 3, 4, 15, 5, 6, 7, 8, 10, 12, 13, 14];
const TOOL_ICON_TOOLTIPS = {
    1: "Utensile",
    2: "Attacco Base",
    3: "Adattatore",
    4: "Testa Multipla",
    15: "Apparecchio Recesso",
    5: "Pulegge",
    6: "Commutatore",
    7: "Arresto Positivo",
    8: "Sosta a Fine Corsa",
    9: "Riduzione Avanzamento 1 (non presente nella tabella)",
    10: "Regolatore Avanzamento 1",
    11: "Riduzione Avanzamento 2 (non presente nella tabella)",
    12: "Regolatore Avanzamento 2",
    13: "Posizione Cartesiana Unita",
    14: "Posizione Angolare Unita",
};
const ICON_DIR = path.join(__dirname, "..", "assets", "transfer-icons");
const PRINT_LOGO_PATH = path.join(
    __dirname,
    "..",
    "assets",
    "agpress-logo-generico.png",
);

let currentCode = null;
let currentRecordId = null;
let loadedTransferIdentity = null;
const iconDataByCol = {};
let printLogoData = "";
let formOrigin = "home";
let contextArticle = "";
let formReadOnly = false;

const homeView = document.getElementById("homeView");
const transferHomeView = document.getElementById("transferHomeView");
const haasHomeView = document.getElementById("haasHomeView");
const listView = document.getElementById("listView");
const haasListView = document.getElementById("haasListView");
const formView = document.getElementById("formView");
const haasFormView = document.getElementById("haasFormView");
const cardsList = document.getElementById("cardsList");
const haasCardsList = document.getElementById("haasCardsList");
const utensiliBody = document.getElementById("utensiliBody");
const haasBody = document.getElementById("haasBody");
const methodIdLabel = document.getElementById("methodIdLabel");
const listCount = document.getElementById("listCount");
const haasListCount = document.getElementById("haasListCount");
const filterCodiceArticolo = document.getElementById("filterCodiceArticolo");
const filterCodiceMacchina = document.getElementById("filterCodiceMacchina");
const filterText = document.getElementById("filterText");
const filterLavorazione = document.getElementById("filterLavorazione");
const filterDescrizioneLavorazione = document.getElementById(
    "filterDescrizioneLavorazione",
);
const filterUtensile = document.getElementById("filterUtensile");
const filterGenerale = document.getElementById("filterGenerale");
const listSortOrder = document.getElementById("listSortOrder");
const haasFilterCodiceArticolo = document.getElementById(
    "haasFilterCodiceArticolo",
);
const haasFilterMacchina = document.getElementById("haasFilterMacchina");
const haasFilterNumeroProgramma = document.getElementById(
    "haasFilterNumeroProgramma",
);
const haasFilterText = document.getElementById("haasFilterText");
const haasListSortOrder = document.getElementById("haasListSortOrder");
const attachmentsList = document.getElementById("attachmentsList");
const attachmentInput = document.getElementById("attachmentInput");
const haasAttachmentsList = document.getElementById("haasAttachmentsList");
const haasAttachmentInput = document.getElementById("haasAttachmentInput");
const imagePreviewOverlay = document.getElementById("imagePreviewOverlay");
const imagePreviewFull = document.getElementById("imagePreviewFull");
const imagePreviewViewport = document.getElementById("imagePreviewViewport");
const imageZoomLevel = document.getElementById("imageZoomLevel");
const attrezzaggioDebugDialog = document.getElementById(
    "attrezzaggioDebugDialog",
);
const debugPasswordForm = document.getElementById("debugPasswordForm");
const debugPasswordInput = document.getElementById("debugPasswordInput");
const debugPasswordError = document.getElementById("debugPasswordError");
const debugExportMenu = document.getElementById("debugExportMenu");

let allListItems = [];
let currentAttachments = [];
let pendingAttachments = [];
let currentHaasAttachments = [];
let pendingHaasAttachments = [];
let currentHaasCode = null;
let currentHaasRecordId = null;
let haasFormOrigin = "home";
let haasListItems = [];
let transferSavedSnapshot = "";
let haasSavedSnapshot = "";
const attachmentRotationSaveTimers = new Map();
const imageViewState = {
    scale: 1,
    rotation: 0,
    offsetX: 0,
    offsetY: 0,
    dragging: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    startOffsetX: 0,
    startOffsetY: 0,
    onRotationChange: null,
};
const HAAS_ROW_FIELDS = [
    "t",
    "ciclo",
    "mandrinoCodice",
    "mandrinoRiduz",
    "mandrinoLunghezza",
    "codiceUtensile",
    "locazione",
    "sporgenzaUtensile",
    "diametroGambo",
];

const asyncGuard = createAsyncGuard({
    errorTitle: "Errore Schede Attrezzaggio.",
    promiseTitle: "Errore promessa non gestita (Schede Attrezzaggio).",
    report: async (_message, detail) => {
        await showError(detail || "Errore sconosciuto");
    },
});

asyncGuard.installGlobalHandlers();

async function openPdfPreview(payload) {
    const res = await ipcRenderer.invoke("attrezzaggio-preview-pdf", payload);
    if (!res?.ok) {
        await showError(res?.error || "Errore generazione anteprima PDF");
    }
    return !!res?.ok;
}

function showView(name) {
    homeView.classList.toggle("hidden", name !== "home");
    transferHomeView?.classList.toggle("hidden", name !== "transfer-home");
    haasHomeView?.classList.toggle("hidden", name !== "haas-home");
    listView.classList.toggle("hidden", name !== "list");
    haasListView?.classList.toggle("hidden", name !== "haas-list");
    formView.classList.toggle("hidden", name !== "form");
    haasFormView?.classList.toggle("hidden", name !== "haas-form");
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
}

function isViewVisible(view) {
    return !!view && !view.classList.contains("hidden");
}

function getActiveEditableFormView() {
    if (isViewVisible(formView) && !formReadOnly) return formView;
    if (isViewVisible(haasFormView)) return haasFormView;
    return null;
}

function isEditableTextField(el) {
    if (
        !el ||
        !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
    ) {
        return false;
    }
    if (el.disabled || el.readOnly) return false;
    if (el instanceof HTMLInputElement) {
        const type = String(el.type || "text").toLowerCase();
        if (
            [
                "hidden",
                "button",
                "submit",
                "reset",
                "checkbox",
                "radio",
                "file",
            ].includes(type)
        ) {
            return false;
        }
    }
    return el.getClientRects().length > 0;
}

function getFormTextFields(view) {
    if (!view) return [];
    return Array.from(view.querySelectorAll("input, textarea")).filter(
        isEditableTextField,
    );
}

function focusAdjacentFormField(direction) {
    const view = getActiveEditableFormView();
    if (!view) return false;
    const active = document.activeElement;
    if (!active || !view.contains(active)) return false;
    const fields = getFormTextFields(view);
    if (!fields.length) return false;
    const index = fields.indexOf(active);
    const nextIndex =
        index >= 0
            ? (index + direction + fields.length) % fields.length
            : direction > 0
              ? 0
              : fields.length - 1;
    fields[nextIndex]?.focus();
    return true;
}

async function saveActiveFormFromKeyboard() {
    if (isViewVisible(formView) && !formReadOnly) {
        await saveForm();
        return true;
    }
    if (isViewVisible(haasFormView)) {
        await saveHaasForm();
        return true;
    }
    return false;
}

function addActiveToolRowFromKeyboard() {
    if (attrezzaggioDebugDialog?.open) return false;
    if (isViewVisible(formView) && !formReadOnly) {
        const addButton = document.getElementById(
            "addRowBtn",
        ) as HTMLButtonElement;
        if (!addButton || addButton.disabled) return false;
        addButton.click();
        const row = utensiliBody.lastElementChild;
        row?.querySelector("input, textarea")?.focus();
        return true;
    }
    if (isViewVisible(haasFormView)) {
        const addButton = document.getElementById(
            "addHaasRowBtn",
        ) as HTMLButtonElement;
        if (!addButton || addButton.disabled) return false;
        addButton.click();
        const rows = haasBody.querySelectorAll("tr.haas-data-row-top");
        const row = rows[rows.length - 1];
        row?.querySelector("input, textarea")?.focus();
        return true;
    }
    return false;
}

function setFormReadOnly(isReadOnly) {
    formReadOnly = !!isReadOnly;
    formView.classList.toggle("readonly-mode", formReadOnly);

    const editorSelectors = [
        "#codiceArticolo",
        "#fase",
        "#codiceMacchina",
        "#metodo",
        "#lavorazione",
        "#cicloLavorazione",
        "#spessori",
        "#vitiRondelle",
        "#spine",
        "#programmaRobot",
        "#mani",
        "#morsetti",
        "#note",
        "#utensiliBody input",
        "#utensiliBody textarea",
    ];
    editorSelectors.forEach((selector) => {
        formView.querySelectorAll(selector).forEach((el) => {
            (el as HTMLInputElement | HTMLTextAreaElement).readOnly =
                formReadOnly;
        });
    });

    const actionIds = ["addRowBtn", "saveFormBtn", "newFormBtn"];
    actionIds.forEach((id) => {
        const btn = document.getElementById(id);
        if (btn) btn.style.display = formReadOnly ? "none" : "";
    });

    formView
        .querySelectorAll(
            "#utensiliBody .row-drag-handle, #utensiliBody td:last-child button",
        )
        .forEach((btn) => {
            (btn as HTMLButtonElement).style.display = formReadOnly
                ? "none"
                : "";
        });
}

function getVal(id) {
    return (document.getElementById(id)?.value || "").trim();
}

function setVal(id, value) {
    const el = document.getElementById(id);
    if (el) el.value = value || "";
}

function getAttachmentUrl(storedName) {
    return `${resolveBackendRootUrl()}/api/transfer-attrezzaggio/attachments/${encodeURIComponent(storedName)}`;
}

function getHaasAttachmentUrl(storedName) {
    return `${resolveBackendRootUrl()}/api/haas-attrezzaggio/attachments/${encodeURIComponent(storedName)}`;
}

function escapeAttr(v) {
    return escapeHtml(v).replace(/"/g, "&quot;");
}

function normalizeImageRotation(value) {
    const rotation = Math.round(Number(value) || 0);
    return ((rotation % 360) + 360) % 360;
}

function attachmentRotationStyle(item) {
    const rotation = normalizeImageRotation(item?.rotation);
    return rotation ? ` style="transform: rotate(${rotation}deg)"` : "";
}

function setAttachmentRotation(kind, item, rotation) {
    const normalizedRotation = normalizeImageRotation(rotation);
    const currentItems =
        kind === "haas" ? currentHaasAttachments : currentAttachments;
    const pendingItems =
        kind === "haas" ? pendingHaasAttachments : pendingAttachments;
    const target = item?.id
        ? currentItems.find((entry) => entry.id === item.id)
        : pendingItems.find((entry) => entry.tempId === item?.tempId);
    if (target) target.rotation = normalizedRotation;
    const recordId = kind === "haas" ? currentHaasRecordId : currentRecordId;
    const isPersistedCard = kind === "haas" ? currentHaasCode : currentCode;
    if (!item?.isPending && item?.id && recordId && isPersistedCard) {
        const timerKey = `${kind}:${recordId}:${item.id}`;
        clearTimeout(attachmentRotationSaveTimers.get(timerKey));
        attachmentRotationSaveTimers.set(
            timerKey,
            setTimeout(async () => {
                attachmentRotationSaveTimers.delete(timerKey);
                const result = await ipcRenderer.invoke(
                    `${kind === "haas" ? "haas" : "transfer"}-attrezzaggio-rotate-attachment`,
                    {
                        recordId,
                        attachmentId: item.id,
                        rotation: normalizedRotation,
                    },
                );
                if (!result?.ok) {
                    await showError(
                        result?.error ||
                            "Impossibile salvare la rotazione dell'allegato.",
                    );
                }
            }, 250),
        );
    }
}

function applyImageViewTransform() {
    if (!imagePreviewFull) return;
    imagePreviewFull.style.transform =
        `translate(${imageViewState.offsetX}px, ${imageViewState.offsetY}px) ` +
        `rotate(${imageViewState.rotation}deg) scale(${imageViewState.scale})`;
    if (imageZoomLevel) {
        imageZoomLevel.textContent = `${Math.round(imageViewState.scale * 100)}% · ${imageViewState.rotation}°`;
    }
}

function resetImageView(notifyRotationChange = false) {
    imageViewState.scale = 1;
    imageViewState.rotation = 0;
    imageViewState.offsetX = 0;
    imageViewState.offsetY = 0;
    applyImageViewTransform();
    if (notifyRotationChange) imageViewState.onRotationChange?.(0);
}

function resetImageZoom() {
    imageViewState.scale = 1;
    imageViewState.offsetX = 0;
    imageViewState.offsetY = 0;
    applyImageViewTransform();
}

function zoomImage(direction) {
    const factor = direction > 0 ? 1.2 : 1 / 1.2;
    imageViewState.scale = Math.min(
        5,
        Math.max(0.25, imageViewState.scale * factor),
    );
    applyImageViewTransform();
}

function rotateImage(direction) {
    imageViewState.rotation =
        (imageViewState.rotation + direction * 90 + 360) % 360;
    applyImageViewTransform();
    imageViewState.onRotationChange?.(imageViewState.rotation);
}

function openImagePreview(src, alt, rotation = 0, onRotationChange = null) {
    if (!imagePreviewOverlay || !imagePreviewFull) return;
    resetImageView();
    imageViewState.rotation = normalizeImageRotation(rotation);
    imageViewState.onRotationChange = onRotationChange;
    applyImageViewTransform();
    imagePreviewFull.src = src || "";
    imagePreviewFull.alt = alt || "Anteprima allegato";
    imagePreviewOverlay.classList.remove("hidden");
}

function closeImagePreview() {
    if (!imagePreviewOverlay || !imagePreviewFull) return;
    imagePreviewOverlay.classList.add("hidden");
    imagePreviewFull.src = "";
    imageViewState.dragging = false;
    imageViewState.pointerId = null;
    imageViewState.onRotationChange = null;
    imagePreviewViewport?.classList.remove("is-dragging");
}

function renderAttachments() {
    if (!attachmentsList) return;
    attachmentsList.innerHTML = "";
    const items = [
        ...currentAttachments.map((item) => ({
            ...item,
            previewUrl: getAttachmentUrl(item.storedName),
            isPending: false,
        })),
        ...pendingAttachments.map((item) => ({
            ...item,
            previewUrl: item.previewUrl,
            isPending: true,
        })),
    ];
    if (!items.length) {
        attachmentsList.innerHTML =
            '<div class="attachment-name">Nessun allegato immagine.</div>';
        return;
    }
    items.forEach((item) => {
        const card = document.createElement("article");
        card.className = "attachment-card";

        const thumb = document.createElement("button");
        thumb.type = "button";
        thumb.className = "attachment-thumb";
        thumb.title = "Apri anteprima";
        thumb.innerHTML = `<img src="${escapeAttr(item.previewUrl)}" alt="${escapeAttr(item.originalName || "Immagine")}"${attachmentRotationStyle(item)}>`;
        thumb.addEventListener("click", () =>
            openImagePreview(
                item.previewUrl,
                item.originalName,
                item.rotation,
                (rotation) => setAttachmentRotation("transfer", item, rotation),
            ),
        );

        const name = document.createElement("div");
        name.className = "attachment-name";
        name.textContent = item.originalName || "Immagine";

        const actions = document.createElement("div");
        actions.className = "attachment-actions";

        const previewBtn = document.createElement("button");
        previewBtn.type = "button";
        previewBtn.textContent = "Anteprima";
        previewBtn.addEventListener("click", () =>
            openImagePreview(
                item.previewUrl,
                item.originalName,
                item.rotation,
                (rotation) => setAttachmentRotation("transfer", item, rotation),
            ),
        );

        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.textContent = "Rimuovi";
        removeBtn.className = "attachment-remove-btn";
        removeBtn.addEventListener("click", () => {
            if (item.isPending) {
                if (item.previewUrl) {
                    URL.revokeObjectURL(item.previewUrl);
                }
                pendingAttachments = pendingAttachments.filter(
                    (entry) => entry.tempId !== item.tempId,
                );
            } else {
                currentAttachments = currentAttachments.filter(
                    (entry) => entry.id !== item.id,
                );
            }
            renderAttachments();
        });

        actions.appendChild(previewBtn);
        actions.appendChild(removeBtn);
        card.appendChild(thumb);
        card.appendChild(name);
        card.appendChild(actions);
        attachmentsList.appendChild(card);
    });
}

function chunkArray(items, size) {
    const chunks = [];
    for (let i = 0; i < items.length; i += size) {
        chunks.push(items.slice(i, i + size));
    }
    return chunks;
}

function buildAttachmentPrintPages(card) {
    const attachments = Array.isArray(card.attachments) ? card.attachments : [];
    if (!attachments.length) return "";
    const pages = chunkArray(attachments, 4);
    const positions = ["top-left", "top-right", "bottom-left", "bottom-right"];
    return pages
        .map((pageItems) => {
            const slots = positions
                .map((position, index) => {
                    const item = pageItems[index];
                    if (!item) {
                        return `<div class="attachment-slot attachment-slot-${position}"></div>`;
                    }
                    const src =
                        item.previewUrl || getAttachmentUrl(item.storedName);
                    return `
                        <div class="attachment-slot attachment-slot-${position}">
                            <img src="${escapeAttr(src)}" alt="${escapeAttr(item.originalName || "Immagine")}"${attachmentRotationStyle(item)}>
                            <div class="attachment-caption">${escapeHtml(item.originalName || "")}</div>
                        </div>
                    `;
                })
                .join("");
            return `<section class="attachments-print-page">${slots}</section>`;
        })
        .join("");
}

function renderHaasAttachments() {
    if (!haasAttachmentsList) return;
    haasAttachmentsList.innerHTML = "";
    const items = [
        ...currentHaasAttachments.map((item) => ({
            ...item,
            previewUrl:
                item.previewUrl ||
                item.dataUrl ||
                getHaasAttachmentUrl(item.storedName),
            isPending: false,
        })),
        ...pendingHaasAttachments.map((item) => ({
            ...item,
            previewUrl: item.previewUrl,
            isPending: true,
        })),
    ];
    if (!items.length) {
        haasAttachmentsList.innerHTML =
            '<div class="attachment-name">Nessun allegato immagine.</div>';
        return;
    }
    items.forEach((item) => {
        const card = document.createElement("article");
        card.className = "attachment-card";

        const thumb = document.createElement("button");
        thumb.type = "button";
        thumb.className = "attachment-thumb";
        thumb.title = "Apri anteprima";
        thumb.innerHTML = `<img src="${escapeAttr(item.previewUrl)}" alt="${escapeAttr(item.originalName || "Immagine")}"${attachmentRotationStyle(item)}>`;
        thumb.addEventListener("click", () =>
            openImagePreview(
                item.previewUrl,
                item.originalName,
                item.rotation,
                (rotation) => setAttachmentRotation("haas", item, rotation),
            ),
        );

        const name = document.createElement("div");
        name.className = "attachment-name";
        name.textContent = item.originalName || "Immagine";

        const actions = document.createElement("div");
        actions.className = "attachment-actions";

        const previewBtn = document.createElement("button");
        previewBtn.type = "button";
        previewBtn.textContent = "Anteprima";
        previewBtn.addEventListener("click", () =>
            openImagePreview(
                item.previewUrl,
                item.originalName,
                item.rotation,
                (rotation) => setAttachmentRotation("haas", item, rotation),
            ),
        );

        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.textContent = "Rimuovi";
        removeBtn.className = "attachment-remove-btn";
        removeBtn.addEventListener("click", () => {
            if (item.isPending) {
                if (item.previewUrl) {
                    URL.revokeObjectURL(item.previewUrl);
                }
                pendingHaasAttachments = pendingHaasAttachments.filter(
                    (entry) => entry.tempId !== item.tempId,
                );
            } else {
                currentHaasAttachments = currentHaasAttachments.filter(
                    (entry) => entry.id !== item.id,
                );
            }
            renderHaasAttachments();
        });

        actions.appendChild(previewBtn);
        actions.appendChild(removeBtn);
        card.appendChild(thumb);
        card.appendChild(name);
        card.appendChild(actions);
        haasAttachmentsList.appendChild(card);
    });
}

function buildHaasAttachmentPrintPages(card) {
    const attachments = Array.isArray(card.attachments) ? card.attachments : [];
    if (!attachments.length) return "";
    return attachments
        .map((item) => {
            const src = item.previewUrl || item.dataUrl || "";
            return `
                <section class="haas-attachment-print-page">
                    <div class="haas-attachment-print-frame">
                        <img src="${escapeAttr(src)}" alt="${escapeAttr(item.originalName || "Immagine")}"${attachmentRotationStyle(item)}>
                        <div class="haas-attachment-print-caption">${escapeHtml(item.originalName || "")}</div>
                    </div>
                </section>
            `;
        })
        .join("");
}

function updateCodeLabel() {
    const articolo = getVal("codiceArticolo");
    const fase = getVal("fase");
    const macchina = getVal("codiceMacchina");
    const metodo = getVal("metodo");
    const draft = `${articolo} - Fase: ${fase} - ${macchina} - ${metodo}`;
    methodIdLabel.textContent = `Codice: ${currentCode || draft}`;
}

function buildHaasCode(item) {
    const art = item?.codiceArticolo || "";
    const macchina = item?.macchina || "";
    const programma = item?.numeroProgramma || "";
    const metodo = item?.metodo || "";
    return [art, macchina, programma, metodo].filter(Boolean).join(" - ");
}

function escapeHtml(v) {
    return String(v || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function buildCodeHtml(item) {
    const art = item?.codiceArticolo || "";
    const fase = item?.fase || "";
    const mac = item?.codiceMacchina || "";
    const met = item?.metodo || "";
    if (art || fase || mac || met) {
        return `<strong>${escapeHtml(art)}</strong> - Fase: ${escapeHtml(fase)} - ${escapeHtml(mac)} - ${escapeHtml(met)}`;
    }
    return escapeHtml(item?.code || "");
}

function readTransferIdentity() {
    return {
        codiceArticolo: getVal("codiceArticolo"),
        fase: getVal("fase"),
        codiceMacchina: getVal("codiceMacchina"),
        metodo: getVal("metodo"),
    };
}

function transferIdentityChanged(current) {
    if (!loadedTransferIdentity) return false;
    return Object.keys(loadedTransferIdentity).some(
        (key) =>
            String(loadedTransferIdentity[key] || "").trim() !==
            String(current[key] || "").trim(),
    );
}

function createRowDragHandle(label = "riga") {
    const handle = document.createElement("button");
    handle.type = "button";
    handle.className = "row-drag-handle";
    handle.textContent = "☰";
    handle.draggable = true;
    handle.title = `Trascina per riordinare la ${label} (oppure usa le frecce su/giù)`;
    handle.setAttribute("aria-label", `Riordina ${label}`);
    return handle;
}

function moveTransferRow(tr, offset) {
    const rows = Array.from(utensiliBody.querySelectorAll("tr"));
    const currentIndex = rows.indexOf(tr);
    const nextIndex = Math.max(
        0,
        Math.min(rows.length - 1, currentIndex + offset),
    );
    if (currentIndex < 0 || nextIndex === currentIndex) return;
    const reference =
        offset > 0 ? rows[nextIndex].nextSibling : rows[nextIndex];
    utensiliBody.insertBefore(tr, reference);
    tr.querySelector(".row-drag-handle")?.focus();
}

function enableTransferRowReordering(tr, handle) {
    handle.addEventListener("dragstart", (event) => {
        if (formReadOnly) {
            event.preventDefault();
            return;
        }
        tr.classList.add("row-reorder-dragging");
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", "transfer-row");
    });
    handle.addEventListener("dragend", () => {
        tr.classList.remove("row-reorder-dragging");
    });
    handle.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        moveTransferRow(tr, event.key === "ArrowUp" ? -1 : 1);
    });
}

function getHaasRowGroups() {
    return Array.from(haasBody.querySelectorAll("tr.haas-data-row-top")).map(
        (top) => ({ top, bottom: top.nextElementSibling }),
    );
}

function renderHaasRowGroups(groups) {
    groups.forEach(({ top, bottom }) => {
        haasBody.appendChild(top);
        if (bottom) haasBody.appendChild(bottom);
    });
}

function moveHaasRowPair(trTop, offset) {
    const groups = getHaasRowGroups();
    const currentIndex = groups.findIndex(({ top }) => top === trTop);
    const nextIndex = Math.max(
        0,
        Math.min(groups.length - 1, currentIndex + offset),
    );
    if (currentIndex < 0 || nextIndex === currentIndex) return;
    const [moving] = groups.splice(currentIndex, 1);
    groups.splice(nextIndex, 0, moving);
    renderHaasRowGroups(groups);
    trTop.querySelector(".row-drag-handle")?.focus();
}

function enableHaasRowReordering(trTop, trBottom, handle) {
    handle.addEventListener("dragstart", (event) => {
        trTop.classList.add("row-reorder-dragging");
        trBottom.classList.add("row-reorder-dragging");
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", "haas-row");
    });
    handle.addEventListener("dragend", () => {
        trTop.classList.remove("row-reorder-dragging");
        trBottom.classList.remove("row-reorder-dragging");
    });
    handle.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        moveHaasRowPair(trTop, event.key === "ArrowUp" ? -1 : 1);
    });
}

utensiliBody.addEventListener("dragover", (event) => {
    const dragging = utensiliBody.querySelector("tr.row-reorder-dragging");
    const target = (event.target as HTMLElement)?.closest("tr");
    if (!dragging || !target || target === dragging) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const targetRect = target.getBoundingClientRect();
    const insertBefore = event.clientY < targetRect.top + targetRect.height / 2;
    utensiliBody.insertBefore(
        dragging,
        insertBefore ? target : target.nextSibling,
    );
});
utensiliBody.addEventListener("drop", (event) => event.preventDefault());

haasBody.addEventListener("dragover", (event) => {
    const draggingTop = haasBody.querySelector(
        "tr.haas-data-row-top.row-reorder-dragging",
    );
    const hovered = (event.target as HTMLElement)?.closest("tr.haas-data-row");
    if (!draggingTop || !hovered) return;
    const targetTop = hovered.classList.contains("haas-data-row-top")
        ? hovered
        : hovered.previousElementSibling;
    if (!targetTop || targetTop === draggingTop) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";

    const targetBottom = targetTop.nextElementSibling;
    const topRect = targetTop.getBoundingClientRect();
    const bottomRect = targetBottom?.getBoundingClientRect() || topRect;
    const insertBefore = event.clientY < (topRect.top + bottomRect.bottom) / 2;
    const groups = getHaasRowGroups();
    const sourceIndex = groups.findIndex(({ top }) => top === draggingTop);
    const targetIndex = groups.findIndex(({ top }) => top === targetTop);
    if (sourceIndex < 0 || targetIndex < 0) return;
    const [moving] = groups.splice(sourceIndex, 1);
    const adjustedTargetIndex = groups.findIndex(
        ({ top }) => top === targetTop,
    );
    groups.splice(adjustedTargetIndex + (insertBefore ? 0 : 1), 0, moving);
    renderHaasRowGroups(groups);
});
haasBody.addEventListener("drop", (event) => event.preventDefault());

function addRow(row = {}) {
    const tr = document.createElement("tr");
    ["nrUnita", "iso", "descrizione"].forEach((key) => {
        const td = document.createElement("td");
        if (key === "descrizione") {
            const input = document.createElement("textarea");
            input.dataset.key = key;
            input.rows = 1;
            input.value = row[key] || "";
            input.className = "cell-textarea";
            input.addEventListener("input", () => autoGrowTextarea(input));
            td.appendChild(input);
        } else {
            const input = document.createElement("input");
            input.type = "text";
            input.dataset.key = key;
            input.value = row[key] || "";
            td.appendChild(input);
        }
        tr.appendChild(td);
    });
    const dragHandle = createRowDragHandle("riga utensile");
    enableTransferRowReordering(tr, dragHandle);
    tr.firstElementChild?.appendChild(dragHandle);
    TOOL_ICON_COLUMNS.forEach((i) => {
        const td = document.createElement("td");
        const input = document.createElement("textarea");
        input.dataset.key = `col${i}`;
        input.rows = 1;
        input.value = row[`col${i}`] || "";
        input.className = "cell-textarea";
        input.addEventListener("input", () => autoGrowTextarea(input));
        td.appendChild(input);
        tr.appendChild(td);
    });
    const tdAction = document.createElement("td");
    const actions = document.createElement("div");
    actions.className = "row-actions";
    const del = document.createElement("button");
    del.textContent = "Rimuovi";
    del.type = "button";
    del.addEventListener("click", () => tr.remove());
    if (formReadOnly) {
        del.style.display = "none";
        dragHandle.style.display = "none";
    }
    actions.appendChild(del);
    tdAction.appendChild(actions);
    tr.appendChild(tdAction);
    utensiliBody.appendChild(tr);
    requestAnimationFrame(() => {
        tr.querySelectorAll("textarea.cell-textarea").forEach((el) => {
            autoGrowTextarea(el as HTMLTextAreaElement);
        });
    });
}

function autoGrowTextarea(el) {
    el.style.height = "auto";
    const minHeight = el.closest("#haasTable") ? 18 : 28;
    el.style.height = `${Math.max(minHeight, el.scrollHeight)}px`;
}

function refreshTableAutoGrow() {
    requestAnimationFrame(() => {
        utensiliBody
            .querySelectorAll("textarea.cell-textarea")
            .forEach((el) => {
                autoGrowTextarea(el as HTMLTextAreaElement);
            });
    });
}

function addHaasRow(row = {}) {
    if (!haasBody) return;
    const trTop = document.createElement("tr");
    const trBottom = document.createElement("tr");
    trTop.className = "haas-data-row haas-data-row-top";
    trBottom.className = "haas-data-row haas-data-row-bottom";

    [
        { key: "t", textarea: false },
        { key: "ciclo", textarea: true },
    ].forEach(({ key, textarea }) => {
        const td = document.createElement("td");
        td.rowSpan = 2;
        td.className = "haas-merged-cell";
        const wrap = document.createElement("div");
        wrap.className = "haas-merged-input-wrap";
        const input = textarea
            ? document.createElement("textarea")
            : document.createElement("input");
        if (input instanceof HTMLInputElement) {
            input.type = "text";
        } else {
            input.rows = 1;
            input.className = "cell-textarea";
            input.addEventListener("input", () => autoGrowTextarea(input));
        }
        input.dataset.key = key;
        input.value = row[key] || "";
        wrap.appendChild(input);
        td.appendChild(wrap);
        trTop.appendChild(td);
    });

    const dragHandle = createRowDragHandle("riga utensile HAAS");
    enableHaasRowReordering(trTop, trBottom, dragHandle);
    trTop.firstElementChild?.appendChild(dragHandle);

    const mandrinoTopCell = document.createElement("td");
    mandrinoTopCell.colSpan = 2;
    const mandrinoTopWrap = document.createElement("div");
    mandrinoTopWrap.className = "haas-cell-input-wrap";
    const mandrinoTopInput = document.createElement("input");
    mandrinoTopInput.type = "text";
    mandrinoTopInput.dataset.key = "mandrinoCodice";
    mandrinoTopInput.value = row.mandrinoCodice || "";
    mandrinoTopWrap.appendChild(mandrinoTopInput);
    mandrinoTopCell.appendChild(mandrinoTopWrap);
    trTop.appendChild(mandrinoTopCell);

    const codiceUtensileCell = document.createElement("td");
    const codiceUtensileWrap = document.createElement("div");
    codiceUtensileWrap.className = "haas-cell-input-wrap";
    const codiceUtensileInput = document.createElement("textarea");
    codiceUtensileInput.rows = 1;
    codiceUtensileInput.className = "cell-textarea";
    codiceUtensileInput.dataset.key = "codiceUtensile";
    codiceUtensileInput.value = row.codiceUtensile || "";
    codiceUtensileInput.addEventListener("input", () =>
        autoGrowTextarea(codiceUtensileInput),
    );
    codiceUtensileWrap.appendChild(codiceUtensileInput);
    codiceUtensileCell.appendChild(codiceUtensileWrap);
    trTop.appendChild(codiceUtensileCell);

    ["sporgenzaUtensile", "diametroGambo"].forEach((key) => {
        const td = document.createElement("td");
        td.rowSpan = 2;
        td.className = "haas-merged-cell";
        const wrap = document.createElement("div");
        wrap.className = "haas-merged-input-wrap";
        const input = document.createElement("input");
        input.type = "text";
        input.dataset.key = key;
        input.value = row[key] || "";
        wrap.appendChild(input);
        td.appendChild(wrap);
        trTop.appendChild(td);
    });

    const tdAction = document.createElement("td");
    tdAction.className = "haas-inline-action";
    tdAction.rowSpan = 2;
    const actions = document.createElement("div");
    actions.className = "row-actions haas-row-actions";
    const del = document.createElement("button");
    del.type = "button";
    del.className = "haas-delete-btn";
    del.textContent = "🗑";
    del.title = "Rimuovi riga";
    del.setAttribute("aria-label", "Rimuovi riga");
    del.addEventListener("click", () => {
        trTop.remove();
        trBottom.remove();
    });
    actions.appendChild(del);
    tdAction.appendChild(actions);
    trTop.appendChild(tdAction);

    ["mandrinoRiduz", "mandrinoLunghezza"].forEach((key) => {
        const td = document.createElement("td");
        const wrap = document.createElement("div");
        wrap.className = "haas-cell-input-wrap";
        const input = document.createElement("input");
        input.type = "text";
        input.dataset.key = key;
        input.value = row[key] || "";
        wrap.appendChild(input);
        td.appendChild(wrap);
        trBottom.appendChild(td);
    });

    const locazioneCell = document.createElement("td");
    const locazioneWrap = document.createElement("div");
    locazioneWrap.className = "haas-cell-input-wrap";
    const locazioneInput = document.createElement("textarea");
    locazioneInput.rows = 1;
    locazioneInput.className = "cell-textarea";
    locazioneInput.dataset.key = "locazione";
    locazioneInput.value = row.locazione || "";
    locazioneInput.addEventListener("input", () =>
        autoGrowTextarea(locazioneInput),
    );
    locazioneWrap.appendChild(locazioneInput);
    locazioneCell.appendChild(locazioneWrap);
    trBottom.appendChild(locazioneCell);

    haasBody.appendChild(trTop);
    haasBody.appendChild(trBottom);

    requestAnimationFrame(() => {
        [trTop, trBottom].forEach((tr) => {
            tr.querySelectorAll("textarea").forEach((el) => {
                autoGrowTextarea(el as HTMLTextAreaElement);
            });
        });
    });
}

function resetHaasForm() {
    currentHaasCode = null;
    currentHaasRecordId = crypto.randomUUID();
    currentHaasAttachments = [];
    pendingHaasAttachments.forEach((item) => {
        if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
    });
    pendingHaasAttachments = [];
    [
        "haasCodiceArticolo",
        "haasDenominazioneArticolo",
        "haasNumeroProgramma",
        "haasMacchina",
        "haasCicloLavoro",
        "haasMetodo",
        "haasNote",
    ].forEach((id) => setVal(id, ""));
    if (haasBody) {
        haasBody.innerHTML = "";
    }
    addHaasRow();
    renderHaasAttachments();
    markHaasFormAsSaved();
}

function getHaasVal(id) {
    return (document.getElementById(id)?.value || "").trim();
}

function readHaasRows() {
    if (!haasBody) return [];
    const rows = [];
    const trList = Array.from(haasBody.querySelectorAll("tr"));
    for (let index = 0; index < trList.length; index += 2) {
        const row = {};
        [trList[index], trList[index + 1]].forEach((tr) => {
            if (!tr) return;
            tr.querySelectorAll("[data-key]").forEach((el) => {
                const input = el as HTMLInputElement | HTMLTextAreaElement;
                row[input.dataset.key] = (input.value || "").trim();
            });
        });
        if (Object.values(row).some(Boolean)) {
            rows.push(row);
        }
    }
    return rows;
}

function collectHaasFormData() {
    return {
        recordId: currentHaasRecordId,
        code:
            currentHaasCode ||
            buildHaasCode({
                codiceArticolo: getHaasVal("haasCodiceArticolo"),
                macchina: getHaasVal("haasMacchina"),
                numeroProgramma: getHaasVal("haasNumeroProgramma"),
            }),
        codiceArticolo: getHaasVal("haasCodiceArticolo"),
        denominazioneArticolo: getHaasVal("haasDenominazioneArticolo"),
        numeroProgramma: getHaasVal("haasNumeroProgramma"),
        macchina: getHaasVal("haasMacchina"),
        metodo: getHaasVal("haasMetodo"),
        cicloLavoro: getHaasVal("haasCicloLavoro"),
        note: getHaasVal("haasNote"),
        attachments: [
            ...currentHaasAttachments.map((item) => ({
                ...item,
                previewUrl:
                    item.previewUrl ||
                    item.dataUrl ||
                    getHaasAttachmentUrl(item.storedName),
            })),
            ...pendingHaasAttachments.map((item) => ({
                id: item.tempId,
                originalName: item.originalName,
                previewUrl: item.previewUrl,
                mimeType: item.mimeType,
                size: item.size,
                rotation: normalizeImageRotation(item.rotation),
            })),
        ],
        utensili: readHaasRows(),
    };
}

function loadHaasItemIntoForm(item) {
    currentHaasCode = item.code || null;
    currentHaasRecordId = item.recordId || null;
    setVal("haasCodiceArticolo", item.codiceArticolo || "");
    setVal("haasDenominazioneArticolo", item.denominazioneArticolo || "");
    setVal("haasNumeroProgramma", item.numeroProgramma || "");
    setVal("haasMacchina", item.macchina || "");
    setVal("haasMetodo", item.metodo || "");
    setVal("haasCicloLavoro", item.cicloLavoro || "");
    setVal("haasNote", item.note || "");
    currentHaasAttachments = Array.isArray(item.attachments)
        ? item.attachments
        : [];
    pendingHaasAttachments.forEach((entry) => {
        if (entry?.previewUrl) URL.revokeObjectURL(entry.previewUrl);
    });
    pendingHaasAttachments = [];
    if (haasBody) {
        haasBody.innerHTML = "";
    }
    (item.utensili || []).forEach(addHaasRow);
    if (!(item.utensili || []).length) {
        addHaasRow();
    }
    renderHaasAttachments();
    markHaasFormAsSaved();
}

async function loadHaasCardAndOpenForm(code) {
    const loaded = await ipcRenderer.invoke("haas-attrezzaggio-load", {
        code,
    });
    if (!loaded?.ok) {
        await showError(loaded?.error || "Errore caricamento scheda Centri");
        return false;
    }
    loadHaasItemIntoForm(loaded.item || {});
    return true;
}

async function copyHaasCardAndOpenForm(code) {
    const loaded = await loadHaasCardAndOpenForm(code);
    if (!loaded) return;

    currentHaasCode = null;
    currentHaasRecordId = crypto.randomUUID();
    [
        "haasCodiceArticolo",
        "haasNumeroProgramma",
        "haasMacchina",
        "haasMetodo",
    ].forEach((id) => setVal(id, ""));
    haasFormOrigin = "list";
    showView("haas-form");
    document.getElementById("haasCodiceArticolo")?.focus();
}

async function loadHaasList() {
    const res = await ipcRenderer.invoke("haas-attrezzaggio-list");
    if (!res?.ok) {
        await showError(res?.error || "Errore caricamento lista Centri");
        return;
    }
    haasListItems = Array.isArray(res.items) ? res.items : [];
    renderHaasListFiltered();
}

function matchesHaasFilters(item) {
    if (contextArticle && normalize(item?.codiceArticolo) !== normalize(contextArticle)) return false;
    const fArt = normalize(haasFilterCodiceArticolo?.value);
    const fMac = normalize(haasFilterMacchina?.value);
    const fProg = normalize(haasFilterNumeroProgramma?.value);
    const fText = normalize(haasFilterText?.value);

    const codiceArticolo = normalize(item?.codiceArticolo);
    const macchina = normalize(item?.macchina);
    const numeroProgramma = normalize(item?.numeroProgramma);
    const cicloLavoro = normalize(item?.cicloLavoro);
    const note = normalize(item?.note);
    const utensili = Array.isArray(item?.utensili)
        ? item.utensili
              .map((row) =>
                  [
                      row.ciclo,
                      row.mandrinoCodice,
                      row.codiceUtensile,
                      row.locazione,
                      row.sporgenzaUtensile,
                      row.diametroGambo,
                  ]
                      .filter(Boolean)
                      .join(" "),
              )
              .join(" | ")
        : "";

    if (fArt && !codiceArticolo.includes(fArt)) return false;
    if (fMac && !macchina.includes(fMac)) return false;
    if (fProg && !numeroProgramma.includes(fProg)) return false;
    if (
        fText &&
        !(
            cicloLavoro.includes(fText) ||
            note.includes(fText) ||
            normalize(utensili).includes(fText)
        )
    ) {
        return false;
    }
    return true;
}

function renderHaasListFiltered() {
    if (!haasCardsList) return;
    haasCardsList.innerHTML = "";
    const filtered = sortAttrezzaggioListItems(
        haasListItems.filter(matchesHaasFilters),
        haasListSortOrder?.value,
        "macchina",
    );
    if (haasListCount) {
        haasListCount.textContent = `${filtered.length} schede trovate su ${haasListItems.length}`;
    }

    filtered.forEach((item) => {
        const li = document.createElement("li");
        const details = document.createElement("div");
        details.className = "card-details";
        const actions = document.createElement("div");
        actions.className = "card-actions";

        const code = document.createElement("span");
        code.className = "code";
        code.innerHTML = `<strong>${escapeHtml(item.codiceArticolo || "-")}</strong> - ${escapeHtml(item.macchina || "-")} - ${escapeHtml(item.numeroProgramma || "-")} - ${escapeHtml(item.metodo || "-")}`;
        code.title = "Apri scheda";
        code.addEventListener(
            "click",
            asyncGuard.wrap(async () => {
                const ok = await loadHaasCardAndOpenForm(
                    item.recordId || item.code,
                );
                if (!ok) return;
                haasFormOrigin = "list";
                showView("haas-form");
            }),
        );

        const meta = document.createElement("span");
        meta.className = "code-meta";
        meta.textContent = `Metodo: ${item.metodo || "-"} | Denominazione: ${item.denominazioneArticolo || "-"} | Ciclo: ${item.cicloLavoro || "-"} | Utensili: ${(item.utensili || []).length} | Allegati: ${(item.attachments || []).length} | Agg.: ${formatDateTs(item.updatedAt)}`;

        const tools = document.createElement("span");
        tools.className = "tools-meta";
        tools.textContent = (item.utensili || []).length
            ? (item.utensili || [])
                  .map(
                      (row) =>
                          `${row.ciclo || "-"} - ${row.codiceUtensile || row.locazione || "-"}`,
                  )
                  .join(" | ")
            : "Nessuna riga utensile";

        details.appendChild(code);
        details.appendChild(meta);
        details.appendChild(tools);

        const edit = document.createElement("button");
        edit.textContent = "Modifica";
        edit.addEventListener(
            "click",
            asyncGuard.wrap(async () => {
                const ok = await loadHaasCardAndOpenForm(
                    item.recordId || item.code,
                );
                if (!ok) return;
                haasFormOrigin = "list";
                showView("haas-form");
            }),
        );

        const copy = document.createElement("button");
        copy.textContent = "Copia";
        copy.title = "Crea una nuova scheda partendo da questa";
        copy.addEventListener(
            "click",
            asyncGuard.wrap(async () =>
                copyHaasCardAndOpenForm(item.recordId || item.code),
            ),
        );

        const print = document.createElement("button");
        print.textContent = "Stampa";
        print.addEventListener(
            "click",
            asyncGuard.wrap(async () => {
                const ok = await loadHaasCardAndOpenForm(
                    item.recordId || item.code,
                );
                if (!ok) return;
                await printHaasForm();
            }),
        );

        const del = document.createElement("button");
        del.textContent = "Elimina";
        del.addEventListener(
            "click",
            asyncGuard.wrap(async () => {
                const ok = await confirmDialog(
                    `Eliminare la scheda ${item.code || buildHaasCode(item)}?`,
                );
                if (!ok) return;
                const res = await ipcRenderer.invoke(
                    "haas-attrezzaggio-delete",
                    {
                        code: item.recordId || item.code,
                    },
                );
                if (!res?.ok) {
                    await showError(
                        res?.error || "Errore eliminazione scheda Centro",
                    );
                    return;
                }
                await loadHaasList();
            }),
        );

        li.appendChild(details);
        actions.appendChild(edit);
        actions.appendChild(copy);
        actions.appendChild(print);
        actions.appendChild(del);
        li.appendChild(actions);
        haasCardsList.appendChild(li);
    });
}

async function saveHaasForm() {
    const payload = collectHaasFormData();
    payload.attachments = currentHaasAttachments;
    payload.newAttachments = pendingHaasAttachments.map((item) => ({
        fileName: item.originalName,
        dataFilePath: item.dataFilePath,
        mimeType: item.mimeType,
        size: item.size,
        rotation: normalizeImageRotation(item.rotation),
    }));
    if (
        !payload.codiceArticolo ||
        !payload.numeroProgramma ||
        !payload.macchina
    ) {
        await showWarning("Compila Codice Articolo, N° Programma e Macchina.");
        return;
    }
    if (!payload.utensili.length) {
        await showWarning("Inserisci almeno una riga utensile.");
        return;
    }
    const nextCode = payload.code || buildHaasCode(payload);
    if (!nextCode) {
        await showError("Impossibile generare il codice scheda.");
        return;
    }

    const res = await withAttachmentSaveUi(() =>
        ipcRenderer.invoke("haas-attrezzaggio-save", {
            ...payload,
            previousCode: currentHaasCode,
        }),
    );
    if (!res?.ok) {
        await showError(res?.error || "Errore salvataggio scheda Centro");
        return;
    }
    currentHaasCode = res.code || nextCode;
    currentHaasRecordId =
        res.item?.recordId || res.recordId || currentHaasRecordId;
    pendingHaasAttachments.forEach((item) => {
        if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
    });
    pendingHaasAttachments = [];
    currentHaasAttachments = Array.isArray(res.item?.attachments)
        ? res.item.attachments
        : [];
    renderHaasAttachments();
    markHaasFormAsSaved();
    await loadHaasList();
    await showInfo(`Scheda Centro salvata: ${currentHaasCode}`);
}

async function printHaasForm() {
    const card = collectHaasFormData();
    const attachmentPages = buildHaasAttachmentPrintPages(card);
    const filledRows = readHaasRows()
        .map(
            (row) => `
                <tr>
                    <td rowspan="2">${escapeHtml(row.t)}</td>
                    <td rowspan="2">${escapeHtml(row.ciclo)}</td>
                    <td colspan="2">${escapeHtml(row.mandrinoCodice)}</td>
                    <td>${escapeHtml(row.codiceUtensile)}</td>
                    <td rowspan="2">${escapeHtml(row.sporgenzaUtensile)}</td>
                    <td rowspan="2">${escapeHtml(row.diametroGambo)}</td>
                </tr>
                <tr>
                    <td>${escapeHtml(row.mandrinoRiduz)}</td>
                    <td>${escapeHtml(row.mandrinoLunghezza)}</td>
                    <td>${escapeHtml(row.locazione)}</td>
                </tr>
            `,
        )
        .join("");
    const rows = filledRows;

    await openPdfPreview({
        title: `Scheda Attrezzaggio Centro - ${getHaasVal("haasCodiceArticolo") || "scheda"}`,
        pageSize: "A4",
        landscape: false,
        html: `
        <html>
        <head>
            <title>Scheda Attrezzaggio Centro</title>
            <style>
                @page { size: A4 portrait; margin: 10mm; }
                html, body { margin: 0; padding: 0; background: #d9dde3; }
                body { font-family: Segoe UI, Tahoma, sans-serif; font-size: 11px; }
                .preview-shell { padding: 18px; }
                .toolbar { padding: 0 0 12px; width: 190mm; margin: 0 auto; }
                .toolbar button { padding: 6px 10px; border: 1px solid #777; background: #fff; cursor: pointer; }
                .sheet { width: 190mm; min-height: 277mm; margin: 0 auto; background: #fff; box-shadow: 0 8px 24px rgba(0,0,0,0.12); padding: 0; box-sizing: border-box; display: flex; flex-direction: column; }
                .top-frame { border: 1px solid #222; }
                .header { display:grid; grid-template-columns: 1.1fr 2.1fr 1.1fr; border: 0; border-bottom: 1px solid #222; }
                .header > div { min-height: 44px; display:flex; align-items:center; justify-content:center; font-weight:700; text-align:center; }
                .header > div { border-right: 1px solid #222; }
                .header > div:first-child { color: #d0911c; }
                .header > div:last-child { border-right: 0; color: #4f5e70; font-size: 11px; padding: 0 8px; }
                .header-logo img { max-width: 160px; max-height: 34px; object-fit: contain; }
                .meta { display:grid; grid-template-columns: 1.1fr 1.4fr 1.1fr 2fr; border:0; }
                .meta > div { min-height: 28px; border-right:1px solid #222; border-bottom:1px solid #222; display:flex; align-items:center; box-sizing:border-box; }
                .meta > div:nth-child(4n) { border-right:0; }
                .meta > div:nth-last-child(-n + 2) { border-bottom: 0; }
                .label { padding: 4px 6px; font-weight:700; background:#fafafa; }
                .value { padding: 4px 6px; font-size: 12px; line-height: 1.15; }
                .span-3 { grid-column: span 1; }
                .span-5 { grid-column: span 3; border-right:0 !important; }
                .table-frame { border:1px solid #222; overflow:hidden; }
                table { width:100%; border-collapse:collapse; table-layout:fixed; border:0; }
                th, td { border:1px solid #222; padding:2px 3px; text-align:center; vertical-align:middle; font-size:10px; line-height:1.08; white-space: normal; overflow-wrap: break-word; word-break: normal; }
                thead tr:first-child th { border-top:0; }
                tbody tr:last-child td { border-bottom:0; }
                table tr th:first-child, table tr td:first-child { border-left:0; }
                table tr th:last-child, table tr td:last-child { border-right:0; }
                th { font-weight: 700; }
                thead th { font-weight: 700; }
                tbody td { font-size: 12px; line-height: 1.12; }
                tbody tr { height: 5.2mm; }
                .notes { margin-top: 14px; border:1px solid #222; }
                .notes-title { border-bottom:1px solid #222; text-align:center; font-weight:700; padding:4px 8px; }
                .notes-body { min-height: 32mm; padding:8px; white-space:pre-wrap; font-size: 12px; line-height: 1.2; }
                .haas-attachment-print-page { page-break-before: always; width: 190mm; min-height: 277mm; margin: 0 auto; background: #fff; box-shadow: 0 8px 24px rgba(0,0,0,0.12); padding: 0; box-sizing: border-box; display:flex; align-items:center; justify-content:center; }
                .haas-attachment-print-frame { width: 100%; height: 277mm; border: 1px solid #222; display:flex; flex-direction:column; background:#fff; box-sizing: border-box; }
                .haas-attachment-print-frame img { width: 100%; height: calc(100% - 14mm); object-fit: contain; object-position: center; display:block; background:#fff; }
                .haas-attachment-print-caption { min-height: 14mm; padding: 4mm 3mm; text-align:center; font-size: 11px; line-height: 1.2; word-break: break-word; border-top: 1px solid #222; box-sizing: border-box; }
                @media print {
                    html, body { background: #fff; }
                    .preview-shell { padding: 0; }
                    .toolbar { display:none; }
                    .sheet { width: 189mm; min-height: 0; margin: 0 auto; box-shadow: none; padding: 0; }
                    .haas-attachment-print-page { width: 189mm; min-height: 0; margin: 0 auto; box-shadow: none; padding: 0; page-break-before: always; }
                    .haas-attachment-print-frame { height: 276mm; }
                }
            </style>
        </head>
        <body>
            <div class="preview-shell">
                <div class="toolbar"><button onclick="window.print()">Stampa</button></div>
                <div class="sheet">
                    <div class="top-frame">
                        <div class="header">
                            <div class="header-logo">${printLogoData ? `<img src="${printLogoData}" alt="A.G.PRESS">` : "A.G.PRESS"}</div>
                            <div><div>METODO DI ATTREZZAGGIO<br>CENTRI DI LAVORO</div></div>
                            <div>Metodo: ${escapeHtml(getHaasVal("haasMetodo") || "-")}</div>
                        </div>
                        <div class="meta">
                            <div class="label">CODICE ART.</div>
                            <div class="value">${escapeHtml(getHaasVal("haasCodiceArticolo"))}</div>
                            <div class="label">DENOMINAZIONE ART.</div>
                            <div class="value">${escapeHtml(getHaasVal("haasDenominazioneArticolo"))}</div>
                            <div class="label">N° PROGRAMMA</div>
                            <div class="value">${escapeHtml(getHaasVal("haasNumeroProgramma"))}</div>
                            <div class="label">MACCHINA</div>
                            <div class="value">${escapeHtml(getHaasVal("haasMacchina"))}</div>
                            <div class="label span-3">CICLO DI LAVORO</div>
                            <div class="value span-5">${escapeHtml(getHaasVal("haasCicloLavoro"))}</div>
                        </div>
                    </div>
                    <div class="table-frame">
                        <table>
                            <thead>
                                <tr>
                                    <th rowspan="2" style="width:4%;"><div style="font-size:18px;line-height:1.1;">T</div></th>
                                    <th rowspan="2" style="width:28%;">CICLO DI LAVORAZIONE</th>
                                    <th colspan="2" style="width:16%;">TIPO MANDRINO<br>(CODICE)</th>
                                    <th style="width:28%;">CODICE UTENSILE</th>
                                    <th rowspan="2" style="width:13%;">SPORGENZA UTENSILE</th>
                                    <th rowspan="2" style="width:8%;">Ø GAMBO</th>
                                </tr>
                                <tr>
                                    <th style="width:8%;">ER WELDON</th>
                                    <th style="width:8%;">LUN.</th>
                                    <th style="width:28%; font-weight:700;">LOCAZIONE</th>
                                </tr>
                            </thead>
                            <tbody>${rows}</tbody>
                        </table>
                    </div>
                    <div class="notes">
                        <div class="notes-title">NOTE ATTREZZAGGIO</div>
                        <div class="notes-body">${escapeHtml(getHaasVal("haasNote"))}</div>
                    </div>
                </div>
                ${attachmentPages}
            </div>
        </body>
        </html>
    `,
    });
}

function readRows() {
    return Array.from(utensiliBody.querySelectorAll("tr"))
        .map((tr) => {
            const data = {};
            tr.querySelectorAll("[data-key]").forEach((el) => {
                const input = el as HTMLInputElement | HTMLTextAreaElement;
                data[input.dataset.key] = (input.value || "").trim();
            });
            return data;
        })
        .filter((r) => Object.values(r).some(Boolean));
}

function attachmentSnapshot(items) {
    return (items || []).map((item) => ({
        id: item.id || item.tempId || "",
        storedName: item.storedName || "",
        originalName: item.originalName || "",
        mimeType: item.mimeType || "",
        size: Number(item.size || 0),
    }));
}

function getTransferFormSnapshot() {
    return JSON.stringify({
        fields: [
            "codiceArticolo",
            "fase",
            "codiceMacchina",
            "metodo",
            "lavorazione",
            "cicloLavorazione",
            "spessori",
            "vitiRondelle",
            "spine",
            "programmaRobot",
            "mani",
            "morsetti",
            "note",
        ].map((id) => getVal(id)),
        utensili: readRows(),
        attachments: attachmentSnapshot(currentAttachments),
        pendingAttachments: attachmentSnapshot(pendingAttachments),
    });
}

function getHaasFormSnapshot() {
    return JSON.stringify({
        fields: [
            "haasCodiceArticolo",
            "haasDenominazioneArticolo",
            "haasNumeroProgramma",
            "haasMacchina",
            "haasMetodo",
            "haasCicloLavoro",
            "haasNote",
        ].map((id) => getHaasVal(id)),
        utensili: readHaasRows(),
        attachments: attachmentSnapshot(currentHaasAttachments),
        pendingAttachments: attachmentSnapshot(pendingHaasAttachments),
    });
}

function markTransferFormAsSaved() {
    transferSavedSnapshot = getTransferFormSnapshot();
}

function markHaasFormAsSaved() {
    haasSavedSnapshot = getHaasFormSnapshot();
}

function hasUnsavedTransferChanges() {
    return !formReadOnly && getTransferFormSnapshot() !== transferSavedSnapshot;
}

function hasUnsavedHaasChanges() {
    return getHaasFormSnapshot() !== haasSavedSnapshot;
}

async function confirmExitWithUnsavedChanges(kind) {
    const hasChanges =
        kind === "haas" ? hasUnsavedHaasChanges() : hasUnsavedTransferChanges();
    if (!hasChanges) return true;

    const result = await ipcRenderer.invoke("show-message-box", {
        type: "question",
        buttons: ["Sì", "No"],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        message: "Uscire senza salvare?",
        detail: "La scheda contiene modifiche non ancora salvate. Con Sì le modifiche verranno perse; con No rimani nella scheda.",
    });
    return Number(result?.response) === 0;
}

function openAttrezzaggioDebugAccess() {
    if (!attrezzaggioDebugDialog) return;
    debugPasswordForm?.classList.remove("hidden");
    debugExportMenu?.classList.add("hidden");
    if (debugPasswordInput) debugPasswordInput.value = "";
    if (debugPasswordError) debugPasswordError.textContent = "";
    if (!attrezzaggioDebugDialog.open) {
        attrezzaggioDebugDialog.showModal();
    }
    requestAnimationFrame(() => debugPasswordInput?.focus());
}

function closeAttrezzaggioDebugDialog() {
    if (attrezzaggioDebugDialog?.open) attrezzaggioDebugDialog.close();
}

function toExcelDate(value) {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date;
}

function buildAttrezzaggioExportRows(items) {
    return (Array.isArray(items) ? items : [])
        .map((item) => ({
            PK: String(item?.recordId || item?.code || "").trim(),
            "Data creazione": toExcelDate(item?.createdAt),
            "Data modifica": toExcelDate(item?.updatedAt),
        }))
        .filter((item) => item.PK)
        .sort((a, b) => a.PK.localeCompare(b.PK, "it", { numeric: true }));
}

function createAttrezzaggioExportSheet(items) {
    const columns = ["PK", "Data creazione", "Data modifica"];
    const rows = buildAttrezzaggioExportRows(items);
    const sheet = XLSX.utils.json_to_sheet(rows, {
        header: columns,
    });
    sheet["!cols"] = [{ wch: 48 }, { wch: 22 }, { wch: 22 }];
    sheet["!autofilter"] = { ref: `A1:C${Math.max(1, rows.length + 1)}` };
    return sheet;
}

async function exportAttrezzaggioPrimaryKeys() {
    const [transferResult, haasResult] = await Promise.all([
        ipcRenderer.invoke("transfer-attrezzaggio-list"),
        ipcRenderer.invoke("haas-attrezzaggio-list"),
    ]);
    if (!transferResult?.ok || !haasResult?.ok) {
        await showError(
            "Impossibile leggere tutte le schede attrezzaggio.",
            transferResult?.error || haasResult?.error || "Errore sconosciuto",
        );
        return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const outputPath = await ipcRenderer.invoke("select-output-file", {
        defaultName: `schede_attrezzaggio_pk_${today}.xlsx`,
        filters: [{ name: "File Excel", extensions: ["xlsx"] }],
    });
    if (!outputPath) return;

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
        workbook,
        createAttrezzaggioExportSheet(transferResult.items),
        "Transfer",
    );
    XLSX.utils.book_append_sheet(
        workbook,
        createAttrezzaggioExportSheet(haasResult.items),
        "HAAS",
    );
    XLSX.writeFile(workbook, outputPath, { cellDates: true });
    await showInfo("Esportazione Excel completata.", outputPath);
}

function resetForm() {
    currentCode = null;
    currentRecordId = crypto.randomUUID();
    loadedTransferIdentity = null;
    currentAttachments = [];
    pendingAttachments.forEach((item) => {
        if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
    });
    pendingAttachments = [];
    [
        "codiceArticolo",
        "fase",
        "codiceMacchina",
        "metodo",
        "lavorazione",
        "cicloLavorazione",
        "spessori",
        "vitiRondelle",
        "spine",
        "programmaRobot",
        "mani",
        "morsetti",
        "note",
    ].forEach((id) => setVal(id, ""));
    utensiliBody.innerHTML = "";
    addRow();
    renderAttachments();
    updateCodeLabel();
    setFormReadOnly(false);
    markTransferFormAsSaved();
}

function applyHeaderIcons() {
    TOOL_ICON_COLUMNS.forEach((i) => {
        const img = document.querySelector(`img[data-col-icon=\"${i}\"]`);
        if (!img) return;
        if (iconDataByCol[i]) img.src = iconDataByCol[i];
        const tip = TOOL_ICON_TOOLTIPS[i] || `Colonna ${i}`;
        img.title = tip;
        img.setAttribute("aria-label", tip);
    });
}

function loadHeaderIcons() {
    TOOL_ICON_COLUMNS.forEach((i) => {
        const p = path.join(ICON_DIR, `${i}.png`);
        if (fs.existsSync(p)) {
            const b64 = fs.readFileSync(p).toString("base64");
            iconDataByCol[i] = `data:image/png;base64,${b64}`;
        }
    });
    applyHeaderIcons();
}

function loadPrintLogo() {
    if (!fs.existsSync(PRINT_LOGO_PATH)) return;
    const b64 = fs.readFileSync(PRINT_LOGO_PATH).toString("base64");
    printLogoData = `data:image/png;base64,${b64}`;
    const haasLogo = document.getElementById("haasPrintLogo");
    if (haasLogo) {
        haasLogo.src = printLogoData;
    }
}

async function printCard(card) {
    const metodo = card.metodo || card.metodoVariante || "";
    const attachmentPages = buildAttachmentPrintPages(card);
    const cols = TOOL_ICON_COLUMNS.slice();
    const headerIcons = cols.map((idx) =>
        iconDataByCol[idx]
            ? `<img src=\"${iconDataByCol[idx]}\" alt=\"${TOOL_ICON_TOOLTIPS[idx]}\" title=\"${TOOL_ICON_TOOLTIPS[idx]}\" style=\"width:34px;height:34px;object-fit:contain;\">`
            : TOOL_ICON_TOOLTIPS[idx] || `${idx}`,
    );
    const rows = (card.utensili || [])
        .map((r) => {
            const base = [r.nrUnita || "", r.iso || "", r.descrizione || ""];
            const opz = cols.map((c) => r[`col${c}`] || "");
            return `<tr>${[...base, ...opz].map((v) => `<td>${String(v || "")}</td>`).join("")}</tr>`;
        })
        .join("");

    await openPdfPreview({
        title: card.code || "Scheda Attrezzaggio Transfer",
        pageSize: "A3",
        landscape: true,
        html: `
        <html><head><title>${card.code}</title>
        <style>
            @page { size: A3 landscape; margin: 10mm; }
            html, body { margin: 0; padding: 0; background: #fff; }
            body { font-family: Segoe UI, Tahoma, sans-serif; font-size: 12px; }
            .preview-toolbar { position: sticky; top: 0; z-index: 10; background: #fff; border-bottom: 1px solid #ccc; padding: 8px; margin: -8px -8px 10px -8px; }
            .preview-toolbar button { padding: 6px 10px; border: 1px solid #888; background: #fff; cursor: pointer; }
            .head { display:flex; align-items:flex-start; gap:12px; margin-bottom:8px; }
            .head img { width: 220px; max-height: 60px; object-fit: contain; object-position: left top; }
            .head h3 { margin: 0; font-size: 24px; line-height: 1.1; }
            .head .code-line { font-size: 18px; line-height: 1.15; }
            .meta { display:grid; gap:6px; margin-bottom:8px; }
            .meta.meta-primary { grid-template-columns: repeat(5,1fr); }
            .meta.meta-detail-top { grid-template-columns: repeat(4,1fr); }
            .meta.meta-detail-bottom { grid-template-columns: repeat(3,1fr); }
            .meta.meta-single { grid-template-columns: 1fr; }
            .meta div { border:1px solid #333; padding:6px; min-height:30px; font-size: 16px; line-height: 1.25; }
            .meta div strong { font-size: 18px; }
            .meta .note-value { display: block; white-space: pre-wrap; overflow-wrap: anywhere; }
            table { width:100%; border-collapse:collapse; table-layout:fixed; }
            th,td { border:1px solid #333; padding:4px; text-align:center; vertical-align:middle; font-size: 14px; white-space: normal; overflow-wrap: break-word; word-break: normal; }
            th { background:#ffffff; }
            td:nth-child(3), th:nth-child(3) { text-align:left; }
            .desc { width:18%; }
            .attachments-print-page { page-break-before: always; height: 257mm; display:grid; grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; gap: 0; align-items: stretch; }
            .attachment-slot { border: 1px solid #333; padding: 0; display:flex; flex-direction:column; justify-content:space-between; overflow:hidden; min-height: 0; }
            .attachment-slot img { width: 100%; height: calc(100% - 8mm); object-fit: contain; object-position: center; display:block; background: #fff; }
            .attachment-slot-top-left { grid-column: 1; grid-row: 1; }
            .attachment-slot-top-right { grid-column: 2; grid-row: 1; }
            .attachment-slot-bottom-left { grid-column: 1; grid-row: 2; }
            .attachment-slot-bottom-right { grid-column: 2; grid-row: 2; }
            .attachment-caption { margin: 0; padding: 2mm 3mm; font-size: 11px; line-height: 1.2; text-align: center; word-break: break-word; }
            @media print { .preview-toolbar { display:none; } }
        </style></head><body>
        <div class="preview-toolbar">
          <button onclick="window.print()">Stampa</button>
        </div>
        <div class="head">
          ${printLogoData ? `<img src="${printLogoData}" alt="A.G.PRESS">` : ""}
          <div>
            <h3>METODO DI ATTREZZAGGIO TRANSFER</h3>
            <div class="code-line"><strong>Codice:</strong> ${card.code}</div>
          </div>
        </div>
        <div class="meta meta-primary">
          <div><strong>Codice Articolo</strong><br>${card.codiceArticolo || ""}</div>
          <div><strong>Fase</strong><br>${card.fase || ""}</div>
          <div><strong>Codice Macchina</strong><br>${card.codiceMacchina || ""}</div>
          <div><strong>Ciclo (s)</strong><br>${card.cicloLavorazione || ""}</div>
          <div><strong>Metodo</strong><br>${metodo}</div>
        </div>
        <div class="meta meta-detail-top">
          <div><strong>Morsetti</strong><br>${card.morsetti || ""}</div>
          <div><strong>Spessori</strong><br>${card.spessori || ""}</div>
          <div><strong>Viti/Rondelle</strong><br>${card.vitiRondelle || ""}</div>
          <div><strong>Spine</strong><br>${card.spine || ""}</div>
        </div>
        <div class="meta meta-detail-bottom">
          <div><strong>Programma Robot</strong><br>${card.programmaRobot || ""}</div>
          <div><strong>Mani</strong><br>${card.mani || ""}</div>
          <div><strong>Lavorazione</strong><br>${card.lavorazione || ""}</div>
        </div>
        <div class="meta meta-single">
          <div><strong>Note</strong><span class="note-value">${escapeHtml(card.note || "")}</span></div>
        </div>
        <table>
            <thead><tr><th>Nr Unita</th><th>ISO</th><th class="desc">Descrizione Lavorazione</th>${headerIcons.map((h) => `<th>${h}</th>`).join("")}</tr></thead>
            <tbody>${rows}</tbody>
        </table>
        ${attachmentPages}
        </body></html>
    `,
    });
}

async function loadCardAndOpenForm(code, options = { readOnly: false }) {
    const loaded = await ipcRenderer.invoke("transfer-attrezzaggio-load", {
        code,
    });
    if (!loaded?.ok) {
        await showError(loaded?.error || "Errore caricamento scheda");
        return false;
    }
    const card = loaded.item;
    currentCode = card.code;
    currentRecordId = card.recordId || null;
    setVal("codiceArticolo", card.codiceArticolo);
    setVal("fase", card.fase);
    setVal("codiceMacchina", card.codiceMacchina);
    setVal("metodo", card.metodo || card.metodoVariante);
    setVal("lavorazione", card.lavorazione);
    setVal("cicloLavorazione", card.cicloLavorazione);
    setVal("spessori", card.spessori);
    setVal("vitiRondelle", card.vitiRondelle);
    setVal("spine", card.spine);
    setVal("programmaRobot", card.programmaRobot);
    setVal("mani", card.mani);
    setVal("morsetti", card.morsetti);
    setVal("note", card.note);
    loadedTransferIdentity = readTransferIdentity();
    currentAttachments = Array.isArray(card.attachments)
        ? card.attachments
        : [];
    pendingAttachments = [];
    renderAttachments();
    utensiliBody.innerHTML = "";
    (card.utensili || []).forEach(addRow);
    if (!(card.utensili || []).length) addRow();
    refreshTableAutoGrow();
    updateCodeLabel();
    formOrigin = "list";
    setFormReadOnly(!!options?.readOnly);
    markTransferFormAsSaved();
    showView("form");
    return true;
}

async function copyCardAndOpenForm(code) {
    const loaded = await loadCardAndOpenForm(code, { readOnly: false });
    if (!loaded) return;

    currentCode = null;
    currentRecordId = crypto.randomUUID();
    loadedTransferIdentity = null;
    ["codiceArticolo", "fase", "codiceMacchina", "metodo"].forEach((id) =>
        setVal(id, ""),
    );
    updateCodeLabel();
    document.getElementById("codiceArticolo")?.focus();
}

async function loadList() {
    const res = await ipcRenderer.invoke("transfer-attrezzaggio-list");
    if (!res?.ok) {
        await showError(res?.error || "Errore caricamento lista");
        return;
    }
    allListItems = Array.isArray(res.items) ? res.items : [];
    renderListFiltered();
}

function normalize(v) {
    return String(v || "")
        .toLowerCase()
        .trim();
}

function compareListValues(left, right) {
    return String(left || "").localeCompare(String(right || ""), "it", {
        numeric: true,
        sensitivity: "base",
    });
}

function sortAttrezzaggioListItems(items, sortOrder, machineField) {
    const [field = "article", direction = "asc"] = String(
        sortOrder || "article-asc",
    ).split("-");
    const primaryField = field === "machine" ? machineField : "codiceArticolo";
    const secondaryField =
        field === "machine" ? "codiceArticolo" : machineField;
    const multiplier = direction === "desc" ? -1 : 1;

    return [...items].sort((left, right) => {
        const primaryComparison = compareListValues(
            left?.[primaryField],
            right?.[primaryField],
        );
        if (primaryComparison) return primaryComparison * multiplier;

        const secondaryComparison = compareListValues(
            left?.[secondaryField],
            right?.[secondaryField],
        );
        if (secondaryComparison) return secondaryComparison;
        return compareListValues(left?.code, right?.code);
    });
}

function formatDateTs(ms) {
    const n = Number(ms || 0);
    if (!n) return "-";
    const d = new Date(n);
    if (Number.isNaN(d.getTime())) return "-";
    return d.toLocaleString("it-IT");
}

function collectSearchValues(value) {
    if (Array.isArray(value)) return value.flatMap(collectSearchValues);
    if (value && typeof value === "object") {
        return Object.values(value).flatMap(collectSearchValues);
    }
    return value === null || value === undefined ? [] : [String(value)];
}

function matchesFilters(item) {
    if (contextArticle && normalize(item?.codiceArticolo) !== normalize(contextArticle)) return false;
    const fArt = normalize(filterCodiceArticolo?.value);
    const fMac = normalize(filterCodiceMacchina?.value);
    const fNote = normalize(filterText?.value);
    const fLav = normalize(filterLavorazione?.value);
    const fDescLav = normalize(filterDescrizioneLavorazione?.value);
    const fUte = normalize(filterUtensile?.value);
    const fGenerale = normalize(filterGenerale?.value);

    const codiceArticolo = normalize(item?.codiceArticolo);
    const codiceMacchina = normalize(item?.codiceMacchina);
    const lavorazione = normalize(item?.lavorazione);
    const note = normalize(item?.note);
    const descrLavorazioni = Array.isArray(item?.utensiliDescrizioni)
        ? item.utensiliDescrizioni.map(normalize).join(" | ")
        : "";
    const utensili = Array.isArray(item?.utensiliCol1)
        ? item.utensiliCol1.map(normalize).join(" | ")
        : "";
    const searchableText = fGenerale
        ? normalize(
              [
                  ...collectSearchValues(item),
                  formatDateTs(item?.updatedAt),
              ].join(" | "),
          )
        : "";

    if (fArt && !codiceArticolo.includes(fArt)) return false;
    if (fMac && !codiceMacchina.includes(fMac)) return false;
    if (fNote && !note.includes(fNote)) return false;
    if (fLav && !lavorazione.includes(fLav)) return false;
    if (fDescLav && !descrLavorazioni.includes(fDescLav)) return false;
    if (fUte && !utensili.includes(fUte)) return false;
    if (fGenerale && !searchableText.includes(fGenerale)) return false;
    return true;
}

function renderListFiltered() {
    cardsList.innerHTML = "";
    const filtered = sortAttrezzaggioListItems(
        allListItems.filter(matchesFilters),
        listSortOrder?.value,
        "codiceMacchina",
    );
    if (listCount)
        listCount.textContent = `${filtered.length} schede trovate su ${allListItems.length}`;

    filtered.forEach((item) => {
        const li = document.createElement("li");
        const details = document.createElement("div");
        details.className = "card-details";
        const actions = document.createElement("div");
        actions.className = "card-actions";
        const code = document.createElement("span");
        code.className = "code";
        code.innerHTML = buildCodeHtml(item);
        code.addEventListener("click", () =>
            loadCardAndOpenForm(item.recordId || item.code, { readOnly: true }),
        );
        code.title = "Apri scheda in sola visualizzazione";
        const meta = document.createElement("span");
        meta.className = "code-meta";
        meta.textContent = `Articolo: ${item.codiceArticolo || "-"} | Fase: ${item.fase || "-"} | Macchina: ${item.codiceMacchina || "-"} | Metodo: ${item.metodo || "-"} | Lavorazione: ${item.lavorazione || "-"} | Ciclo(s): ${item.cicloLavorazione || "-"} | Utensili: ${item.utensiliCount || 0} | Allegati: ${item.attachmentsCount || 0} | Agg.: ${formatDateTs(item.updatedAt)}`;
        const tools = document.createElement("span");
        tools.className = "tools-meta";
        const descList = Array.isArray(item.utensiliDescrizioni)
            ? item.utensiliDescrizioni.filter(Boolean)
            : [];
        const toolList = Array.isArray(item.utensiliCol1)
            ? item.utensiliCol1.filter(Boolean)
            : [];
        const maxLen = Math.max(descList.length, toolList.length);
        const pairs = [];
        for (let i = 0; i < maxLen; i += 1) {
            const desc = descList[i] || "-";
            const tool = toolList[i] || "-";
            pairs.push(`${desc} - ${tool}`);
        }
        tools.textContent = pairs.length
            ? `Descrizione lavorazione - Utensile: ${pairs.join(" | ")}`
            : "Descrizione lavorazione - Utensile: -";
        details.appendChild(code);
        details.appendChild(meta);
        details.appendChild(tools);
        const edit = document.createElement("button");
        edit.textContent = "Modifica";
        edit.addEventListener("click", () =>
            loadCardAndOpenForm(item.recordId || item.code, {
                readOnly: false,
            }),
        );
        const copy = document.createElement("button");
        copy.textContent = "Copia";
        copy.title = "Crea una nuova scheda partendo da questa";
        copy.addEventListener(
            "click",
            asyncGuard.wrap(async () =>
                copyCardAndOpenForm(item.recordId || item.code),
            ),
        );
        const print = document.createElement("button");
        print.textContent = "Stampa";
        print.addEventListener(
            "click",
            asyncGuard.wrap(async () => {
                const loaded = await ipcRenderer.invoke(
                    "transfer-attrezzaggio-load",
                    {
                        code: item.recordId || item.code,
                    },
                );
                if (!loaded?.ok) return;
                await printCard(loaded.item);
            }),
        );
        const del = document.createElement("button");
        del.textContent = "Elimina";
        del.addEventListener(
            "click",
            asyncGuard.wrap(async () => {
                const ok = await confirmDialog(
                    `Eliminare la scheda ${item.code}?`,
                );
                if (!ok) return;
                let resDel;
                try {
                    resDel = await ipcRenderer.invoke(
                        "transfer-attrezzaggio-delete",
                        {
                            code: item.recordId || item.code,
                        },
                    );
                } catch (err) {
                    await showError(
                        "Funzione elimina non disponibile nella sessione corrente. Riavvia AyPi e riprova.",
                    );
                    return;
                }
                if (!resDel?.ok) {
                    await showError(
                        resDel?.error || "Errore eliminazione scheda",
                    );
                    return;
                }
                await loadList();
            }),
        );
        li.appendChild(details);
        actions.appendChild(edit);
        actions.appendChild(copy);
        actions.appendChild(print);
        actions.appendChild(del);
        li.appendChild(actions);
        cardsList.appendChild(li);
    });
}

async function saveForm() {
    const payload = {
        recordId: currentRecordId,
        code: currentCode,
        previousCode: currentCode,
        codiceArticolo: getVal("codiceArticolo"),
        fase: getVal("fase"),
        codiceMacchina: getVal("codiceMacchina"),
        metodo: getVal("metodo"),
        metodoVariante: getVal("metodo"),
        lavorazione: getVal("lavorazione"),
        cicloLavorazione: getVal("cicloLavorazione"),
        spessori: getVal("spessori"),
        vitiRondelle: getVal("vitiRondelle"),
        spine: getVal("spine"),
        programmaRobot: getVal("programmaRobot"),
        mani: getVal("mani"),
        morsetti: getVal("morsetti"),
        note: getVal("note"),
        attachments: currentAttachments,
        newAttachments: pendingAttachments.map((item) => ({
            fileName: item.originalName,
            dataFilePath: item.dataFilePath,
            mimeType: item.mimeType,
            size: item.size,
            rotation: normalizeImageRotation(item.rotation),
        })),
        utensili: readRows(),
    };

    if (
        !payload.codiceArticolo ||
        !payload.fase ||
        !payload.codiceMacchina ||
        !payload.metodo
    ) {
        await showWarning(
            "Compila Codice Articolo, Fase, Codice Macchina e Metodo/Variante.",
        );
        return;
    }
    if (!payload.utensili.length) {
        await showWarning("Inserisci almeno una riga utensile.");
        return;
    }
    const invalid = payload.utensili.find((r) =>
        REQUIRED_TOOL_FIELDS.some((f) => !r[f]),
    );
    if (invalid) {
        await showWarning(
            "Ogni riga utensile deve avere Nr Unita, ISO e Descrizione.",
        );
        return;
    }

    const nextIdentity = readTransferIdentity();
    if (currentRecordId && transferIdentityChanged(nextIdentity)) {
        const confirmed = await confirmDialog(
            "Modificare i dati identificativi della scheda?",
            `Da: ${loadedTransferIdentity.codiceArticolo} · Fase ${loadedTransferIdentity.fase} · ${loadedTransferIdentity.codiceMacchina} · ${loadedTransferIdentity.metodo}\n` +
                `A: ${nextIdentity.codiceArticolo} · Fase ${nextIdentity.fase} · ${nextIdentity.codiceMacchina} · ${nextIdentity.metodo}\n\n` +
                "La scheda manterrà lo stesso identificatore interno.",
        );
        if (!confirmed) return;
    }

    const res = await withAttachmentSaveUi(() =>
        ipcRenderer.invoke("transfer-attrezzaggio-save", payload),
    );
    if (!res?.ok) {
        await showError(res?.error || "Errore salvataggio");
        return;
    }
    currentCode = res.code;
    currentRecordId = res.item?.recordId || res.recordId || currentRecordId;
    if (payload.code !== res.code) {
        currentAttachments = [];
    }
    pendingAttachments = [];
    if (res.item?.attachments) {
        currentAttachments = res.item.attachments;
    }
    renderAttachments();
    updateCodeLabel();
    loadedTransferIdentity = nextIdentity;
    markTransferFormAsSaved();
    await loadList();
    await showInfo(`Scheda salvata: ${res.code}`);
}

document
    .getElementById("openTransferTypeBtn")
    ?.addEventListener("click", () => showView("transfer-home"));
document
    .getElementById("openHaasTypeBtn")
    ?.addEventListener("click", () => showView("haas-home"));
document.getElementById("showHaasListBtn")?.addEventListener(
    "click",
    asyncGuard.wrap(async () => {
        showView("haas-list");
        await loadHaasList();
    }),
);
document.getElementById("showCreateHaasBtn")?.addEventListener("click", () => {
    resetHaasForm();
    haasFormOrigin = "home";
    showView("haas-form");
});
document.getElementById("showListBtn")?.addEventListener(
    "click",
    asyncGuard.wrap(async () => {
        showView("list");
        await loadList();
    }),
);
document.getElementById("showCreateBtn")?.addEventListener("click", () => {
    resetForm();
    formOrigin = "home";
    setFormReadOnly(false);
    showView("form");
});
document
    .getElementById("closeWindowBtn")
    ?.addEventListener("click", () => window.close());
document
    .getElementById("backToTypesBtn")
    ?.addEventListener("click", () => showView("home"));
document
    .getElementById("backFromHaasHomeBtn")
    ?.addEventListener("click", () => showView("home"));
document.getElementById("backFromHaasBtn")?.addEventListener(
    "click",
    asyncGuard.wrap(async () => {
        if (!(await confirmExitWithUnsavedChanges("haas"))) return;
        if (haasFormOrigin === "list") {
            showView("haas-list");
            await loadHaasList();
            return;
        }
        showView("haas-home");
    }),
);
document
    .getElementById("backFromListBtn")
    ?.addEventListener("click", () => showView("transfer-home"));
document
    .getElementById("backFromHaasListBtn")
    ?.addEventListener("click", () => showView("haas-home"));
document.getElementById("newHaasFormBtn")?.addEventListener(
    "click",
    asyncGuard.wrap(async () => {
        if (!(await confirmExitWithUnsavedChanges("haas"))) return;
        resetHaasForm();
    }),
);
document
    .getElementById("saveHaasFormBtn")
    ?.addEventListener("click", asyncGuard.wrap(saveHaasForm));
document
    .getElementById("addHaasAttachmentBtn")
    ?.addEventListener("click", () => {
        haasAttachmentInput?.click();
    });
document
    .getElementById("addHaasRowBtn")
    ?.addEventListener("click", () => addHaasRow());
document
    .getElementById("printHaasFormBtn")
    ?.addEventListener("click", asyncGuard.wrap(printHaasForm));
document
    .getElementById("refreshHaasListBtn")
    ?.addEventListener("click", asyncGuard.wrap(loadHaasList));
document.getElementById("refreshListBtn")?.addEventListener("click", loadList);
document
    .getElementById("clearHaasFiltersBtn")
    ?.addEventListener("click", () => {
        contextArticle = "";
        [
            haasFilterCodiceArticolo,
            haasFilterMacchina,
            haasFilterNumeroProgramma,
            haasFilterText,
        ].forEach((el) => {
            if (el) el.value = "";
        });
        renderHaasListFiltered();
    });
document.getElementById("clearFiltersBtn")?.addEventListener("click", () => {
    contextArticle = "";
    [
        filterCodiceArticolo,
        filterCodiceMacchina,
        filterText,
        filterLavorazione,
        filterDescrizioneLavorazione,
        filterUtensile,
        filterGenerale,
    ].forEach((el) => {
        if (el) el.value = "";
    });
    renderListFiltered();
});
document.getElementById("backFromFormBtn")?.addEventListener(
    "click",
    asyncGuard.wrap(async () => {
        if (!(await confirmExitWithUnsavedChanges("transfer"))) return;
        if (formOrigin === "list") {
            showView("list");
            await loadList();
            return;
        }
        showView("transfer-home");
    }),
);
document.getElementById("newFormBtn")?.addEventListener(
    "click",
    asyncGuard.wrap(async () => {
        if (!(await confirmExitWithUnsavedChanges("transfer"))) return;
        resetForm();
    }),
);
document
    .getElementById("saveFormBtn")
    ?.addEventListener("click", asyncGuard.wrap(saveForm));
document.getElementById("addAttachmentBtn")?.addEventListener("click", () => {
    attachmentInput?.click();
});
attachmentInput?.addEventListener(
    "change",
    asyncGuard.wrap(async (event) => {
        const files = Array.from(event?.target?.files || []);
        if (!files.length) return;
        const imageFiles = files.filter((file) =>
            String(file.type || "").startsWith("image/"),
        );
        const nextItems = await Promise.all(
            imageFiles.map(async (file) => {
                return {
                    tempId: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
                    originalName: file.name,
                    previewUrl: URL.createObjectURL(file),
                    dataFilePath: webUtils.getPathForFile(file),
                    mimeType: file.type || "image/png",
                    size: Number(file.size || 0) || 0,
                };
            }),
        );
        pendingAttachments = [...pendingAttachments, ...nextItems];
        attachmentInput.value = "";
        renderAttachments();
    }),
);
haasAttachmentInput?.addEventListener(
    "change",
    asyncGuard.wrap(async (event) => {
        const files = Array.from(event?.target?.files || []);
        if (!files.length) return;
        const imageFiles = files.filter((file) =>
            String(file.type || "").startsWith("image/"),
        );
        const nextItems = await Promise.all(
            imageFiles.map(async (file) => {
                return {
                    tempId: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
                    originalName: file.name,
                    previewUrl: URL.createObjectURL(file),
                    dataFilePath: webUtils.getPathForFile(file),
                    mimeType: file.type || "image/png",
                    size: Number(file.size || 0) || 0,
                };
            }),
        );
        pendingHaasAttachments = [...pendingHaasAttachments, ...nextItems];
        haasAttachmentInput.value = "";
        renderHaasAttachments();
    }),
);
document.getElementById("printFormBtn")?.addEventListener(
    "click",
    asyncGuard.wrap(async () => {
        const card = {
            code:
                currentCode ||
                `${getVal("codiceArticolo")} - Fase: ${getVal("fase")} - ${getVal("codiceMacchina")} - ${getVal("metodo")}`,
            codiceArticolo: getVal("codiceArticolo"),
            fase: getVal("fase"),
            codiceMacchina: getVal("codiceMacchina"),
            metodo: getVal("metodo"),
            metodoVariante: getVal("metodo"),
            lavorazione: getVal("lavorazione"),
            cicloLavorazione: getVal("cicloLavorazione"),
            spessori: getVal("spessori"),
            vitiRondelle: getVal("vitiRondelle"),
            spine: getVal("spine"),
            programmaRobot: getVal("programmaRobot"),
            mani: getVal("mani"),
            morsetti: getVal("morsetti"),
            note: getVal("note"),
            attachments: [
                ...currentAttachments,
                ...pendingAttachments.map((item) => ({
                    id: item.tempId,
                    originalName: item.originalName,
                    storedName: "",
                    previewUrl: item.previewUrl,
                    mimeType: item.mimeType,
                    size: item.size,
                    rotation: normalizeImageRotation(item.rotation),
                })),
            ],
            utensili: readRows(),
        };
        await printCard(card);
    }),
);
document
    .getElementById("closeImagePreviewBtn")
    ?.addEventListener("click", closeImagePreview);
document
    .getElementById("rotateImageLeftBtn")
    ?.addEventListener("click", () => rotateImage(-1));
document
    .getElementById("rotateImageRightBtn")
    ?.addEventListener("click", () => rotateImage(1));
document
    .getElementById("zoomImageOutBtn")
    ?.addEventListener("click", () => zoomImage(-1));
document
    .getElementById("zoomImageInBtn")
    ?.addEventListener("click", () => zoomImage(1));
document
    .getElementById("resetImageViewBtn")
    ?.addEventListener("click", () => resetImageView(true));
imagePreviewOverlay?.addEventListener("click", (event) => {
    if (event.target === imagePreviewOverlay) closeImagePreview();
});
imagePreviewViewport?.addEventListener(
    "wheel",
    (event) => {
        event.preventDefault();
        zoomImage(event.deltaY < 0 ? 1 : -1);
    },
    { passive: false },
);
imagePreviewViewport?.addEventListener("dblclick", () => {
    if (imageViewState.scale > 1) resetImageZoom();
    else zoomImage(1);
});
imagePreviewViewport?.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    imageViewState.dragging = true;
    imageViewState.pointerId = event.pointerId;
    imageViewState.startX = event.clientX;
    imageViewState.startY = event.clientY;
    imageViewState.startOffsetX = imageViewState.offsetX;
    imageViewState.startOffsetY = imageViewState.offsetY;
    imagePreviewViewport.classList.add("is-dragging");
    imagePreviewViewport.setPointerCapture(event.pointerId);
});
imagePreviewViewport?.addEventListener("pointermove", (event) => {
    if (
        !imageViewState.dragging ||
        imageViewState.pointerId !== event.pointerId
    )
        return;
    imageViewState.offsetX =
        imageViewState.startOffsetX + event.clientX - imageViewState.startX;
    imageViewState.offsetY =
        imageViewState.startOffsetY + event.clientY - imageViewState.startY;
    applyImageViewTransform();
});
function finishImageDrag(event) {
    if (imageViewState.pointerId !== event.pointerId) return;
    imageViewState.dragging = false;
    imageViewState.pointerId = null;
    imagePreviewViewport?.classList.remove("is-dragging");
    if (imagePreviewViewport?.hasPointerCapture(event.pointerId)) {
        imagePreviewViewport.releasePointerCapture(event.pointerId);
    }
}
imagePreviewViewport?.addEventListener("pointerup", finishImageDrag);
imagePreviewViewport?.addEventListener("pointercancel", finishImageDrag);
document.addEventListener("keydown", (event) => {
    if (imagePreviewOverlay?.classList.contains("hidden")) return;
    if (event.key === "Escape") closeImagePreview();
    else if (event.key === "+" || event.key === "=") zoomImage(1);
    else if (event.key === "-") zoomImage(-1);
    else if (event.key.toLowerCase() === "r")
        rotateImage(event.shiftKey ? -1 : 1);
    else if (event.key === "0") resetImageView(true);
    else return;
    event.preventDefault();
});
debugPasswordForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    if (debugPasswordInput?.value !== "AGPress") {
        if (debugPasswordError)
            debugPasswordError.textContent = "Password non corretta.";
        debugPasswordInput?.select();
        return;
    }
    debugPasswordInput.value = "";
    debugPasswordForm.classList.add("hidden");
    debugExportMenu?.classList.remove("hidden");
    document.getElementById("exportAttrezzaggioPkBtn")?.focus();
});
document
    .getElementById("cancelDebugPasswordBtn")
    ?.addEventListener("click", closeAttrezzaggioDebugDialog);
document
    .getElementById("closeDebugMenuBtn")
    ?.addEventListener("click", closeAttrezzaggioDebugDialog);
document.getElementById("exportAttrezzaggioPkBtn")?.addEventListener(
    "click",
    asyncGuard.wrap(async (event) => {
        const button = event.currentTarget as HTMLButtonElement;
        button.disabled = true;
        try {
            await exportAttrezzaggioPrimaryKeys();
        } finally {
            button.disabled = false;
        }
    }),
);
ipcRenderer.on(
    "attrezzaggio-confirm-window-close",
    asyncGuard.wrap(async () => {
        let confirmed = true;
        if (isViewVisible(formView)) {
            confirmed = await confirmExitWithUnsavedChanges("transfer");
        } else if (isViewVisible(haasFormView)) {
            confirmed = await confirmExitWithUnsavedChanges("haas");
        }
        ipcRenderer.send("attrezzaggio-window-close-response", { confirmed });
    }),
);
ipcRenderer.on("attrezzaggio-add-row-shortcut", () => {
    addActiveToolRowFromKeyboard();
});

let realtimeRefreshTimer: ReturnType<typeof setTimeout> | null = null;
ipcRenderer.on("aypi-realtime-event", (_event, realtimeEvent) => {
    if (
        realtimeEvent?.module !== "transfer" &&
        realtimeEvent?.module !== "attrezzaggio" &&
        realtimeEvent?.module !== "*"
    ) {
        return;
    }
    if (realtimeRefreshTimer) clearTimeout(realtimeRefreshTimer);
    realtimeRefreshTimer = setTimeout(() => {
        realtimeRefreshTimer = null;
        if (
            (realtimeEvent?.module === "transfer" ||
                realtimeEvent?.module === "*") &&
            isViewVisible(listView)
        ) {
            void loadList();
        }
        if (
            (realtimeEvent?.module === "attrezzaggio" ||
                realtimeEvent?.module === "*") &&
            isViewVisible(haasListView)
        ) {
            void loadHaasList();
        }
    }, 180);
});
document.getElementById("addRowBtn")?.addEventListener("click", () => addRow());

document.addEventListener(
    "keydown",
    (event) => {
        const isF2 =
            event.key === "F2" || event.code === "F2" || event.keyCode === 113;
        if (
            !isF2 ||
            event.repeat ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey
        ) {
            return;
        }
        if (!addActiveToolRowFromKeyboard()) return;
        event.preventDefault();
        event.stopPropagation();
    },
    true,
);

document.addEventListener(
    "keydown",
    asyncGuard.wrap(async (event) => {
        if (
            event.key === "F5" &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey
        ) {
            event.preventDefault();
            if (!event.repeat) openAttrezzaggioDebugAccess();
            return;
        }

        if (
            event.key === "Tab" &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey
        ) {
            const moved = focusAdjacentFormField(event.shiftKey ? -1 : 1);
            if (moved) {
                event.preventDefault();
            }
            return;
        }

        if (
            event.key === "F1" &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey
        ) {
            const view = getActiveEditableFormView();
            if (!view) return;
            const active = document.activeElement;
            if (active && active !== document.body && !view.contains(active))
                return;
            event.preventDefault();
            await saveActiveFormFromKeyboard();
        }
    }),
);
["codiceArticolo", "fase", "codiceMacchina", "metodo"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", updateCodeLabel);
});
[
    filterCodiceArticolo,
    filterCodiceMacchina,
    filterText,
    filterLavorazione,
    filterDescrizioneLavorazione,
    filterUtensile,
    filterGenerale,
].forEach((el) => {
    el?.addEventListener("input", renderListFiltered);
});
listSortOrder?.addEventListener("change", renderListFiltered);
[
    haasFilterCodiceArticolo,
    haasFilterMacchina,
    haasFilterNumeroProgramma,
    haasFilterText,
].forEach((el) => {
    el?.addEventListener("input", renderHaasListFiltered);
});
haasListSortOrder?.addEventListener("change", renderHaasListFiltered);

loadHeaderIcons();
loadPrintLogo();
resetForm();
resetHaasForm();
showView("home");

let contextNavigation = Promise.resolve();
ipcRenderer.on("analysis-open-context", (_event, context) => {
    if (!context.article) return;
    contextNavigation = contextNavigation.then(async () => {
        if (isViewVisible(formView) && !(await confirmExitWithUnsavedChanges("transfer"))) return;
        if (isViewVisible(haasFormView) && !(await confirmExitWithUnsavedChanges("haas"))) return;
        const results = await Promise.all([
            ipcRenderer.invoke("transfer-attrezzaggio-list"),
            ipcRenderer.invoke("haas-attrezzaggio-list"),
        ]);
        for (const result of results) if (!result?.ok) throw Error(result?.error || "Impossibile caricare le schede attrezzaggio.");
        const article = String(context.article).trim();
        const same = item => normalize(item?.codiceArticolo) === normalize(article);
        const transfer = results[0].items || [], haas = results[1].items || [];
        if (!transfer.some(same) && !haas.some(same)) throw Error("Nessuna scheda attrezzaggio per l’articolo selezionato.");
        contextArticle = article;
        allListItems = transfer; haasListItems = haas;
        for (const input of [filterCodiceArticolo, filterCodiceMacchina, filterText, filterLavorazione, filterDescrizioneLavorazione, filterUtensile, filterGenerale, haasFilterCodiceArticolo, haasFilterMacchina, haasFilterNumeroProgramma, haasFilterText]) if (input) input.value = "";
        filterCodiceArticolo.value = haasFilterCodiceArticolo.value = article;
        renderListFiltered(); renderHaasListFiltered();
        const subtitle = homeView.querySelector(".home-subtitle");
        if (subtitle) subtitle.textContent = "Schede per articolo " + article + ". Seleziona Transfer o Centri.";
        showView(transfer.some(same) && haas.some(same) ? "home" : transfer.some(same) ? "list" : "haas-list");
    }).catch(error => showError(error.message));
});
ipcRenderer.send("analysis-context-ready");
