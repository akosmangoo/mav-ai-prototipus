// Fájl: import_real_gtfs.js (TELJES FÁJL)
const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');
const db = require('./config/db');
const GtfsDAO = require('./dao/gtfs_dao');

const DATA_DIR = './gtfs_data'; // Itt keresi a txt fájlokat

async function runImport() {
    console.time("ImportDuration");
    console.log("🚀 GTFS IMPORTÁLÁS INDÍTÁSA...");
    
    await GtfsDAO.initGtfsTables();

    console.log("🧹 Régi adatok törlése...");
    await dbRun("DELETE FROM gtfs_stops");
    await dbRun("DELETE FROM gtfs_routes");
    await dbRun("DELETE FROM gtfs_trips");
    await dbRun("DELETE FROM gtfs_stop_times");
    await dbRun("DELETE FROM gtfs_calendar");
    await dbRun("DELETE FROM gtfs_shapes");

    console.log("📦 Fájlok betöltése...");
    await importFile('stops.txt', 'gtfs_stops', ['stop_id', 'stop_name', 'stop_lat', 'stop_lon']);
    await importFile('routes.txt', 'gtfs_routes', ['route_id', 'route_short_name', 'route_long_name', 'route_type']);
    await importFile('calendar.txt', 'gtfs_calendar', ['service_id', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'start_date', 'end_date']);
    await importFile('trips.txt', 'gtfs_trips', ['route_id', 'service_id', 'trip_id', 'trip_headsign', 'shape_id']);
    
    console.log("⏳ Stop_times importálása (ez eltarthat egy darabig)...");
    await importFile('stop_times.txt', 'gtfs_stop_times', ['trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence']);

    // A shapes.txt opcionális, ha nagyon lassú, ezt a sort kikommentelheted:
    // await importFile('shapes.txt', 'gtfs_shapes', ['shape_id', 'shape_pt_lat', 'shape_pt_lon', 'shape_pt_sequence']);

    console.log("✅ IMPORTÁLÁS KÉSZ!");
    console.timeEnd("ImportDuration");
}

function importFile(filename, tableName, columns) {
    return new Promise((resolve, reject) => {
        const filePath = path.join(DATA_DIR, filename);
        if (!fs.existsSync(filePath)) {
            console.warn(`⚠️ ${filename} hiányzik, kihagyva.`);
            resolve();
            return;
        }

        let rowCount = 0;
        const placeholders = columns.map(() => '?').join(',');
        const sql = `INSERT INTO ${tableName} (${columns.join(',')}) VALUES (${placeholders})`;

        db.serialize(() => {
            db.run("BEGIN TRANSACTION");
            const stmt = db.prepare(sql);

            fs.createReadStream(filePath)
                .pipe(csv())
                .on('data', (row) => {
                    const values = columns.map(col => row[col]);
                    stmt.run(values);
                    rowCount++;
                    if (rowCount % 50000 === 0) process.stdout.write(`.`); 
                })
                .on('end', () => {
                    stmt.finalize();
                    db.run("COMMIT", () => {
                        console.log(`\n   -> ${filename}: ${rowCount} sor.`);
                        resolve();
                    });
                })
                .on('error', (err) => reject(err));
        });
    });
}

function dbRun(sql) { return new Promise(r => db.run(sql, r)); }

runImport();