import {
    getSqliteDatabase,
    runSqliteTransaction,
} from "../../shared/db/sqlite";
import { badRequest, HttpError } from "../../shared/http/errors";
import { ensureAgpressDailyBackup } from "../../shared/storage/agpress-backups";
import { defaultFooterSettings, normalizeFooterSettings } from "./footer-model";

function schema() {
    getSqliteDatabase()
        .exec(`CREATE TABLE IF NOT EXISTS quality_footer_settings(id INTEGER PRIMARY KEY CHECK(id=1),payload_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quality_footer_settings_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,payload_json TEXT NOT NULL);`);
}
export function readFooterSettings() {
    schema();
    const json = getSqliteDatabase().exec(
        "SELECT payload_json FROM quality_footer_settings WHERE id=1",
    )?.[0]?.values?.[0]?.[0];
    return json
        ? normalizeFooterSettings(JSON.parse(String(json)))
        : structuredClone(defaultFooterSettings);
}
export function saveFooterSettings(value: any, actor: string) {
    if (!actor?.trim() || ["unknown", "guest"].includes(actor))
        throw badRequest("Selezionare un operatore.");
    let settings;
    try {
        settings = normalizeFooterSettings(value);
    } catch (error) {
        throw badRequest((error as Error).message);
    }
    schema();
    ensureAgpressDailyBackup("auto", 30);
    return runSqliteTransaction(() => {
        const before = readFooterSettings();
        if (before.revision !== settings.revision)
            throw new HttpError(
                409,
                "Footer modificato da un altro operatore. Riaprire le impostazioni.",
            );
        const next = { ...settings, revision: before.revision + 1 };
        const db = getSqliteDatabase();
        db.exec(
            "INSERT INTO quality_footer_settings(id,payload_json) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload_json=excluded.payload_json",
            [JSON.stringify(next)],
        );
        db.exec(
            "INSERT INTO quality_footer_settings_audit(payload_json) VALUES(?)",
            [
                JSON.stringify({
                    actor: actor.trim(),
                    at: new Date().toISOString(),
                    before,
                    after: next,
                }),
            ],
        );
        return next;
    });
}
