const db = require('../config/db');
const { dbRun, dbAll, dbGet } = db;

class TrainDAO {

    async initDatabase() {
        try {
            // hőtérkép és tanító adatok tábla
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
            console.log("Vonatadatok tábla rendben.");

            // utasjelentések tábla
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
            console.log("Bejelentések tábla rendben.");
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

    // jelentés mentése
    async saveCrowdsourceReport(data) {
        // trainId vagy train_id is jöhet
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

    // elmúlt 1 óra jelentései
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
    async saveHistoricalData(train) {
        if (!train) return;

        // kompatibilitás régi és új formátummal
        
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
            console.error(`Hiba a hőtérkép adat mentésekor (vonat: ${trainId}):`, error.message);
        }
    }
    async getHeatmapData(startTimeISO) {
        try {
            // alapértelmezett: elmúlt 24 óra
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
    async getHistoricalData(hours = 24) {
        try {
            const safeHours = parseInt(hours, 10) || 24;
            return await dbAll(
                `SELECT latitude AS lat, longitude AS lon, COALESCE(actual_delay_minutes, 0) AS delay, train_id AS line, timestamp
                 FROM train_data
                 WHERE timestamp >= datetime('now', 'localtime', ?)
                   AND latitude IS NOT NULL AND longitude IS NOT NULL
                 ORDER BY id DESC
                 LIMIT 2000`,
                [`-${safeHours} hours`]
            );
        } catch (error) {
            console.error('Historikus adat lekérési hiba:', error);
            return [];
        }
    }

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