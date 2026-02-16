// Fájl: dao/gtfs_dao.js
const db = require('../config/db');

// --- SEGÉDFÜGGVÉNYEK (Promise wrapper) ---
function dbAll(query, params = []) {
    return new Promise((resolve, reject) => {
        db.all(query, params, (err, rows) => { if (err) reject(err); else resolve(rows); });
    });
}

function dbGet(query, params = []) {
    return new Promise((resolve, reject) => {
        db.get(query, params, (err, row) => { if (err) reject(err); else resolve(row); });
    });
}

function dbRun(query, params = []) {
    return new Promise((resolve, reject) => {
        db.run(query, params, function (err) { if (err) reject(err); else resolve(this); });
    });
}

// Idő hozzáadása (HH:MM:SS -> HH:MM:SS) - SQL LIMIT optimalizáláshoz
function addHoursToTime(timeStr, hoursToAdd) {
    if (!timeStr) return "23:59:59";
    const parts = timeStr.split(':');
    let h = parseInt(parts[0]);
    const m = parts[1];
    const s = parts.length > 2 ? parts[2] : "00";
    h += hoursToAdd;
    if (h >= 24) h -= 24; // Napváltás kezelése egyszerűsítve
    return `${String(h).padStart(2, '0')}:${m}:${s}`;
}

// Percekre konvertálás (összehasonlításhoz)
function getMinutesFromMidnight(timeStr) {
    if (!timeStr) return 0;
    const parts = timeStr.split(':');
    return parseInt(parts[0]) * 60 + parseInt(parts[1]);
}

class GtfsDAO {
    // === 0. INITIALIZÁLÁS ===
    async initGtfsTables() {
        console.log("[GtfsDAO] Indexek ellenőrzése...");
        await dbRun("CREATE INDEX IF NOT EXISTS idx_stop_times_stop_dep ON gtfs_stop_times(stop_id, departure_time)");
        await dbRun("CREATE INDEX IF NOT EXISTS idx_stop_times_trip_seq ON gtfs_stop_times(trip_id, stop_sequence)");
        await dbRun("CREATE INDEX IF NOT EXISTS idx_trips_route ON gtfs_trips(route_id)");
        await dbRun("CREATE INDEX IF NOT EXISTS idx_stops_name ON gtfs_stops(stop_name)");
        await dbRun("CREATE INDEX IF NOT EXISTS idx_trips_short_name ON gtfs_trips(trip_short_name)");
    }

    // === 1. ÁLLOMÁS KERESŐ (Autocomplete) ===
    async searchStops(partialName) {
        const query = `SELECT stop_name, stop_id FROM gtfs_stops WHERE stop_name LIKE ? ORDER BY stop_name ASC LIMIT 10`;
        return await dbAll(query, [`%${partialName}%`]);
    }

    async getStopIdByName(stationName) {
        const row = await dbGet("SELECT stop_id FROM gtfs_stops WHERE stop_name = ? LIMIT 1", [stationName]);
        return row ? row.stop_id : null;
    }

    // === 2. MENETREND LEKÉRÉSE VONATSZÁM ALAPJÁN (Részletek & Chatbot) ===
    // Ezt kitöltöttem, hogy működjön a részletes nézet!
    async getScheduleByTrainNumber(trainNumber, destination) {
        // Megkeressük a trip_id-t a vonatszám (trip_short_name) vagy ID alapján
        let sql = `
            SELECT trip_id FROM gtfs_trips 
            WHERE (trip_short_name = ? OR trip_id LIKE ?)
        `;
        const params = [trainNumber, `%_${trainNumber}`];

        if (destination) {
            sql += ` AND trip_headsign LIKE ?`;
            params.push(`%${destination}%`);
        }
        sql += ` LIMIT 1`;

        const tripRow = await dbGet(sql, params);

        if (!tripRow) return [];

        // Ha megvan a trip, lekérjük a megállókat sorrendben
        const stopsSql = `
            SELECT 
                s.stop_name, 
                st.arrival_time, 
                st.departure_time 
            FROM gtfs_stop_times st
            JOIN gtfs_stops s ON st.stop_id = s.stop_id
            WHERE st.trip_id = ?
            ORDER BY st.stop_sequence ASC
        `;
        return await dbAll(stopsSql, [tripRow.trip_id]);
    }

    // === 3. ÚTVONALTERVEZŐ (FŐ LOGIKA) ===
    async findConnections(fromStation, toStation, timeString, minTransfer = 15, onlyDirect = false) {
        console.time("Keresés ideje");
        
        const fromId = await this.getStopIdByName(fromStation);
        const toId = await this.getStopIdByName(toStation);

        if (!fromId || !toId) return [];

        // A. Közvetlen járatok
        const directRoutes = await this.findDirectRoutes(fromId, toId, timeString);

        // Ha CSAK közvetlen kell
        if (onlyDirect === 'true' || onlyDirect === true) {
            console.timeEnd("Keresés ideje");
            return this.filterDuplicates(directRoutes);
        }

        // SMART FILTER: Ha van közvetlen járat 2 órán belül, nem keresünk átszállást
        const searchTimeMins = getMinutesFromMidnight(timeString);
        const hasGoodDirect = directRoutes.some(route => {
            const trainTimeMins = getMinutesFromMidnight(route.indulas);
            let diff = trainTimeMins - searchTimeMins;
            if (diff < 0) diff += 24 * 60;
            return diff <= 120; 
        });

        if (hasGoodDirect) {
            console.log("[GtfsDAO] Közvetlen találat van, átszállás skip.");
            console.timeEnd("Keresés ideje");
            return this.filterDuplicates(directRoutes);
        }

        // B. Átszállásos járatok
        console.log(`[GtfsDAO] Átszállás keresése (Min: ${minTransfer}p)...`);
        const transferRoutes = await this.findTransferRoutes(fromId, toId, timeString, parseInt(minTransfer));

        // Összefésülés és rendezés
        let allRoutes = [...directRoutes, ...transferRoutes];
        
        allRoutes.sort((a, b) => {
            if (a.indulas !== b.indulas) return a.indulas.localeCompare(b.indulas);
            if (a.type === 'direct' && b.type !== 'direct') return -1;
            return 0;
        });

        console.timeEnd("Keresés ideje");
        return this.filterDuplicates(allRoutes);
    }

    // Duplikátum szűrés (Ugyanaz az indulási idő)
    filterDuplicates(rows) {
        const uniqueRoutes = [];
        const seenKeys = new Set();
        for (const row of rows) {
            const key = row.indulas; 
            if (!seenKeys.has(key)) {
                seenKeys.add(key);
                uniqueRoutes.push(row);
            }
        }
        return uniqueRoutes.slice(0, 30);
    }

    // Közvetlen SQL
    async findDirectRoutes(fromId, toId, timeString) {
        const maxTime = addHoursToTime(timeString, 4); 
        const query = `
            SELECT 
                t.trip_id,
                COALESCE(NULLIF(t.trip_short_name, ''), NULLIF(r.route_short_name, ''), r.route_long_name) as vonat_nev,
                t.trip_headsign as vegallomas,
                st_a.departure_time as indulas,
                st_b.arrival_time as erkezes,
                'direct' as type
            FROM gtfs_stop_times st_a
            JOIN gtfs_stop_times st_b ON st_a.trip_id = st_b.trip_id
            JOIN gtfs_trips t ON st_a.trip_id = t.trip_id
            JOIN gtfs_routes r ON t.route_id = r.route_id
            WHERE 
                st_a.stop_id = ? AND st_b.stop_id = ?
                AND st_a.departure_time >= ? AND st_a.departure_time <= ?
                AND st_a.stop_sequence < st_b.stop_sequence
            ORDER BY st_a.departure_time ASC
            LIMIT 20
        `;
        return await dbAll(query, [fromId, toId, timeString, maxTime]);
    }

    // Átszállásos SQL
    async findTransferRoutes(fromId, toId, timeString, minTransferTime) {
        const maxTimeStart = addHoursToTime(timeString, 4); 
        const query = `
            SELECT 
                t1.trip_id as t1_id,
                COALESCE(NULLIF(t1.trip_short_name, ''), r1.route_long_name) as vonat1_nev,
                st1_start.departure_time as indulas,
                st1_end.arrival_time as erkezes_transzfer,
                s_trans.stop_name as atszallas_allomas,
                
                t2.trip_id as t2_id,
                COALESCE(NULLIF(t2.trip_short_name, ''), r2.route_long_name) as vonat2_nev,
                t2.trip_headsign as vegallomas,
                st2_start.departure_time as indulas_transzfer,
                st2_end.arrival_time as erkezes

            FROM gtfs_stop_times st1_start
            JOIN gtfs_stop_times st1_end ON st1_start.trip_id = st1_end.trip_id
            JOIN gtfs_trips t1 ON st1_start.trip_id = t1.trip_id
            JOIN gtfs_routes r1 ON t1.route_id = r1.route_id
            
            JOIN gtfs_stops s_trans ON st1_end.stop_id = s_trans.stop_id

            JOIN gtfs_stop_times st2_start ON st1_end.stop_id = st2_start.stop_id
            JOIN gtfs_trips t2 ON st2_start.trip_id = t2.trip_id
            JOIN gtfs_routes r2 ON t2.route_id = r2.route_id
            JOIN gtfs_stop_times st2_end ON st2_start.trip_id = st2_end.trip_id

            WHERE 
                st1_start.stop_id = ? 
                AND st2_end.stop_id = ?
                AND st1_start.departure_time >= ? AND st1_start.departure_time <= ?
                AND st1_start.stop_sequence < st1_end.stop_sequence
                AND st2_start.stop_sequence < st2_end.stop_sequence
                AND st2_start.departure_time > st1_end.arrival_time
            ORDER BY st1_start.departure_time ASC
            LIMIT 30
        `;

        try {
            const rows = await dbAll(query, [fromId, toId, timeString, maxTimeStart]);
            const validTransfers = [];

            for (const row of rows) {
                const arrTime = getMinutesFromMidnight(row.erkezes_transzfer);
                const depTime = getMinutesFromMidnight(row.indulas_transzfer);
                const waitTime = depTime - arrTime;
                
                if (waitTime >= minTransferTime && waitTime <= 120) {
                    validTransfers.push({
                        trip_id: row.t1_id,
                        vonat_nev: row.vonat1_nev,
                        vegallomas: row.vegallomas,
                        indulas: row.indulas,
                        erkezes: row.erkezes,
                        type: 'transfer',
                        details: {
                            trip_id_2: row.t2_id,
                            transfer_station: row.atszallas_allomas,
                            arrival_transfer: row.erkezes_transzfer,
                            departure_transfer: row.indulas_transzfer,
                            next_train: row.vonat2_nev
                        }
                    });
                }
            }
            return validTransfers;
        } catch (error) {
            console.error("[GtfsDAO] Átszállás keresési hiba:", error);
            return [];
        }
    }

    async getStopsForTrip(tripId) {
        const query = `SELECT s.stop_name, st.arrival_time, st.departure_time FROM gtfs_stop_times st JOIN gtfs_stops s ON st.stop_id = s.stop_id WHERE st.trip_id = ? ORDER BY st.stop_sequence ASC`;
        return await dbAll(query, [tripId]);
    }
}

module.exports = new GtfsDAO();