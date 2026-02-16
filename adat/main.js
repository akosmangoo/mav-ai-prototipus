// Fájl: public/js/main.js
// Kódolási hibák javítva

console.log("main.js betöltve");
document.addEventListener('DOMContentLoaded', () => {
    
    // --- JELSZÓ MEGJELENÍTÉSE LOGIKA ---
    const togglePasswordButtons = document.querySelectorAll('.toggle-password');
    // SVG ikonok helyett egyszerű szöveg
    togglePasswordButtons.forEach(button => {
        button.innerHTML = '👀'; // Kezdő állapot (szem becsukva)
        button.addEventListener('click', function () {
            const passwordInput = this.parentElement.querySelector('input'); // Megkeresi az inputot a wrapper-ön belül
            if (passwordInput.type === 'password') {
                passwordInput.type = 'text';
                this.innerHTML = '🙈'; // Szem nyitva
            } else {
                passwordInput.type = 'password';
                this.innerHTML = '👀'; // Szem becsukva
            }
        });
    });

    // --- HAMBURGER MENÜ LOGIKA ---
    const hamburgerButton = document.querySelector('.hamburger-button');
    const navMenu = document.querySelector('.nav-menu');
    const body = document.body;

    if (hamburgerButton && navMenu) {
        hamburgerButton.addEventListener('click', () => {
            hamburgerButton.classList.toggle('active');
            navMenu.classList.toggle('active');
            
            // Görgetés letiltása/engedélyezése
            if (navMenu.classList.contains('active')) {
                body.style.overflow = 'hidden';
            } else {
                body.style.overflow = '';
            }
        });
        // Menü bezárása, ha egy linkre kattintunk (mobil nézetben)
        const navLinks = document.querySelectorAll('.nav-menu a');
        navLinks.forEach(link => {
            link.addEventListener('click', () => {
                if (navMenu.classList.contains('active')) {
                    hamburgerButton.classList.remove('active');
                    navMenu.classList.remove('active');
                    body.style.overflow = '';
                }
            });
        });
    }
});


// ÚJ KÓD KEZDETE: Chatbot kliens oldali logika
// ÚJ KÓD KEZDETE: Chatbot kliens oldali logika (MODERN VERZIÓ)

document.addEventListener('DOMContentLoaded', () => {
    
    // Elemek
    const toggleBtn = document.getElementById('chat-toggle-btn');
    const closeBtn = document.getElementById('chat-close-btn');
    const chatWidget = document.getElementById('chat-widget');
    
    const sendButton = document.getElementById('chat-send-button');
    const inputField = document.getElementById('chat-input-field');
    const messagesContainer = document.getElementById('chat-messages');

    // 1. Nyitás / Zárás logika
    if (toggleBtn && chatWidget) {
        toggleBtn.addEventListener('click', () => {
            chatWidget.classList.toggle('active');
            // Ha kinyílik, fókuszáljunk az inputra
            if (chatWidget.classList.contains('active')) {
                inputField.focus();
            }
        });
    }

    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            chatWidget.classList.remove('active');
        });
    }

    // 2. Üzenetküldés logika
    if (sendButton && inputField) {
        sendButton.addEventListener('click', sendMessage);

        inputField.addEventListener('keyup', (event) => {
            if (event.key === 'Enter') {
                sendMessage();
            }
        });
    }

    async function sendMessage() {
        const messageText = inputField.value;
        if (messageText.trim() === '') return;

        // Saját üzenet megjelenítése
        addMessageToChat(messageText, 'user');
        inputField.value = '';

        // Betöltés jelzése (opcionális, de szép lenne)
        // addMessageToChat('...', 'bot'); 

        try {
            const response = await fetch('/api/chatbot', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: messageText })
            });
            const data = await response.json();
            
            // Válasz megjelenítése
            addMessageToChat(data.reply, 'bot');

        } catch (error) {
            console.error('Chatbot hiba:', error);
            addMessageToChat('Bocsánat, most nem érem el a szervert. 😔', 'bot');
        }
    }

    function addMessageToChat(text, sender) {
        const row = document.createElement('div');
        row.classList.add('message-row');
        row.classList.add(sender); // 'user' vagy 'bot'

        const bubble = document.createElement('div');
        bubble.classList.add('message-bubble');
        
        // Sortörések kezelése a válaszban
        bubble.innerHTML = text.replace(/\n/g, '<br>');

        row.appendChild(bubble);
        messagesContainer.appendChild(row);
        
        // Görgetés az aljára
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }
});
// ÚJ KÓD VÉGE