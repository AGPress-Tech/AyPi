/** Browser-only geometry shared by the editable view and the PDF renderer. */
export type QualityPageBreak = {
    node: Node;
    offset: number;
    height: number;
    row: boolean;
    columns: number;
    header?: HTMLTableRowElement;
};
export function measureQualityPages(
    flow: HTMLElement,
    body: HTMLElement,
    footer: HTMLElement,
    gap = 24,
) {
    const mm = 96 / 25.4,
        pageHeight = 297 * mm,
        css = getComputedStyle(flow);
    const margin = (side: string, fallback: number) =>
        parseFloat(css.getPropertyValue("--quality-margin-" + side)) ||
        fallback;
    const top = margin("top", 16) * mm,
        left = margin("left", 16) * mm,
        right = margin("right", 16) * mm;
    const scale =
        flow.getBoundingClientRect().width /
            parseFloat(getComputedStyle(flow).width) || 1;
    const footerMarginMm = Math.max(
        margin("bottom", 34),
        Math.ceil(footer.getBoundingClientRect().height / scale / mm) + 8,
    );
    const contentHeight = pageHeight - top - footerMarginMm * mm,
        stride = pageHeight + gap;
    flow.style.setProperty("--quality-content-height", `${contentHeight}px`);
    const heading = flow.querySelector<HTMLElement>(
        ".quality-document-heading",
    );
    body.style.paddingTop = `${Math.max(0, (heading?.getBoundingClientRect().height || 0) / scale + 5.5 * mm - top)}px`;
    type Unit = {
        top: number;
        bottom: number;
        node: Node;
        offset: number;
        force?: boolean;
        row?: boolean;
        columns?: number;
        header?: HTMLTableRowElement;
        cells?: Unit[][];
        tails?: number[];
    };
    const units: Unit[] = [],
        breaks: QualityPageBreak[] = [];
    flow.classList.add("quality-measuring");
    try {
        const origin = flow.getBoundingClientRect().top;
        const rect = (el: Element) => {
            const r = el.getBoundingClientRect();
            return {
                top: (r.top - origin) / scale,
                bottom: (r.bottom - origin) / scale,
            };
        };
        const before = (el: Node) => ({
            node: el.parentNode!,
            offset: Array.prototype.indexOf.call(el.parentNode!.childNodes, el),
        });
        const paragraph = (el: HTMLElement) => {
            const lines: {
                top: number;
                bottom: number;
                node: Node;
                offset: number;
            }[] = [];
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
                acceptNode: (node) =>
                    node.parentElement?.closest("[data-quality-gap]")
                        ? NodeFilter.FILTER_REJECT
                        : NodeFilter.FILTER_ACCEPT,
            });
            let text: Node | null;
            while ((text = walker.nextNode())) {
                if (!text.textContent?.length) continue;
                const range = document.createRange();
                range.selectNodeContents(text);
                for (const r of Array.from(range.getClientRects())) {
                    if (!r.width || !r.height) continue;
                    let lo = 0,
                        hi = text.textContent.length;
                    while (lo < hi) {
                        const mid = (lo + hi) >> 1;
                        range.setStart(text, mid);
                        range.setEnd(
                            text,
                            Math.min(mid + 1, text.textContent.length),
                        );
                        const char = range.getBoundingClientRect();
                        if (char.top < r.top - 0.75) lo = mid + 1;
                        else hi = mid;
                    }
                    const leading =
                        Math.max(
                            0,
                            (parseFloat(
                                getComputedStyle(text.parentElement!)
                                    .lineHeight,
                            ) || r.height / scale) -
                                r.height / scale,
                        ) / 2;
                    const a = (r.top - origin) / scale - leading,
                        b = (r.bottom - origin) / scale + leading;
                    const line = lines.find(
                        (line) =>
                            Math.min(line.bottom, b) - Math.max(line.top, a) >
                            Math.min(line.bottom - line.top, b - a) * 0.4,
                    );
                    if (line) {
                        line.top = Math.min(line.top, a);
                        line.bottom = Math.max(line.bottom, b);
                    } else
                        lines.push({
                            top: a,
                            bottom: b,
                            node: text,
                            offset: lo,
                        });
                    range.selectNodeContents(text);
                }
            }
            lines.sort((a, b) => a.top - b.top);
            if (!lines.length) {
                const r = rect(el);
                units.push({ ...r, ...before(el) });
                return;
            }
            // Start a block on the new page as a whole; split long paragraphs at actual line boundaries.
            const first = before(el),
                parent = el.parentElement;
            const start =
                parent?.tagName === "LI" && parent.firstElementChild === el
                    ? before(parent)
                    : first;
            units.push(
                ...lines.map((line, i) =>
                    i ? line : { ...line, ...start, top: rect(el).top },
                ),
            );
        };
        const walk = (el: HTMLElement) => {
            if (el.hasAttribute("data-quality-gap")) return;
            if (el.matches("[data-page-break]")) {
                units.push({ ...rect(el), ...before(el), force: true });
                return;
            }
            if (el.tagName === "TABLE") {
                const rows = Array.from((el as HTMLTableElement).rows).filter(
                    (row) => !row.hasAttribute("data-quality-gap"),
                );
                const header =
                    rows[0]?.cells.length &&
                    Array.from(rows[0].cells).every((c) => c.tagName === "TH")
                        ? rows[0]
                        : undefined;
                for (let i = 0; i < rows.length; i++) {
                    const first = i;
                    let last = i;
                    // Keep a rowspan group together instead of inserting a gap through merged cells.
                    for (let at = i; at <= last; at++)
                        for (const cell of Array.from(rows[at].cells))
                            last = Math.min(
                                rows.length - 1,
                                Math.max(last, at + cell.rowSpan - 1),
                            );
                    const start = rect(rows[first]),
                        end = rect(rows[last]);
                    if (end.bottom - start.top > contentHeight) {
                        // A tall cell can itself span pages; insert gaps at its text lines,
                        // independently in each column, instead of clipping the entire row.
                        const cells: Unit[][] = [],
                            tails: number[] = [];
                        for (const cell of rows
                            .slice(first, last + 1)
                            .flatMap((row) => Array.from(row.cells))) {
                            const at = units.length;
                            Array.from(cell.children).forEach((child) =>
                                walk(child as HTMLElement),
                            );
                            const parts = units.splice(at);
                            cells.push(parts);
                            const final =
                                    cell.lastElementChild as HTMLElement | null,
                                style = getComputedStyle(cell);
                            const bottom = parts.length
                                ? Math.max(...parts.map((p) => p.bottom))
                                : rect(cell).top;
                            tails.push(
                                (final
                                    ? rect(final).bottom -
                                      bottom +
                                      (parseFloat(
                                          getComputedStyle(final).marginBottom,
                                      ) || 0)
                                    : 0) +
                                    (parseFloat(style.paddingBottom) || 0) +
                                    (parseFloat(style.borderBottomWidth) || 0) /
                                        2,
                            );
                        }
                        units.push({
                            top: start.top,
                            bottom: end.bottom,
                            ...before(rows[first]),
                            cells,
                            tails,
                        });
                    } else
                        units.push({
                            top: start.top,
                            bottom: end.bottom,
                            ...before(rows[first]),
                            row: true,
                            columns: Array.from(rows[first].cells).reduce(
                                (n, c) => n + c.colSpan,
                                0,
                            ),
                            header: first > 0 ? header : undefined,
                        });
                    i = last;
                }
                return;
            }
            if (el.matches("p,h1,h2,h3,h4,h5,h6")) {
                paragraph(el);
                return;
            }
            if (el.matches("img,hr")) {
                units.push({ ...rect(el), ...before(el) });
                return;
            }
            const children = Array.from(el.children) as HTMLElement[];
            if (children.length) children.forEach(walk);
            else if (el.getBoundingClientRect().height)
                units.push({ ...rect(el), ...before(el) });
        };
        Array.from(body.children).forEach((el) => walk(el as HTMLElement));
        function paginate(list: Unit[], page = 0, shift = 0) {
            let bottom = 0;
            for (const unit of list) {
                if (unit.cells) {
                    let endPage = page,
                        rowBottom = unit.bottom + shift;
                    unit.cells.forEach((parts, i) => {
                        const result = paginate(parts, page, shift);
                        endPage = Math.max(endPage, result.page);
                        rowBottom = Math.max(
                            rowBottom,
                            result.bottom + unit.tails![i],
                        );
                    });
                    page = endPage;
                    shift = rowBottom - unit.bottom;
                    bottom = Math.max(bottom, rowBottom);
                    continue;
                }
                const pageStart = page * stride,
                    end = pageStart + contentHeight;
                if (
                    unit.force ||
                    (unit.bottom + shift > end + 0.25 &&
                        unit.top + shift > pageStart + 0.25)
                ) {
                    const target = (page + 1) * stride,
                        headerHeight = unit.header
                            ? unit.header.getBoundingClientRect().height / scale
                            : 0;
                    const height = Math.max(0, target - (unit.top + shift));
                    breaks.push({
                        node: unit.node,
                        offset: unit.offset,
                        height,
                        row: !!unit.row,
                        columns: unit.columns || 1,
                        header: unit.header,
                    });
                    shift += height + headerHeight;
                    page++;
                }
                bottom = Math.max(bottom, unit.bottom + shift);
            }
            return { page, shift, bottom };
        }
        const result = paginate(units);
        return {
            breaks,
            pages: result.page + 1,
            pageHeight,
            stride,
            contentHeight,
            footerMarginMm,
            top,
            left,
            right,
        };
    } finally {
        flow.classList.remove("quality-measuring");
    }
}

export function qualityGapElement(point: QualityPageBreak): HTMLElement {
    const el = document.createElement(point.row ? "tr" : "span");
    el.setAttribute("data-quality-gap", "");
    el.setAttribute("contenteditable", "false");
    el.setAttribute("aria-hidden", "true");
    el.className = "quality-page-gap";
    if (point.row) {
        const cell = document.createElement("td");
        cell.colSpan = point.columns;
        cell.style.cssText = `height:${point.height}px;padding:0!important;border:0!important;line-height:0!important`;
        el.append(cell);
    } else
        el.style.cssText = `display:block;height:${point.height}px;line-height:0;pointer-events:none`;
    return el;
}

/** Runs in the hidden PDF window, using the exact same line/row measurement as the editor. */
export function prepareQualityPrintPages(
    measure: typeof measureQualityPages,
    makeGap: typeof qualityGapElement,
) {
    const flow = document.querySelector<HTMLElement>("[data-quality-flow]"),
        body = document.querySelector<HTMLElement>("[data-quality-body]"),
        footer = document.querySelector<HTMLElement>("body>.certified-footer");
    if (!flow || !body || !footer) return false;
    const layout = measure(flow, body, footer, 0);
    for (const point of [...layout.breaks].reverse()) {
        const range = document.createRange();
        range.setStart(point.node, point.offset);
        range.collapse(true);
        if (point.header) {
            const header = point.header.cloneNode(true) as HTMLElement;
            header.setAttribute("data-quality-gap", "");
            range.insertNode(header);
            range.setStartBefore(header);
            range.collapse(true);
        }
        range.insertNode(makeGap(point));
    }
    const output = document.createElement("div");
    output.className = "quality-print-pages";
    for (let i = 0; i < layout.pages; i++) {
        const page = document.createElement("section");
        page.className = "quality-print-page";
        const clip = document.createElement("div");
        clip.className = "quality-print-content";
        clip.style.cssText = `top:${layout.top}px;left:${layout.left}px;right:${layout.right}px;height:${layout.contentHeight}px`;
        const copy = flow.cloneNode(true) as HTMLElement;
        copy.querySelector(".quality-document-heading")?.remove();
        copy.style.transform = `translateY(${-i * layout.stride}px)`;
        clip.append(copy);
        if (!i) {
            const header = flow
                .querySelector(".quality-document-heading")
                ?.cloneNode(true) as HTMLElement;
            if (header) {
                header.classList.add("quality-print-header");
                page.append(header);
            }
        }
        const foot = document.createElement("div");
        foot.className = "quality-print-footer";
        foot.append(footer.cloneNode(true));
        page.append(clip, foot);
        output.append(page);
    }
    document.body.replaceChildren(output);
    const style = document.createElement("style");
    style.textContent = `@page{size:A4;margin:0}html,body{width:210mm!important;margin:0!important;padding:0!important}.quality-print-page{width:210mm;height:297mm;position:relative;overflow:hidden;break-after:page;box-sizing:border-box}.quality-print-page:last-child{break-after:auto}.quality-print-content{position:absolute;overflow:hidden}.quality-print-header{top:4mm;left:var(--quality-margin-left,16mm);right:var(--quality-margin-right,16mm)}.quality-print-footer{position:absolute;left:var(--quality-margin-left,16mm);right:var(--quality-margin-right,16mm);bottom:4mm}.quality-print-footer .certified-footer{display:block!important;position:static!important;margin:0!important}.quality-print-content .quality-document-flow{margin:0!important;padding:0!important;transform-origin:top left}`;
    document.head.append(style);
    return layout.pages;
}
