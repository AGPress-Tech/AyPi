import { registerToolingRoutes } from "../modules/tooling/routes";
import { registerWorkPlannerRoutes } from "../modules/work-planner/routes";
import { registerBackupRoutes } from "../modules/backups/routes";
import { isBackupRecoveryRequired } from "../shared/ops/maintenance";
import { registerSupplierEvaluationRoutes } from "../modules/supplier-evaluation/routes";
import { registerProcessingCyclesRoutes } from "../modules/processing-cycles/routes";
import { registerQualityDocumentsRoutes } from "../modules/quality-documents/routes";
import { registerMoldManagementRoutes } from "../modules/mold-management/routes";
import { registerFornoRoutes } from "../modules/forno/routes";
import { registerAnalyticsRoutes } from "../modules/analytics/routes";
import { registerMeasurementRoutes } from "../modules/measurement-instruments/routes";
import { registerMaintenanceRoutes } from "../modules/maintenance/routes";
import type { Router } from "../shared/http/router";
import { registerUploadRoutes } from "../shared/http/upload-routes";
import { registerFeriePermessiRoutes } from "../modules/ferie-permessi/routes";
import { registerSharedRoutes } from "../modules/shared/routes";
import { registerProductManagerRoutes } from "../modules/product-manager/routes";
import { registerTicketSupportRoutes } from "../modules/ticket-support/routes";
import { registerTransferAttrezzaggioRoutes } from "../modules/transfer-attrezzaggio/routes";
import { registerHaasAttrezzaggioRoutes } from "../modules/haas-attrezzaggio/routes";
import { registerProductionPlannerRoutes } from "../modules/production-planner/routes";
import { registerRegistrazioniProgettazioneStampiRoutes } from "../modules/registrazioni-progettazione-stampi/routes";
import { registerRegistrazioniProgettiSpecialiRoutes } from "../modules/registrazioni-progetti-speciali/routes";
import { registerWarehouseInventoryRoutes } from "../modules/warehouse-inventory/routes";
import { registerMesRoutes } from "../modules/mes/routes";
import { sendJson } from "../shared/http/response";
import { backendConfig } from "../config";
import { getTelegramBotServiceStatus } from "../modules/telegram-bot/service";

export function registerRoutes(router: Router) {
    registerWorkPlannerRoutes(router);
    registerBackupRoutes(router);
    registerMaintenanceRoutes(router);
    registerMeasurementRoutes(router);
    registerToolingRoutes(router);
    registerAnalyticsRoutes(router);
    registerUploadRoutes(router);
    router.register("GET", "/health", async (_req, res) => {
        sendJson(res, 200, {
            ok: true,
            service: "aypi-backend",
            backupRecoveryRequired: isBackupRecoveryRequired(),
            modules: [
                "work-planner",
                "maintenance",
                "ferie-permessi",
                "shared",
                "product-manager",
                "ticket-support",
                "transfer-attrezzaggio",
                "haas-attrezzaggio",
                "production-planner",
                "registrazioni-progettazione-stampi",
                "registrazioni-progetti-speciali",
                "telegram-bot",
                "warehouse-inventory",
                "mes",
                "analytics",
            ],
            host: backendConfig.advertisedHost,
            port: backendConfig.port,
            profile: backendConfig.profile,
            realtime: {
                transport: "websocket",
                path: "/ws",
            },
            mobileGateway: {
                enabled: backendConfig.mobileGateway.enabled,
                host: backendConfig.mobileGateway.host,
                port: backendConfig.mobileGateway.port,
                scope: "calendar-admin",
            },
            telegramBot: getTelegramBotServiceStatus(),
        });
    });

    registerFeriePermessiRoutes(router);
    registerSharedRoutes(router);
    registerProductManagerRoutes(router);
    registerTicketSupportRoutes(router);
    registerTransferAttrezzaggioRoutes(router);
    registerProcessingCyclesRoutes(router);
    registerQualityDocumentsRoutes(router);
    registerMoldManagementRoutes(router);
    registerSupplierEvaluationRoutes(router);
    registerHaasAttrezzaggioRoutes(router);
    registerProductionPlannerRoutes(router);
    registerRegistrazioniProgettazioneStampiRoutes(router);
    registerRegistrazioniProgettiSpecialiRoutes(router);
    registerWarehouseInventoryRoutes(router);
    registerMesRoutes(router);
    registerFornoRoutes(router);
}
