# MÁV AI Prototípus – Vasúti utastájékoztató és késéskövető webalkalmazás

Szakdolgozati projekt (SZTE, Gazdaságinformatikus BSc, 2026)  
Készítette: Mangó Ferenc Ákos

## Miről szól?
A MÁV AI Prototípus egy Node.js és Express alapú webes alkalmazás, amivel élőben követhetők a vonatok egy térképes felületen, emellett helyi GTFS menetrendi keresőt és közösségi utasjelentéseket is kezel. Ha a külső élő vonatadat-forrás éppen nem válaszol, az alkalmazás a betöltött GTFS menetrendből számolja ki a járatok becsült pozícióját, így a térkép akkor is használható marad.

## Főbb részek
- **Élő térkép (Leaflet + Socket.io):** a járatok késés szerint színezve jelennek meg, és újratöltés nélkül frissülnek.
- **Menetrendkereső (SQLite + GTFS):** állomáskeresés, közvetlen és átszállásos útvonalak listázása, megállók lenyitása.
- **Utasjelentések:** bejelentkezett felhasználók jelezhetik a zsúfoltságot, klímát vagy egyéb problémákat, amiért pontokat kapnak.
- **Vagonka asszisztens:** szöveges kérdések alapján kikeresi az aktuális járat- és késési adatokat.

## Indítás
1. Csomagok telepítése: `npm install`
2. A `.env` fájl kitöltése a `.env.example` alapján.
3. Indítás: `node app.js` (vagy a vezérlőpult indítófájljával), majd megnyitás böngészőben a `http://localhost:3000` címen.