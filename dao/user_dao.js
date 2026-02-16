// Fájl: dao/user_dao.js (TELJES FÁJL - Gamification funkciókkal)
const db = require('../config/db');
const bcrypt = require('bcrypt');

// --- Segédfüggvények (Promise-alapúvá tétel) ---
function dbRun(query, params = []) {
    return new Promise((resolve, reject) => {
        db.run(query, params, function (err) {
            if (err) reject(err); else resolve(this);
        });
    });
}
function dbAll(query, params = []) {
    return new Promise((resolve, reject) => {
        db.all(query, params, (err, rows) => {
            if (err) reject(err); else resolve(rows);
        });
    });
}
function dbGet(query, params = []) {
    return new Promise((resolve, reject) => {
        db.get(query, params, (err, row) => {
            if (err) reject(err); else resolve(row);
        });
    });
}
// --- Segédfüggvények VÉGE ---

class UserDAO {

    async initUserTables() {
        try {
            const createUserTable = `
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email_address TEXT UNIQUE NOT NULL,
                hash TEXT NOT NULL,
                username TEXT UNIQUE NOT NULL,
                registration_date TEXT DEFAULT (datetime('now','localtime')),
                admin INTEGER DEFAULT 0,
                verification_code TEXT,
                is_verified INTEGER DEFAULT 0,
                last_active TEXT
            )`;
            await dbRun(createUserTable);

            const createTokenTable = `
            CREATE TABLE IF NOT EXISTS password_reset_tokens (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
                token TEXT NOT NULL,
                expires_at TEXT NOT NULL
            )`;
            await dbRun(createTokenTable);
            console.log("[UserDAO] 'users' és 'password_reset_tokens' táblák ellenőrizve/létrehozva.");
        } catch (error) {
            console.error("Hiba a felhasználói táblák létrehozásakor:", error);
        }
    }

    async createUser(email, hashedPassword, username, reg_date, verificationCode) {
        try {
            const existingQuery = 'SELECT id FROM users WHERE email_address = ? OR username = ?';
            const existing = await dbAll(existingQuery, [email, username]);
            if (existing.length > 0) {
                return { success: false, message: "foglalt" };
            } else {
                const insertQuery = `
                    INSERT INTO users (email_address, hash, username, registration_date, admin, verification_code, is_verified)
                    VALUES (?, ?, ?, ?, 0, ?, 0)
                `;
                const values = [email, hashedPassword, username, reg_date, verificationCode];
                const result = await dbRun(insertQuery, values);
                return { success: result.lastID > 0 };
            }
        } catch (error) {
            console.error("Hiba a createUser során:", error);
            return { success: false, message: "db_error" };
        }
    }

    async loginUser(email) {
        try {
            const row = await dbGet('SELECT * FROM users WHERE email_address = ?', [email]);
            return row || null;
        } catch (error) {
            console.error("Hiba a loginUser során:", error);
            throw error;
        }
    }

    async verifyUserByCode(code) {
        try {
            const user = await dbGet('SELECT id FROM users WHERE verification_code = ?', [code]);
            if (!user) {
                return false;
            }
            const userId = user.id;
            await dbRun('UPDATE users SET is_verified = 1, verification_code = NULL WHERE id = ?', [userId]);
            return true;
        } catch (error) {
            console.error("Hiba a felhasználó megerősítésekor:", error);
            throw error;
        }
    }

    async updateVerificationCode(email, newCode) {
        try {
            await dbRun('UPDATE users SET verification_code = ? WHERE email_address = ? AND is_verified = 0', [newCode, email]);
            return true;
        } catch (error) {
            console.error("Hiba a megerősítő kód frissítésekor:", error);
            throw error;
        }
    }

    async getAllUsers() {
        try {
            const query = 'SELECT id, username, email_address, registration_date, admin, last_active FROM users ORDER BY registration_date DESC';
            const rows = await dbAll(query);
            return rows;
        } catch (error) {
            console.error("Hiba a felhasználók listázásakor:", error);
            return [];
        }
    }

    async deleteUserById(userId) {
        try {
            await dbRun('DELETE FROM users WHERE id = ? AND admin = 0', [userId]);
            return true;
        } catch (error) {
            console.error("Hiba a felhasználó törlésekor:", error);
            throw error;
        }
    }

    async updateUserPassword(userId, newPassword) {
        try {
            const hashedPassword = await bcrypt.hash(newPassword, 10);
            await dbRun('UPDATE users SET hash = ? WHERE id = ?', [hashedPassword, userId]);
            return true;
        } catch (error) {
            console.error("Hiba a jelszó frissítésekor:", error);
            throw error;
        }
    }

    async findUserById(id) {
        try {
            const row = await dbGet('SELECT * FROM users WHERE id = ?', [id]);
            return row || null;
        } catch (error) {
            console.error("Hiba a felhasználó ID alapján történő keresésekor:", error);
            throw error;
        }
    }

    async findUserByEmail(email) {
        try {
            const row = await dbGet('SELECT * FROM users WHERE email_address = ?', [email]);
            return row || null;
        } catch (error) {
            console.error("Hiba a felhasználó email alapján történő keresésekor:", error);
            throw error;
        }
    }

    async createPasswordResetToken(userId, token, expiresAt) {
        try {
            const query = 'INSERT INTO password_reset_tokens (user_id, token, expires_at) VALUES (?, ?, ?)';
            await dbRun(query, [userId, token, expiresAt.toISOString()]);
            return true;
        } catch (error) {
            console.error("Hiba a jelszó-visszaállító token létrehozásakor:", error);
            throw error;
        }
    }

    async findResetToken(token) {
        try {
            const query = "SELECT * FROM password_reset_tokens WHERE token = ? AND expires_at > datetime('now', 'localtime')";
            const row = await dbGet(query, [token]);
            return row || null;
        } catch (error) {
            console.error("Hiba a token keresésekor:", error);
            throw error;
        }
    }

    async deleteResetToken(token) {
        try {
            await dbRun('DELETE FROM password_reset_tokens WHERE token = ?', [token]);
            return true;
        } catch (error) {
            console.error("Hiba a token törlésekor:", error);
            throw error;
        }
    }

    async updateUserLastActive(userId) {
        try {
            await dbRun("UPDATE users SET last_active = datetime('now', 'localtime') WHERE id = ?", [userId]);
        } catch (error) {
            console.error("Hiba a Last_Active frissítésekor (nem dobva tovább):", error);
        }
    }

    // --- GAMIFICATION FUNKCIÓK ---

    /**
     * Kiszámolja a felhasználó pontjait és rangját
     */
    async getUserStats(userId) {
        try {
            // Megszámoljuk, hány jelentése van a reports táblában
            const row = await dbGet('SELECT COUNT(*) as count FROM reports WHERE user_id = ?', [userId]);
            const reportCount = row ? row.count : 0;
            
            // 1 jelentés = 10 pont
            const points = reportCount * 10;
            
            // Rang meghatározása
            let rank = "Potyautas";
            if (points >= 50) rank = "Kezdő Utas";
            if (points >= 200) rank = "Sínfigyelő";
            if (points >= 500) rank = "MÁV Szakértő";
            if (points >= 1000) rank = "Vasútbáró";

            return { points, reportCount, rank };
        } catch (error) {
            console.error("Hiba a statisztikák lekérésekor:", error);
            return { points: 0, reportCount: 0, rank: "Hiba" };
        }
    }
    
    /**
     * Lekéri a TOP 5 felhasználót a ranglistához
     */
    async getLeaderboard() {
        try {
            const query = `
                SELECT u.username, COUNT(r.id) * 10 as points
                FROM users u
                LEFT JOIN reports r ON u.id = r.user_id
                GROUP BY u.id
                ORDER BY points DESC
                LIMIT 5
            `;
            const rows = await dbAll(query);
            return rows;
        } catch (error) {
            console.error("Hiba a ranglista lekérésekor:", error);
            return [];
        }
    }
}

module.exports = new UserDAO();