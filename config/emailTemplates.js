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
        .code { text-align: center; letter-spacing: 5px; background-color: #f0f0f0; padding: 15px; border-radius: 8px; font-size: 24px; font-weight: bold; }
        .footer { text-align: center; font-size: 12px; color: #888888; padding-top: 20px; border-top: 1px solid #eeeeee; }
        a { color: ${brandColor}; }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <a href="http://localhost:3000" target="_blank" style="font-size: 28px; font-weight: 700; color: ${brandColor}; text-decoration: none;">
                MÁV AI Prototípus
            </a>
        </div>
        <div class="content">${content}</div>
        <div class="footer">
            <p>© ${new Date().getFullYear()} MÁV AI Prototípus - szakdolgozat projekt.</p>
            <p>Automatikus üzenet, ne válaszolj rá.</p>
        </div>
    </div>
</body>
</html>
`;
};

const generateVerificationEmail = (username, code) => {
    const content = `
        <h1>Már majdnem kész</h1>
        <p>Szia ${username}!</p>
        <p>A fiókod aktiválásához írd be az alábbi 6 jegyű kódot az oldalon.</p>
        <p>A kód 1 óráig érvényes.</p>
        <h2 class="code">${code}</h2>
        <p>Üdv,<br>Mangó Ferenc Ákos</p>
    `;
    return emailWrapper('Fiók megerősítése', content);
};

const generatePasswordResetEmail = (username, code) => {
    const content = `
        <h1>Jelszó-visszaállítás</h1>
        <p>Szia ${username}!</p>
        <p>Kérelmet kaptunk a fiókod jelszavának visszaállítására. Add meg az alábbi 6 jegyű kódot az oldalon.</p>
        <p>A kód 1 óráig érvényes.</p>
        <h2 class="code">${code}</h2>
        <p>Ha nem te kérted, hagyd figyelmen kívül ezt a levelet.</p>
        <p>Üdv,<br>Mangó Ferenc Ákos</p>
    `;
    return emailWrapper('Jelszó-visszaállítás', content);
};

module.exports = {
    generateVerificationEmail,
    generatePasswordResetEmail
};