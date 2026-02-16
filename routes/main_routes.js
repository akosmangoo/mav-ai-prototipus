// Fájl: routes/main_routes.js (NO-MARKDOWN CHATBOT)
const express = require('express');
const router = express.Router();
const UserDAO = require('../dao/user_dao');
const TrainDAO = require('../dao/train_dao');
const GtfsDAO = require('../dao/gtfs_dao'); 
const trainService = require('../train-service');
const bcrypt = require('bcrypt'); 
const Groq = require("groq-sdk");

// Groq API inicializálás
const groq = process.env.GROQ_API_KEY ? new Groq({ apiKey: process.env.GROQ_API_KEY }) : null;

// Middleware
const isAuthenticated = (req, res, next) => { 
    if (req.session.user) return next(); 
    res.redirect('/login'); 
};

// --- FŐOLDALAK ---
router.get('/', (req, res) => {
    res.render('index', { title: 'Intelligens Vonatkövető', user: req.session.user });
});

router.get('/vonatok', (req, res) => {
    const trainMap = trainService.getAllTrains();
    const trainList = Array.from(trainMap.values());
    trainList.sort((a, b) => (parseInt(String(a.trainId).replace(/\D/g, '')) || 0) - (parseInt(String(b.trainId).replace(/\D/g, '')) || 0));
    res.render('train-list', { title: 'Aktív Vonatok', trains: trainList, user: req.session.user });
});

router.get('/menetrend', (req, res) => {
    res.render('timetable', { title: 'Hivatalos Menetrend', user: req.session.user });
});

router.get('/heatmap', isAuthenticated, async (req, res) => {
    const dataCount = await TrainDAO.getHistoricalDataCount();
    res.render('heatmap', { title: 'Késési Hőtérkép', dataCount, user: req.session.user });
});

router.get('/adatvedelem', (req, res) => {
    res.render('privacy', { title: 'Adatvédelmi Központ', user: req.session.user });
});

// ==================================================
// 2. CHATBOT API (SIMA SZÖVEG, SEMMI FORMÁZÁS)
// ==================================================

function addMinutes(timeStr, minsToAdd) {
    if (!timeStr) return null;
    try {
        const [hh, mm] = timeStr.split(':').map(Number);
        const date = new Date();
        date.setHours(hh);
        date.setMinutes(mm + minsToAdd);
        return date.toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit', hour12: false });
    } catch (e) { return null; }
}

router.post('/api/chatbot', async (req, res) => {
    if (!groq) return res.json({ reply: "A Chatbot szolgáltatás nincs konfigurálva." });

    const kerdes = req.body.message || "";
    const kerdesLower = kerdes.toLowerCase().trim();
    let valasz;
    let eloKontextus = ""; 
    
    const allTrains = Array.from(trainService.getAllTrains().values());
    
    // --- A) ESET: Vonatszám keresése ---
    const szamMatch = kerdes.match(/(\d{3,5})/); 
    
    if (szamMatch) {
        const szam = szamMatch[0];
        const talaltVonat = allTrains.find(t => 
            (t.trainId && t.trainId.includes(szam)) || 
            (t.line && t.line.includes(szam)) || 
            (t.trip_short_name == szam)
        );
        
        if (talaltVonat) {
            let infoSorok = [];
            const cleanName = talaltVonat.line.replace(/^\d+_/, '') || talaltVonat.trip_short_name || "Vonat";
            
            infoSorok.push(`Járat: ${cleanName} (ID: ${szam})`);
            infoSorok.push(`Célállomás: ${talaltVonat.destination}`);
            infoSorok.push(`Jelenlegi státusz: ${talaltVonat.delay > 0 ? talaltVonat.delay + ' perc késés' : 'Pontos'}`);
            infoSorok.push(`Sebesség: ${Math.round(talaltVonat.speed)} km/h`);

            try {
                let lookupId = talaltVonat.trip_short_name || talaltVonat.trainId.split('_')[1] || szam;
                const schedule = await GtfsDAO.getScheduleByTrainNumber(lookupId);
                
                if (schedule && schedule.length > 0) {
                    const start = schedule[0];
                    const end = schedule[schedule.length - 1];
                    const varhato = addMinutes(end.arrival_time.substring(0,5), talaltVonat.delay);
                    
                    infoSorok.push(`Útvonal: ${start.stop_name} -> ${end.stop_name}`);
                    if (varhato) {
                        infoSorok.push(`Várható érkezés: ${varhato}`);
                    }
                }
            } catch (e) {}

            eloKontextus = infoSorok.join('\n');
        } else {
            eloKontextus = `A ${szam} számú vonatot nem látom az aktív járatok között.`;
        }
    } 
    
    // --- B) ESET: Város/Célállomás keresése ---
    else {
        const activeDestinations = [...new Set(allTrains.map(t => t.destination).filter(Boolean))];
        const keresettVaros = activeDestinations.find(dest => kerdesLower.includes(dest.toLowerCase()));

        if (keresettVaros) {
            const vonatokOda = allTrains.filter(t => t.destination === keresettVaros);
            
            if (vonatokOda.length > 0) {
                const topTrains = vonatokOda.slice(0, 5);
                
                const detailsPromises = topTrains.map(async (t) => {
                    let erkezesInfo = "";
                    try {
                        let tNum = t.trip_short_name;
                        if (!tNum && t.line.match(/\d+/)) tNum = t.line.match(/\d+/)[0];
                        if (!tNum) tNum = t.trainId.split('_')[1] || t.trainId;

                        const schedule = await GtfsDAO.getScheduleByTrainNumber(tNum);
                        if (schedule.length > 0) {
                            const erkezes = schedule[schedule.length - 1].arrival_time.substring(0, 5);
                            const varhato = addMinutes(erkezes, t.delay);
                            if(varhato) erkezesInfo = `, Várható érkezés: ${varhato}`;
                        }
                    } catch (e) { }

                    let displayName = t.line === 'Vonat' ? `Járat` : t.line;
                    let kesesSzoveg = t.delay > 0 ? `+${t.delay}p késés` : "Pontos";

                    return `- ${displayName} (${t.trainId}): ${kesesSzoveg}${erkezesInfo}`;
                });

                const details = await Promise.all(detailsPromises);
                eloKontextus = `Jelenleg ezek a vonatok tartanak ${keresettVaros} felé:\n${details.join('\n')}`;
            } else {
                eloKontextus = `Jelenleg nincs aktív vonat, ami ${keresettVaros} felé tartana.`;
            }
        } 
        else {
            eloKontextus = "Nem találtam konkrét vonatot vagy várost. Kérlek írj vonatszámot (pl. 2541) vagy célállomást (pl. Szeged).";
        }
    }

    // --- AI UTASÍTÁS (TILTOTT KARAKTEREK) ---
    const systemPrompt = `
        Te egy MÁV asszisztens vagy.
        
        ADATOK:
        ${eloKontextus}
        
        SZIGORÚ TILTÁSOK (FORMATTING):
        1. SOHA NE HASZNÁLJ csillagot (*)! Tilos a félkövér (**szöveg**) és a dőlt (*szöveg*) formázás is.
        2. SOHA NE HASZNÁLJ kettőskeresztet (#)!
        3. A válaszod CSAK SIMA SZÖVEG legyen.
        
        INSTRUKCIÓK:
        - Ha listázol, használj kötőjelet (-) a sor elején.
        - Ha egy adat (pl. érkezés) hiányzik, ne említsd meg, ne írd ki, hogy "ismeretlen".
        - Válaszolj röviden és magyarul.
    `;

    try {
        const chatCompletion = await groq.chat.completions.create({
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: kerdes }
            ],
            model: "llama-3.1-8b-instant",
            temperature: 0.1, 
            max_tokens: 300,
        });
        valasz = chatCompletion.choices[0].message.content;
    } catch (error) { 
        console.error("AI Hiba:", error);
        valasz = "Hiba történt a válasz generálásakor."; 
    }

    res.json({ reply: valasz });
});

// ==================================================
// 3. EGYÉB API VÉGPONTOK (VÁLTOZATLAN)
// ==================================================

router.get('/api/gtfs/search', async (req, res) => {
    if(!GtfsDAO.findConnections) return res.json([]);
    try {
        const { from, to, time, minTransfer, onlyDirect } = req.query;
        const searchTime = time ? (time + ":00") : new Date().toLocaleTimeString('hu-HU', { hour12: false });
        let results = await GtfsDAO.findConnections(from, to, searchTime, minTransfer, onlyDirect);
        const liveTrainsMap = trainService.getAllTrains();

        results = results.map(route => {
            const liveTrain1 = liveTrainsMap.get(route.trip_id);
            if (liveTrain1) {
                route.delay = liveTrain1.delay;
                route.live_lat = liveTrain1.lat;
                route.live_lon = liveTrain1.lon;
            } else { route.delay = 0; }

            if (route.type === 'transfer' && route.details) {
                const liveTrain2 = liveTrainsMap.get(route.details.trip_id_2);
                if (liveTrain2) route.details.delay_2 = liveTrain2.delay;
                else route.details.delay_2 = 0;
            }
            return route;
        });
        res.json(results);
    } catch (error) { res.status(500).json([]); }
});

router.get('/api/gtfs/stops', async (req, res) => {
    if(GtfsDAO.searchStops) res.json(await GtfsDAO.searchStops(req.query.q || '')); else res.json([]);
});
router.get('/api/trains', (req, res) => {
    res.json(Array.from(trainService.getAllTrains().values()));
});
router.get('/api/heatmap_data', async (req, res) => {
    const hours = req.query.hours || 24; 
    const d = new Date(); d.setHours(d.getHours() - parseInt(hours));
    const data = await TrainDAO.getHeatmapData(d.toISOString());
    const colorPoints = data.map(row => ({ lat: row.latitude, lon: row.longitude, delay: row.actual_delay_minutes || 0 }));
    res.json(colorPoints);
});
router.get('/api/gtfs/trip/:tripId', async (req, res) => {
    try { res.json(await GtfsDAO.getStopsForTrip(req.params.tripId)); } catch (e) { res.status(500).json([]); }
});
router.get('/api/reports/:id', async (req, res) => {
    try { res.json(await TrainDAO.getReportsForTrain(req.params.id)); } catch (e) { res.status(500).json({ error: 'Hiba' }); }
});

// Vonat Részletek
router.get('/vonat/:id', async (req, res) => {
    const id = req.params.id;
    const train = trainService.getTrainById(id);
    let reports = [], schedule = [], trainNumber = id;

    if (train) {
        const safeId = train.trainId || id;
        const safeName = train.line || train.trip_short_name || 'Vonat';
        try {
            reports = await TrainDAO.getReportsForTrain(safeId);
            const match = safeName.toString().match(/(\d+)/); 
            if (match) trainNumber = match[1];
            else if (!isNaN(safeId)) trainNumber = safeId;

            if (GtfsDAO.getScheduleByTrainNumber) {
                schedule = await GtfsDAO.getScheduleByTrainNumber(trainNumber, train.destination);
            }
        } catch (e) { console.error(e); }

        res.render('vonat-reszletek', {
            title: `${safeName} - Részletek`,
            train,
            trainType: (safeName.match(/^[A-Z]+/) || ['VONAT'])[0],
            trainNumber,
            reports,
            schedule,
            user: req.session.user
        });
    } else {
        res.status(404).render('404', { message: 'A vonat nem található.', user: req.session.user });
    }
});

// Jelentés
router.post('/vonat/:id/report', async (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: 'Jelentkezzen be!' });
    try {
        await TrainDAO.saveCrowdsourceReport({
            trainId: req.params.id, report: req.body.report_type, userId: req.session.user.id, username: req.session.user.username
        });
        res.redirect(`/vonat/${req.params.id}`);
    } catch (e) { res.status(500).send("Hiba"); }
});

// Profil jelszó
router.post('/profil/jelszo-valtoztatas', isAuthenticated, async (req, res) => {
    const { regiJelszo, ujJelszo, ujJelszoConfirm } = req.body;
    const userId = req.session.user.id;
    if (ujJelszo !== ujJelszoConfirm) return res.redirect('/profil?hiba=jelszo-nem-egyezik');
    try {
        const user = await UserDAO.findUserById(userId);
        if (!await bcrypt.compare(regiJelszo, user.hash)) return res.redirect('/profil?hiba=rossz-regi-jelszo');
        await UserDAO.updateUserPassword(userId, ujJelszo);
        res.redirect('/profil?siker=jelszo-modositva');
    } catch (e) { res.redirect('/profil?hiba=adatbazis'); }
});

router.use('/', require('./auth_routes')); 

module.exports = router;