// Fájl: public/js/map.js (MODERN DESIGN VERZIÓ)

document.addEventListener('DOMContentLoaded', () => {
    const mapElement = document.getElementById('map');
    if (!mapElement) return;

    // --- 1. TÉRKÉP INICIALIZÁLÁSA (MODERN STÍLUS) ---
    
    // Fókusz: Magyarország közepe
    const map = L.map('map').setView([47.1625, 19.5033], 8); 

    // RÉGI OSM HELYETT -> CartoDB Voyager (Profi, letisztult)
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
        subdomains: 'abcd',
        maxZoom: 20
    }).addTo(map);

    // --- SOCKET.IO ---
    const socket = io();
    let trainMarkers = new Map();

    // --- 2. MODERN "PÖTTY" IKON GENERÁTOR ---
    function getTrainDotIcon(delay) {
        let colorClass = 'bg-green'; // Alap: Pontos

        if (delay >= 5 && delay < 20) {
            colorClass = 'bg-yellow';
        } else if (delay >= 20 && delay < 60) {
            colorClass = 'bg-orange';
        } else if (delay >= 60) {
            colorClass = 'bg-red';
        }

        // Nem emojit adunk vissza, hanem egy üres, stílusozott div-et
        return L.divIcon({
            className: `train-dot-marker ${colorClass}`,
            iconSize: [14, 14], // A CSS-ben lévő méret
            iconAnchor: [7, 7], // Középre igazítás (méret fele)
            popupAnchor: [0, -10] // Popup kicsit feljebb
        });
    }

    // --- 3. FRISSÍTÉS ---
    socket.on('allTrainsUpdate', (trains) => {
        const receivedTrainIds = new Set();
        
        trains.forEach(train => {
            const trainId = train.id;
            receivedTrainIds.add(trainId);
            const newPos = [train.position[0], train.position[1]];
            const newIcon = getTrainDotIcon(train.predictedDelay);

            if (trainMarkers.has(trainId)) {
                // Meglévő frissítése
                const marker = trainMarkers.get(trainId);
                
                // Animált mozgás (ha kicsi a távolság, a Leaflet alapból tudja, 
                // de itt most csak pozíciót állítunk)
                marker.setLatLng(newPos);
                marker.setPopupContent(createPopupContent(train));

                // Szín frissítése csak ha változott
                // (A className stringet hasonlítjuk össze)
                const currentClass = marker.options.icon.options.className;
                const newClass = newIcon.options.className;
                
                if (currentClass !== newClass) {
                    marker.setIcon(newIcon);
                }
            } else {
                // Új marker
                const marker = L.marker(newPos, { icon: newIcon })
                    .addTo(map)
                    .bindPopup(createPopupContent(train));
                
                trainMarkers.set(trainId, marker);
            }
        });

        // Törlés
        trainMarkers.forEach((marker, trainId) => {
            if (!receivedTrainIds.has(trainId)) {
                map.removeLayer(marker);
                trainMarkers.delete(trainId);
            }
        });
    });

    function createPopupContent(train) {
        let delayClass = 'delay-green-text';
        if (train.predictedDelay >= 5 && train.predictedDelay < 20) delayClass = 'delay-yellow-text';
        else if (train.predictedDelay >= 20 && train.predictedDelay < 60) delayClass = 'delay-orange-text';
        else if (train.predictedDelay >= 60) delayClass = 'delay-red-text';

        return `
            <div class="train-popup-content">
                <h3>${train.name}</h3>
                <ul class="popup-info-list">
                    <li><strong>Célállomás:</strong> ${train.relation}</li>
                    <li><strong>Késés:</strong> <strong class="${delayClass}">${train.predictedDelay} perc</strong></li>
                    <li><strong>Sebesség:</strong> ${Math.round(train.speed)} km/h</li>
                </ul>
                <a href="/vonat/${train.id}" class="popup-details-btn">Részletek...</a>
            </div>
        `;
    }
});