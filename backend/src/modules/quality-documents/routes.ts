import type { Router } from "../../shared/http/router";
import { getRequestActor } from "../../shared/http/context";
import { readJsonBody } from "../../shared/http/request";
import { sendJson } from "../../shared/http/response";
import {
    listQualityDocuments,
    qualityHistory,
    saveQualityDocument,
    correctQualityDocument,
    importQualityDocuments,
    qualityFooter,
    loadQualityDocument,
    loadQualityInstruction,
    resetQualitySetupHistory,
} from "./service";
import { instructionPrintHtml } from "./content";
import { readFooterSettings, saveFooterSettings } from "./footer-settings";
import { certifiedFooterTemplate } from "./footer-model";
import { createHash, timingSafeEqual } from "crypto";
import { unauthorized, badRequest } from "../../shared/http/errors";
export function registerQualityDocumentsRoutes(router: Router) {
    const actor = (req: any) =>
        req.headers["x-aypi-actor-encoding"] === "uri"
            ? decodeURIComponent(getRequestActor(req))
            : getRequestActor(req);
    const base = "/api/quality-documents";
    const requireAdmin = (req: any) => {
        const password = req.headers["x-aypi-quality-admin-password"];
        const digest = (value: string) =>
            createHash("sha256").update(value).digest();
        if (
            typeof password !== "string" ||
            !timingSafeEqual(
                digest(password),
                digest(
                    process.env.AYPI_WORKSTATIONS_ADMIN_PASSWORD || "AGPress",
                ),
            )
        )
            throw unauthorized("Password amministratore non valida.");
    };
    router.register("POST", base + "/admin-auth", async (req, res) => {
        requireAdmin(req);
        sendJson(res, 200, { ok: true });
    });
    router.register("POST", base + "/corrections", async (req, res) => {
        requireAdmin(req);
        const body: any = await readJsonBody(req);
        sendJson(res, 200, {
            item: correctQualityDocument(body?.item, actor(req)),
        });
    });
    router.register("POST", base + "/history/reset-setup", async (req, res) => {
        requireAdmin(req);
        const body: any = await readJsonBody(req);
        if (body?.confirmation !== "AZZERA STORICO MODULISTICA")
            throw badRequest("Conferma di pulizia non valida.");
        sendJson(res, 200, resetQualitySetupHistory(actor(req)));
    });
    router.register("GET", base, async (_req, res) =>
        sendJson(res, 200, { items: listQualityDocuments() }),
    );
    router.register("GET", base + "/footer-settings", async (_req, res) =>
        sendJson(res, 200, { settings: readFooterSettings() }),
    );
    router.register("POST", base + "/footer-settings", async (req, res) => {
        const body: any = await readJsonBody(req);
        sendJson(res, 200, {
            settings: saveFooterSettings(body?.settings, actor(req)),
        });
    });
    router.register("GET", base + "/history/:id", async (_req, res, p) =>
        sendJson(res, 200, { items: qualityHistory(p.id) }),
    );
    router.register("GET", base + "/footer/:code", async (_req, res, p) =>
        sendJson(res, 200, {
            item: qualityFooter(p.code),
            footerSettings: readFooterSettings(),
        }),
    );
    router.register("GET", base + "/items/:id", async (_req, res, p) => {
        const item = loadQualityDocument(p.id),
            footerSettings = readFooterSettings();
        sendJson(res, 200, {
            item,
            footerSettings,
            printHtml:
                item.destinationType === "instruction"
                    ? instructionPrintHtml(item, footerSettings)
                    : "",
            printFooterTemplate:
                item.destinationType === "instruction"
                    ? certifiedFooterTemplate(item, footerSettings)
                    : "",
        });
    });
    router.register("GET", base + "/instructions/:code", async (_req, res, p) =>
        sendJson(res, 200, { item: loadQualityInstruction(p.code) }),
    );
    router.register("POST", base, async (req, res) => {
        const body: any = await readJsonBody(req);
        sendJson(res, 200, {
            item: saveQualityDocument(body?.item, actor(req), body?.action),
        });
    });
    router.register("POST", base + "/import", async (req, res) =>
        sendJson(
            res,
            200,
            importQualityDocuments(await readJsonBody(req), actor(req)),
        ),
    );
}
