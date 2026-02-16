// Fájl: dao/train_dao.js
const db = require('../config/db');

// --- Segédfüggvény, ami Promise-t csinál a db.run-ból ---
function dbRun(query, params = []) {
    return new Promise((resolve, reject) => {
        db.run(query, params, function (err) {
            if (err) {
                reject(err);
            } else {
                resolve(this);
            }
        });
    });
}
// --- Segédfüggvény, ami Promise-t csinál a db.all-ból ---
function dbAll(query, params = []) {
    return new Promise((resolve, reject) => {
        db.all(query, params, (err, rows) => {
            if (err) {
                reject(err);
            } else {
                resolve(rows);
            }
        });
    });
}
// --- Segédfüggvény, ami Promise-t csinál a db.get-ből ---
function dbGet(query, params = []) {
    return new Promise((resolve, reject) => {
        db.get(query, params, (err, row) => {
            if (err) reject(err); else resolve(row);
        });
    });
}


class TrainDAO {

    async initDatabase() {
        try {
            // Tábla a (jövőbeli) AI tanító adatoknak és a hőtérképnek
            const createTrainDataTable = `
                CREATE TABLE IF NOT EXISTS train_data (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    train_id TEXT,
                    timestamp TEXT DEFAULT (datetime('now','localtime')),
                    latitude REAL,
                    longitude REAL,
                    actual_delay_minutes INTEGER,
                    predicted_delay_minutes INTEGER,
                    weather_condition TEXT
                )
            `;
            await dbRun(createTrainDataTable);
            console.log("[TrainDAO] 'train_data' tábla sikeresen ellenőrizve/létrehozva.");

            // Tábla a crowdsource bejelentéseknek
            const createReportsTable = `
                CREATE TABLE IF NOT EXISTS reports (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    train_id TEXT NOT NULL,
                    report_type TEXT NOT NULL,
                    timestamp TEXT DEFAULT (datetime('now','localtime')),
                    user_id INTEGER,
                    username TEXT
                )
            `;
            await dbRun(createReportsTable);
            console.log("[TrainDAO] 'reports' tábla sikeresen ellenőrizve/létrehozva.");
        } catch (error) {
            console.error("Hiba az adatbázis táblák létrehozásakor:", error);
        }
    }

    async saveGeneratedData(data) {
        const { train_id, latitude, longitude, actual_delay, predicted_delay, weather } = data;
        const insertQuery = `
            INSERT INTO train_data (train_id, latitude, longitude, actual_delay_minutes, predicted_delay_minutes, weather_condition)
            VALUES (?, ?, ?, ?, ?, ?)
        `;
        const values = [train_id, latitude, longitude, actual_delay, predicted_delay, weather];

        try {
            await dbRun(insertQuery, values);
            return true;
        } catch (error) {
            console.error("Hiba a generált adat mentésekor:", error);
            return false;
        }
    }

    async getTrainingData() {
        try {
            const rows = await dbAll('SELECT * FROM train_data ORDER BY timestamp DESC LIMIT 1000');
            return rows;
        } catch (error) {
            console.error("Hiba a tanító adatok lekérésekor:", error);
            return [];
        }
    }

    // Funkció a "Waze" bejelentés mentésére
    async saveCrowdsourceReport(data) {
        // Figyeljünk, hogy trainId vagy train_id jön-e a frontendről
        const trainId = data.trainId || data.train_id;
        const report = data.report || data.report_type;
        
        const query = `
            INSERT INTO reports (train_id, report_type, user_id, username, timestamp)
            VALUES (?, ?, ?, ?, datetime('now', 'localtime'))
        `;
        try {
            await dbRun(query, [trainId, report, data.userId, data.username]);
            return true;
        } catch (error) {
            console.error("Hiba a crowdsource bejelentés mentésekor:", error);
            return false;
        }
    }

    // Funkció a "Waze" bejelentések lekérésére
    async getReportsForTrain(trainId) {
        try {
            const query = `
                SELECT * FROM reports 
                WHERE train_id = ?
                AND timestamp >= datetime('now', '-1 hour', 'localtime')
                ORDER BY timestamp DESC
            `;
            const rows = await dbAll(query, [trainId]);
            return rows;
        } catch (error) {
            console.error("Hiba a bejelentések lekérésekor:", error);
            return [];
        }
    }

    /**
     * Elmenti az aktuális vonatpozíciókat és késéseket a hőtérkép számára.
     * JAVÍTVA: Kezeli az új (GTFS szimuláció) objektum struktúrát.
     */
    async saveHistoricalData(train) {
        // 1. lépés: Érvényesség ellenőrzése (ha undefined, kilépünk)
        if (!train) return;

        // 2. lépés: Adatok kinyerése (kompatibilitás régi és új rendszer között)
        // Az új szimulációban: train.trainId, train.lat, train.lon
        // A régi API-ban: train.id, train.position[0], train.position[1]
        
        const trainId = train.trainId || train.id;
        
        let lat, lon;
        if (train.lat !== undefined && train.lon !== undefined) {
            lat = train.lat;
            lon = train.lon;
        } else if (train.position && Array.isArray(train.position)) {
            lat = train.position[0];
            lon = train.position[1];
        }

        const delay = train.delay !== undefined ? train.delay : (train.predictedDelay || 0);

        // Ha nincs meg a pozíció vagy ID, nem tudjuk menteni
        if (!trainId || lat === undefined || lon === undefined) {
            return;
        }

        const query = `
            INSERT INTO train_data 
                (train_id, latitude, longitude, actual_delay_minutes, predicted_delay_minutes)
            VALUES (?, ?, ?, ?, ?)
        `;
        
        try {
            await dbRun(query, [
                trainId,
                lat,
                lon,
                delay,     // actual_delay
                delay      // predicted_delay (szimulációnál ugyanaz)
            ]);
        } catch (error) {
            console.error(`[TrainDAO] Hiba a hőtérkép adat mentésekor (vonat: ${trainId}):`, error.message);
        }
    }

    /**
     * Lekéri a hőtérkép adatait adott időintervallumra.
     */
    async getHeatmapData(startTimeISO) {
        try {
            // JAVÍTVA: predicted_delay helyett actual_delay-t vagy mindkettőt lekérhetjük
            // Ha nincs startTime, az elmúlt 24 órát adjuk
            const timeFilter = startTimeISO || new Date(Date.now() - 24*60*60*1000).toISOString();

            const query = `
                SELECT latitude, longitude, actual_delay_minutes, predicted_delay_minutes 
                FROM train_data
                WHERE timestamp >= ?
            `;
            const rows = await dbAll(query, [timeFilter]);
            return rows;
        } catch (error) {
            console.error("Hiba a hőtérkép adatok lekérésekor:", error);
            return [];
        }
    }

    /**
     * Visszaadja a rögzített adatok számát (meta-info).
     */
    async getHistoricalDataCount() {
        try {
            const row = await dbGet("SELECT COUNT(*) as count FROM train_data");
            return row.count || 0;
        } catch (error) {
            return 0;
        }
    }
}

module.exports = new TrainDAO();