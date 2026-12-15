import { createHash, timingSafeEqual } from "crypto";
import type { IncomingMessage } from "http";
import type { Router } from "../../shared/http/router";
import { getRequestActor } from "../../shared/http/context";
import { forbidden, unauthorized } from "../../shared/http/errors";
import { readJsonBody } from "../../shared/http/request";
import { sendJson } from "../../shared/http/response";
import { analyticsService } from "../analytics/service";
import * as service from "./service";
import { syncGitHistory } from "./git-history";

export function registerWorkPlannerRoutes(router: Router) {
    const auth = async (req: IncomingMessage) => {
        const password = req.headers["x-aypi-admin-password"];
        if (req.headers["x-aypi-theme"] !== "bluearchive") throw forbidden("Programma di lavoro disponibile solo in Blue Archive.");
        const config = await analyticsService.config();
        const hash = (s: string) => createHash("sha256").update(s).digest();
        if (typeof password !== "string" || !timingSafeEqual(hash(password), hash(config.accessPassword))) throw unauthorized("Accesso riservato alla modalità amministratore F2.");
        return getRequestActor(req);
    };
    const base = "/api/work-planner";
    router.register("GET",base+"/preferences",async(req,res)=>{const actor=await auth(req);sendJson(res,200,{preferences:service.preferences(actor)});});
    router.register("PUT",base+"/preferences",async(req,res)=>{const actor=await auth(req);sendJson(res,200,{preferences:service.preferences(actor,await readJsonBody(req))});});
    router.register("POST",base+"/git",async(req,res)=>{await auth(req);service.snapshot();sendJson(res,200,syncGitHistory(await readJsonBody(req)));});
    router.register("GET", base, async (req, res) => { await auth(req); res.setHeader("Cache-Control", "no-store"); sendJson(res, 200, service.snapshot()); });
    router.register("GET", base + "/projects/:id/history", async (req, res, params) => { await auth(req); res.setHeader("Cache-Control", "no-store"); sendJson(res, 200, { events: service.history(params.id) }); });
    router.register("POST", base + "/projects", async (req, res) => { const actor = await auth(req); sendJson(res, 200, service.saveProject(await readJsonBody(req), actor)); });
    router.register("POST", base + "/import", async (req, res) => { const actor = await auth(req); sendJson(res, 200, service.importWorkbook(await readJsonBody(req), actor)); });
}
