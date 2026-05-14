const API_BASE = 'http://localhost:5000/api';

// =====================================================
// AUTH UTILITIES
// =====================================================
function checkAuth() {
    const userRole = localStorage.getItem('rideflow_role');
    const userId = localStorage.getItem('rideflow_user_id');
    const onLogin = window.location.pathname.endsWith('index.html')
        || window.location.pathname.endsWith('/');
    if ((!userRole || !userId) && !onLogin) {
        window.location.href = 'index.html';
    }
}

function logout() {
    localStorage.removeItem('rideflow_role');
    localStorage.removeItem('rideflow_user_id');
    localStorage.removeItem('rideflow_user_name');
    window.location.href = 'index.html';
}

function formatDate(dateString) {
    if (!dateString) return 'N/A';
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return 'N/A';
    return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatNumber(n) {
    return Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function populateGreeting() {
    const greetingEl = document.getElementById('userGreeting');
    if (greetingEl) {
        const name = localStorage.getItem('rideflow_user_name') || 'User';
        greetingEl.textContent = `Welcome, ${name}`;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    checkAuth();
    populateGreeting();
    ensureToastContainer();
});

// =====================================================
// TOAST NOTIFICATIONS
// =====================================================
function ensureToastContainer() {
    if (document.getElementById('toast-container')) return;
    const c = document.createElement('div');
    c.id = 'toast-container';
    c.className = 'fixed top-5 right-5 z-50 flex flex-col gap-2 pointer-events-none';
    document.body.appendChild(c);
}

function toast(message, type = 'info') {
    ensureToastContainer();
    const c = document.getElementById('toast-container');
    const colors = {
        success: 'bg-emerald-500/95 text-white border-emerald-400',
        error:   'bg-rose-500/95 text-white border-rose-400',
        warn:    'bg-amber-500/95 text-white border-amber-400',
        info:    'bg-slate-800/95 text-white border-slate-600'
    };
    const icons = {
        success: 'fa-circle-check',
        error:   'fa-circle-exclamation',
        warn:    'fa-triangle-exclamation',
        info:    'fa-circle-info'
    };
    const el = document.createElement('div');
    el.className = `pointer-events-auto px-4 py-3 rounded-xl shadow-lg border text-sm flex items-center gap-3 ` +
                   `min-w-[260px] max-w-sm transform transition-all duration-300 translate-x-6 opacity-0 ${colors[type]}`;
    el.innerHTML = `<i class="fa-solid ${icons[type]} text-base"></i><span class="flex-1">${message}</span>` +
                   `<button class="text-white/80 hover:text-white"><i class="fa-solid fa-xmark"></i></button>`;
    c.appendChild(el);
    requestAnimationFrame(() => {
        el.classList.remove('translate-x-6', 'opacity-0');
    });
    const close = () => {
        el.classList.add('translate-x-6', 'opacity-0');
        setTimeout(() => el.remove(), 300);
    };
    el.querySelector('button').onclick = close;
    setTimeout(close, 4000);
}

// Confirmation modal — replaces window.confirm with a styled dialog
function confirmAction(message, { okLabel = 'Confirm', okClass = 'bg-rose-500 hover:bg-rose-400', icon = 'fa-triangle-exclamation' } = {}) {
    return new Promise(resolve => {
        const wrap = document.createElement('div');
        wrap.className = 'fixed inset-0 z-50 flex items-center justify-center p-4';
        wrap.style.background = 'rgba(0,0,0,0.55)';
        wrap.style.backdropFilter = 'blur(4px)';
        wrap.innerHTML = `
            <div class="rounded-2xl w-full max-w-sm p-6 border border-white/10 shadow-2xl"
                 style="background: rgba(15,23,42,0.92); backdrop-filter: blur(10px); color: #f1f5f9;">
                <div class="flex items-center gap-3 mb-3">
                    <div class="w-10 h-10 rounded-full bg-amber-500/30 flex items-center justify-center">
                        <i class="fa-solid ${icon} text-amber-300"></i>
                    </div>
                    <h3 class="font-bold text-lg">Confirm</h3>
                </div>
                <p class="text-sm text-slate-300 mb-5">${message}</p>
                <div class="flex gap-2 justify-end">
                    <button data-act="cancel" class="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm">Cancel</button>
                    <button data-act="ok" class="px-4 py-2 rounded-lg ${okClass} text-white font-semibold text-sm">${okLabel}</button>
                </div>
            </div>`;
        document.body.appendChild(wrap);
        const finish = (v) => { wrap.remove(); resolve(v); };
        wrap.addEventListener('click', e => { if (e.target === wrap) finish(false); });
        wrap.querySelector('[data-act="cancel"]').onclick = () => finish(false);
        wrap.querySelector('[data-act="ok"]').onclick = () => finish(true);
        document.addEventListener('keydown', function esc(e) {
            if (e.key === 'Escape') { document.removeEventListener('keydown', esc); finish(false); }
        });
    });
}

// Helper to attach backdrop-click + ESC dismiss to existing modals
function bindModalDismiss(modalEl, closeFn) {
    modalEl.addEventListener('click', e => { if (e.target === modalEl) closeFn(); });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !modalEl.classList.contains('hidden')) closeFn();
    });
}

// =====================================================
// LOGIN
// =====================================================
const dummyCreds = {
    'Rider':  { email: 'rider@gmail.com',     pass: 'hash456' },
    'Driver': { email: 'driver@yahoo.com',    pass: 'hash789' },
    'Admin':  { email: 'admin@rideflow.com',  pass: 'hash123' }
};

function autofillLogin() {
    const role = document.getElementById('role').value;
    if (role && dummyCreds[role]) {
        document.getElementById('email').value = dummyCreds[role].email;
        document.getElementById('password').value = dummyCreds[role].pass;
        const err = document.getElementById('loginError');
        if (err) err.classList.add('hidden');
    }
}

async function handleLogin(e) {
    if (e) e.preventDefault();

    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    const btn = document.getElementById('loginBtn');
    const errorBox = document.getElementById('loginError');
    const errorText = document.getElementById('loginErrorText');

    errorBox.classList.add('hidden');

    const originalBtnHtml = btn.innerHTML;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Logging in...';
    btn.disabled = true;

    try {
        const response = await fetch(`${API_BASE}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });

        const data = await response.json();

        if (response.ok && data.success) {
            localStorage.setItem('rideflow_role', data.role);
            localStorage.setItem('rideflow_user_id', data.user_id);
            localStorage.setItem('rideflow_user_name', data.name || 'User');

            btn.innerHTML = '<i class="fa-solid fa-check"></i> Redirecting...';
            setTimeout(() => {
                window.location.href = `${data.role.toLowerCase()}.html`;
            }, 400);
        } else {
            errorText.textContent = data.message || data.error || 'Invalid credentials';
            errorBox.classList.remove('hidden');
            btn.innerHTML = originalBtnHtml;
            btn.disabled = false;
        }
    } catch (err) {
        console.error(err);
        errorText.textContent = 'Server connection failed. Is the backend running?';
        errorBox.classList.remove('hidden');
        btn.innerHTML = originalBtnHtml;
        btn.disabled = false;
    }
}
