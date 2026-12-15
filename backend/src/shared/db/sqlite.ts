import fs from "fs";
import path from "path";
import initSqlJs from "sql.js";
import { backendConfig } from "../../config";
import { ensureFolderFor, replaceFileAtomic } from "../storage/json-files";
import { logger } from "../logging/logger";

type SqlJsDatabase = any;

let sqliteModule: any = null;
let database: SqlJsDatabase | null = null;
let databasePromise: Promise<SqlJsDatabase> | null = null;

function getDatabasePath() {
    return backendConfig.database.path;
}

function loadExistingDatabaseFile(filePath: string) {
    if (!fs.existsSync(filePath)) return undefined;
    return fs.readFileSync(filePath);
}

function applyCorePragmas(db: SqlJsDatabase) {
    db.exec("PRAGMA foreign_keys = ON;");
}

export async function initializeSqliteDatabase() {
    if (database) return database;
    if (!databasePromise) {
        databasePromise = (async () => {
            sqliteModule = await initSqlJs({
                locateFile: (file: string) => require.resolve(`sql.js/dist/${file}`),
            });
            const dbPath = getDatabasePath();
            ensureFolderFor(dbPath);
            const existingFile = loadExistingDatabaseFile(dbPath);
            const next = existingFile
                ? new sqliteModule.Database(existingFile)
                : new sqliteModule.Database();
            try {
                applyCorePragmas(next);
                logger.info("SQLite initialized", {
                    event: "sqlite_initialized",
                    category: "storage",
                    module: "core",
                    dbPath,
                    existed: !!existingFile,
                });
                database = next;
                return next;
            } catch (error) {
                next.close();
                throw error;
            }
        })().finally(() => {
            databasePromise = null;
        });
    }
    return databasePromise;
}

export function getSqliteDatabase() {
    if (!database) {
        throw new Error("SQLite database not initialized");
    }
    return database;
}
export function openSqliteSnapshot(data: Uint8Array) {
    if (!sqliteModule) throw Error("SQLite non inizializzato.");
    // sql.js can mutate its input while the opened database is edited/closed.
    return new sqliteModule.Database(new Uint8Array(data));
}
export function exportSqliteSnapshot() {
    const bytes = Buffer.from(getSqliteDatabase().export());
    getSqliteDatabase().exec("PRAGMA foreign_keys = ON;");
    return bytes;
}
export function replaceSqliteSnapshot(data: Uint8Array) {
    const next = openSqliteSnapshot(data);
    next.exec("PRAGMA foreign_keys = ON;");
    try {
        replaceFileAtomic(getDatabasePath(), Buffer.from(data));
    } catch (error) {
        next.close();
        throw error;
    }
    database?.close();
    database = next;
}

export function persistSqliteDatabase() {
    const db = getSqliteDatabase();
    const dbPath = getDatabasePath();
    ensureFolderFor(dbPath);
    const buffer = exportSqliteSnapshot();
    replaceFileAtomic(dbPath, buffer);
}

export function closeSqliteDatabase() {
    if (!database) return;
    persistSqliteDatabase();
    database.close();
    database = null;
    sqliteModule = null;
}

export function runSqliteTransaction<T>(run: (db: SqlJsDatabase) => T): T {
    const db = getSqliteDatabase();
    db.exec("BEGIN IMMEDIATE TRANSACTION;");
    let result: T;
    try {
        result = run(db);
        db.exec("COMMIT;");
    } catch (error) {
        try {
            db.exec("ROLLBACK;");
        } catch {
            // ignore rollback failures
        }
        throw error;
    }
    // A write failure propagates, keeping the committed memory state for retry.
    // SQL rollback only applies to the transaction above, not to disk persistence.
    persistSqliteDatabase();
    return result;
}
