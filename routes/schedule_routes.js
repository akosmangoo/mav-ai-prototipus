// Fájl: routes/schedule_routes.js
const express = require('express');
const router = express.Router();
const GtfsDAO = require('../dao/gtfs_dao');

router.get('/menetrend', (req, res) => {
    res.render('timetable', {
        title: 'Hivatalos Menetrend',
        description: 'Statikus GTFS menetrend kereső.'
    });
});

router.get('/api/gtfs/stops', async (req, res) => {
    const query = req.query.q;
    if (!query || query.length < 2) return res.json([]);
    try {
        const stops = await GtfsDAO.searchStops(query);
        res.json(stops);
    } catch (error) {
        res.json([]);
    }
});

// API: Menetrend keresés (ÚJ PARAMÉTEREKKEL)
router.get('/api/gtfs/search', async (req, res) => {
    const { from, to, time, minTransfer, onlyDirect } = req.query;
    const searchTime = time ? (time + ":00") : new Date().toLocaleTimeString('hu-HU', { hour12: false });
    
    // Alapértelmezett értékek kezelése (ha a kliens nem küldené)
    const safeMinTransfer = minTransfer || 15;
    const safeOnlyDirect = onlyDirect === 'true';

    try {
        const results = await GtfsDAO.findConnections(from, to, searchTime, safeMinTransfer, safeOnlyDirect);
        res.json(results);
    } catch (error) {
        console.error(error);
        res.json([]);
    }
});

router.get('/api/gtfs/trip/:tripId', async (req, res) => {
    try {
        const stops = await GtfsDAO.getStopsForTrip(req.params.tripId);
        res.json(stops);
    } catch (error) {
        res.status(500).json([]);
    }
});

module.exports = router;