const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const session = require('express-session');
require('dotenv').config({ quiet: true });
const trainService = require('./train-service');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.set('io', io);

const PORT = process.env.PORT || 3000;

// session
const sessionMiddleware = session({
    secret: process.env.SESSION_SECRET || 'titkos-kulcs-a-szakdolgozathoz',
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false } // Https esetén true
});

// express alapbeállítások
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use(sessionMiddleware);

// session elérése socket.io-n belül is
const wrap = middleware => (socket, next) => middleware(socket.request, {}, next);
io.use(wrap(sessionMiddleware));

// view engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// db init
const trainDAO = require('./dao/train_dao');
const userDAO = require('./dao/user_dao');
const gtfsDAO = require('./dao/gtfs_dao');

(async () => {
    try {
        await userDAO.initUserTables();
        await trainDAO.initDatabase();
        if (typeof gtfsDAO.initGtfsTables === 'function') await gtfsDAO.initGtfsTables(); 
        console.log("Adatbázis inicializálva.");
    } catch (err) {
        console.error("Adatbázis init hiba:", err);
    }
})();

// routes
const db = require('./config/db');
app.use((req, res, next) => {
    res.locals.user = (req.session && req.session.user) ? req.session.user : null;
    if (!req.session || !req.session.user) return next();
    db.get('SELECT id, username, email_address, admin, is_verified FROM users WHERE id = ?', [req.session.user.id], (err, row) => {
        if (err) return next();
        if (!row || !row.is_verified) {
            return req.session.destroy(() => res.redirect('/login'));
        }
        req.session.user.admin = row.admin;
        res.locals.user = req.session.user;
        next();
    });
});
app.use('/', require('./routes/admin_routes'));
const mainRoutes = require('./routes/main_routes');
const authRoutes = require('./routes/auth_routes');


app.use('/', mainRoutes);
app.use('/', authRoutes);

// socket.io
io.on('connection', (socket) => {
    const session = socket.request.session;
    const user = session && session.user ? session.user : null;
    
    // console.log(`[Socket.io] Csatlakozott: ${socket.id} (${user ? user.username : 'Vendég'})`);

    // csatlakozás vonat ID alapú szobához
    socket.on('joinTrainRoom', (trainId) => {
        if (trainId) socket.join(trainId);
    });

    // közösségi jelentés fogadása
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

// szimulációs ciklus
let heatmapCounter = 0;

async function simulationLoop() {
    try {
        const trains = await trainService.fetchTrainData();

        io.emit('allTrainsUpdate', trains);

        // hőtérkép mentés kb. percenként
        heatmapCounter++;
        if (heatmapCounter >= 30) {
            heatmapCounter = 0;
            // sorban mentjük, hogy ne ütközzenek az sqlite írások (SQLITE_BUSY)
            for (const train of trains) {
                if (train.delay > 5 || Math.random() > 0.9) {
                    await trainDAO.saveHistoricalData(train);
                }
            }
        }

    } catch (error) {
        console.error("Hiba a szimulációs ciklusban:", error);
    }

    setTimeout(simulationLoop, 2000);
}

// szerver indítás

app.use((req, res) => { res.status(404).render('404', { title: 'Az oldal nem található - MÁV AI Prototípus' }); });
server.listen(PORT, async () => {
    
    console.log(`Szerver elindult: http://localhost:${PORT}`);
    
    
    simulationLoop();
});
