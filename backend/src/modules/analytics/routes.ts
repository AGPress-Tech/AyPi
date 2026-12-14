import {
    validateStockRequest,
    stockCustomerCommitmentsQuery,
} from "./stock-analysis";
import { randomBytes, timingSafeEqual, createHash } from "crypto";
import { gzip } from "zlib";
import { promisify } from "util";
import type { Router } from "../../shared/http/router";
import { readJsonBody } from "../../shared/http/request";
import { sendJson } from "../../shared/http/response";
import { ANALYTICS_QUERIES, queryDefinition, queryParameters } from "./catalog";
import { analyticsService } from "./service";
import { sendAnalyticsUnavailable } from "./diagnostics";
import { validateArticleOrderFilters } from "./article-orders";
import { validateArticleOfferFilters } from "./article-offers";
import {
    validateCustomerAnalysis,
    validateCustomerSearch,
} from "./customer-analysis";
import { validateDocumentLinkRequest } from "./document-links";
import { validateExplorerRequest } from "./erp-explorer";
import { validateBomRequest } from "./bom-analysis";
import { validateBarContractsRequest } from "./bar-contracts";
import { validateBusinessRequest } from "./business-analysis";
const compress = promisify(gzip);
const digest = (value: string) => createHash("sha256").update(value).digest();

export function registerAnalyticsRoutes(
    router: Router,
    service = analyticsService,
) {
    router.register("POST", "/api/erp/business-analysis", async (req, res) => {
        let input;
        try {
            input = validateBusinessRequest(await readJsonBody(req));
        } catch (error) {
            sendJson(res, 400, { error: (error as Error).message });
            return;
        }
        res.setHeader("Cache-Control", "no-store");
        try {
            sendJson(res, 200, await service.businessAnalysis(input));
        } catch (error) {
            sendAnalyticsUnavailable(req, res, error, {
                error: "Lettura dell'analisi gestionale non riuscita. Verificare il backend e riprovare.",
            });
        }
    });
    router.register("POST", "/api/erp/explorer", async (req, res) => {
        let input;
        try {
            input = validateExplorerRequest(await readJsonBody(req));
        } catch (error) {
            sendJson(res, 400, { error: (error as Error).message });
            return;
        }
        res.setHeader("Cache-Control", "no-store");
        try {
            sendJson(res, 200, await service.erpExplorer(input));
        } catch (error) {
            sendAnalyticsUnavailable(req, res, error, {
                error: "Lettura del blocco ERP non riuscita. Verificare la disponibilità del backend e della tabella nel gestionale.",
            });
        }
    });
    router.register("POST", "/api/erp/document-lines", async (req, res) => {
        let input;
        try {
            input = validateDocumentLinkRequest(await readJsonBody(req));
        } catch (error) {
            sendJson(res, 400, { error: (error as Error).message });
            return;
        }
        res.setHeader("Cache-Control", "no-store");
        try {
            sendJson(res, 200, await service.documentLines(input));
        } catch (error) {
            sendAnalyticsUnavailable(req, res, error, {
                error: "Lettura delle righe del documento non riuscita. Riprovare.",
            });
        }
    });
    router.register(
        "POST",
        "/api/erp/stock-customer-commitments",
        async (req, res) => {
            let input;
            try {
                const value = await readJsonBody(req);
                stockCustomerCommitmentsQuery(value);
                input = value;
            } catch (error) {
                sendJson(res, 400, { error: (error as Error).message });
                return;
            }
            res.setHeader("Cache-Control", "no-store");
            try {
                sendJson(
                    res,
                    200,
                    await service.stockCustomerCommitments(input),
                );
            } catch (error) {
                const message = (error as Error).message;
                sendAnalyticsUnavailable(req, res, error, {
                    error: message.startsWith("Oltre 100.000")
                        ? message
                        : "Lettura impegni clienti non riuscita. Verificare il backend e riprovare.",
                });
            }
        },
    );
    router.register("POST", "/api/erp/stock-analysis", async (req, res) => {
        let input;
        try {
            input = validateStockRequest(await readJsonBody(req));
        } catch (error) {
            sendJson(res, 400, { error: (error as Error).message });
            return;
        }
        res.setHeader("Cache-Control", "no-store");
        try {
            sendJson(res, 200, await service.stockAnalysis(input));
        } catch (error) {
            const message = (error as Error).message;
            sendAnalyticsUnavailable(req, res, error, {
                error: message.startsWith("Oltre 100.000")
                    ? message
                    : "Lettura giacenze dal gestionale non riuscita. Verificare il backend e riprovare.",
            });
        }
    });
    router.register(
        "GET",
        "/api/erp/bar-contracts/suppliers",
        async (req, res) => {
            res.setHeader("Cache-Control", "no-store");
            try {
                sendJson(res, 200, await service.supplierDirectory());
            } catch (error) {
                sendAnalyticsUnavailable(req, res, error, {
                    error: "Lettura anagrafica fornitori non riuscita. Verificare il backend e riprovare.",
                });
            }
        },
    );
    router.register("POST", "/api/erp/bar-contracts", async (req, res) => {
        let input;
        try {
            input = validateBarContractsRequest(await readJsonBody(req));
        } catch (error) {
            sendJson(res, 400, { error: (error as Error).message });
            return;
        }
        res.setHeader("Cache-Control", "no-store");
        try {
            sendJson(res, 200, await service.barContracts(input));
        } catch (error) {
            sendAnalyticsUnavailable(req, res, error, {
                error: (error as Error).message.startsWith("Oltre 100.000")
                    ? (error as Error).message
                    : "Lettura contratti barra non riuscita. Verificare il backend e riprovare.",
            });
        }
    });
    router.register("POST", "/api/erp/bom-analysis", async (req, res) => {
        let input;
        try {
            input = validateBomRequest(await readJsonBody(req));
        } catch (error) {
            sendJson(res, 400, { error: (error as Error).message });
            return;
        }
        res.setHeader("Cache-Control", "no-store");
        try {
            sendJson(res, 200, await service.bomAnalysis(input));
        } catch (error) {
            sendAnalyticsUnavailable(req, res, error, {
                error: (error as Error).message.startsWith("Oltre 100.000")
                    ? (error as Error).message
                    : "Lettura distinte dal gestionale non riuscita. Verificare il backend e riprovare.",
            });
        }
    });
    router.register("POST", "/api/erp/document-links", async (req, res) => {
        let input;
        try {
            input = validateDocumentLinkRequest(await readJsonBody(req));
        } catch (error) {
            sendJson(res, 400, { error: (error as Error).message });
            return;
        }
        res.setHeader("Cache-Control", "no-store");
        try {
            sendJson(res, 200, await service.documentLinks(input));
        } catch (error) {
            sendAnalyticsUnavailable(req, res, error, {
                error: "Lettura dei documenti collegati non riuscita. Verificare il backend e riprovare.",
            });
        }
    });
    for (const lookup of [true, false])
        router.register(
            "POST",
            lookup ? "/api/erp/customer-search" : "/api/erp/customer-analysis",
            async (req, res) => {
                let input;
                try {
                    const body = await readJsonBody(req);
                    input = lookup
                        ? validateCustomerSearch(body)
                        : validateCustomerAnalysis(body);
                } catch (error) {
                    sendJson(res, 400, {
                        error:
                            error instanceof Error
                                ? error.message
                                : "Filtri non validi.",
                    });
                    return;
                }
                res.setHeader("Cache-Control", "no-store");
                try {
                    sendJson(
                        res,
                        200,
                        await (lookup
                            ? service.customerSearch(input)
                            : service.customerAnalysis(input)),
                    );
                } catch (error) {
                    sendAnalyticsUnavailable(req, res, error, {
                        error:
                            error instanceof Error &&
                            error.message.startsWith("Oltre 100.000")
                                ? error.message
                                : "Lettura clienti dal gestionale non riuscita. Verificare il backend e riprovare.",
                    });
                }
            },
        );
    router.register("POST", "/api/erp/article-offers", async (req, res) => {
        let filters;
        try {
            filters = validateArticleOfferFilters(await readJsonBody(req));
        } catch (error) {
            sendJson(res, 400, {
                error:
                    error instanceof Error
                        ? error.message
                        : "Filtri non validi.",
            });
            return;
        }
        res.setHeader("Cache-Control", "no-store");
        try {
            sendJson(res, 200, await service.articleOffers(filters));
        } catch (error) {
            sendAnalyticsUnavailable(req, res, error, {
                error: "Ricerca offerte nel gestionale non riuscita. Verificare il backend e riprovare.",
            });
        }
    });
    // Ricerca operativa disponibile ai normali client AyPi. Le analisi economiche conservano l'autenticazione admin.
    router.register("POST", "/api/erp/article-orders", async (req, res) => {
        let filters;
        try {
            filters = validateArticleOrderFilters(await readJsonBody(req));
        } catch (error) {
            sendJson(res, 400, {
                error:
                    error instanceof Error
                        ? error.message
                        : "Filtri non validi.",
            });
            return;
        }
        res.setHeader("Cache-Control", "no-store");
        try {
            sendJson(res, 200, await service.articleOrders(filters));
        } catch (error) {
            sendAnalyticsUnavailable(req, res, error, {
                error: "Ricerca nel gestionale non riuscita. Verificare il backend e riprovare.",
            });
        }
    });
    const sessions = new Map<string, { ip: string; expires: number }>(),
        attempts = new Map<string, { count: number; until: number }>();
    const ip = (req: any) => req.socket?.remoteAddress || "";
    const authorize = (req: any, res: any) => {
        const token = String(req.headers.authorization || "").replace(
            /^Bearer /,
            "",
        );
        const session = sessions.get(token);
        if (
            !session ||
            session.expires < Date.now() ||
            session.ip !== ip(req)
        ) {
            if (session) sessions.delete(token);
            sendJson(res, 401, {
                error: "Sessione analisi scaduta o non autorizzata.",
            });
            return false;
        }
        res.setHeader("Cache-Control", "no-store");
        return true;
    };
    router.register("POST", "/api/analytics/session", async (req, res) => {
        const now = Date.now(),
            address = ip(req);
        for (const [key, value] of sessions)
            if (value.expires < now) sessions.delete(key);
        for (const [key, value] of attempts)
            if (value.until < now) attempts.delete(key);
        const trial = attempts.get(address);
        if (trial && trial.count >= 5) {
            sendJson(res, 429, {
                error: "Troppi tentativi. Riprovare tra un minuto.",
            });
            return;
        }
        try {
            const payload = await readJsonBody<any>(req),
                config = await service.config();
            if (
                typeof payload?.password !== "string" ||
                !timingSafeEqual(
                    digest(payload.password),
                    digest(config.accessPassword),
                )
            ) {
                attempts.set(address, {
                    count: (trial?.count || 0) + 1,
                    until: trial?.until || now + 60000,
                });
                sendJson(res, 401, {
                    error: "Accesso alle analisi non autorizzato.",
                });
                return;
            }
            if (sessions.size >= 1000) {
                sendJson(res, 503, { error: "Servizio analisi occupato." });
                return;
            }
            attempts.delete(address);
            const token = randomBytes(32).toString("hex"),
                expires = now + 30 * 60000;
            sessions.set(token, { ip: address, expires });
            res.setHeader("Cache-Control", "no-store");
            sendJson(res, 200, { token, expires });
        } catch (error) {
            sendAnalyticsUnavailable(req, res, error, {
                error: "Accesso SQL non configurato sul backend. Eseguire configure-sql-analytics.ps1 sul server.",
            });
        }
    });
    router.register("DELETE", "/api/analytics/session", async (req, res) => {
        if (!authorize(req, res)) return;
        sessions.delete(String(req.headers.authorization).slice(7));
        sendJson(res, 200, { ok: true });
    });
    router.register("GET", "/api/analytics/catalog", async (req, res) => {
        if (!authorize(req, res)) return;
        sendJson(res, 200, {
            queries: Object.entries(ANALYTICS_QUERIES).map(([id, q]) => ({
                id,
                title: q.title,
                columns: q.columns,
                parameters: ["fromYear", "toYear"],
            })),
        });
    });
    router.register(
        "POST",
        "/api/analytics/query/:id",
        async (req, res, params) => {
            if (!authorize(req, res)) return;
            let input: any;
            try {
                queryDefinition(params.id);
                input = (await readJsonBody(req)) || {};
                queryParameters(input);
            } catch {
                sendJson(res, 400, {
                    error: "Analisi o parametri non validi.",
                });
                return;
            }
            try {
                const result = await service.query(params.id, input);
                if (res.destroyed) return;
                const body = Buffer.from(JSON.stringify(result));
                if (
                    /\bgzip\b/.test(
                        String(req.headers["accept-encoding"] || ""),
                    )
                ) {
                    const zipped = await compress(body);
                    res.writeHead(200, {
                        "Content-Type": "application/json; charset=utf-8",
                        "Content-Encoding": "gzip",
                        "Content-Length": zipped.length,
                        Vary: "Accept-Encoding",
                    });
                    res.end(zipped);
                } else {
                    res.writeHead(200, {
                        "Content-Type": "application/json; charset=utf-8",
                        "Content-Length": body.length,
                    });
                    res.end(body);
                }
            } catch (error) {
                sendAnalyticsUnavailable(req, res, error, {
                    error: "Lettura SQL non riuscita. Verificare connessione e configurazione del backend e riprovare.",
                });
            }
        },
    );
}
