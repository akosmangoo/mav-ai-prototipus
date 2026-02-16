// Fájl: config/db.js (JAVÍTVA SQLite3 HASZNÁLATHOZ)
const sqlite3 = require('sqlite3').verbose();
require('dotenv').config();

const dbPath = process.env.DATABASE_URL || 'szakdolgozat.db';
// Létrehozza/megnyitja az adatbázis fájlt
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Hiba az SQLite adatbázis megnyitásakor:', err.message);
        throw err;
    }
    console.log(`Csatlakozva a(z) '${dbPath}' SQLite adatbázishoz (hordozható).`);
});
// A 'pg'-vel ellentétben az sqlite3 nem 'Pool'-t használ, 
// és a lekérdezések szintaxisa más (pl. db.run, db.all).
// A DAO fájloknak ezt a 'db' objektumot kell használniuk.
module.exports = db;