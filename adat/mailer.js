// Fájl: config/mailer.js
const nodemailer = require('nodemailer');
require('dotenv').config();
const { generateVerificationEmail, generatePasswordResetEmail } = require('./emailTemplates');

const transporter = nodemailer.createTransport({
    host: process.env.MAIL_HOST,
    port: process.env.MAIL_PORT,
    secure: process.env.MAIL_PORT == 465,
    auth: {
        user: process.env.MAIL_USER,
        pass: process.env.MAIL_PASS,
    }
});

async function sendVerificationEmail(userEmail, username, code) {
    const emailHtml = generateVerificationEmail(username, code);
    try {
        await transporter.sendMail({
            from: '"MÁV AI Prototípus" <' + process.env.MAIL_USER + '>',
            to: userEmail,
            subject: 'Sikeres regisztráció - Erősítsd meg a fiókodat!',
            html: emailHtml
        });
        console.log('[MAILER] Megerősítő e-mail sikeresen elküldve a(z) ' + userEmail + ' címre.');
    } catch (error) {
        console.error('[MAILER] Hiba a megerősítő e-mail küldésekor:', error);
        throw error;
    }
}

async function sendPasswordResetEmail(userEmail, username, code) {
    const emailHtml = generatePasswordResetEmail(username, code);
    try {
        await transporter.sendMail({
            from: '"MÁV AI Prototípus" <' + process.env.MAIL_USER + '>',
            to: userEmail,
            subject: 'Jelszó-visszaállítási kód - MÁV AI Prototípus',
            html: emailHtml
        });
        console.log('[MAILER] Jelszó-visszaállító kód sikeresen elküldve a(z) ' + userEmail + ' címre.');
    } catch (error) {
        console.error('[MAILER] Hiba a jelszó-visszaállító kód küldésekor:', error);
        throw error;
    }
}

module.exports = { 
    sendVerificationEmail,
    sendPasswordResetEmail
};