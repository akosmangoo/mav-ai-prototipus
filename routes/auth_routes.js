const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const UserDAO = require('../dao/user_dao');

function formatNowLocal() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// regisztráció
router.get('/register', (req, res) => res.render('register', { error: null, title: 'Regisztráció' }));

router.post('/register', async (req, res) => {
    const { email, username, password } = req.body;

    if (!email || !username || !password) {
        return res.render('register', { error: 'Minden mező kitöltése kötelező!', title: 'Regisztráció' });
    }

    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
    if (!passwordRegex.test(password)) {
        return res.render('register', {
            error: 'A jelszónak legalább 8 karakter hosszúnak kell lennie, kis- és nagybetűvel, valamint számmal.',
            title: 'Regisztráció'
        });
    }

    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        const regDate = formatNowLocal();
        const verificationCode = Math.floor(100000 + Math.random() * 900000).toString();

        const result = await UserDAO.createUser(email, hashedPassword, username, regDate, verificationCode);

        if (result.success) {
            // helyi tesztelésnél email helyett konzolra megy a kód
            console.log(`Megerősítő kód (${email}): ${verificationCode}`);
            res.redirect('/verify?email=' + encodeURIComponent(email));
        } else if (result.message === 'foglalt') {
            res.render('register', { error: 'Ez az e-mail cím vagy felhasználónév már foglalt.', title: 'Regisztráció' });
        } else {
            res.render('register', { error: 'Hiba történt a regisztráció során. Próbáld újra.', title: 'Regisztráció' });
        }
    } catch (error) {
        console.error('Regisztrációs hiba:', error);
        res.render('register', { error: 'Hiba történt a regisztráció során.', title: 'Regisztráció' });
    }
});

// email megerősítés
router.get('/verify', (req, res) => {
    const decodedEmail = decodeURIComponent(req.query.email || '');
    res.render('verify', { error: null, email: decodedEmail, status: req.query.status, title: 'Email megerősítés' });
});

router.post('/verify', async (req, res) => {
    const { code } = req.body;
    const decodedEmail = decodeURIComponent(req.query.email || '');
    try {
        const success = await UserDAO.verifyUserByCode(code, decodedEmail || null);
        if (success) {
            res.redirect('/login?status=verified');
        } else {
            res.render('verify', { error: 'Hibás vagy érvénytelen kód.', email: decodedEmail, title: 'Email megerősítés' });
        }
    } catch (error) {
        res.render('verify', { error: 'Hiba történt a megerősítés során.', email: decodedEmail, title: 'Email megerősítés' });
    }
});

router.get('/resend-code', async (req, res) => {
    const decodedEmail = decodeURIComponent(req.query.email || '');
    if (!decodedEmail) return res.redirect('/login');

    try {
        const newCode = Math.floor(100000 + Math.random() * 900000).toString();
        const updated = await UserDAO.updateVerificationCode(decodedEmail, newCode);
        if (updated) {
            console.log(`Új megerősítő kód (${decodedEmail}): ${newCode}`);
        }
        res.redirect('/verify?email=' + encodeURIComponent(decodedEmail) + '&status=resent');
    } catch (error) {
        console.error('Kód újraküldési hiba:', error);
        res.redirect('/verify?email=' + encodeURIComponent(decodedEmail) + '&error=resend-failed');
    }
});

// bejelentkezés / kijelentkezés
router.get('/login', (req, res) => {
    const decodedEmail = decodeURIComponent(req.query.email || '');
    res.render('login', {
        error: req.query.error || null,
        status: req.query.status,
        success: req.query.success,
        email: decodedEmail,
        title: 'Bejelentkezés'
    });
});

router.post('/login', async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
        return res.render('login', {
            error: 'Minden mező kitöltése kötelező!',
            status: null,
            success: null,
            email: email || '',
            title: 'Bejelentkezés'
        });
    }

    try {
        const user = await UserDAO.loginUser(email);

        if (user && await bcrypt.compare(password, user.hash)) {
            if (user.is_verified === 0) {
                return res.render('login', {
                    error: 'not-verified',
                    status: null,
                    success: null,
                    email: email,
                    title: 'Bejelentkezés'
                });
            }

            req.session.user = {
                id: user.id,
                username: user.username,
                email: user.email_address,
                admin: user.admin === 1 ? 1 : 0
            };

            await UserDAO.updateUserLastActive(user.id);

            req.session.save((err) => {
                if (err) {
                    console.error('Session mentési hiba:', err);
                    return res.render('login', {
                        error: 'Hiba történt a bejelentkezés során.',
                        status: null,
                        success: null,
                        email: email,
                        title: 'Bejelentkezés'
                    });
                }
                res.redirect('/');
            });
        } else {
            res.render('login', {
                error: 'Hibás e-mail cím vagy jelszó.',
                status: null,
                success: null,
                email: email,
                title: 'Bejelentkezés'
            });
        }
    } catch (error) {
        console.error('Bejelentkezési hiba:', error);
        res.render('login', {
            error: 'Hiba történt a bejelentkezés során.',
            status: null,
            success: null,
            email: email,
            title: 'Bejelentkezés'
        });
    }
});

router.get('/logout', (req, res) => {
    req.session.destroy(err => {
        if (err) return res.redirect('/');
        res.clearCookie(process.env.SESSION_NAME || 'connect.sid');
        res.redirect('/');
    });
});

// elfelejtett jelszó (email helyett konzolra logol)
router.get('/forgot-password', (req, res) => {
    res.render('forgot-password', { error: null, success: null, title: 'Elfelejtett jelszó' });
});

router.post('/forgot-password', async (req, res) => {
    const { email } = req.body;
    try {
        const user = await UserDAO.findUserByEmail(email);
        if (user) {
            const code = Math.floor(100000 + Math.random() * 900000).toString();
            const expiresAt = new Date(Date.now() + 3600000);
            await UserDAO.createPasswordResetToken(user.id, code, expiresAt);
            console.log(`Jelszó-visszaállító kód (${email}): ${code}`);
        }
        res.redirect('/verify-reset-code?email=' + encodeURIComponent(email));
    } catch (error) {
        console.error('Jelszó-visszaállítási hiba:', error);
        res.render('forgot-password', { error: 'Hiba történt.', success: null, title: 'Elfelejtett jelszó' });
    }
});

router.get('/verify-reset-code', (req, res) => {
    const decodedEmail = decodeURIComponent(req.query.email || '');
    res.render('verify-reset-code', { error: null, email: decodedEmail, title: 'Kód megerősítése' });
});

router.post('/verify-reset-code', async (req, res) => {
    const { code } = req.body;
    const decodedEmail = decodeURIComponent(req.query.email || '');
    try {
        const tokenData = await UserDAO.findResetToken(code, decodedEmail || null);
        if (!tokenData) {
            return res.render('verify-reset-code', {
                error: 'Hibás vagy lejárt kód.',
                email: decodedEmail,
                title: 'Kód megerősítése'
            });
        }

        req.session.resetPasswordAuth = { userId: tokenData.user_id, expires: Date.now() + 600000 };
        await UserDAO.deleteResetToken(code);

        req.session.save((err) => {
            if (err) {
                return res.render('verify-reset-code', {
                    error: 'Hiba történt a kód ellenőrzése során.',
                    email: decodedEmail,
                    title: 'Kód megerősítése'
                });
            }
            res.redirect('/reset-password');
        });
    } catch (error) {
        res.render('verify-reset-code', {
            error: 'Hiba történt a kód ellenőrzése során.',
            email: decodedEmail,
            title: 'Kód megerősítése'
        });
    }
});

router.get('/reset-password', (req, res) => {
    if (!req.session.resetPasswordAuth || req.session.resetPasswordAuth.expires < Date.now()) {
        delete req.session.resetPasswordAuth;
        return res.redirect('/login?error=reset-expired');
    }
    res.render('reset-password', { error: null, title: 'Új jelszó megadása' });
});

router.post('/reset-password', async (req, res) => {
    if (!req.session.resetPasswordAuth || req.session.resetPasswordAuth.expires < Date.now()) {
        delete req.session.resetPasswordAuth;
        return res.redirect('/login?error=reset-expired');
    }

    const { password, passwordConfirm } = req.body;
    if (!password || !passwordConfirm) {
        return res.render('reset-password', { error: 'Minden mező kitöltése kötelező!', title: 'Új jelszó megadása' });
    }
    if (password !== passwordConfirm) {
        return res.render('reset-password', { error: 'A két jelszó nem egyezik!', title: 'Új jelszó megadása' });
    }

    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
    if (!passwordRegex.test(password)) {
        return res.render('reset-password', {
            error: 'A jelszónak legalább 8 karakter hosszúnak kell lennie, kis- és nagybetűvel, valamint számmal.',
            title: 'Új jelszó megadása'
        });
    }

    try {
        await UserDAO.updateUserPassword(req.session.resetPasswordAuth.userId, password);
        delete req.session.resetPasswordAuth;
        res.redirect('/login?success=password-reset');
    } catch (error) {
        res.render('reset-password', {
            error: 'Hiba történt a jelszó frissítése során.',
            title: 'Új jelszó megadása'
        });
    }
});

module.exports = router;