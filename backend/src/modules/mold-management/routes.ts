import type { Router } from "../../shared/http/router";
import { getRequestActor } from "../../shared/http/context";
import { sendJson } from "../../shared/http/response";
import { readJsonBody } from "../../shared/http/request";
import * as service from "./service";
import { buildMoldAnnual, saveMoldAnnual } from "./annual";
import { importMoldWorkbook, resolveMoldImportIssue } from "./import";
export function registerMoldManagementRoutes(router: Router) {
    const root = "/api/mold-management",
        actor = (req: any) =>
            req.headers["x-aypi-actor-encoding"] === "uri"
                ? decodeURIComponent(getRequestActor(req))
                : getRequestActor(req);
    router.register("GET", root, async (_req, res) =>
        sendJson(res, 200, service.moldSnapshot()),
    );
    router.register("GET", root + "/history/:id", async (_req, res, p) =>
        sendJson(res, 200, { items: service.moldHistory(p.id) }),
    );
    router.register("GET", root + "/annual/:year", async (_req, res, p) =>
        sendJson(res, 200, buildMoldAnnual(p.year)),
    );
    router.register(
        "GET",
        root + "/notifications/:profile",
        async (_req, res, p) =>
            sendJson(res, 200, service.moldNotifications(p.profile)),
    );
    const actions: Record<string, (value: any, name: string) => any> = {
        entities: service.saveMoldEntity,
        archive: service.archiveMoldEntity,
        requests: service.saveMoldRequest,
        "request-close": service.closeMoldRequest,
        "request-reopen": service.reopenMoldRequest,
        solicit: service.solicitMoldRequest,
        times: service.saveMoldTime,
        "time-void": service.voidMoldTime,
        construction: service.finishMoldConstruction,
        "notification-settings": service.saveMoldNotificationSettings,
        annual: saveMoldAnnual,
        import: importMoldWorkbook,
        "resolve-import": resolveMoldImportIssue,
    };
    for (const [suffix, fn] of Object.entries(actions))
        router.register("POST", root + "/" + suffix, async (req, res) =>
            sendJson(res, 200, {
                item: fn(await readJsonBody(req), actor(req)),
            }),
        );
}
