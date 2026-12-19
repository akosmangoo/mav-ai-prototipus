const nodemailer = require('nodemailer');
const { generateVerificationEmail, generatePasswordResetEmail } = require('./emailTemplates');

const transporter = nodemailer.createTransport({
    host: process.env.MAIL_HOST,
    port: process.env.MAIL_PORT,
    secure: process.env.MAIL_PORT == 465,
    auth: {
        user: process.env.MAIL_USER,
        pass: process.env.MAIL_PASS
    }
});

async function sendVerificationEmail(userEmail, username, code) {
    const emailHtml = generateVerificationEmail(username, code);
    try {
        await transporter.sendMail({
            from: '"MÁV AI Prototípus" <' + process.env.MAIL_USER + '>',
            to: userEmail,
            subject: 'Sikeres regisztráció - Erősítsd meg a fiókodat',
            html: emailHtml
        });
        console.log(`Megerősítő email elküldve: ${userEmail}`);
    } catch (error) {
        console.error('Megerősítő email küldési hiba:', error);
        throw error;
    }
}

async function sendPasswordResetEmail(userEmail, username, code) {
    const emailHtml = generatePasswordResetEmail(username, code);
    try {
        await transporter.sendMail({
            from: '"MÁV AI Prototípus" <' + process.env.MAIL_USER + '>',
            to: userEmail,
            subject: 'Jelszó-visszaállítási kód',
            html: emailHtml
        });
        console.log(`Jelszó-visszaállító email elküldve: ${userEmail}`);
    } catch (error) {
        console.error('Jelszó-visszaállító email küldési hiba:', error);
        throw error;
    }
}

module.exports = {
    sendVerificationEmail,
    sendPasswordResetEmail
};