import type { Router } from "../../shared/http/router";
import { getRequestActor } from "../../shared/http/context";
import { readJsonBody } from "../../shared/http/request";
import { sendJson } from "../../shared/http/response";
import { listQualityDocuments, qualityHistory, saveQualityDocument, importQualityDocuments, qualityFooter, loadQualityDocument, loadQualityInstruction } from "./service";
import { instructionPrintHtml } from "./content";
export function registerQualityDocumentsRoutes(router: Router) {
    const actor = (req: any) => req.headers["x-aypi-actor-encoding"] === "uri" ? decodeURIComponent(getRequestActor(req)) : getRequestActor(req);
    const base = "/api/quality-documents";
    router.register("GET",base,async (_req,res) => sendJson(res,200,{items:listQualityDocuments()}));
    router.register("GET",base+"/history/:id",async (_req,res,p) => sendJson(res,200,{items:qualityHistory(p.id)}));
    router.register("GET",base+"/footer/:code",async (_req,res,p) => sendJson(res,200,{item:qualityFooter(p.code)}));
    router.register("GET",base+"/items/:id",async (_req,res,p) => { const item=loadQualityDocument(p.id);sendJson(res,200,{item,printHtml:item.destinationType==="instruction"?instructionPrintHtml(item):""}); });
    router.register("GET",base+"/instructions/:code",async (_req,res,p) => sendJson(res,200,{item:loadQualityInstruction(p.code)}));
    router.register("POST",base,async (req,res) => { const body:any = await readJsonBody(req); sendJson(res,200,{item:saveQualityDocument(body?.item,actor(req),body?.action)}); });
    router.register("POST",base+"/import",async (req,res) => sendJson(res,200,importQualityDocuments(await readJsonBody(req),actor(req))));
}
