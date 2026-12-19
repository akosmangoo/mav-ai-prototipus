const db = require('./config/db');

let activeTrainsCache = new Map();
let trainDelayMemory = new Map();
let dataSourceMode = 'live'; // ALAPÉRTELMEZETT: Valós élő (MÁV)
let isFetchingLive = false;
let lastLiveFetchTime = 0;

let lastSourceStatus = {
    mode: 'live',
    label: 'Valós élő (MÁV) - betöltés...',
    ok: true,
    loading: true,
    fallbackTriggered: false,
    count: 0,
    updatedAt: new Date().toISOString()
};

function getDistanceFromLatLonInKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = deg2rad(lat2 - lat1);
    const dLon = deg2rad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

function deg2rad(deg) { return deg * (Math.PI / 180); }

// szimulációs késésmemória: ne ugráljon minden frissítésnél nulláról új értékre
function getSimulatedDelay(tripId) {
    const now = Date.now();
    if (trainDelayMemory.size > 2000) {
        const cutoff = now - 4 * 60 * 60 * 1000;
        for (const [k, v] of trainDelayMemory.entries()) {
            if (v.lastUpdate < cutoff) trainDelayMemory.delete(k);
        }
    }

    if (trainDelayMemory.has(tripId)) {
        const stored = trainDelayMemory.get(tripId);
        if (Math.random() > 0.90) {
            stored.delayMinutes += (Math.random() > 0.5 ? 1 : -1);
            if (stored.delayMinutes < 0) stored.delayMinutes = 0;
            stored.lastUpdate = now;
            trainDelayMemory.set(tripId, stored);
        }
        return stored.delayMinutes;
    }

    let delay = 0;
    const rand = Math.random() * 100;
    if (rand < 30) delay = Math.floor(Math.random() * 5);
    else if (rand < 70) delay = Math.floor(5 + Math.random() * 15);
    else if (rand < 90) delay = Math.floor(20 + Math.random() * 40);
    else delay = Math.floor(60 + Math.random() * 60);

    trainDelayMemory.set(tripId, { delayMinutes: delay, lastUpdate: now });
    return delay;
}

async function fetchLiveMavTrains() {
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000); // 10 mp timeout

        const res = await fetch('https://vonatinfo.mav.hu/map.aspx/getData', {
            method: 'POST',
            signal: controller.signal,
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Accept': 'application/json',
                'Referer': 'https://vonatinfo.mav.hu/',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            },
            body: JSON.stringify({ a: 'TRAINS', jo: { history: false, id: false } })
        });
        clearTimeout(timeout);

        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const trainList = data?.d?.result?.Trains?.Train || [];

        const liveTrains = trainList.map((t, idx) => {
            const delay = parseInt(t['@Delay'] || 0) || 0;
            let color = '#2ecc71';
            if (delay >= 5 && delay < 15) color = '#f1c40f';
            if (delay >= 15 && delay < 40) color = '#e67e22';
            if (delay >= 40) color = '#e74c3c';

            const relation = String(t['@Relation'] || '');
            const destination = relation.includes('-')
                ? relation.split('-').pop().trim()
                : (relation || 'MÁV célállomás');

            const trainNum = String(t['@TrainNumber'] || `Vonat ${idx}`);
            const elviraId = String(t['@ElviraID'] || `VINFO_${idx}`);

            return {
                trainId: elviraId,
                line: trainNum,
                destination: destination,
                lat: parseFloat(t['@Lat']),
                lon: parseFloat(t['@Lon']),
                speed: parseFloat(t['@Speed'] || 0) || 0,
                delay: delay,
                type: 'LIVE_VONATINFO',
                color: color,
                textColor: '#FFFFFF',
                nextStop: relation || 'MÁV élő járat',
                prevStop: 'Vonatinfó élő telemetria'
            };
        }).filter(t => !isNaN(t.lat) && !isNaN(t.lon));

        if (liveTrains.length === 0) throw new Error('Üres Vonatinfó lista');
        return { ok: true, trains: liveTrains };
    } catch (err) {
        return { ok: false, error: err.message, trains: [] };
    }
}

const TrainService = {
    fetchLiveTrainSchedule: async function(elviraId) {
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 5000);
            const res = await fetch('https://vonatinfo.mav.hu/map.aspx/getData', {
                method: 'POST',
                signal: controller.signal,
                headers: {
                    'Content-Type': 'application/json; charset=utf-8',
                    'Accept': 'application/json',
                    'Referer': 'https://vonatinfo.mav.hu/',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                },
                body: JSON.stringify({ a: 'TRAIN', jo: { v: String(elviraId), id: false } })
            });
            clearTimeout(timeout);
            if (!res.ok) return null;

            const data = await res.json();
            const html = data?.d?.result?.html || '';
            if (!html) return null;

            const rows = [];
            const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
            let trMatch;
            while ((trMatch = trRegex.exec(html)) !== null) {
                if (trMatch[1].includes('<th')) continue;
                const cells = [];
                const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
                let tdMatch;
                while ((tdMatch = tdRegex.exec(trMatch[1])) !== null) {
                    cells.push(tdMatch[1].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim());
                }
                if (cells.length >= 3) {
                    const isKmCol = /^\d+$/.test(cells[0]);
                    const stopName = isKmCol ? cells[1] : cells[0];
                    if (!stopName || stopName.includes('Állomás') || stopName.includes('Km')) continue;

                    const rest = cells.slice(isKmCol ? 2 : 1).filter(c => c !== '');
                    // Az utolsó nem-időpont cella a vágányszám (pl. "3", "4", "2/1")
                    const track = rest.find(c => !/\d{1,2}:\d{2}/.test(c) && c !== '-') || '';
                    const timeCells = rest.filter(c => /\d{1,2}:\d{2}/.test(c));

                    // Egy cellán belül lehet "16:29 17:07" (tervezett + tényleges/várható)
                    const arrTimes = (timeCells[0] || '').match(/\d{1,2}:\d{2}/g) || [];
                    const depTimes = (timeCells[1] || '').match(/\d{1,2}:\d{2}/g) || [];

                    const plannedArr = arrTimes[0] || '-';
                    const actualArr = arrTimes[1] || arrTimes[0] || '-';
                    const plannedDep = depTimes[0] || '-';
                    const actualDep = depTimes[1] || depTimes[0] || '-';

                    rows.push({
                        stop_name: track ? `${stopName} (${track}. vágány)` : stopName,
                        arrival_time: plannedArr,
                        departure_time: plannedDep,
                        actual_time: actualDep !== '-' ? actualDep : actualArr
                    });
                }
            }
                        return rows.length > 0 ? rows : null;
        } catch (e) {
            return null;
        }
    },

    getAllTrains: function() { return activeTrainsCache; },
    getTrainById: function(id) { return activeTrainsCache.get(id); },
    getDataSourceStatus: function() { return lastSourceStatus; },

    setDataSourceMode: async function(mode) {
        dataSourceMode = (mode === 'simulated') ? 'simulated' : 'live';
        lastLiveFetchTime = 0;
        if (dataSourceMode === 'live') {
            lastSourceStatus = {
                mode: 'live',
                label: 'Valós élő (MÁV) - betöltés...',
                ok: true,
                loading: true,
                fallbackTriggered: false,
                count: activeTrainsCache.size,
                updatedAt: new Date().toISOString()
            };
        }
        await this.fetchTrainData();
        return lastSourceStatus;
    },

    fetchTrainData: async function() {
        if (dataSourceMode === 'live') {
            // Ha már folyamatban van egy lekérdezés, vagy 15 mp-en belül már frissült, visszaadjuk a cache-t
            if (isFetchingLive) {
                return Array.from(activeTrainsCache.values());
            }
            if (activeTrainsCache.size > 0 && (Date.now() - lastLiveFetchTime) < 15000) {
                return Array.from(activeTrainsCache.values());
            }

            isFetchingLive = true;
            const liveResult = await fetchLiveMavTrains();
            isFetchingLive = false;

            if (liveResult.ok) {
                lastLiveFetchTime = Date.now();
                activeTrainsCache.clear();
                liveResult.trains.forEach(t => activeTrainsCache.set(t.trainId, t));
                lastSourceStatus = {
                    mode: 'live',
                    label: 'Valós élő (MÁV)',
                    ok: true,
                    loading: false,
                    fallbackTriggered: false,
                    count: liveResult.trains.length,
                    updatedAt: new Date().toISOString()
                };
                return liveResult.trains;
            } else {
                // cooldown: ha nem válaszolt a MÁV, ne fussunk 2 mp-enként új 10 mp-es timeoutba
                lastLiveFetchTime = Date.now();
                const simulatedTrains = await generateSimulatedPositions();
                activeTrainsCache.clear();
                simulatedTrains.forEach(train => activeTrainsCache.set(train.trainId, train));
                lastSourceStatus = {
                    mode: 'live',
                    label: 'Valós élő (MÁV - nem válaszol)',
                    ok: false,
                    loading: false,
                    fallbackTriggered: true,
                    fallbackReason: liveResult.error,
                    count: simulatedTrains.length,
                    updatedAt: new Date().toISOString()
                };
                return simulatedTrains;
            }
        }

        try {
            const simulatedTrains = await generateSimulatedPositions();
            activeTrainsCache.clear();
            simulatedTrains.forEach(train => activeTrainsCache.set(train.trainId, train));
            lastSourceStatus = {
                mode: 'simulated',
                label: 'Szimulált (GTFS)',
                ok: true,
                loading: false,
                fallbackTriggered: false,
                count: simulatedTrains.length,
                updatedAt: new Date().toISOString()
            };
            return simulatedTrains;
        } catch (error) {
            console.error('Szimulációs hiba:', error);
            return [];
        }
    }
};

async function generateSimulatedPositions() {
    const now = new Date();
    const currentTimeStr = now.toTimeString().split(' ')[0];
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const currentDay = days[now.getDay()];

    const sql = `
        SELECT
            t.trip_id, t.trip_headsign, t.trip_short_name,
            r.route_short_name, r.route_long_name,
            st_prev.departure_time as prev_dep, st_next.arrival_time as next_arr,
            s_prev.stop_lat as prev_lat, s_prev.stop_lon as prev_lon, s_prev.stop_name as prev_stop_name,
            s_next.stop_lat as next_lat, s_next.stop_lon as next_lon, s_next.stop_name as next_stop_name
        FROM gtfs_trips t
        JOIN gtfs_routes r ON t.route_id = r.route_id
        JOIN gtfs_calendar c ON t.service_id = c.service_id
        JOIN gtfs_stop_times st_prev ON t.trip_id = st_prev.trip_id
        JOIN gtfs_stop_times st_next ON t.trip_id = st_next.trip_id
        JOIN gtfs_stops s_prev ON st_prev.stop_id = s_prev.stop_id
        JOIN gtfs_stops s_next ON st_next.stop_id = s_next.stop_id
        WHERE
            c.${currentDay} = 1
            AND st_prev.departure_time <= ?
            AND st_next.arrival_time >= ?
            AND st_prev.stop_sequence < st_next.stop_sequence
        ORDER BY t.trip_id, st_prev.stop_sequence DESC
    `;

    const rows = await db.dbAll(sql, [currentTimeStr, currentTimeStr]);
    const uniqueTrains = new Map();
    const processedTrainKeys = new Set();

    rows.forEach(row => {
        if (uniqueTrains.has(row.trip_id)) return;

        let destination = row.trip_headsign;
        if (!destination && row.route_long_name) {
            if (row.route_long_name.includes('>')) destination = row.route_long_name.split('>').pop().trim();
            else if (row.route_long_name.includes('-')) {
                const parts = row.route_long_name.split('-');
                destination = parts[parts.length - 1].trim();
            }
        }
        if (!destination) destination = row.next_stop_name;

        let name = row.route_short_name || 'Vonat';
        if (row.trip_short_name) {
            if (['IC', 'EC', 'EN'].includes(name)) name += ` ${row.trip_short_name}`;
            else if (!name.match(/\d/)) name = row.trip_short_name;
        }
        if (!name.match(/\d/) && row.route_long_name) {
            const match = row.route_long_name.match(/([A-Z]+\s*\d{2,4})/);
            if (match) name = match[1];
        }
        if (name === 'Vonat') {
            const parts = row.trip_id.split('_');
            if (parts.length > 1) name = parts[1].replace('.', '');
        }

        if (processedTrainKeys.has(name)) return;
        processedTrainKeys.add(name);

        const delayMinutes = getSimulatedDelay(row.trip_id);
        const physics = interpolatePosition(row, currentTimeStr, delayMinutes);

        let color = '#2ecc71';
        if (delayMinutes >= 5 && delayMinutes < 15) color = '#f1c40f';
        if (delayMinutes >= 15 && delayMinutes < 40) color = '#e67e22';
        if (delayMinutes >= 40) color = '#e74c3c';

        uniqueTrains.set(row.trip_id, {
            trainId: row.trip_id,
            line: name,
            destination: destination,
            lat: physics.lat,
            lon: physics.lon,
            speed: physics.speed,
            delay: delayMinutes,
            type: 'GTFS',
            color: color,
            textColor: '#FFFFFF',
            nextStop: row.next_stop_name,
            prevStop: row.prev_stop_name
        });
    });

    return Array.from(uniqueTrains.values());
}

function interpolatePosition(row, currentTimeStr, delayMinutes) {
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

    const effectiveNowSec = nowSec - (delayMinutes * 60);
    let ratio = 0;
    if (effectiveNowSec <= startSec) { ratio = 0; speedKmH = 0; }
    else if (effectiveNowSec >= endSec) { ratio = 1; speedKmH = 0; }
    else {
        ratio = (effectiveNowSec - startSec) / (endSec - startSec);
        if (speedKmH === 0) speedKmH = 50 + Math.random() * 40;
    }

    return {
        lat: row.prev_lat + (row.next_lat - row.prev_lat) * ratio,
        lon: row.prev_lon + (row.next_lon - row.prev_lon) * ratio,
        speed: speedKmH
    };
}



module.exports = TrainService;