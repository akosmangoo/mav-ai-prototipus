const sqlite3 = require('sqlite3').verbose();
require('dotenv').config({ quiet: true });

const dbPath = process.env.DATABASE_URL || 'szakdolgozat.db';

const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('SQLite megnyitási hiba:', err.message);
        throw err;
    }
    console.log(`SQLite csatlakozva: ${dbPath}`);
});

// Közös promise-os wrapper, ne kelljen minden DAO-ba újra bemásolni
db.dbRun = (query, params = []) => new Promise((resolve, reject) => {
    db.run(query, params, function (err) {
        if (err) reject(err);
        else resolve(this);
    });
});

db.dbAll = (query, params = []) => new Promise((resolve, reject) => {
    db.all(query, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows || []);
    });
});

db.dbGet = (query, params = []) => new Promise((resolve, reject) => {
    db.get(query, params, (err, row) => {
        if (err) reject(err);
        else resolve(row);
    });
});

module.exports = db;