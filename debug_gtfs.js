// Fájl: debug_gtfs.js
const db = require('./config/db');

async function debugTrain(trainNumber) {
    console.log(`🔍 KERESÉS: ${trainNumber}-es vonat...`);
    
    // 1. Megnézzük a TRIP táblát
    db.all(`SELECT * FROM gtfs_trips WHERE trip_short_name = ? OR trip_id LIKE ? LIMIT 5`, 
    [trainNumber, `%${trainNumber}%`], (err, rows) => {
        if (err) console.error(err);
        console.log("--- TALÁLATOK A TRIPS TÁBLÁBAN ---");
        console.log(rows);
        
        if (rows.length > 0) {
            const tripId = rows[0].trip_id;
            console.log(`\nPróba a(z) ${tripId} menetrendjére:`);
            // 2. Megnézzük a STOP_TIMES táblát az egyik talált ID-re
            db.all(`SELECT * FROM gtfs_stop_times WHERE trip_id = ? LIMIT 3`, [tripId], (e, stops) => {
                console.log(stops);
            });
        } else {
            console.log("❌ Nincs találat a trips táblában ezzel a számmal.");
        }
    });
}

// A 742-esre (Békés IC) keresünk, ami a képen volt
debugTrain('742');