/**
 * PathMonsterDB Authentication & Account Module
 *
 * - Create an account with just a username and a password.
 * - An e-mail address is optional: it is never verified and no mail is sent;
 *   it only lets the user sign in with their e-mail instead of the username.
 * - Sign in with username OR e-mail.
 * - Account view: add / change / remove the e-mail, change the password.
 */

(function () {
    'use strict';

    const TOKEN_KEY = 'pathgm_auth_token';
    const USER_KEY = 'pathgm_auth_user';

    const USERNAME_MIN = 3;
    const USERNAME_MAX = 30;
    const PASSWORD_MIN = 6;
    const USERNAME_RE = /^[A-Za-z0-9_\- .]+$/;
    const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

    const SVG = {
        user: '<svg class="auth-field-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>',
        lock: '<svg class="auth-field-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>',
        mail: '<svg class="auth-field-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"></rect><path d="m22 6-10 7L2 6"></path></svg>',
        id: '<svg class="auth-field-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"></path></svg>',
        gear: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>',
        logout: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>'
    };

    function pwdToggle(target) {
        return `<button type="button" class="auth-btn-pwd-toggle" data-target="${target}" title="Show/Hide Password" aria-label="Show password" data-ico="eye"></button>`;
    }

    class AuthManager {
        constructor() {
            this.token = localStorage.getItem(TOKEN_KEY) || '';
            this.user = null;
            try {
                const storedUser = localStorage.getItem(USER_KEY);
                if (storedUser) this.user = JSON.parse(storedUser);
            } catch (e) {
                this.user = null;
            }

            this.pendingAuthCallback = null;
            this.activeTab = 'login'; // 'login' | 'register' | 'account'

            this.init();
        }

        init() {
            document.addEventListener('DOMContentLoaded', () => {
                this.injectAuthModal();
                this.renderUserWidgets();
                this.verifySession();
            });

            // Close any open user dropdown on outside click (registered once)
            document.addEventListener('click', (e) => {
                if (!e.target.closest('.user-chip-dropdown')) {
                    document.querySelectorAll('.user-dropdown-menu.active').forEach(m => m.classList.remove('active'));
                }
            });
        }

        getToken() { return this.token; }
        getUser() { return this.user; }
        isAuthenticated() { return !!(this.token && this.user); }

        getAuthHeaders() {
            const headers = { 'Content-Type': 'application/json' };
            if (this.token) headers['Authorization'] = `Bearer ${this.token}`;
            return headers;
        }

        setSession(token, user) {
            if (token) {
                this.token = token;
                localStorage.setItem(TOKEN_KEY, this.token);
            }
            this.user = user;
            localStorage.setItem(USER_KEY, JSON.stringify(this.user));
            this.renderUserWidgets();
            this.notifyAuthChange();
        }

        async verifySession() {
            if (!this.token) {
                this.renderUserWidgets();
                return;
            }
            try {
                const res = await fetch('/api/auth/me', {
                    headers: { 'Authorization': `Bearer ${this.token}` }
                });
                if (res.ok) {
                    const data = await res.json();
                    if (data.status === 'ok' && data.user) {
                        this.setSession(null, data.user);
                        return;
                    }
                }
                // Token invalid or expired
                this.clearLocalSession();
            } catch (err) {
                console.warn('PathMonsterDB Auth verify failed, keeping cached credentials:', err);
                this.renderUserWidgets();
            }
        }

        clearLocalSession() {
            this.token = '';
            this.user = null;
            localStorage.removeItem(TOKEN_KEY);
            localStorage.removeItem(USER_KEY);
            this.renderUserWidgets();
            this.notifyAuthChange();
        }

        notifyAuthChange() {
            window.dispatchEvent(new CustomEvent('pathgm:auth', {
                detail: {
                    user: this.user,
                    token: this.token,
                    isAuthenticated: this.isAuthenticated()
                }
            }));
        }

        async _post(url, body, withAuth = false) {
            try {
                const res = await fetch(url, {
                    method: 'POST',
                    headers: withAuth ? this.getAuthHeaders() : { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body)
                });
                let data = {};
                try { data = await res.json(); } catch (e) { /* non-JSON error page */ }
                return { ok: res.ok && data.status === 'ok', status: res.status, data };
            } catch (err) {
                return { ok: false, status: 0, data: { message: 'Connection error: ' + err.message } };
            }
        }

        async register(username, password, passwordConfirm, email = '') {
            const payload = { username, password, password_confirm: passwordConfirm };
            if (email) payload.email = email;
            const r = await this._post('/api/auth/register', payload);
            if (r.ok) {
                this.setSession(r.data.token, r.data.user);
                return { success: true, message: r.data.message, user: r.data.user };
            }
            return { success: false, message: r.data.message || 'Registration failed.' };
        }

        /** identifier = username or e-mail address */
        async login(identifier, password) {
            const r = await this._post('/api/auth/login', { username: identifier, password });
            if (r.ok) {
                this.setSession(r.data.token, r.data.user);
                return { success: true, message: r.data.message, user: r.data.user };
            }
            return { success: false, message: r.data.message || 'Invalid username/e-mail or password.' };
        }

        /** changes = { email?, current_password?, new_password?, new_password_confirm? } */
        async updateAccount(changes) {
            if (!this.token) return { success: false, message: 'Please sign in first.' };
            const r = await this._post('/api/auth/account', changes, true);
            if (r.ok) {
                if (r.data.user) this.setSession(null, r.data.user);
                return { success: true, message: r.data.message, changed: r.data.changed || [] };
            }
            if (r.status === 401) this.clearLocalSession();
            return { success: false, message: r.data.message || 'Could not update account.' };
        }

        async logout() {
            if (this.token) {
                try {
                    await fetch('/api/auth/logout', {
                        method: 'POST',
                        headers: { 'Authorization': `Bearer ${this.token}` }
                    });
                } catch (e) {
                    console.warn('Logout API error:', e);
                }
            }
            this.clearLocalSession();
            this.closeModal();
            this.showToast('Logged out successfully.', 'info');
        }

        requireAuth(callback) {
            if (this.isAuthenticated()) {
                if (typeof callback === 'function') callback(this.user);
            } else {
                this.pendingAuthCallback = callback;
                this.openModal('login');
            }
        }

        // ==========================================
        // UI & Modal Presentation
        // ==========================================

        openModal(initialTab = 'login') {
            const modal = document.getElementById('pathgm-auth-modal');
            if (!modal) return;
            if (initialTab === 'account' && !this.isAuthenticated()) initialTab = 'login';

            this.switchTab(initialTab);
            modal.classList.add('active');
            modal.setAttribute('aria-hidden', 'false');

            setTimeout(() => {
                const sel = { login: '#auth-login-username', register: '#auth-reg-username', account: '#auth-acc-email' }[initialTab];
                const firstInput = modal.querySelector(sel);
                if (firstInput) firstInput.focus();
            }, 100);
        }

        openAccount() {
            this.openModal('account');
        }

        closeModal() {
            const modal = document.getElementById('pathgm-auth-modal');
            if (modal) {
                modal.classList.remove('active');
                modal.setAttribute('aria-hidden', 'true');
            }
            this.pendingAuthCallback = null;
        }

        switchTab(tab) {
            this.activeTab = tab;
            const modal = document.getElementById('pathgm-auth-modal');
            if (!modal) return;

            this.clearAlert();

            const isAccount = tab === 'account';
            modal.querySelector('#auth-tab-btn-login').classList.toggle('active', tab === 'login');
            modal.querySelector('#auth-tab-btn-register').classList.toggle('active', tab === 'register');
            modal.querySelector('.auth-tabs').style.display = isAccount ? 'none' : '';
            modal.querySelector('#auth-form-login').style.display = tab === 'login' ? 'block' : 'none';
            modal.querySelector('#auth-form-register').style.display = tab === 'register' ? 'block' : 'none';
            modal.querySelector('#auth-view-account').style.display = isAccount ? 'block' : 'none';
            modal.querySelector('#auth-btn-guest').style.display = isAccount ? 'none' : '';

            const title = modal.querySelector('.auth-modal-title');
            const subtitle = modal.querySelector('.auth-modal-subtitle');
            if (isAccount) {
                title.textContent = 'Account Settings';
                subtitle.textContent = 'Manage your sign-in e-mail and password.';
                this.fillAccountView();
            } else if (tab === 'register') {
                title.textContent = 'Create Account';
                subtitle.textContent = 'Only a username and a password are needed. No e-mail verification.';
            } else {
                title.textContent = 'PathMonsterDB Account';
                subtitle.textContent = 'Sign in to save and manage your custom monsters and spells.';
            }
        }

        fillAccountView() {
            const modal = document.getElementById('pathgm-auth-modal');
            if (!modal || !this.user) return;
            const name = this.user.username || 'GM';
            const email = this.user.email || '';
            modal.querySelector('#auth-acc-avatar').textContent = this.initials(name);
            modal.querySelector('#auth-acc-name').textContent = name;
            const emailLabel = modal.querySelector('#auth-acc-email-label');
            emailLabel.textContent = email || 'No e-mail linked';
            emailLabel.classList.toggle('is-empty', !email);
            modal.querySelector('#auth-acc-email').value = email;
            modal.querySelector('.auth-hidden-username').value = name;
            modal.querySelector('#auth-btn-acc-email-remove').style.display = email ? '' : 'none';
            ['#auth-acc-pwd-current', '#auth-acc-pwd-new', '#auth-acc-pwd-confirm'].forEach(s => {
                modal.querySelector(s).value = '';
            });
        }

        showAlert(message, type = 'error') {
            const alertBox = document.getElementById('auth-alert-box');
            if (!alertBox) return;
            alertBox.className = `auth-alert auth-alert-${type}`;
            alertBox.innerHTML = `
                <span class="auth-alert-icon" data-ico="${type === 'error' ? 'info' : 'check'}" aria-hidden="true"></span>
                <span class="auth-alert-text">${this.escapeHtml(message)}</span>
            `;
            alertBox.style.display = 'flex';
        }

        clearAlert() {
            const alertBox = document.getElementById('auth-alert-box');
            if (alertBox) {
                alertBox.style.display = 'none';
                alertBox.innerHTML = '';
            }
        }

        showToast(message, type = 'success') {
            let toast = document.getElementById('pathgm-toast');
            if (!toast) {
                toast = document.createElement('div');
                toast.id = 'pathgm-toast';
                toast.className = 'pathgm-toast';
                document.body.appendChild(toast);
            }
            toast.textContent = message;
            toast.className = `pathgm-toast show toast-${type}`;
            clearTimeout(this._toastTimer);
            this._toastTimer = setTimeout(() => {
                toast.className = 'pathgm-toast';
            }, 3500);
        }

        validateUsername(username) {
            if (!username) return 'Username is required.';
            if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) {
                return `Username must be ${USERNAME_MIN}-${USERNAME_MAX} characters.`;
            }
            if (!USERNAME_RE.test(username)) {
                return "Username may contain letters, numbers, spaces, '.', '_' and '-' only.";
            }
            return '';
        }

        injectAuthModal() {
            if (document.getElementById('pathgm-auth-modal')) return;

            const modalHtml = `
            <div id="pathgm-auth-modal" class="auth-modal-overlay" aria-hidden="true">
                <div class="auth-modal-card" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title">
                    <button type="button" class="auth-modal-close" id="auth-modal-close-btn" title="Close" aria-label="Close">&times;</button>

                    <div class="auth-modal-header">
                        <img src="../assets/logo-192.png" alt="PathMonsterDB Logo" class="auth-modal-logo">
                        <h2 class="auth-modal-title" id="auth-modal-title">PathMonsterDB Account</h2>
                        <p class="auth-modal-subtitle">Sign in to save and manage your custom monsters and spells.</p>
                    </div>

                    <div class="auth-tabs" role="tablist">
                        <button type="button" id="auth-tab-btn-login" class="auth-tab-btn active" role="tab">Sign In</button>
                        <button type="button" id="auth-tab-btn-register" class="auth-tab-btn" role="tab">Create Account</button>
                    </div>

                    <div id="auth-alert-box" class="auth-alert" role="alert" style="display: none;"></div>

                    <!-- LOGIN FORM -->
                    <form id="auth-form-login" class="auth-form" novalidate>
                        <div class="auth-field">
                            <label for="auth-login-username">Username or E-mail</label>
                            <div class="auth-input-wrapper">
                                ${SVG.user}
                                <input type="text" id="auth-login-username" placeholder="Your username or e-mail" autocomplete="username" autocapitalize="off" spellcheck="false">
                            </div>
                        </div>

                        <div class="auth-field">
                            <label for="auth-login-password">Password</label>
                            <div class="auth-input-wrapper">
                                ${SVG.lock}
                                <input type="password" id="auth-login-password" placeholder="Your password" autocomplete="current-password">
                                ${pwdToggle('auth-login-password')}
                            </div>
                        </div>

                        <button type="submit" id="auth-btn-login-submit" class="auth-btn-submit">
                            <span class="auth-btn-text">Sign In</span>
                            <span class="auth-btn-spinner" style="display: none;"></span>
                        </button>

                        <p class="auth-switch-hint">New here? <button type="button" class="auth-btn-inline" data-switch-tab="register">Create an account</button> &mdash; only a username and password.</p>
                    </form>

                    <!-- REGISTER FORM -->
                    <form id="auth-form-register" class="auth-form" style="display: none;" novalidate>
                        <div class="auth-field">
                            <label for="auth-reg-username">Username</label>
                            <div class="auth-input-wrapper">
                                ${SVG.user}
                                <input type="text" id="auth-reg-username" placeholder="e.g. DungeonMaster99" maxlength="${USERNAME_MAX}" autocomplete="username" autocapitalize="off" spellcheck="false">
                            </div>
                            <p class="auth-field-hint">${USERNAME_MIN}-${USERNAME_MAX} characters: letters, numbers, spaces, . _ -</p>
                        </div>

                        <div class="auth-field">
                            <label for="auth-reg-email">E-mail <span class="auth-optional-tag">Optional</span></label>
                            <div class="auth-input-wrapper">
                                ${SVG.mail}
                                <input type="email" id="auth-reg-email" placeholder="Leave empty if you prefer" maxlength="254" autocomplete="email" autocapitalize="off" spellcheck="false">
                            </div>
                            <p class="auth-field-hint">Not verified and no mail is sent. If added, you can also sign in with it.</p>
                        </div>

                        <div class="auth-field">
                            <label for="auth-reg-password">Password</label>
                            <div class="auth-input-wrapper">
                                ${SVG.lock}
                                <input type="password" id="auth-reg-password" placeholder="At least ${PASSWORD_MIN} characters" autocomplete="new-password">
                                ${pwdToggle('auth-reg-password')}
                            </div>
                        </div>

                        <div class="auth-field">
                            <label for="auth-reg-password-confirm">Confirm Password</label>
                            <div class="auth-input-wrapper">
                                ${SVG.lock}
                                <input type="password" id="auth-reg-password-confirm" placeholder="Re-enter your password" autocomplete="new-password">
                                ${pwdToggle('auth-reg-password-confirm')}
                            </div>
                            <p class="auth-field-hint auth-match-hint" id="auth-reg-match-hint"></p>
                        </div>

                        <button type="submit" id="auth-btn-reg-submit" class="auth-btn-submit auth-btn-submit-gold">
                            <span class="auth-btn-text">Create Account</span>
                            <span class="auth-btn-spinner" style="display: none;"></span>
                        </button>

                        <p class="auth-switch-hint">Already have an account? <button type="button" class="auth-btn-inline" data-switch-tab="login">Sign in</button></p>
                    </form>

                    <!-- ACCOUNT VIEW -->
                    <div id="auth-view-account" class="auth-account" style="display: none;">
                        <div class="auth-account-card">
                            <span class="auth-account-avatar" id="auth-acc-avatar">GM</span>
                            <div class="auth-account-meta">
                                <div class="auth-account-name" id="auth-acc-name"></div>
                                <div class="auth-account-email" id="auth-acc-email-label"></div>
                            </div>
                        </div>

                        <form id="auth-form-acc-email" class="auth-form auth-section" novalidate>
                            <h3 class="auth-section-title">Sign-in E-mail <span class="auth-optional-tag">Optional</span></h3>
                            <p class="auth-field-hint">Not verified. Lets you sign in with your e-mail as well as your username.</p>
                            <div class="auth-field">
                                <div class="auth-input-wrapper">
                                    ${SVG.mail}
                                    <input type="email" id="auth-acc-email" placeholder="name@example.com" maxlength="254" autocomplete="email" autocapitalize="off" spellcheck="false" aria-label="E-mail">
                                </div>
                            </div>
                            <div class="auth-btn-row">
                                <button type="submit" id="auth-btn-acc-email-save" class="auth-btn-secondary">
                                    <span class="auth-btn-text">Save E-mail</span>
                                    <span class="auth-btn-spinner" style="display: none;"></span>
                                </button>
                                <button type="button" id="auth-btn-acc-email-remove" class="auth-btn-ghost">Remove</button>
                            </div>
                        </form>

                        <form id="auth-form-acc-password" class="auth-form auth-section" novalidate>
                            <h3 class="auth-section-title">Change Password</h3>
                            <input type="text" class="auth-hidden-username" autocomplete="username" tabindex="-1" aria-hidden="true">
                            <div class="auth-field">
                                <label for="auth-acc-pwd-current">Current Password</label>
                                <div class="auth-input-wrapper">
                                    ${SVG.lock}
                                    <input type="password" id="auth-acc-pwd-current" autocomplete="current-password">
                                    ${pwdToggle('auth-acc-pwd-current')}
                                </div>
                            </div>
                            <div class="auth-field">
                                <label for="auth-acc-pwd-new">New Password</label>
                                <div class="auth-input-wrapper">
                                    ${SVG.lock}
                                    <input type="password" id="auth-acc-pwd-new" placeholder="At least ${PASSWORD_MIN} characters" autocomplete="new-password">
                                    ${pwdToggle('auth-acc-pwd-new')}
                                </div>
                            </div>
                            <div class="auth-field">
                                <label for="auth-acc-pwd-confirm">Confirm New Password</label>
                                <div class="auth-input-wrapper">
                                    ${SVG.lock}
                                    <input type="password" id="auth-acc-pwd-confirm" autocomplete="new-password">
                                    ${pwdToggle('auth-acc-pwd-confirm')}
                                </div>
                            </div>
                            <p class="auth-field-hint">Changing your password signs you out on other devices.</p>
                            <button type="submit" id="auth-btn-acc-pwd-save" class="auth-btn-secondary">
                                <span class="auth-btn-text">Update Password</span>
                                <span class="auth-btn-spinner" style="display: none;"></span>
                            </button>
                        </form>

                        <button type="button" id="auth-btn-acc-logout" class="auth-btn-logout">
                            ${SVG.logout}<span>Log Out</span>
                        </button>
                    </div>

                    <div class="auth-modal-footer">
                        <button type="button" id="auth-btn-guest" class="auth-btn-link">Continue as Guest</button>
                    </div>
                </div>
            </div>
            `;

            document.body.insertAdjacentHTML('beforeend', modalHtml);

            const $ = (id) => document.getElementById(id);
            const modal = $('pathgm-auth-modal');

            $('auth-modal-close-btn').addEventListener('click', () => this.closeModal());
            $('auth-btn-guest').addEventListener('click', () => this.closeModal());
            modal.addEventListener('click', (e) => {
                if (e.target === modal) this.closeModal();
            });
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && modal.classList.contains('active')) this.closeModal();
            });

            $('auth-tab-btn-login').addEventListener('click', () => this.switchTab('login'));
            $('auth-tab-btn-register').addEventListener('click', () => this.switchTab('register'));
            modal.querySelectorAll('[data-switch-tab]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const tab = btn.getAttribute('data-switch-tab');
                    this.switchTab(tab);
                    const first = $(tab === 'login' ? 'auth-login-username' : 'auth-reg-username');
                    if (first) first.focus();
                });
            });

            // Toggle password visibility
            modal.querySelectorAll('.auth-btn-pwd-toggle').forEach(btn => {
                btn.addEventListener('click', () => {
                    const input = $(btn.getAttribute('data-target'));
                    if (!input) return;
                    const show = input.type === 'password';
                    input.type = show ? 'text' : 'password';
                    btn.setAttribute('data-ico', show ? 'eye-off' : 'eye');
                    btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
                });
            });

            // Live "passwords match" hint on register
            const regPwd = $('auth-reg-password');
            const regConfirm = $('auth-reg-password-confirm');
            const matchHint = $('auth-reg-match-hint');
            const updateMatch = () => {
                if (!regConfirm.value) {
                    matchHint.textContent = '';
                    matchHint.className = 'auth-field-hint auth-match-hint';
                    return;
                }
                const ok = regPwd.value === regConfirm.value;
                matchHint.textContent = ok ? 'Passwords match.' : 'Passwords do not match yet.';
                matchHint.className = `auth-field-hint auth-match-hint ${ok ? 'is-ok' : 'is-bad'}`;
            };
            regPwd.addEventListener('input', updateMatch);
            regConfirm.addEventListener('input', updateMatch);

            const finishAuth = (res, welcome) => {
                this.showToast(welcome, 'success');
                const cb = this.pendingAuthCallback;
                this.closeModal();
                if (typeof cb === 'function') cb(res.user);
            };

            // Login submit
            $('auth-form-login').addEventListener('submit', async (e) => {
                e.preventDefault();
                const identifier = $('auth-login-username').value.trim();
                const password = $('auth-login-password').value;
                const submitBtn = $('auth-btn-login-submit');

                if (!identifier || !password) {
                    this.showAlert('Please enter your username (or e-mail) and password.');
                    return;
                }

                this.setButtonLoading(submitBtn, true);
                this.clearAlert();
                const res = await this.login(identifier, password);
                this.setButtonLoading(submitBtn, false);

                if (res.success) {
                    $('auth-login-password').value = '';
                    const name = (res.user && res.user.username) || identifier;
                    finishAuth(res, `Welcome back, ${name}!`);
                } else {
                    this.showAlert(res.message, 'error');
                }
            });

            // Register submit
            $('auth-form-register').addEventListener('submit', async (e) => {
                e.preventDefault();
                const username = $('auth-reg-username').value.trim();
                const email = $('auth-reg-email').value.trim();
                const password = regPwd.value;
                const passwordConfirm = regConfirm.value;
                const submitBtn = $('auth-btn-reg-submit');

                const userErr = this.validateUsername(username);
                if (userErr) return this.showAlert(userErr);
                if (email && !EMAIL_RE.test(email)) {
                    return this.showAlert('Please enter a valid e-mail address or leave the field empty.');
                }
                if (password.length < PASSWORD_MIN) {
                    return this.showAlert(`Password must be at least ${PASSWORD_MIN} characters.`);
                }
                if (password !== passwordConfirm) return this.showAlert('Passwords do not match.');

                this.setButtonLoading(submitBtn, true);
                this.clearAlert();
                const res = await this.register(username, password, passwordConfirm, email);
                this.setButtonLoading(submitBtn, false);

                if (res.success) {
                    regPwd.value = '';
                    regConfirm.value = '';
                    updateMatch();
                    const name = (res.user && res.user.username) || username;
                    finishAuth(res, `Account created. Welcome, ${name}!`);
                } else {
                    this.showAlert(res.message, 'error');
                }
            });

            // Account: save e-mail
            $('auth-form-acc-email').addEventListener('submit', async (e) => {
                e.preventDefault();
                const email = $('auth-acc-email').value.trim();
                if (email && !EMAIL_RE.test(email)) {
                    return this.showAlert('Please enter a valid e-mail address or leave the field empty.');
                }
                const btn = $('auth-btn-acc-email-save');
                this.setButtonLoading(btn, true);
                const res = await this.updateAccount({ email });
                this.setButtonLoading(btn, false);
                if (res.success) {
                    this.fillAccountView();
                    this.showAlert(email ? 'E-mail saved. You can now sign in with it.' : 'E-mail removed.', 'success');
                } else {
                    this.showAlert(res.message);
                }
            });

            // Account: remove e-mail
            $('auth-btn-acc-email-remove').addEventListener('click', async () => {
                const res = await this.updateAccount({ email: '' });
                if (res.success) {
                    this.fillAccountView();
                    this.showAlert('E-mail removed. Sign in with your username.', 'success');
                } else {
                    this.showAlert(res.message);
                }
            });

            // Account: change password
            $('auth-form-acc-password').addEventListener('submit', async (e) => {
                e.preventDefault();
                const current = $('auth-acc-pwd-current').value;
                const next = $('auth-acc-pwd-new').value;
                const confirm = $('auth-acc-pwd-confirm').value;
                if (!current) return this.showAlert('Please enter your current password.');
                if (next.length < PASSWORD_MIN) return this.showAlert(`New password must be at least ${PASSWORD_MIN} characters.`);
                if (next !== confirm) return this.showAlert('New passwords do not match.');

                const btn = $('auth-btn-acc-pwd-save');
                this.setButtonLoading(btn, true);
                const res = await this.updateAccount({
                    current_password: current,
                    new_password: next,
                    new_password_confirm: confirm
                });
                this.setButtonLoading(btn, false);
                if (res.success) {
                    this.fillAccountView();
                    this.showAlert('Password updated.', 'success');
                } else {
                    this.showAlert(res.message);
                }
            });

            $('auth-btn-acc-logout').addEventListener('click', () => this.logout());
        }

        setButtonLoading(button, isLoading) {
            if (!button) return;
            const textSpan = button.querySelector('.auth-btn-text');
            const spinnerSpan = button.querySelector('.auth-btn-spinner');
            button.disabled = !!isLoading;
            if (textSpan) textSpan.style.opacity = isLoading ? '0.5' : '1';
            if (spinnerSpan) spinnerSpan.style.display = isLoading ? 'inline-block' : 'none';
        }

        initials(name) {
            return String(name || 'GM')
                .split(/[\s._-]+/)
                .filter(Boolean)
                .map(n => n[0])
                .join('')
                .substring(0, 2)
                .toUpperCase() || 'GM';
        }

        renderUserWidgets() {
            // All user profile containers across index.html and database.html
            const containers = document.querySelectorAll('.user-profile-slot, #user-profile-container');

            containers.forEach(container => {
                if (this.isAuthenticated()) {
                    const displayName = this.user.username || this.user.name || 'GM';
                    const email = this.user.email || '';

                    container.innerHTML = `
                        <div class="user-chip-dropdown">
                            <button type="button" class="user-chip-btn" id="user-chip-toggle" aria-haspopup="true">
                                <span class="user-avatar-badge">${this.escapeHtml(this.initials(displayName))}</span>
                                <span class="user-name-label">${this.escapeHtml(displayName)}</span>
                                <svg class="user-dropdown-arrow" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg>
                            </button>
                            <div class="user-dropdown-menu" id="user-dropdown-menu">
                                <div class="user-dropdown-header">
                                    <div class="user-dropdown-name">${this.escapeHtml(displayName)}</div>
                                    ${email ? `<div class="user-dropdown-email">${this.escapeHtml(email)}</div>` : ''}
                                    <span class="user-role-tag">Game Master</span>
                                </div>
                                <div class="user-dropdown-divider"></div>
                                <button type="button" class="user-dropdown-item btn-account-action">
                                    ${SVG.gear}
                                    <span>Account Settings</span>
                                </button>
                                <button type="button" class="user-dropdown-item btn-logout-action">
                                    ${SVG.logout}
                                    <span>Logout</span>
                                </button>
                            </div>
                        </div>
                    `;

                    const toggleBtn = container.querySelector('.user-chip-btn');
                    const menu = container.querySelector('.user-dropdown-menu');
                    if (toggleBtn && menu) {
                        toggleBtn.addEventListener('click', (e) => {
                            e.stopPropagation();
                            menu.classList.toggle('active');
                        });
                    }
                    container.querySelector('.btn-account-action').addEventListener('click', () => {
                        if (menu) menu.classList.remove('active');
                        this.openAccount();
                    });
                    container.querySelector('.btn-logout-action').addEventListener('click', () => this.logout());
                } else {
                    container.innerHTML = `
                        <button type="button" class="btn-auth-trigger" id="btn-open-auth-modal" title="Sign In / Register">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                            <span>Sign In / Register</span>
                        </button>
                    `;
                    const btn = container.querySelector('.btn-auth-trigger');
                    if (btn) btn.addEventListener('click', () => this.openModal('login'));
                }
            });

            // Keep the account view in sync if it is open
            const modal = document.getElementById('pathgm-auth-modal');
            if (modal && this.activeTab === 'account' && modal.classList.contains('active')) {
                if (this.isAuthenticated()) this.fillAccountView();
                else this.switchTab('login');
            }
        }

        escapeHtml(str) {
            if (!str) return '';
            return String(str)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#039;');
        }
    }

    // Expose global instance
    const authInstance = new AuthManager();
    window.PathMonsterDBAuth = authInstance;
    window.PathGMAuth = authInstance;
})();
