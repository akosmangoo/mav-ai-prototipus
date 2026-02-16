// Fájl: train-service.js
const db = require('./config/db'); 

// Belső cache az adatoknak és a késéseknek
let activeTrainsCache = new Map();
let trainDelayMemory = new Map();

// --- FIZIKAI SEGÉDEK ---
function getDistanceFromLatLonInKm(lat1, lon1, lat2, lon2) {
    const R = 6371; 
    const dLat = deg2rad(lat2 - lat1);
    const dLon = deg2rad(lon2 - lon1);
    const a = 
        Math.sin(dLat/2) * Math.sin(dLat/2) +
        Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat2)) * Math.sin(dLon/2) * Math.sin(dLon/2); 
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a)); 
    return R * c;
}

function deg2rad(deg) { return deg * (Math.PI/180); }

// --- KÉSÉS GENERÁTOR (MEMÓRIÁVAL) ---
function getSmartDelay(tripId) {
    // 1. Ha már van tárolt késés ehhez a vonathoz, használjuk azt
    if (trainDelayMemory.has(tripId)) {
        let stored = trainDelayMemory.get(tripId);
        
        // 10% esély, hogy változik kicsit (hogy élőnek tűnjön)
        if (Math.random() > 0.90) {
            stored.delayMinutes += (Math.random() > 0.5 ? 1 : -1);
            if (stored.delayMinutes < 0) stored.delayMinutes = 0; 
            trainDelayMemory.set(tripId, stored);
        }
        return stored.delayMinutes;
    }

    // 2. Ha nincs, generálunk újat (SIMULÁCIÓ)
    let delay = 0;
    const rand = Math.random() * 100;

    // ELOSZLÁS:
    if (rand < 30) {
        delay = Math.floor(Math.random() * 5); // 0-5 p (Pontos)
    } else if (rand < 70) {
        delay = Math.floor(5 + Math.random() * 15); // 5-20 p (Kicsit késik)
    } else if (rand < 90) {
        delay = Math.floor(20 + Math.random() * 40); // 20-60 p (Sokat késik)
    } else {
        delay = Math.floor(60 + Math.random() * 60); // 60+ p (Nagyon késik)
    }

    // Eltároljuk, hogy legközelebb is ezt kapja
    trainDelayMemory.set(tripId, { delayMinutes: delay, lastUpdate: Date.now() });
    return delay;
}

const TrainService = {
    getAllTrains: function() { return activeTrainsCache; },
    getTrainById: function(id) { return activeTrainsCache.get(id); },

    fetchTrainData: async function() {
        try {
            const simulatedTrains = await generateSimulatedPositions();
            
            // Töröljük a cache-t és feltöltjük az új adatokkal
            activeTrainsCache.clear();
            simulatedTrains.forEach(train => activeTrainsCache.set(train.trainId, train));
            
            return simulatedTrains;
        } catch (error) {
            console.error("❌ Hiba a szimuláció során:", error);
            return [];
        }
    }
};

async function generateSimulatedPositions() {
    const now = new Date();
    const currentTimeStr = now.toTimeString().split(' ')[0]; 
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const currentDay = days[now.getDay()];
    const currentDateInt = parseInt(now.toISOString().slice(0,10).replace(/-/g, ''));

    // SQL JAVÍTVA: Nincs benne a hibás 'r.route_desc'
    const sql = `
        SELECT 
            t.trip_id, 
            t.trip_headsign, 
            t.trip_short_name,
            r.route_short_name,
            r.route_long_name,
            st_prev.departure_time as prev_dep,
            st_next.arrival_time as next_arr,
            s_prev.stop_lat as prev_lat,
            s_prev.stop_lon as prev_lon,
            s_prev.stop_name as prev_stop_name,
            s_next.stop_lat as next_lat,
            s_next.stop_lon as next_lon,
            s_next.stop_name as next_stop_name
        FROM gtfs_trips t
        JOIN gtfs_routes r ON t.route_id = r.route_id
        JOIN gtfs_calendar c ON t.service_id = c.service_id
        JOIN gtfs_stop_times st_prev ON t.trip_id = st_prev.trip_id
        JOIN gtfs_stop_times st_next ON t.trip_id = st_next.trip_id
        JOIN gtfs_stops s_prev ON st_prev.stop_id = s_prev.stop_id
        JOIN gtfs_stops s_next ON st_next.stop_id = s_next.stop_id
        WHERE 
            c.${currentDay} = 1 
            AND c.start_date <= ? AND c.end_date >= ?
            AND st_prev.departure_time <= ? 
            AND st_next.arrival_time >= ?
            AND st_prev.stop_sequence < st_next.stop_sequence
        ORDER BY t.trip_id, st_prev.stop_sequence DESC
    `;

    const rows = await queryAll(sql, [currentDateInt, currentDateInt, currentTimeStr, currentTimeStr]);
    
    // --- ADATTISZTÍTÁS ÉS DUPLIKÁCIÓ SZŰRÉS ---
    const uniqueTrains = new Map();
    const processedTrainKeys = new Set(); // Ezzel szűrjük ki a duplikált "2541"-eseket

    rows.forEach(row => {
        if (uniqueTrains.has(row.trip_id)) return;

        // 1. Célállomás keresése (Ha üres a headsign)
        let destination = row.trip_headsign;
        if (!destination && row.route_long_name) {
            if (row.route_long_name.includes('>')) {
                destination = row.route_long_name.split('>').pop().trim();
            } else if (row.route_long_name.includes('-')) {
                const parts = row.route_long_name.split('-');
                destination = parts[parts.length - 1].trim();
            }
        }
        if (!destination) destination = row.next_stop_name;

        // 2. Név Generálás (Sherlock Holmes módszer)
        let name = "Vonat";
        
        // A) Rövid név (S50, Z60)
        if (row.route_short_name) name = row.route_short_name;

        // B) Ha IC, vagy üres a név, nézzük a vonatszámot
        if (row.trip_short_name) {
            if (['IC', 'EC', 'EN'].includes(name)) {
                name += ` ${row.trip_short_name}`; // Pl: IC 503
            } else if (name === "Vonat" || name === row.route_short_name) {
                // Ha a névben nincs szám (pl. csak "Személy"), használjuk a vonatszámot
                if (!name.match(/\d/)) name = row.trip_short_name;
            }
        }

        // C) Ha még mindig nincs szám a névben, túrjuk fel a hosszú nevet (Pl: "S72 Bp-Esztergom")
        if (!name.match(/\d/) && row.route_long_name) {
            const match = row.route_long_name.match(/([A-Z]+\s*\d{2,4})/);
            if (match) name = match[1];
        }

        // D) Végső esetben trip_id vége
        if (name === "Vonat") {
            const parts = row.trip_id.split('_');
            if (parts.length > 1) name = parts[1].replace('.', '');
        }

        // --- DUPLIKÁCIÓ ELLENŐRZÉS ---
        // Ha ezt a nevet (pl "2541") már felvettük, akkor ezt a sort kihagyjuk!
        let trainKey = name; 
        if (processedTrainKeys.has(trainKey)) return;
        processedTrainKeys.add(trainKey);

        // --- KÉSÉS GENERÁLÁS (ITT TÖRTÉNIK!) ---
        const delayMinutes = getSmartDelay(row.trip_id);
        
        // --- POZÍCIÓ ÉS SEBESSÉG ---
        const physics = calculatePhysics(row, currentTimeStr, delayMinutes);
        
        // Szín a késés alapján
        let color = '#2ecc71'; // Zöld
        if (delayMinutes >= 5 && delayMinutes < 15) color = '#f1c40f'; // Sárga
        if (delayMinutes >= 15 && delayMinutes < 40) color = '#e67e22'; // Narancs
        if (delayMinutes >= 40) color = '#e74c3c'; // Piros

        const trainObj = {
            trainId: row.trip_id,
            line: name, 
            destination: destination, 
            lat: physics.lat,
            lon: physics.lon,
            speed: physics.speed,
            delay: delayMinutes, // EZ A LÉNYEG!
            type: 'GTFS',
            color: color,
            textColor: '#FFFFFF',
            nextStop: row.next_stop_name,
            prevStop: row.prev_stop_name
        };

        uniqueTrains.set(row.trip_id, trainObj);
    });

    return Array.from(uniqueTrains.values());
}

function calculatePhysics(row, currentTimeStr, delayMinutes) {
    const timeToSeconds = (t) => {
        const parts = t.split(':');
        return parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseInt(parts[2]);
    };

    const nowSec = timeToSeconds(currentTimeStr);
    const startSec = timeToSeconds(row.prev_dep);
    const endSec = timeToSeconds(row.next_arr);

    const distanceKm = getDistanceFromLatLonInKm(row.prev_lat, row.prev_lon, row.next_lat, row.next_lon);
    const durationSec = endSec - startSec;
    
    let speedKmH = (durationSec > 0) ? (distanceKm / (durationSec / 3600)) : 0;
    speedKmH = speedKmH * (0.9 + Math.random() * 0.2); 
    if (speedKmH < 15 && speedKmH > 0) speedKmH = 30 + Math.random() * 30;
    if (speedKmH > 160) speedKmH = 160; 

    // Késés kompenzálás: A vonat "régebbi" időben van
    const effectiveNowSec = nowSec - (delayMinutes * 60);

    let ratio = 0;
    if (effectiveNowSec <= startSec) {
        ratio = 0;
        speedKmH = 0; 
    } else if (effectiveNowSec >= endSec) {
        ratio = 1;
        speedKmH = 0; 
    } else {
        ratio = (effectiveNowSec - startSec) / (endSec - startSec);
        if (speedKmH === 0) speedKmH = 50 + Math.random() * 40; 
    }

    const lat = row.prev_lat + (row.next_lat - row.prev_lat) * ratio;
    const lon = row.prev_lon + (row.next_lon - row.prev_lon) * ratio;

    return { lat, lon, speed: speedKmH };
}

function queryAll(sql, params) {
    return new Promise((resolve, reject) => {
        db.all(sql, params, (err, rows) => {
            if (err) reject(err);
            else resolve(rows);
        });
    });
}

module.exports = TrainService;