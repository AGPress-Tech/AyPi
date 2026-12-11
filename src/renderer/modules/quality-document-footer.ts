export {
    certifiedFooterHtml as qualityDocumentFooterHtml,
    certifiedFooterTemplate as qualityDocumentFooterTemplate,
    certifiedFooterCss,
    defaultFooterSettings,
    footerFonts,
    normalizeFooterSettings,
} from "../../../backend/src/modules/quality-documents/footer-model";
export type {
    FooterDocument as QualityDocumentFooter,
    FooterSettings,
} from "../../../backend/src/modules/quality-documents/footer-model";
import { certifiedFooterCss } from "../../../backend/src/modules/quality-documents/footer-model";
export function installCertifiedFooterStyles() {
    if (document.getElementById("certifiedFooterStyles")) return;
    const style = document.createElement("style");
    style.id = "certifiedFooterStyles";
    style.textContent = certifiedFooterCss;
    document.head.append(style);
}
