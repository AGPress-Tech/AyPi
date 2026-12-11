import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import {
    measureQualityPages,
    qualityGapElement,
} from "../../main/modules/quality-documents/page-layout";
import {
    qualityPageFlowCss,
    normalizeQualityPageLayout,
} from "../../../backend/src/modules/quality-documents/page-layout-model";
import {
    qualityDocumentFooterHtml,
    type QualityDocumentFooter,
    type FooterSettings,
} from "./quality-document-footer";
import { qualityDocumentHeadingContent } from "../../../backend/src/modules/quality-documents/heading-model";

/** Page chrome and pagination widgets are view state; they never enter the saved document. */
export function createQualityPagedView(editor: Editor, canvas: HTMLElement) {
    const style = document.createElement("style");
    style.textContent = qualityPageFlowCss;
    document.head.append(style);
    const flow = canvas.querySelector<HTMLElement>("[data-quality-flow]")!,
        backdrops = canvas.querySelector<HTMLElement>(
            ".quality-page-backdrops",
        )!;
    const heading = flow.querySelector<HTMLElement>(
        ".quality-document-heading",
    )!;
    const key = new PluginKey<DecorationSet>("qualityPages");
    const renderedFooters = new WeakMap<HTMLElement, string>();
    let item: QualityDocumentFooter & { title?: string },
        settings: FooterSettings,
        timer: number | undefined,
        signature = "",
        disposed = false,
        applying = false,
        scrollToCaret = false;
    const readLayout = () =>
        normalizeQualityPageLayout(editor.state.doc.attrs.pageLayout);
    const horizontal = document.getElementById("documentRuler")!;
    function bindHandle(handle: HTMLElement) {
        const side = handle.dataset.marginHandle!,
            vertical = side === "top" || side === "bottom",
            sign = side === "right" || side === "bottom" ? -1 : 1;
        const footerMinimum = () => {
            const scale =
                canvas.getBoundingClientRect().width /
                parseFloat(getComputedStyle(canvas).width);
            return (
                Math.ceil(
                    (((backdrops
                        .querySelector<HTMLElement>(".certified-footer")
                        ?.getBoundingClientRect().height || 0) /
                        scale) *
                        25.4) /
                        96,
                ) + 8
            );
        };
        handle.addEventListener("pointerdown", (event) => {
            if (!editor.isEditable) return;
            event.preventDefault();
            const initial = readLayout(),
                start = vertical ? event.clientY : event.clientX;
            const scale =
                    canvas.getBoundingClientRect().width /
                    parseFloat(getComputedStyle(canvas).width),
                minimum = side === "bottom" ? footerMinimum() : 5,
                startValue = Math.max(minimum, initial[side]);
            let last = initial;
            const move = (e: PointerEvent) => {
                const delta =
                    (((((vertical ? e.clientY : e.clientX) - start) / scale) *
                        25.4) /
                        96) *
                    sign;
                last = {
                    ...initial,
                    [side]: Math.max(
                        minimum,
                        Math.min(60, Math.round((startValue + delta) * 2) / 2),
                    ),
                };
                editor.view.dispatch(
                    editor.state.tr
                        .setDocAttribute("pageLayout", last)
                        .setMeta("addToHistory", false),
                );
            };
            const end = () => {
                window.removeEventListener("pointermove", move);
                window.removeEventListener("pointerup", end);
                window.removeEventListener("pointercancel", end);
                editor.view.dispatch(
                    editor.state.tr
                        .setDocAttribute("pageLayout", initial)
                        .setMeta("addToHistory", false),
                );
                if (JSON.stringify(last) !== JSON.stringify(initial))
                    editor.view.dispatch(
                        editor.state.tr.setDocAttribute("pageLayout", last),
                    );
            };
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", end, { once: true });
            window.addEventListener("pointercancel", end, { once: true });
        });
        handle.addEventListener("keydown", (event) => {
            if (
                !editor.isEditable ||
                !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
                    event.key,
                )
            )
                return;
            event.preventDefault();
            const layout = readLayout(),
                delta =
                    (event.key === "ArrowRight" || event.key === "ArrowDown"
                        ? 1
                        : -1) *
                    sign *
                    0.5,
                minimum = side === "bottom" ? footerMinimum() : 5;
            editor.view.dispatch(
                editor.state.tr.setDocAttribute("pageLayout", {
                    ...layout,
                    [side]: Math.max(
                        minimum,
                        Math.min(60, Math.max(minimum, layout[side]) + delta),
                    ),
                }),
            );
        });
    }
    horizontal
        .querySelectorAll<HTMLElement>("[data-margin-handle]")
        .forEach(bindHandle);
    function applyGeometry() {
        const layout = readLayout();
        for (const [side, n] of Object.entries(layout)) {
            canvas.style.setProperty("--quality-margin-" + side, n + "mm");
            horizontal.style.setProperty("--quality-margin-" + side, n + "mm");
        }
        horizontal.style.paddingLeft = layout.left + "mm";
        horizontal.style.paddingRight = layout.right + "mm";
        horizontal
            .querySelectorAll<HTMLElement>(".document-ruler-track span")
            .forEach(
                (label, i) =>
                    (label.hidden =
                        (i + 1) * 10 > 210 - layout.left - layout.right),
            );
        canvas
            .querySelectorAll<HTMLElement>("[data-margin-handle]")
            .forEach((h) =>
                h.setAttribute(
                    "aria-valuenow",
                    String(layout[h.dataset.marginHandle!]),
                ),
            );
        horizontal
            .querySelectorAll<HTMLElement>("[data-margin-handle]")
            .forEach((h) =>
                h.setAttribute(
                    "aria-valuenow",
                    String(layout[h.dataset.marginHandle!]),
                ),
            );
    }
    function pageCard(index: number) {
        const page = document.createElement("section");
        page.className = "quality-page-paper";
        page.dataset.page = String(index + 1);
        page.setAttribute("aria-label", `Pagina ${index + 1} A4`);
        page.innerHTML =
            '<div class="quality-top-mask"></div><div class="quality-margin-guide" aria-hidden="true"></div><div class="quality-footer-mask"><div class="quality-page-footer" contenteditable="false" inert aria-label="Footer automatico, non modificabile"></div></div><div class="quality-page-label" aria-hidden="true"></div><div class="quality-page-separator" aria-hidden="true"></div>';
        if (!index)
            page.querySelector<HTMLElement>(".quality-page-footer")!.id =
                "instructionFooter";
        const ruler = document.createElement("div");
        ruler.className = "quality-vertical-ruler";
        ruler.setAttribute("role", "group");
        ruler.setAttribute(
            "aria-label",
            `Righello verticale pagina ${index + 1}`,
        );
        ruler.innerHTML =
            '<div class="quality-vertical-ruler-track">' +
            Array.from(
                { length: 28 },
                (_, i) => `<span style="top:${i * 10}mm">${i}</span>`,
            ).join("") +
            '</div><button type="button" class="quality-ruler-handle" data-margin-handle="top" aria-label="Margine superiore" role="slider" aria-orientation="vertical" aria-valuemin="5" aria-valuemax="60"></button><button type="button" class="quality-ruler-handle" data-margin-handle="bottom" aria-label="Margine inferiore" role="slider" aria-orientation="vertical" aria-valuemin="5" aria-valuemax="60"></button>';
        ruler
            .querySelectorAll<HTMLElement>("[data-margin-handle]")
            .forEach(bindHandle);
        page.append(ruler);
        page.addEventListener("mousedown", (event) => {
            if (!(event.target as Element).closest(".quality-ruler-handle"))
                event.preventDefault();
        });
        return page;
    }
    function renderCards(
        count: number,
        layout?: ReturnType<typeof measureQualityPages>,
    ) {
        while (backdrops.children.length < count)
            backdrops.append(pageCard(backdrops.children.length));
        while (backdrops.children.length > count)
            backdrops.lastElementChild!.remove();
        for (const [i, page] of Array.from(
            backdrops.children as HTMLCollectionOf<HTMLElement>,
        ).entries()) {
            page.style.top = `${i * (layout?.stride || (297 * 96) / 25.4 + 24)}px`;
            const footer = page.querySelector<HTMLElement>(
                ".quality-page-footer",
            )!;
            const html = qualityDocumentFooterHtml(item, settings);
            if (renderedFooters.get(footer) !== html) {
                footer.innerHTML = html;
                renderedFooters.set(footer, html);
            }
            page.querySelector<HTMLElement>(
                ".quality-page-label",
            )!.textContent = `Pagina ${i + 1} di ${count}`;
        }
        if (layout) {
            canvas.style.height = `${layout.pageHeight + (count - 1) * layout.stride}px`;
            canvas.style.setProperty(
                "--quality-bottom-margin",
                `${layout.footerMarginMm}mm`,
            );
            canvas.style.setProperty(
                "--quality-content-height",
                `${layout.contentHeight}px`,
            );
            canvas.dataset.pageCount = String(count);
            canvas
                .querySelectorAll<HTMLElement>(
                    ".quality-vertical-ruler-track span",
                )
                .forEach(
                    (span, i) =>
                        (span.hidden =
                            (Number(span.textContent) * 10 * 96) / 25.4 >
                            layout.contentHeight),
                );
            const note = document.querySelector<HTMLElement>(
                "[data-footer-reserve]",
            );
            if (note)
                note.textContent = `Spazio riservato al footer: ${layout.footerMarginMm} mm.`;
        }
        canvas.dispatchEvent(
            new CustomEvent("quality-page-count", {
                bubbles: true,
                detail: { pages: count },
            }),
        );
    }
    function recalculate() {
        timer = undefined;
        if (disposed || !item || editor.isDestroyed) return;
        if (editor.view.composing) {
            schedule();
            return;
        }
        const footer =
            backdrops.querySelector<HTMLElement>(".certified-footer");
        if (!footer) return;
        applyGeometry();
        const layout = measureQualityPages(flow, editor.view.dom, footer);
        const points = layout.breaks.map((point) => ({
            ...point,
            pos: editor.view.posAtDOM(point.node, point.offset),
        }));
        const next = JSON.stringify({
            breaks: points.map((p) => [
                p.pos,
                Math.round(p.height * 64) / 64,
                p.header?.textContent,
            ]),
            pages: layout.pages,
            bottom: layout.footerMarginMm,
        });
        renderCards(layout.pages, layout);
        if (next === signature) return;
        signature = next;
        const decorations: Decoration[] = [];
        for (const point of points) {
            decorations.push(
                Decoration.widget(point.pos, () => qualityGapElement(point), {
                    side: -2,
                    key: `gap-${point.pos}-${point.height}`,
                    ignoreSelection: true,
                }),
            );
            if (point.header)
                decorations.push(
                    Decoration.widget(
                        point.pos,
                        () => {
                            const tr = point.header!.cloneNode(
                                true,
                            ) as HTMLElement;
                            tr.setAttribute("data-quality-gap", "");
                            tr.contentEditable = "false";
                            tr.setAttribute("aria-hidden", "true");
                            return tr;
                        },
                        {
                            side: -1,
                            key: `header-${point.pos}`,
                            ignoreSelection: true,
                        },
                    ),
                );
        }
        applying = true;
        try {
            let tr = editor.state.tr
                .setMeta(
                    key,
                    DecorationSet.create(editor.state.doc, decorations),
                )
                .setMeta("addToHistory", false);
            if (scrollToCaret && editor.view.hasFocus())
                tr = tr.scrollIntoView();
            scrollToCaret = false;
            editor.view.dispatch(tr);
        } finally {
            applying = false;
        }
    }
    function schedule() {
        if (disposed || timer !== undefined) return;
        timer = window.setTimeout(recalculate, 60);
    }
    editor.registerPlugin(
        new Plugin<DecorationSet>({
            key,
            state: {
                init: () => DecorationSet.empty,
                apply: (tr, previous) =>
                    tr.getMeta(key) || previous.map(tr.mapping, tr.doc),
            },
            props: { decorations: (state) => key.getState(state) },
            view: () => ({
                update: (view, previous) => {
                    if (!view.state.doc.eq(previous.doc)) scrollToCaret = true;
                    if (!applying) schedule();
                },
                destroy: () => {
                    disposed = true;
                    if (timer !== undefined) clearTimeout(timer);
                    observer.disconnect();
                    style.remove();
                },
            }),
        }),
    );
    const observer = new ResizeObserver(schedule);
    observer.observe(flow);
    canvas.addEventListener("load", schedule, true);
    canvas.addEventListener("compositionend", schedule);
    void document.fonts.ready.then(schedule);
    return {
        update(
            next: QualityDocumentFooter & { title?: string },
            config: FooterSettings,
        ) {
            item = next;
            settings = config;
            const html = qualityDocumentHeadingContent(item, settings);
            if (heading.innerHTML !== html) heading.innerHTML = html;
            applyGeometry();
            renderCards(Number(canvas.dataset.pageCount) || 1);
            signature = "";
            schedule();
        },
        refresh: schedule,
    };
}
