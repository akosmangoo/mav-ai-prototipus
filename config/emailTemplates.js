// Fájl: config/emailTemplates.js (JAVÍTOTT)
const brandColor = '#36adcf';

const emailWrapper = (title, content) => {
    return `<!DOCTYPE html>
<html lang="hu">
<head>
    <meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
    <style>
        body { margin: 0; padding: 0; font-family: Arial, sans-serif; background-color: #f4f4f4; }
        .container { max-width: 600px; margin: 20px auto; background-color: #ffffff; padding: 20px; border-radius: 8px; box-shadow: 0 4px 8px rgba(0,0,0,0.1); }
        .header { text-align: center; padding-bottom: 20px; border-bottom: 1px solid #eeeeee; }
        .content { padding: 20px 0; font-size: 16px; line-height: 1.6; color: #333333; }
        .content h1 { color: ${brandColor}; }
        .code { text-align:center; letter-spacing: 5px; background-color:#f0f0f0; padding: 15px; border-radius: 8px; font-size: 24px; font-weight: bold; }
        .footer { text-align: center; font-size: 12px; color: #888888; padding-top: 20px; border-top: 1px solid #eeeeee; }
        a { color: ${brandColor}; }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <a href="https://localhost:3000" target="_blank" style="font-size: 28px; font-weight: 700; font-family: 'Montserrat', Arial, sans-serif; color: ${brandColor}; text-decoration: none;">
                MÁV AI Prototípus
            </a>
        </div>
        <div class="content">${content}</div>
        <div class="footer">
            <p>© ${new Date().getFullYear()} MÁV AI Prototípus. Minden jog fenntartva.</p>
            <p>Ez egy automatikus email, kérjük, ne válaszolj rá.</p>
        </div>
    </div>
</body>
</html>
`;
};

const generateVerificationEmail = (username, code) => {
    const content = `
        <h1>Már majdnem kész!</h1>
        <p>Szia ${username}!</p>
        <p>Köszönjük, hogy regisztráltál a MÁV AI Prototípus oldalán. A fiókod aktiválásához add meg az alábbi 6-jegyű kódot a weboldalon.</p>
        <p>A kód 1 órán keresztül érvényes.</p>
        <h2 class="code">${code}</h2>
        <p>Üdvözlettel,<br>A Fejlesztő Csapat</p>
    `;
    return emailWrapper('Fiók Megerősítése', content);
};

const generatePasswordResetEmail = (username, code) => {
    const content = `
        <h1>Jelszó-visszaállítási Kérelem</h1>
        <p>Szia ${username}!</p>
        <p>Kérelmet kaptunk a fiókod jelsavának visszaállítására. A folytatáshoz add meg az alábbi 6-jegyű kódot a weboldalon.</p>
        <p>A kód 1 órán keresztül érvényes.</p>
        <h2 class="code">${code}</h2>
        <p>Ha nem te kérted a jelszó-visszaállítást, egyszerűen hagyd figyelmen kívül ezt az e-mailt.</p>
        <p>Üdvözlettel,<br>A Fejlesztő Csapat</p>
    `;
    return emailWrapper('Jelszó-visszaállítás', content);
};

module.exports = {
    generateVerificationEmail,
    generatePasswordResetEmail
};