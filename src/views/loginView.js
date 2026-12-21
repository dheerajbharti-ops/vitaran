// ============================================================================
// / — MINIMALIST APPLE SIGN-IN SCREEN (NON-LEAKY)
// Mobile + Password sign-in ONLY • Password Reset to Default (Approved by Mgr/Agency Head)
// ============================================================================
import { api } from '../lib/api.js';
import { ROLE_META } from '../data/areas.js';
import { escapeHtml } from '../lib/crypto.js';
import { getTheme, toggleTheme } from '../lib/theme.js';
import { bindLangSwitch, renderLangSwitchHtml, t } from '../lib/i18n.js';
import { showToast } from '../components/layout.js';
import { confirmDestructiveAction } from '../components/confirmDestructive.js';
import { icon } from '../components/icons.js';

const DEMO_ACCOUNTS =
  import.meta.env.DEV || import.meta.env.VITE_DEMO_MODE === 'true'
    ? [
        { label: 'Executive Director (Executive View)', mobile: '9845000091' },
        { label: 'Board Chair (Executive View)', mobile: '9845000092' },
        { label: 'Platform Admin / Agency Head (Shared: 9845000001)', mobile: '9845000001' },
        { label: 'Manager', mobile: '9845000002' },
        { label: 'Supervisor', mobile: '9845000003' },
        { label: 'Godown Keeper', mobile: '9845000004' },
        { label: 'Driver Ramesh', mobile: '9845000005' },
        { label: 'Billing Clerk', mobile: '9845000008' },
        { label: 'Accounts', mobile: '9845000009' },
        { label: 'Archived Ex-Driver (Lockout Test)', mobile: '9845000099' },
      ]
    : [];

const LOGIN_LOGO_ASSET_MAP = {
  'concept-1': '/logos/emblem-1.svg',
  'concept-2': '/logos/emblem-2.svg',
  'concept-3': '/logos/emblem-3.svg',
  'emblem-1': '/logos/emblem-1.svg',
  'emblem-2': '/logos/emblem-2.svg',
  'emblem-3': '/logos/emblem-3.svg',
};

function resolveLoginBrandLogo(logoId) {
  const key = String(logoId || '').trim();
  return LOGIN_LOGO_ASSET_MAP[key] || '/vitaran-logo.svg';
}

export function renderLoginView(onNavigate) {
  const app = document.getElementById('app');
  let showPin = false;
  let lastMobile = '';
  let viewMode = 'sign_in'; // 'sign_in' | 'request_reset'
  let resetSubmittedMsg = '';
  let brand = {
    title: 'Vitaran',
    subtitle: 'LPG Agency Operations Portal',
    logoSrc: '/vitaran-logo.svg',
    logoAlt: 'Vitaran Portal Emblem',
  };

  const applyBrandToDom = () => {
    const imgEl = app.querySelector('#login-brand-logo');
    const titleEl = app.querySelector('#login-brand-title');
    const subEl = app.querySelector('#login-brand-subtitle');
    if (imgEl) {
      imgEl.src = brand.logoSrc;
      imgEl.alt = brand.logoAlt;
    }
    if (titleEl) titleEl.textContent = brand.title;
    if (subEl) subEl.textContent = brand.subtitle;
  };

  const render = () => {
    const curTheme = getTheme();
    app.innerHTML = `
      <div class="login-shell">
        <div class="login-card-minimal">
          <div class="login-minimal-head">
            ${renderLangSwitchHtml()}
            <button type="button" class="glass-icon-btn" id="login-theme-btn" aria-label="${escapeHtml(curTheme === 'dark' ? t('theme_light') : t('theme_dark'))}" title="${escapeHtml(curTheme === 'dark' ? t('theme_light') : t('theme_dark'))}">
              ${icon(curTheme === 'dark' ? 'sun' : 'moon', 16)}
            </button>
          </div>

          <div class="login-minimal-brand">
            <img id="login-brand-logo" src="${escapeHtml(brand.logoSrc)}" alt="${escapeHtml(brand.logoAlt)}" />
            <h1 id="login-brand-title">${escapeHtml(brand.title)}</h1>
            <p id="login-brand-subtitle">${escapeHtml(brand.subtitle)}</p>
          </div>

          ${
            viewMode === 'sign_in'
              ? `<form id="login-form">
                  <div class="form-row">
                    <label class="form-label" for="login-mobile">${escapeHtml(t('mobile_label'))}</label>
                    <input class="input" id="login-mobile" type="tel" inputmode="numeric" maxlength="10" pattern="[6-9][0-9]{9}" value="${escapeHtml(lastMobile)}" required placeholder="10-digit mobile number" autocomplete="username" />
                  </div>
                  <div class="form-row">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;">
                      <label class="form-label" for="login-pin" style="margin-bottom:0;">${escapeHtml(t('pin_label'))}</label>
                      <button type="button" class="btn btn-sm btn-outline" id="btn-toggle-pin" style="min-height:26px;font-size:11.5px;padding:2px 8px;">
                        ${icon('eye', 13)} <span>${escapeHtml(t('show_pin'))}</span>
                      </button>
                    </div>
                    <input class="input" id="login-pin" type="${showPin ? 'text' : 'password'}" minlength="6" required placeholder="Enter your password" autocomplete="current-password" />
                  </div>
                  <div id="login-error" style="color:var(--red-700);font-size:12.5px;font-weight:500;margin-bottom:10px;display:none;"></div>
                  <button type="submit" class="btn btn-primary btn-block" id="login-submit-btn">
                    <span>${escapeHtml(t('sign_in_btn'))}</span>
                  </button>
                  <div style="text-align:center;margin-top:14px;">
                    <button type="button" id="btn-goto-reset-req" style="background:none;border:none;color:var(--apple-blue);font-family:inherit;font-size:13px;font-weight:500;cursor:pointer;padding:4px 8px;">
                      ${escapeHtml(t('forgot_pin_link'))}
                    </button>
                  </div>
                </form>`
              : `<div id="reset-req-box">
                  <div style="margin-bottom:12px;">
                    <button type="button" id="btn-back-signin" style="background:none;border:none;color:var(--apple-blue);font-family:inherit;font-size:13px;font-weight:500;cursor:pointer;padding:0;display:inline-flex;align-items:center;gap:4px;">
                      ${icon('arrowLeft', 14)} <span>${escapeHtml(t('back_to_signin'))}</span>
                    </button>
                  </div>
                  <h2 style="margin:0 0 8px;font-size:16px;font-weight:600;color:var(--slate-900);">${escapeHtml(t('reset_pin_title'))}</h2>
                  <p style="margin:0 0 12px;font-size:12.5px;color:var(--slate-600);line-height:1.45;">
                    ${escapeHtml(t('reset_mgr_note'))}
                  </p>
                  ${
                    resetSubmittedMsg
                      ? `<div class="alert-banner INFO" id="reset-req-success" style="margin-bottom:12px;font-size:12.5px;background:var(--green-100);color:var(--green-700);border-color:var(--green-600);">
                          <div><strong>Request Submitted ✓</strong><br/>${escapeHtml(resetSubmittedMsg)}</div>
                        </div>`
                      : ''
                  }
                  <form id="default-reset-req-form">
                    <div class="form-row">
                      <label class="form-label" for="reset-req-mobile">${escapeHtml(t('mobile_label'))}</label>
                      <input class="input" id="reset-req-mobile" type="tel" inputmode="numeric" maxlength="10" pattern="[6-9][0-9]{9}" value="${escapeHtml(lastMobile)}" required placeholder="10-digit registered mobile" />
                    </div>
                    <div id="reset-req-error" style="color:var(--red-700);font-size:12.5px;font-weight:500;margin-bottom:10px;display:none;"></div>
                    <button type="submit" class="btn btn-primary btn-block" id="btn-submit-default-reset-req">${escapeHtml(t('reset_pin_btn'))}</button>
                  </form>
                </div>`
          }

          ${
            (import.meta.env.DEV || import.meta.env.VITE_DEMO_MODE === 'true') && api.isDemoMode()
              ? `<details class="demo-disclosure">
                  <summary>
                    <span>Demo Accounts Quick-Fill</span>
                    <span class="mode-pill demo">${escapeHtml(t('demo_mode'))}</span>
                  </summary>
                  <div style="margin-top:10px;display:flex;justify-content:flex-end;">
                    <button type="button" class="btn btn-sm btn-outline" id="btn-reset-demo">${escapeHtml(t('reset_demo'))}</button>
                  </div>
                  <div class="demo-quick-grid">
                    ${DEMO_ACCOUNTS.map(
                      (a, idx) =>
                        `<button type="button" class="tap-pill" style="min-height:36px;font-size:11.5px;padding:6px 9px;justify-content:flex-start;" data-demo-acc="${idx}">${escapeHtml(a.label)}</button>`
                    ).join('')}
                  </div>
                </details>`
              : ''
          }
        </div>
      </div>
    `;

    bindLangSwitch(app, () => render());

    app.querySelector('#login-theme-btn')?.addEventListener('click', () => {
      toggleTheme();
      render();
    });

    const doPinLogin = async (mob, pin) => {
      const errEl = app.querySelector('#login-error');
      if (errEl) errEl.style.display = 'none';
      try {
        const profile = await api.loginWithMobilePin(mob, pin);
        showToast(`Welcome, ${profile.full_name} (${ROLE_META[profile.role]?.label || profile.role})`);
        onNavigate(ROLE_META[profile.role]?.home && ROLE_META[profile.role]?.isExecutiveViewer ? ROLE_META[profile.role].home : '/home');
      } catch (err) {
        if (errEl) {
          errEl.textContent = err.message;
          errEl.style.display = 'block';
        }
      }
    };

    if (viewMode === 'sign_in') {
      app.querySelector('#btn-toggle-pin')?.addEventListener('click', () => {
        showPin = !showPin;
        const inp = app.querySelector('#login-pin');
        if (inp) inp.type = showPin ? 'text' : 'password';
      });
      app.querySelector('#btn-goto-reset-req')?.addEventListener('click', () => {
        lastMobile = app.querySelector('#login-mobile')?.value.trim() || lastMobile;
        resetSubmittedMsg = '';
        viewMode = 'request_reset';
        render();
      });
      app.querySelector('#login-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        doPinLogin(app.querySelector('#login-mobile').value, app.querySelector('#login-pin').value);
      });
    } else {
      app.querySelector('#btn-back-signin')?.addEventListener('click', () => {
        viewMode = 'sign_in';
        render();
      });
      app.querySelector('#default-reset-req-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = app.querySelector('#reset-req-error');
        if (errEl) errEl.style.display = 'none';
        const mobVal = app.querySelector('#reset-req-mobile').value.trim();
        lastMobile = mobVal;
        try {
          const res = await api.requestDefaultPasswordReset(mobVal);
          resetSubmittedMsg = res?.message || 'Reset request submitted. Inform Manager / Supervisor (or Agency Head / Platform Admin) to approve.';
          showToast('Reset request submitted!');
          render();
        } catch (err) {
          if (errEl) {
            errEl.textContent = err.message;
            errEl.style.display = 'block';
          }
        }
      });
    }

    if ((import.meta.env.DEV || import.meta.env.VITE_DEMO_MODE === 'true') && api.isDemoMode()) {
      app.querySelectorAll('[data-demo-acc]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const acc = DEMO_ACCOUNTS[Number(btn.getAttribute('data-demo-acc'))];
          if (viewMode !== 'sign_in') {
            viewMode = 'sign_in';
            render();
          }
          app.querySelector('#login-mobile').value = acc.mobile;
          const pinInput = app.querySelector('#login-pin');
          if (pinInput) {
            pinInput.value = '';
            pinInput.focus();
          }
        });
      });
      app.querySelector('#btn-reset-demo')?.addEventListener('click', async () => {
        const ok = await confirmDestructiveAction({
          title: 'Reset Demo Data?',
          warningText: 'This resets all trips, checklists, directives, staff photos, and changes back to factory defaults.',
          confirmLabel: 'Reset Demo Data',
          actionCode: 'RESET_DEMO_DB',
          targetSummary: { screen: 'login' },
        });
        if (!ok) return;
        api.resetDemo();
        resetSubmittedMsg = '';
        showToast('Demo data reset to clean daily state.', 'info');
        render();
      });
    }
  };

  render();

  api
    .getPublicAgencyBranding()
    .then((b) => {
      if (!b || b.setupCompleted !== true) return;
      const cleanName = String(b.agencyName || '').trim();
      if (!cleanName) return;
      brand = {
        title: cleanName,
        subtitle: String(b.distributorType || '').trim() || 'LPG Agency Operations Portal',
        logoSrc: resolveLoginBrandLogo(b.selectedLogo),
        logoAlt: `${cleanName} Emblem`,
      };
      applyBrandToDom();
    })
    .catch(() => null);
}
