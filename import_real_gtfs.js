const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');
const db = require('./config/db');
const GtfsDAO = require('./dao/gtfs_dao');

const DATA_DIR = './gtfs_data';

async function runImport() {
    console.time('ImportDuration');
    console.log('GTFS import indítása...');

    await GtfsDAO.initGtfsTables();

    console.log('Régi adatok törlése...');
    await db.dbRun('DELETE FROM gtfs_stops');
    await db.dbRun('DELETE FROM gtfs_routes');
    await db.dbRun('DELETE FROM gtfs_trips');
    await db.dbRun('DELETE FROM gtfs_stop_times');
    await db.dbRun('DELETE FROM gtfs_calendar');
    await db.dbRun('DELETE FROM gtfs_shapes');

    console.log('Fájlok betöltése...');
    await importFile('stops.txt', 'gtfs_stops', ['stop_id', 'stop_name', 'stop_lat', 'stop_lon']);
    await importFile('routes.txt', 'gtfs_routes', ['route_id', 'route_short_name', 'route_long_name', 'route_type']);
    await importFile('calendar.txt', 'gtfs_calendar', ['service_id', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'start_date', 'end_date']);
    await importFile('trips.txt', 'gtfs_trips', ['route_id', 'service_id', 'trip_id', 'trip_headsign', 'trip_short_name', 'shape_id']);

    console.log('stop_times.txt importálása (ez eltarthat pár percig)...');
    await importFile('stop_times.txt', 'gtfs_stop_times', ['trip_id', 'arrival_time', 'departure_time', 'stop_id', 'stop_sequence']);

    // shapes.txt csak akkor kell, ha kellenek a pontos útvonalvonalak is
    // await importFile('shapes.txt', 'gtfs_shapes', ['shape_id', 'shape_pt_lat', 'shape_pt_lon', 'shape_pt_sequence']);

    console.log('Import kész.');
    console.timeEnd('ImportDuration');
}

function importFile(filename, tableName, columns) {
    return new Promise((resolve, reject) => {
        const filePath = path.join(DATA_DIR, filename);
        if (!fs.existsSync(filePath)) {
            console.warn(`Hiányzó fájl, kihagyva: ${filename}`);
            resolve();
            return;
        }

        let rowCount = 0;
        const placeholders = columns.map(() => '?').join(',');
        const sql = `INSERT INTO ${tableName} (${columns.join(',')}) VALUES (${placeholders})`;

        db.serialize(() => {
            db.run('BEGIN TRANSACTION');
            const stmt = db.prepare(sql);

            fs.createReadStream(filePath)
                .pipe(csv())
                .on('data', (row) => {
                    const values = columns.map(col => row[col]);
                    stmt.run(values);
                    rowCount++;
                    if (rowCount % 50000 === 0) process.stdout.write('.');
                })
                .on('end', () => {
                    stmt.finalize();
                    db.run('COMMIT', () => {
                        console.log(`\n-> ${filename}: ${rowCount} sor`);
                        resolve();
                    });
                })
                .on('error', (err) => reject(err));
        });
    });
}

runImport();