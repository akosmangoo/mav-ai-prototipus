const { dbAll, dbGet, dbRun } = require('../config/db');

// ne forduljon at 00:00-ra, mert string alapu az osszehasonlitas SQL-ben
function addHoursToTime(timeStr, hoursToAdd) {
    if (!timeStr) return '23:59:59';
    const [hStr, m = '00', s = '00'] = timeStr.split(':');
    const h = parseInt(hStr, 10) + hoursToAdd;
    if (h >= 24) return '23:59:59';
    return `${String(h).padStart(2, '0')}:${m}:${s}`;
}

function getMinutesFromMidnight(timeStr) {
    if (!timeStr) return 0;
    const [h, m] = timeStr.split(':');
    return parseInt(h, 10) * 60 + parseInt(m, 10);
}

class GtfsDAO {
    async initGtfsTables() {
        await dbRun("CREATE TABLE IF NOT EXISTS gtfs_stops (stop_id TEXT PRIMARY KEY, stop_name TEXT, stop_lat REAL, stop_lon REAL)");
        await dbRun("CREATE TABLE IF NOT EXISTS gtfs_routes (route_id TEXT PRIMARY KEY, route_short_name TEXT, route_long_name TEXT, route_type INTEGER)");
        await dbRun("CREATE TABLE IF NOT EXISTS gtfs_calendar (service_id TEXT PRIMARY KEY, monday INTEGER, tuesday INTEGER, wednesday INTEGER, thursday INTEGER, friday INTEGER, saturday INTEGER, sunday INTEGER, start_date TEXT, end_date TEXT)");
        await dbRun("CREATE TABLE IF NOT EXISTS gtfs_trips (trip_id TEXT PRIMARY KEY, route_id TEXT, service_id TEXT, trip_headsign TEXT, trip_short_name TEXT, shape_id TEXT)");
        await dbRun("CREATE TABLE IF NOT EXISTS gtfs_stop_times (trip_id TEXT, arrival_time TEXT, departure_time TEXT, stop_id TEXT, stop_sequence INTEGER)");
        await dbRun("CREATE TABLE IF NOT EXISTS gtfs_shapes (shape_id TEXT, shape_pt_lat REAL, shape_pt_lon REAL, shape_pt_sequence INTEGER)");

        // regi db-nel hianyzhat meg ez az oszlop
        try {
            await dbRun("ALTER TABLE gtfs_trips ADD COLUMN trip_short_name TEXT");
        } catch (e) {}

        await dbRun("CREATE INDEX IF NOT EXISTS idx_stop_times_stop_dep ON gtfs_stop_times(stop_id, departure_time)");
        await dbRun("CREATE INDEX IF NOT EXISTS idx_stop_times_trip_seq ON gtfs_stop_times(trip_id, stop_sequence)");
        await dbRun("CREATE INDEX IF NOT EXISTS idx_trips_route ON gtfs_trips(route_id)");
        await dbRun("CREATE INDEX IF NOT EXISTS idx_stops_name ON gtfs_stops(stop_name)");
        await dbRun("CREATE INDEX IF NOT EXISTS idx_trips_short_name ON gtfs_trips(trip_short_name)");
    }

    async searchStops(partialName) {
        return dbAll(
            "SELECT stop_name, stop_id FROM gtfs_stops WHERE stop_name LIKE ? ORDER BY stop_name ASC LIMIT 10",
            [`%${partialName}%`]
        );
    }

    async getStopIdByName(stationName) {
        const row = await dbGet(
            "SELECT stop_id FROM gtfs_stops WHERE stop_name = ? LIMIT 1",
            [stationName]
        );
        return row ? row.stop_id : null;
    }

    async getScheduleByTrainNumber(trainNumber, destination) {
        let sql = "SELECT trip_id FROM gtfs_trips WHERE (trip_short_name = ? OR trip_id LIKE ?)";
        const params = [trainNumber, `%_${trainNumber}`];

        if (destination) {
            sql += " AND trip_headsign LIKE ?";
            params.push(`%${destination}%`);
        }
        sql += " LIMIT 1";

        const tripRow = await dbGet(sql, params);
        if (!tripRow) return [];

        return dbAll(
            `SELECT s.stop_name, st.arrival_time, st.departure_time
             FROM gtfs_stop_times st
             JOIN gtfs_stops s ON st.stop_id = s.stop_id
             WHERE st.trip_id = ?
             ORDER BY st.stop_sequence ASC`,
            [tripRow.trip_id]
        );
    }

    async findConnections(fromStation, toStation, timeString, minTransfer = 15, onlyDirect = false) {
        const fromId = await this.getStopIdByName(fromStation);
        const toId = await this.getStopIdByName(toStation);
        if (!fromId || !toId) return [];

        const directRoutes = await this.findDirectRoutes(fromId, toId, timeString);
        if (String(onlyDirect) === 'true') {
            return this.filterDuplicates(directRoutes);
        }

        // ha 2 oran belul van kozvetlen jarat, felesleges atszallast szamolni
        const searchMins = getMinutesFromMidnight(timeString);
        const hasSoonDirect = directRoutes.some(r => {
            let diff = getMinutesFromMidnight(r.indulas) - searchMins;
            if (diff < 0) diff += 1440;
            return diff <= 120;
        });

        if (hasSoonDirect) {
            return this.filterDuplicates(directRoutes);
        }

        const transferRoutes = await this.findTransferRoutes(fromId, toId, timeString, parseInt(minTransfer, 10));
        const allRoutes = [...directRoutes, ...transferRoutes];

        allRoutes.sort((a, b) => {
            if (a.indulas !== b.indulas) return a.indulas.localeCompare(b.indulas);
            if (a.type === 'direct' && b.type !== 'direct') return -1;
            return 0;
        });

        return this.filterDuplicates(allRoutes);
    }

    filterDuplicates(rows) {
        const result = [];
        const seen = new Set();
        for (const row of rows) {
            const key = `${row.indulas}_${row.erkezes}`;
            if (!seen.has(key)) {
                seen.add(key);
                result.push(row);
            }
        }
        return result.slice(0, 30);
    }

    async findDirectRoutes(fromId, toId, timeString) {
        const startStr = timeString && timeString.length === 5 ? `${timeString}:00` : timeString;
        const maxTime = addHoursToTime(startStr, 4);

        const sql = `
            SELECT
                t.trip_id,
                COALESCE(NULLIF(t.trip_short_name, ''), NULLIF(r.route_short_name, ''), r.route_long_name) AS vonat_nev,
                t.trip_headsign AS vegallomas,
                st_a.departure_time AS indulas,
                st_b.arrival_time AS erkezes,
                'direct' AS type
            FROM gtfs_stop_times st_a
            JOIN gtfs_stop_times st_b ON st_a.trip_id = st_b.trip_id
            JOIN gtfs_trips t ON st_a.trip_id = t.trip_id
            JOIN gtfs_routes r ON t.route_id = r.route_id
            WHERE st_a.stop_id = ?
              AND st_b.stop_id = ?
              AND st_a.departure_time >= ?
              AND st_a.departure_time <= ?
              AND st_a.stop_sequence < st_b.stop_sequence
            ORDER BY st_a.departure_time ASC
            LIMIT 20
        `;

        return dbAll(sql, [fromId, toId, startStr, maxTime]);
    }

    async findTransferRoutes(fromId, toId, timeString, minTransferTime) {
        const startStr = timeString && timeString.length === 5 ? `${timeString}:00` : timeString;
        const maxTime = addHoursToTime(startStr, 4);
        const minWait = Number.isFinite(minTransferTime) ? minTransferTime : 15;
        const maxWait = 120;

        // varakozasi idot mar SQL-ben szurjuk, kulonben a LIMIT rossz csatlakozasokkal telik meg
        const sql = `
            SELECT
                t1.trip_id AS t1_id,
                COALESCE(NULLIF(t1.trip_short_name, ''), r1.route_long_name) AS vonat1_nev,
                st1_start.departure_time AS indulas,
                st1_end.arrival_time AS erkezes_transzfer,
                s_trans.stop_name AS atszallas_allomas,
                t2.trip_id AS t2_id,
                COALESCE(NULLIF(t2.trip_short_name, ''), r2.route_long_name) AS vonat2_nev,
                t2.trip_headsign AS vegallomas,
                st2_start.departure_time AS indulas_transzfer,
                st2_end.arrival_time AS erkezes
            FROM gtfs_stop_times st1_start
            JOIN gtfs_stop_times st1_end ON st1_start.trip_id = st1_end.trip_id
            JOIN gtfs_trips t1 ON st1_start.trip_id = t1.trip_id
            JOIN gtfs_routes r1 ON t1.route_id = r1.route_id
            JOIN gtfs_stops s_trans ON st1_end.stop_id = s_trans.stop_id
            JOIN gtfs_stop_times st2_start ON st1_end.stop_id = st2_start.stop_id
            JOIN gtfs_trips t2 ON st2_start.trip_id = t2.trip_id
            JOIN gtfs_routes r2 ON t2.route_id = r2.route_id
            JOIN gtfs_stop_times st2_end ON st2_start.trip_id = st2_end.trip_id
            WHERE st1_start.stop_id = ?
              AND st2_end.stop_id = ?
              AND st1_start.departure_time >= ?
              AND st1_start.departure_time <= ?
              AND st1_start.stop_sequence < st1_end.stop_sequence
              AND st2_start.stop_sequence < st2_end.stop_sequence
              AND (
                  (CAST(substr(st2_start.departure_time, 1, 2) AS INTEGER) * 60 + CAST(substr(st2_start.departure_time, 4, 2) AS INTEGER))
                  -
                  (CAST(substr(st1_end.arrival_time, 1, 2) AS INTEGER) * 60 + CAST(substr(st1_end.arrival_time, 4, 2) AS INTEGER))
              ) BETWEEN ? AND ?
            ORDER BY st1_start.departure_time ASC, erkezes ASC
            LIMIT 50
        `;

        try {
            const rows = await dbAll(sql, [fromId, toId, startStr, maxTime, minWait, maxWait]);
            return rows.map(row => ({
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
            }));
        } catch (err) {
            console.error('Atszallas keresi hiba:', err);
            return [];
        }
    }

    async getStopsForTrip(tripId) {
        return dbAll(
            `SELECT s.stop_name, s.stop_lat, s.stop_lon, st.arrival_time, st.departure_time,
                    COALESCE(NULLIF(t.trip_short_name, ''), NULLIF(r.route_short_name, ''), r.route_long_name) AS route_short_name,
                    t.trip_headsign
             FROM gtfs_stop_times st
             JOIN gtfs_stops s ON st.stop_id = s.stop_id
             JOIN gtfs_trips t ON st.trip_id = t.trip_id
             JOIN gtfs_routes r ON t.route_id = r.route_id
             WHERE st.trip_id = ?
             ORDER BY st.stop_sequence ASC`,
            [tripId]
        );
    }

    async getTripDetails(tripId) {
        const rows = await dbAll(
            `SELECT st.stop_sequence, st.arrival_time, st.departure_time,
                    s.stop_id, s.stop_name, s.stop_lat, s.stop_lon
             FROM gtfs_stop_times st
             JOIN gtfs_stops s ON st.stop_id = s.stop_id
             WHERE st.trip_id = ?
             ORDER BY st.stop_sequence ASC`,
            [tripId]
        );
        return rows.length ? { tripId, stops: rows } : null;
    }
}

module.exports = new GtfsDAO();
