const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../config/db');
const { dbGet, dbAll, dbRun } = db;

const router = express.Router();
const dbPath = process.env.DATABASE_URL || path.join(__dirname, '..', 'szakdolgozat.db');

// az app.js minden kérésnél frissíti a session user admin mezőjét
function requireAdmin(req, res, next) {
    if (!req.session || !req.session.user) {
        return res.redirect('/login');
    }
    if (!req.session.user.admin) {
        return res.status(403).render('error', {
            title: 'Nincs jogosultság',
            message: 'Az admin felületet csak adminisztrátorok érhetik el.'
        });
    }
    next();
}

router.use('/admin', requireAdmin);

router.get('/admin', async (req, res) => {
    try {
        const totalUsers = (await dbGet('SELECT COUNT(*) AS c FROM users')).c;
        const activeUsers = (await dbGet('SELECT COUNT(*) AS c FROM users WHERE is_verified = 1')).c;
        const adminUsers = (await dbGet('SELECT COUNT(*) AS c FROM users WHERE admin = 1')).c;
        const totalReports = (await dbGet('SELECT COUNT(*) AS c FROM reports')).c;
        const todayReports = (await dbGet("SELECT COUNT(*) AS c FROM reports WHERE date(timestamp) = date('now','localtime')")).c;
        const trainRecords = (await dbGet('SELECT COUNT(*) AS c FROM train_data')).c;

        let gtfsTrips = 0;
        let gtfsStops = 0;
        try {
            gtfsTrips = (await dbGet('SELECT COUNT(*) AS c FROM gtfs_trips')).c;
            gtfsStops = (await dbGet('SELECT COUNT(*) AS c FROM gtfs_stops')).c;
        } catch (e) {
            // ha még nincs importálva GTFS
        }

        const recentReports = await dbAll('SELECT * FROM reports ORDER BY id DESC LIMIT 8');
        const recentUsers = await dbAll('SELECT id, username, email_address, registration_date, admin, is_verified FROM users ORDER BY id DESC LIMIT 8');

        res.render('admin/dashboard', {
            title: 'Admin áttekintés - MÁV AI Prototípus',
            stats: { totalUsers, activeUsers, adminUsers, totalReports, todayReports, trainRecords, gtfsTrips, gtfsStops },
            recentReports,
            recentUsers
        });
    } catch (err) {
        console.error('Admin főoldal hiba:', err);
        res.status(500).render('error', { title: 'Hiba', message: 'Nem sikerült betölteni az admin áttekintést.' });
    }
});

router.get('/admin/felhasznalok', async (req, res) => {
    const search = (req.query.q || '').trim();
    const status = req.query.status || 'all';
    const msg = req.query.msg || null;
    const err = req.query.err || null;

    try {
        const where = [];
        const params = [];

        if (search) {
            where.push('(u.username LIKE ? OR u.email_address LIKE ?)');
            params.push(`%${search}%`, `%${search}%`);
        }
        if (status === 'active') where.push('u.is_verified = 1');
        if (status === 'inactive') where.push('u.is_verified = 0');
        if (status === 'admin') where.push('u.admin = 1');

        const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
        const users = await dbAll(`
            SELECT u.id, u.username, u.email_address, u.registration_date, u.admin, u.is_verified,
                   COUNT(r.id) AS report_count
            FROM users u
            LEFT JOIN reports r ON r.user_id = u.id
            ${whereSql}
            GROUP BY u.id
            ORDER BY u.id DESC
        `, params);

        res.render('admin/users', {
            title: 'Felhasználók kezelése - Admin',
            users,
            search,
            status,
            msg,
            err
        });
    } catch (e) {
        console.error('Admin felhasználók hiba:', e);
        res.status(500).render('error', { title: 'Hiba', message: 'Nem sikerült lekérni a felhasználókat.' });
    }
});

router.post('/admin/felhasznalok/:id/statusz', async (req, res) => {
    const targetId = parseInt(req.params.id, 10);
    if (targetId === req.session.user.id) {
        return res.redirect('/admin/felhasznalok?err=' + encodeURIComponent('Saját fiókodat nem függesztheted fel.'));
    }
    try {
        const u = await dbGet('SELECT id, username, is_verified FROM users WHERE id = ?', [targetId]);
        if (u) {
            const nextState = u.is_verified ? 0 : 1;
            await dbRun('UPDATE users SET is_verified = ? WHERE id = ?', [nextState, targetId]);
            const text = nextState === 0
                ? `${u.username} fiókja letiltva.`
                : `${u.username} fiókja aktiválva.`;
            return res.redirect('/admin/felhasznalok?msg=' + encodeURIComponent(text));
        }
        res.redirect('/admin/felhasznalok');
    } catch (e) {
        console.error('Státuszváltási hiba:', e);
        res.redirect('/admin/felhasznalok?err=' + encodeURIComponent('Nem sikerült módosítani a státuszt.'));
    }
});

router.post('/admin/felhasznalok/:id/admin', async (req, res) => {
    const targetId = parseInt(req.params.id, 10);
    if (targetId === req.session.user.id) {
        return res.redirect('/admin/felhasznalok?err=' + encodeURIComponent('Saját admin jogodat nem vonhatod vissza.'));
    }
    try {
        const u = await dbGet('SELECT id, username, admin FROM users WHERE id = ?', [targetId]);
        if (u) {
            const nextAdmin = u.admin ? 0 : 1;
            await dbRun('UPDATE users SET admin = ? WHERE id = ?', [nextAdmin, targetId]);
            const text = nextAdmin
                ? `${u.username} adminisztrátor lett.`
                : `${u.username} admin jogosultsága elvéve.`;
            return res.redirect('/admin/felhasznalok?msg=' + encodeURIComponent(text));
        }
        res.redirect('/admin/felhasznalok');
    } catch (e) {
        console.error('Admin váltási hiba:', e);
        res.redirect('/admin/felhasznalok?err=' + encodeURIComponent('Nem sikerült módosítani a jogosultságot.'));
    }
});

router.post('/admin/felhasznalok/:id/torles', async (req, res) => {
    const targetId = parseInt(req.params.id, 10);
    if (targetId === req.session.user.id) {
        return res.redirect('/admin/felhasznalok?err=' + encodeURIComponent('Saját fiókodat nem törölheted.'));
    }
    try {
        const u = await dbGet('SELECT username FROM users WHERE id = ?', [targetId]);
        await dbRun('DELETE FROM reports WHERE user_id = ?', [targetId]);
        await dbRun('DELETE FROM password_reset_tokens WHERE user_id = ?', [targetId]);
        await dbRun('DELETE FROM users WHERE id = ?', [targetId]);
        const text = u ? `${u.username} fiókja törölve.` : 'Felhasználó törölve.';
        res.redirect('/admin/felhasznalok?msg=' + encodeURIComponent(text));
    } catch (e) {
        console.error('Felhasználó törlési hiba:', e);
        res.redirect('/admin/felhasznalok?err=' + encodeURIComponent('Nem sikerült törölni a felhasználót.'));
    }
});

router.get('/admin/jelentesek', async (req, res) => {
    const trainFilter = (req.query.train || '').trim();
    const userFilter = (req.query.user || '').trim();
    const msg = req.query.msg || null;

    try {
        const where = [];
        const params = [];
        if (trainFilter) {
            where.push('train_id LIKE ?');
            params.push(`%${trainFilter}%`);
        }
        if (userFilter) {
            where.push('username LIKE ?');
            params.push(`%${userFilter}%`);
        }
        const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
        const reports = await dbAll(`SELECT * FROM reports ${whereSql} ORDER BY id DESC LIMIT 200`, params);

        res.render('admin/reports', {
            title: 'Utasjelentések kezelése - Admin',
            reports,
            trainFilter,
            userFilter,
            msg
        });
    } catch (e) {
        console.error('Admin jelentések hiba:', e);
        res.status(500).render('error', { title: 'Hiba', message: 'Nem sikerült lekérni a jelentéseket.' });
    }
});

router.post('/admin/jelentesek/:id/torles', async (req, res) => {
    try {
        await dbRun('DELETE FROM reports WHERE id = ?', [req.params.id]);
        const back = req.get('Referer') && req.get('Referer').endsWith('/admin')
            ? '/admin'
            : '/admin/jelentesek?msg=' + encodeURIComponent('Jelentés törölve.');
        res.redirect(back);
    } catch (e) {
        console.error('Jelentés törlési hiba:', e);
        res.redirect('/admin/jelentesek');
    }
});

router.post('/admin/jelentesek/osszes-torles', async (req, res) => {
    try {
        await dbRun('DELETE FROM reports');
        res.redirect('/admin/jelentesek?msg=' + encodeURIComponent('Minden utasjelentés törölve lett.'));
    } catch (e) {
        console.error('Összes jelentés törlési hiba:', e);
        res.redirect('/admin/jelentesek');
    }
});

router.get('/admin/rendszer', async (req, res) => {
    const msg = req.query.msg || null;
    try {
        const trainCount = (await dbGet('SELECT COUNT(*) AS c FROM train_data')).c;
        const tokenCount = (await dbGet('SELECT COUNT(*) AS c FROM password_reset_tokens')).c;
        let dbSizeMb = '0.00';
        try {
            const st = fs.statSync(dbPath);
            dbSizeMb = (st.size / (1024 * 1024)).toFixed(2);
        } catch (e) {
            // ha nem látszik a fájl, marad 0.00
        }

        res.render('admin/system', {
            title: 'Adatbázis és karbantartás - Admin',
            counts: { train_data: trainCount, tokens: tokenCount },
            dbSizeMb,
            uptimeMin: Math.floor(process.uptime() / 60),
            nodeVersion: process.version,
            msg
        });
    } catch (e) {
        console.error('Rendszer oldal hiba:', e);
        res.status(500).render('error', { title: 'Hiba', message: 'Nem sikerült betölteni a rendszeradatokat.' });
    }
});

router.post('/admin/rendszer/vonatadatok-torles', async (req, res) => {
    try {
        await dbRun('DELETE FROM train_data');
        res.redirect('/admin/rendszer?msg=' + encodeURIComponent('Vonatpozíció előzmények kiürítve.'));
    } catch (e) {
        console.error('train_data törlési hiba:', e);
        res.redirect('/admin/rendszer');
    }
});

router.post('/admin/rendszer/tokenek-torles', async (req, res) => {
    try {
        const result = await dbRun("DELETE FROM password_reset_tokens WHERE expires_at <= datetime('now', 'localtime')");
        res.redirect('/admin/rendszer?msg=' + encodeURIComponent(`${result.changes || 0} lejárt token törölve.`));
    } catch (e) {
        console.error('Token törlési hiba:', e);
        res.redirect('/admin/rendszer');
    }
});

router.post('/admin/rendszer/vacuum', async (req, res) => {
    try {
        await dbRun('VACUUM');
        res.redirect('/admin/rendszer?msg=' + encodeURIComponent('SQLite adatbázis tömörítve.'));
    } catch (e) {
        console.error('VACUUM hiba:', e);
        res.redirect('/admin/rendszer');
    }
});

module.exports = router;