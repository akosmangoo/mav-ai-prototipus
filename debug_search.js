// Fájl: debug_search.js
const db = require('./config/db');

async function debugSearch() {
    console.log("🔍 --- GTFS DIAGNOSZTIKA ---");

    // 1. Van-e egyáltalán adat?
    db.get("SELECT count(*) as count FROM gtfs_stop_times", [], (err, row) => {
        if (err) console.error("HIBA:", err);
        console.log(`📊 Menetrendi sorok száma (stop_times): ${row ? row.count : 0}`);
        
        if (!row || row.count === 0) {
            console.log("❌ HIBA: Az adatbázis üres! Futtasd le újra az 'import_real_gtfs.js'-t!");
            return;
        }

        // 2. Léteznek-e az állomások? (Szeged és Budapest-Nyugati)
        // 'LIKE' keresést használunk, hogy lássuk, mi a pontos nevük
        checkStation("Szeged");
        checkStation("Budapest-Nyugati");
    });
}

function checkStation(name) {
    db.all("SELECT stop_name, stop_id FROM gtfs_stops WHERE stop_name LIKE ?", [`%${name}%`], (err, rows) => {
        console.log(`\n🚉 Keresés erre: "${name}"`);
        if (rows.length === 0) {
            console.log(`   ❌ Nincs ilyen állomás az adatbázisban!`);
        } else {
            rows.forEach(r => console.log(`   ✅ Találat: "${r.stop_name}" (ID: ${r.stop_id})`));
            
            // Ha megvan az állomás, nézzünk rá indulásokat
            if (rows.length > 0) {
                checkDepartures(rows[0].stop_name);
            }
        }
    });
}

function checkDepartures(stopName) {
    console.log(`   🕒 Indulások keresése innen: "${stopName}" (8:00 után)...`);
    
    const query = `
        SELECT t.trip_short_name, st.departure_time, t.trip_headsign 
        FROM gtfs_stop_times st
        JOIN gtfs_trips t ON st.trip_id = t.trip_id
        JOIN gtfs_stops s ON st.stop_id = s.stop_id
        WHERE s.stop_name = ? AND st.departure_time > '08:00:00'
        LIMIT 3
    `;
    
    db.all(query, [stopName], (err, rows) => {
        if (err) console.error(err);
        if (rows.length === 0) {
            console.log(`   ⚠️ Nincs induló járat 08:00 után erről az állomásról.`);
        } else {
            rows.forEach(r => console.log(`      -> ${r.departure_time} | ${r.trip_short_name || 'Járat'} -> ${r.trip_headsign}`));
        }
    });
}

// Várjunk kicsit az DB csatlakozásra
setTimeout(debugSearch, 1000);