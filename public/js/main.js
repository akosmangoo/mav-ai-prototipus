document.addEventListener('DOMContentLoaded', () => {
    // sötét mód kapcsoló
    const themeToggleBtn = document.getElementById('theme-toggle');
    const body = document.body;

    function updateThemeIcon() {
        if (!themeToggleBtn) return;
        const isDark = body.classList.contains('dark-mode');
        themeToggleBtn.innerHTML = isDark
            ? '<i class="fas fa-sun" style="color: #f1c40f;"></i>'
            : '<i class="fas fa-moon"></i>';
    }

    updateThemeIcon();

    if (themeToggleBtn) {
        themeToggleBtn.addEventListener('click', () => {
            body.classList.toggle('dark-mode');
            const isDark = body.classList.contains('dark-mode');
            localStorage.setItem('theme', isDark ? 'dark' : 'light');
            updateThemeIcon();
        });
    }

    // jelszó megjelenítése / elrejtése
    const togglePasswordButtons = document.querySelectorAll('.toggle-password');
    togglePasswordButtons.forEach(button => {
        button.innerHTML = '<i class="fas fa-eye"></i>';
        button.addEventListener('click', function () {
            const passwordInput = this.parentElement.querySelector('input');
            if (!passwordInput) return;
            if (passwordInput.type === 'password') {
                passwordInput.type = 'text';
                this.innerHTML = '<i class="fas fa-eye-slash"></i>';
            } else {
                passwordInput.type = 'password';
                this.innerHTML = '<i class="fas fa-eye"></i>';
            }
        });
    });

    // mobil hamburger menü
    const hamburgerButton = document.querySelector('.hamburger-button');
    const navMenu = document.querySelector('.nav-menu');

    if (hamburgerButton && navMenu) {
        hamburgerButton.addEventListener('click', () => {
            hamburgerButton.classList.toggle('active');
            navMenu.classList.toggle('active');
            body.style.overflow = navMenu.classList.contains('active') ? 'hidden' : '';
        });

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