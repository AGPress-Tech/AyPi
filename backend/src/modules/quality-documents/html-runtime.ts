// The backend build bundles this adapter as CommonJS for Electron's Node 20 runtime.
// sanitize-html's current parser is ESM; keep the compatibility boundary here.
import sanitizeHtml from "sanitize-html";
export default sanitizeHtml;
