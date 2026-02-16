// Fájl: app.js
const express = require('express');
const http = require('http');
const { Server } = require("socket.io");
const path = require('path');
const session = require('express-session');
const flash = require('express-flash');
require('dotenv').config();
const trainService = require('./train-service'); 

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// 1. Session Middleware
const sessionMiddleware = session({
    secret: process.env.SESSION_SECRET || 'titkos-kulcs-a-szakdolgozathoz',
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false } // Https esetén true
});

// 2. Express Config
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use(flash());
app.use(sessionMiddleware); 

// 3. Socket.io Middleware (Session elérés a socketben)
const wrap = middleware => (socket, next) => middleware(socket.request, {}, next);
io.use(wrap(sessionMiddleware));

// 4. Globális változók a nézetekhez (EJS)
app.use((req, res, next) => {
    res.locals.user = req.session.user;
    next();
});

// 5. View Engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// 6. Adatbázis Inicializálás
const trainDAO = require('./dao/train_dao');
const userDAO = require('./dao/user_dao');
const gtfsDAO = require('./dao/gtfs_dao');

(async () => {
    try {
        await userDAO.initUserTables();
        await trainDAO.initDatabase();
        await gtfsDAO.initGtfsTables(); 
        console.log("[Adatbázis] Minden tábla és index készen áll.");
    } catch (err) {
        console.error("[Adatbázis] KRITIKUS HIBA az inicializáláskor:", err);
    }
})();

// 7. Útvonalak (Routes)
const mainRoutes = require('./routes/main_routes');
const authRoutes = require('./routes/auth_routes');
// A scheduleRoutes-t kivettük, mert a main_routes már tartalmazza a menetrendet!

app.use('/', mainRoutes);
app.use('/', authRoutes);

// 8. Socket.io Logika
io.on('connection', (socket) => {
    const session = socket.request.session;
    const user = session && session.user ? session.user : null;
    
    // console.log(`[Socket.io] Csatlakozott: ${socket.id} (${user ? user.username : 'Vendég'})`);

    // Szobához csatlakozás (vonat ID alapján, a részletes nézethez)
    socket.on('joinTrainRoom', (trainId) => {
        if (trainId) socket.join(trainId);
    });

    // Közösségi jelentés fogadása (Waze funkció)
    socket.on('crowdsourceReport', async (data) => { 
        if (!user) return; // Csak bejelentkezve

        const reportData = {
            trainId: data.trainId, 
            sender: user.username,
            report: data.report,
            timestamp: new Date()
        };

        try {
            await trainDAO.saveCrowdsourceReport({
                trainId: data.trainId,
                report: data.report,
                userId: user.id,     
                username: user.username 
            });
            
            // Küldés mindenkinek, aki ezt a vonatot nézi
            io.to(data.trainId).emit('newReport', reportData);

        } catch (err) {
            console.error("Hiba a jelentés mentésekor:", err);
        }
    });
});

// --- SZIMULÁCIÓS LOOP (A Rendszer Szíve) ---
// Ez futtatja a vonatmozgatást és az adatmentést
let heatmapCounter = 0;

async function simulationLoop() {
    try {
        // 1. Vonatok újraszámolása (GTFS alapján)
        // Ezt gyakran hívjuk (2 mp), hogy a vonatok folyamatosan mozogjanak
        const trains = await trainService.fetchTrainData();

        // 2. Adatok küldése a klienseknek (Socket.io)
        if (trains.length > 0) {
            io.emit('allTrainsUpdate', trains);
        }

        // 3. Hőtérkép adatmentés (Ritkábban!)
        // Csak minden 30. alkalommal mentünk (kb. percenként), hogy ne terheljük túl az adatbázist
        heatmapCounter++;
        if (heatmapCounter >= 30) {
            heatmapCounter = 0;
            // Véletlenszerű mintavétel a mentéshez (nem mentjük mind a 300 vonatot percenként)
            trains.forEach(train => {
                // Csak akkor mentjük, ha késik (spórolás a hellyel), vagy 10% eséllyel amúgy is
                if (train.delay > 5 || Math.random() > 0.9) {
                    trainDAO.saveHistoricalData(train);
                }
            });
            // console.log("[Adatbázis] Hőtérkép adatok mentve.");
        }

    } catch (error) {
        console.error("Hiba a szimulációs ciklusban:", error);
    }

    // Újrahívás 2 másodperc múlva
    setTimeout(simulationLoop, 2000);
}

// Szerver indítása
server.listen(PORT, async () => {
    console.log(`\n==================================================`);
    console.log(`🚀 SZERVER FUT: http://localhost:${PORT}`);
    console.log(`==================================================\n`);
    
    // Szimuláció indítása
    simulationLoop();
});