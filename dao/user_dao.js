const db = require('../config/db');
const bcrypt = require('bcrypt');
const { dbRun, dbAll, dbGet } = db;

function toLocalSqlDate(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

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
            console.log("Felhasználói táblák rendben.");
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

    async verifyUserByCode(code, email = null) {
        try {
            const user = email
                ? await dbGet('SELECT id FROM users WHERE verification_code = ? AND email_address = ?', [code, email])
                : await dbGet('SELECT id FROM users WHERE verification_code = ?', [code]);
            if (!user) {
                return false;
            }
            await dbRun('UPDATE users SET is_verified = 1, verification_code = NULL WHERE id = ?', [user.id]);
            return true;
        } catch (error) {
            console.error('Fiók megerősítési hiba:', error);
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
            await dbRun(query, [userId, token, toLocalSqlDate(expiresAt)]);
            return true;
        } catch (error) {
            console.error('Reset token mentési hiba:', error);
            throw error;
        }
    }

    async findResetToken(token, email = null) {
        try {
            const row = email
                ? await dbGet(
                    "SELECT t.* FROM password_reset_tokens t JOIN users u ON u.id = t.user_id WHERE t.token = ? AND u.email_address = ? AND t.expires_at > datetime('now', 'localtime')",
                    [token, email]
                )
                : await dbGet(
                    "SELECT * FROM password_reset_tokens WHERE token = ? AND expires_at > datetime('now', 'localtime')",
                    [token]
                );
            return row || null;
        } catch (error) {
            console.error('Reset token keresési hiba:', error);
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
            console.error("last_active frissítési hiba:", error);
        }
    }

    // pontrendszer és rangok
    async getUserStats(userId) {
        try {
            const row = await dbGet('SELECT COUNT(*) as count FROM reports WHERE user_id = ?', [userId]);
            const reportCount = row ? row.count : 0;

            // 1 jelentés = 10 pont
            const points = reportCount * 10;

            let rank = "Potyautas";
            let nextRank = "Kezdő Utas";
            let nextRankPoints = 50;
            let prevRankPoints = 0;

            if (points >= 50) {
                rank = "Kezdő Utas";
                nextRank = "Sínfigyelő";
                nextRankPoints = 200;
                prevRankPoints = 50;
            }
            if (points >= 200) {
                rank = "Sínfigyelő";
                nextRank = "MÁV Szakértő / Vasútbáró";
                nextRankPoints = 1000;
                prevRankPoints = 200;
            }
            if (points >= 1000) {
                rank = "MÁV Szakértő / Vasútbáró";
                nextRank = null;
                nextRankPoints = null;
                prevRankPoints = 1000;
            }

            const progress = nextRankPoints
                ? Math.min(((points - prevRankPoints) / (nextRankPoints - prevRankPoints)) * 100, 100)
                : 100;

            return { points, reportCount, rank, nextRank, nextRankPoints, progress };
        } catch (error) {
            console.error("Hiba a statisztikák lekérésekor:", error);
            return { points: 0, reportCount: 0, rank: "Hiba", nextRank: null, nextRankPoints: null, progress: 0 };
        }
    }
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