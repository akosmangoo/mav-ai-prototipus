const bcrypt = require('bcrypt');
const express = require('express');
const router = express.Router();
const trainService = require('../train-service');
const GtfsDAO = require('../dao/gtfs_dao');
const TrainDAO = require('../dao/train_dao');
const UserDAO = require('../dao/user_dao');
const db = require('../config/db');

// auth middleware
function isAuthenticated(req, res, next) {
    if (req.session && req.session.user) {
        return next();
    }
    res.redirect('/login');
}

// főoldal - élő térkép
router.get('/', (req, res) => {
    res.render('index', { title: 'Élő Térkép' });
});

// profil és ranglista
router.get('/profil', isAuthenticated, async (req, res) => {
    try {
        const stats = await UserDAO.getUserStats(req.session.user.id);
        const leaderboard = await UserDAO.getLeaderboard();

        res.render('profil', {
            hiba: req.query.err || null,
            siker: req.query.msg || null,
            title: 'Profilom és Ranglista',
            stats: stats,
            leaderboard: leaderboard
        });
    } catch (error) {
        console.error('Profil betöltési hiba:', error);
        res.status(500).render('error', { title: 'Hiba', message: 'Nem sikerült betölteni a profil adatokat.' });
    }
});

// aktív vonatok
router.get('/vonatok', (req, res) => {
    const trains = Array.from(trainService.getAllTrains().values());
    res.render('train-list', { title: 'Aktív Vonatok', trains: trains });
});

// menetrend kereső
router.get('/menetrend', (req, res) => {
    res.render('timetable', { title: 'Menetrend Kereső' });
});

// késési hőtérkép (regisztrált felhasználóknak, összhangban az ÁSZF-fel)
router.get('/heatmap', isAuthenticated, async (req, res) => {
    try {
        if (trainService.getAllTrains().size === 0) {
            await trainService.fetchTrainData();
        }
        res.render('heatmap', {
            title: 'Késési Hőtérkép',
            dataCount: trainService.getAllTrains().size
        });
    } catch (error) {
        console.error('Hiba a hőtérkép betöltésekor:', error);
        res.render('heatmap', {
            title: 'Késési Hőtérkép',
            dataCount: 0
        });
    }
});

router.get('/api/heatmap_data', isAuthenticated, async (req, res) => {
    try {
        if (trainService.getAllTrains().size === 0) {
            await trainService.fetchTrainData();
        }

        const hours = parseInt(req.query.hours, 10);
        const liveTrains = Array.from(trainService.getAllTrains().values()).map(t => ({
            lat: t.lat,
            lon: t.lon,
            delay: t.delay || 0,
            line: t.line,
            destination: t.destination
        }));

        if (isNaN(hours) || hours <= 0) {
            return res.json(liveTrains);
        }

        // időablakonként eltérő limit, ne akadjon meg a térkép nagy adatbázisnál sem
        const limitByHours = hours <= 1 ? 600 : (hours <= 6 ? 1500 : (hours <= 24 ? 3000 : 5000));
        const histRows = await db.dbAll(
            `SELECT
                latitude AS lat,
                longitude AS lon,
                COALESCE(actual_delay_minutes, 0) AS delay,
                train_id AS line,
                timestamp AS destination
             FROM train_data
             WHERE timestamp >= datetime('now', 'localtime', ?)
               AND latitude IS NOT NULL
               AND longitude IS NOT NULL
             ORDER BY id DESC
             LIMIT ?`,
            [`-${hours} hours`, limitByHours]
        ).catch((err) => {
            console.error('Hőtérkép lekérdezési hiba:', err.message);
            return [];
        });

        res.json([...liveTrains, ...histRows]);
    } catch (error) {
        console.error('Hőtérkép API hiba:', error);
        res.json([]);
    }
});
// járat adatlap és jelentések
router.get('/vonat/:id', async (req, res) => {
    const trainId = req.params.id;
    let train = trainService.getTrainById(trainId);

    try {
        let schedule = [];

        // Élő Vonatinfó járat esetén először az élő menetrendet kérjük le
        if (train && train.type === 'LIVE_VONATINFO') {
            const liveSched = await trainService.fetchLiveTrainSchedule(trainId);
            if (liveSched && liveSched.length > 0) {
                schedule = liveSched;
            }
        }

        // Ha még nincs megállólista, keresünk a helyi GTFS-ben trip_id vagy vonatszám alapján
        if (schedule.length === 0) {
            schedule = await GtfsDAO.getStopsForTrip(trainId);
        }
        if (schedule.length === 0 && train && train.line) {
            const cleanNum = String(train.line).replace(/\D/g, '');
            const candidates = [cleanNum];
            if (cleanNum.length > 4) candidates.push(cleanNum.slice(-4));
            for (const num of candidates) {
                if (!num) continue;
                const byNum = await GtfsDAO.getScheduleByTrainNumber(num, train.destination);
                if (byNum && byNum.length > 0) {
                    schedule = byNum;
                    break;
                }
                const byNumAnyDest = await GtfsDAO.getScheduleByTrainNumber(num, null);
                if (byNumAnyDest && byNumAnyDest.length > 0) {
                    schedule = byNumAnyDest;
                    break;
                }
            }
        }

        // Ha van megállólista, frissítjük belőle az utolsó / következő megállót is
        if (train && schedule.length > 0) {
            const nowStr = new Date().toTimeString().substring(0, 5);
            let passedStop = schedule[0].stop_name;
            let upcomingStop = schedule[schedule.length - 1].stop_name;
            for (let i = 0; i < schedule.length; i++) {
                const tStr = (schedule[i].departure_time || schedule[i].arrival_time || '').substring(0, 5);
                if (tStr && tStr <= nowStr) {
                    passedStop = schedule[i].stop_name;
                    if (schedule[i + 1]) upcomingStop = schedule[i + 1].stop_name;
                }
            }
            if (!train.prevStop || train.prevStop.includes('telemetria')) {
                train = { ...train, prevStop: passedStop, nextStop: upcomingStop };
            }
        }

        const reports = await TrainDAO.getReportsForTrain(trainId);

        if (!train && schedule.length > 0) {
            train = {
                trainId: trainId,
                line: schedule[0].route_short_name || trainId,
                destination: schedule[schedule.length - 1].stop_name,
                delay: 0,
                speed: 0,
                lat: schedule[0].stop_lat,
                lon: schedule[0].stop_lon
            };
        }

        if (!train) {
            return res.status(404).render('error', { title: '404', message: 'A keresett vonat nem található.' });
        }

        res.render('vonat-reszletek', {
            title: `Vonat Részletek - ${train.line}`,
            train: train,
            schedule: schedule,
            reports: reports
        });
    } catch (error) {
        console.error('Hiba a vonat részletek lekérésekor:', error);
        res.status(500).render('error', { title: 'Hiba', message: 'Szerverhiba történt.' });
    }
});
// utasjelentés mentése
router.post('/vonat/:id/report', isAuthenticated, async (req, res) => {
    const trainId = req.params.id;
    const { reportType } = req.body;
    const userId = req.session.user.id;

    try {
        await TrainDAO.saveCrowdsourceReport({ trainId: trainId, userId: userId, report: reportType, username: req.session?.user?.username || "Utas" });
        res.redirect(`/vonat/${encodeURIComponent(trainId)}`);
    } catch (error) {
        console.error('Hiba jelentés mentésekor:', error);
        res.redirect(`/vonat/${encodeURIComponent(trainId)}`);
    }
});

// api
router.get('/api/trains', (req, res) => {
    const trains = Array.from(trainService.getAllTrains().values());
    res.json(trains);
});


router.get('/api/gtfs/search', async (req, res) => {
    const { from, to, time, minTransfer, onlyDirect } = req.query;
    if (!from || !to) return res.status(400).json({ error: 'Hiányzó állomások' });
    try {
        const results = await GtfsDAO.findConnections(from, to, time, minTransfer !== undefined ? parseInt(minTransfer, 10) : 15, onlyDirect === 'true');
        res.json(results);
    } catch (e) {
        console.error('Keresési hiba:', e);
        res.status(500).json({ error: 'Adatbázis hiba' });
    }
});

router.get('/api/history', isAuthenticated, async (req, res) => {
    const hours = parseInt(req.query.hours) || 24;
    try {
        const data = await TrainDAO.getHistoricalData(hours);
        res.json(data);
    } catch (e) {
        res.status(500).json([]);
    }
});

// chat üdvözlő üzenet
router.get('/api/chat-greeting', async (req, res) => {
    const allTrains = Array.from(trainService.getAllTrains().values());
    const sampleTrain = allTrains.length > 0
        ? allTrains[Math.floor(Math.random() * allTrains.length)]
        : null;

    const sampleLine = sampleTrain ? sampleTrain.line : '705';
    const sampleDest = sampleTrain ? sampleTrain.destination : 'Budapest-Nyugati';

    const fallbackGreetings = [
        `Üdvözlöm a MÁV AI Prototípus fedélzetén! Vagonka vagyok, az Ön digitális vasúti segítője. Kíváncsi, merre jár éppen a(z) ${sampleDest} felé tartó ${sampleLine}-es járat, vagy másik vonat menetrendjére keresne rá?`,
        `Szép napot kívánok! Vagonka vagyok, a MÁV AI Prototípus utastájékoztató asszisztense. Készséggel segítek a járatok élő helyzetében és késési adataiban – kérdezzen bátran, például: „Hol tart jelenleg a(z) ${sampleLine}-es vonat?”`,
        `Szeretettel köszöntöm! Vagonka néven állok rendelkezésére a MÁV AI Prototípus rendszerében. Megnézzük együtt, pontos-e a(z) ${sampleLine}-es (${sampleDest}) járat, vagy más útvonalon utazik ma?`,
        `Jó utazást és kellemes napot kívánok! Vagonka vagyok, a MÁV AI Prototípus vasúti asszisztense. Írjon be egy járatszámot (például: ${sampleLine}) vagy egy állomásnevet, és máris mutatom a legfrissebb adatokat!`,
        `Üdvözlöm! Vagonka vagyok a MÁV AI Prototípus digitális utastájékoztatójától. Akár a(z) ${sampleLine}-es járat késésére, akár egy másik vonat aktuális pozíciójára kíváncsi, csak kérdezzen!`
    ];

    const fallbackReply = fallbackGreetings[Math.floor(Math.random() * fallbackGreetings.length)];

    if (!process.env.GOOGLE_API_KEY) {
        return res.json({ greeting: fallbackReply });
    }

    const hour = new Date().getHours();
    const napszak = hour < 10 ? 'reggelt' : (hour < 18 ? 'napot' : 'estét');
    const prompt = `Te vagy Vagonka, a MÁV AI Prototípus vasúti utastájékoztató rendszer kedves, udvarias és kreatív digitális asszisztense.
Írj egy EGYEDI, barátságos, mégis kulturált és hivatalos 2 mondatos üdvözlő üzenetet az oldalra érkező utasnak (aktuális napszakhoz illően: jó ${napszak} / üdvözlöm).
Mutatkozz be röviden (Vagonka, MÁV AI Prototípus), és szőj bele egy természetes példakérdést ezzel a jelenleg is közlekedő élő vonattal: "${sampleLine}" számú járat (${sampleDest} célállomás felé).
Ne használj idézőjeleket a teljes válasz körül, és minden alkalommal fogalmazz kreatívan, változatosan!`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
        const geminiRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${process.env.GOOGLE_API_KEY}`, {
            method: 'POST',
            signal: controller.signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { maxOutputTokens: 140, temperature: 0.95 }
            })
        });
        clearTimeout(timer);
        const data = await geminiRes.json();
        const aiText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        return res.json({ greeting: aiText || fallbackReply });
    } catch (e) {
        clearTimeout(timer);
        return res.json({ greeting: fallbackReply });
    }
});

// chatbot végpont (Gemini API + élő vonatadatok a promptban)
router.post('/api/chatbot', async (req, res) => {
    const { message } = req.body;
    if (!message) return res.status(400).json({ reply: 'Kérem, írja be kérdését!' });

    const allTrains = Array.from(trainService.getAllTrains().values());
    const queryLower = message.toLowerCase();
    const queryNoSpace = queryLower.replace(/\s+/g, '');
    const queryNums = queryLower.match(/\d{3,6}/g) || [];

    const matchedTrains = allTrains.filter(t => {
        const lineLower = (t.line || '').toLowerCase();
        const lineDigits = lineLower.replace(/\D/g, '');
        return (lineLower && (queryLower.includes(lineLower) || queryNoSpace.includes(lineLower.replace(/\s+/g, '')))) ||
            (lineDigits && queryNums.includes(lineDigits)) ||
            (t.destination && queryLower.includes(t.destination.toLowerCase())) ||
            (t.nextStop && queryLower.includes(t.nextStop.toLowerCase())) ||
            (t.trainId && queryLower.includes(t.trainId.toLowerCase()));
    }).slice(0, 6);

    let contextInfo = `Jelenleg ${allTrains.length} aktív vonat közlekedik az országban.\n`;
    if (matchedTrains.length > 0) {
        contextInfo += "A kérdéshez kapcsolódó élő vonatadatok:\n";
        matchedTrains.forEach(t => {
            const mozgas = (t.speed || 0) > 2 ? `${Math.round(t.speed)} km/h sebességgel halad` : 'jelenleg állomáson várakozik';
            contextInfo += `- ${t.line} (Célállomás: ${t.destination}): ${t.prevStop || 'induló állomás'} és ${t.nextStop || 'célállomás'} között ${mozgas}, késése: ${t.delay || 0} perc.\n`;
        });
    } else {
        const topDelayed = [...allTrains]
            .filter(t => (t.delay || 0) > 0)
            .sort((a, b) => (b.delay || 0) - (a.delay || 0))
            .slice(0, 5);
        if (topDelayed.length > 0) {
            contextInfo += "Jelenleg a legtöbbet késő járatok (Top 5):\n";
            topDelayed.forEach((t, i) => {
                contextInfo += `${i + 1}. ${t.line} (${t.destination} felé): +${t.delay} perc késés (útvonal/következő: ${t.nextStop || 'úton'}).\n`;
            });
        }
    }

    const systemPrompt = `Te vagy Vagonka, a MÁV AI Prototípus hivatalos digitális utastájékoztató asszisztense.
SZABÁLYOK:
1. Mindig udvarias, kedves, segítőkész, hivatalos és változatos hangnemben válaszolj (2-4 tömör mondatban).
2. Ha az utas elgépel szavakat vagy egybeírja őket, próbáld megérteni a kérdést, és válaszolj a megadott élő adatok alapján.
3. KIZÁRÓLAG vasúti témával (vonatok, késések, menetrend, állomások, utazás) foglalkozz. Csak akkor utasítsd el udvariasan a kérést, ha az egyértelműen nem vasúti téma (pl. politika, főzés) vagy valódi, szándékos káromkodás.
4. Soha ne találj ki nem létező vonatot — kizárólag a fenti ÉLŐ ADATOK listából dolgozz!

ÉLŐ ADATOK:
${contextInfo}`;

    if (!req.session.chatHistory) req.session.chatHistory = [];
    const historyMessages = req.session.user ? req.session.chatHistory.slice(-4) : [];
    const historyText = historyMessages.map(m => `${m.role === 'user' ? 'Utas' : 'Vagonka'}: ${m.content}`).join('\n');
    const fullPrompt = `${systemPrompt}\n\n${historyText ? 'Korábbi üzenetek:\n' + historyText + '\n' : ''}Utas: ${message}\nVagonka:`;

    let reply = null;

    if (process.env.GOOGLE_API_KEY) {
        const models = ['gemini-3.5-flash-lite', 'gemini-flash-latest'];
        for (const modelName of models) {
            if (reply) break;
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 7000);
            try {
                const geminiRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${process.env.GOOGLE_API_KEY}`, {
                    method: 'POST',
                    signal: controller.signal,
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: fullPrompt }] }],
                        generationConfig: { maxOutputTokens: 250, temperature: 0.7 }
                    })
                });
                clearTimeout(timer);
                const geminiData = await geminiRes.json();
                if (geminiData?.candidates?.[0]?.content?.parts?.[0]?.text) {
                    reply = geminiData.candidates[0].content.parts[0].text.trim();
                } else if (geminiData?.error) {
                    console.warn(`[Gemini ${modelName}] API üzenet:`, geminiData.error.message);
                }
            } catch (err) {
                clearTimeout(timer);
                console.warn(`[Gemini ${modelName}] Timeout/hiba:`, err.message);
            }
        }
    }

    if (!reply) {
        if (matchedTrains.length > 0) {
            const t = matchedTrains[0];
            const status = (t.speed || 0) > 2 ? `${Math.round(t.speed)} km/h sebességgel halad` : 'jelenleg állomáson tartózkodik';
            reply = `A(z) ${t.line} járat (${t.destination} felé) most ${t.nextStop || 'az útvonalán'} közelében ${status}, késése ${t.delay || 0} perc.`;
        } else {
            reply = 'Vonatokkal, menetrenddel és késésekkel kapcsolatban tudok segíteni. Kérem, írjon be egy vonatszámot vagy állomásnevet!';
        }
    }

    if (req.session.user) {
        req.session.chatHistory.push({ role: 'user', content: message });
        req.session.chatHistory.push({ role: 'assistant', content: reply });
        if (req.session.chatHistory.length > 10) {
            req.session.chatHistory = req.session.chatHistory.slice(-10);
        }
    }

    res.json({ reply });
});
// jogi oldalak
router.get('/adatvedelem', (req, res) => res.render('adatvedelem', { title: 'Adatvédelmi tájékoztató' }));
router.get('/aszf', (req, res) => res.render('aszf', { title: 'ÁSZF' }));
router.get('/impresszum', (req, res) => res.render('impresszum', { title: 'Impresszum' }));

// jelszó módosítás
router.post('/profil/jelszo-valtoztatas', isAuthenticated, async (req, res) => {
    const { regiJelszo: currPwd, ujJelszo: newPwd, ujJelszoConfirm: confPwd } = req.body;

    if (!currPwd || !newPwd || !confPwd) {
        return res.redirect('/profil?err=' + encodeURIComponent('Minden mező kitöltése kötelező!'));
    }

    if (newPwd !== confPwd) {
        return res.redirect('/profil?err=' + encodeURIComponent('Az új jelszavak nem egyeznek!'));
    }

    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
    if (!passwordRegex.test(newPwd)) {
        return res.redirect('/profil?err=' + encodeURIComponent('Az új jelszónak legalább 8 karakteresnek kell lennie (kisbetű, nagybetű, szám)!'));
    }

    try {
        const user = await UserDAO.findUserById(req.session.user.id);
        if (!user || !(await bcrypt.compare(currPwd, user.hash))) {
            return res.redirect('/profil?err=' + encodeURIComponent('A jelenlegi jelszó hibás!'));
        }

        await UserDAO.updateUserPassword(user.id, newPwd);
        res.redirect('/profil?msg=' + encodeURIComponent('A jelszavad sikeresen megváltozott!'));
    } catch (error) {
        console.error('Jelszóváltoztatási hiba:', error);
        res.redirect('/profil?err=' + encodeURIComponent('Szerverhiba történt a jelszó módosításakor.'));
    }
});

// adatforrás váltás
router.get('/api/data-source', (req, res) => {
    res.json(trainService.getDataSourceStatus());
});

router.post('/api/data-source', async (req, res) => {
    const { mode } = req.body;
    const status = await trainService.setDataSourceMode(mode);
    const trains = Array.from(trainService.getAllTrains().values());
    const io = req.app.get('io');
    if (io) {
        io.emit('allTrainsUpdate', trains);
        io.emit('dataSourceChanged', status);
    }
    res.json({ ...status, trains });
});

router.get('/api/gtfs/stops', async (req, res) => {
    try {
        const q = (req.query.q || '').trim();
        if (q.length < 2) return res.json([]);
        const stops = await GtfsDAO.searchStops(q);
        res.json(stops);
    } catch (err) {
        console.error('GTFS stops hiba:', err);
        res.status(500).json({ error: 'Megálló keresési hiba' });
    }
});
router.get('/api/gtfs/trip/:tripId', async (req, res) => {
    try {
        const details = await GtfsDAO.getTripDetails(req.params.tripId);
        if (!details) return res.status(404).json({ error: 'Járat nem található' });
        res.json(details.stops);
    } catch (err) {
        console.error('GTFS trip hiba:', err);
        res.status(500).json({ error: 'Járat részletek betöltési hiba' });
    }
});


module.exports = router;