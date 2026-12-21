// ============================================================================
// FIRST-DEPLOY WHITE-LABEL SETUP WIZARD & PENDING LOCKOUT VIEW
// Platform Admin (SUPERADMIN) configures agency identity, bottling plant,
// archive settings, zone labels, initial delivery pockets, and security
// baseline before operational launch. Non-admin users see a clean read-only
// holding screen until setup is completed.
// ============================================================================
import { api } from '../lib/api.js';
import { ROLE_META, VALID_LOGO_IDS } from '../data/areas.js';
import { escapeHtml, validateStrongPassword } from '../lib/crypto.js';
import { getTheme, toggleTheme } from '../lib/theme.js';
import { showToast } from '../components/layout.js';
import { icon } from '../components/icons.js';

const EMBLEM_META = {
  'concept-1': { src: '/logos/emblem-1.svg', label: 'Emblem 1: Circular Crest' },
  'concept-2': { src: '/logos/emblem-2.svg', label: 'Emblem 2: Shield Mark' },
  'concept-3': { src: '/logos/emblem-3.svg', label: 'Emblem 3: Modern Flame' },
  'emblem-1': { src: '/logos/emblem-1.svg', label: 'Emblem 1: Circular Crest' },
  'emblem-2': { src: '/logos/emblem-2.svg', label: 'Emblem 2: Shield Mark' },
  'emblem-3': { src: '/logos/emblem-3.svg', label: 'Emblem 3: Modern Flame' },
};

function resolveSafeEmblemSrc(logoId) {
  const key = String(logoId || '').trim();
  if (EMBLEM_META[key]?.src) return EMBLEM_META[key].src;
  if (/^[a-z0-9-]+$/i.test(key) && VALID_LOGO_IDS.includes(key)) {
    return `/logos/${key}.svg`;
  }
  return '/vitaran-logo.svg';
}

function getEmblemLabel(logoId, idx) {
  const key = String(logoId || '').trim();
  return EMBLEM_META[key]?.label || `Emblem ${idx + 1}`;
}

export function renderSetupPendingLockoutView(user, onNavigate) {
  const app = document.getElementById('app');
  if (!app) return;

  const render = () => {
    const curTheme = getTheme();
    const roleLabel = ROLE_META[user?.role]?.label || user?.role || 'Staff';
    app.innerHTML = `
      <div class="login-shell">
        <div class="card" style="width:100%;max-width:480px;padding:24px;">
          <div class="login-minimal-head" style="margin-bottom:14px;">
            <span class="badge badge-slate">${escapeHtml(roleLabel)}</span>
            <div style="display:flex;gap:8px;align-items:center;">
              <button type="button" class="glass-icon-btn" id="setup-lock-theme-btn" aria-label="Toggle Theme">
                ${icon(curTheme === 'dark' ? 'sun' : 'moon', 16)}
              </button>
              <button type="button" class="btn btn-sm btn-outline" id="setup-lock-signout-btn">Sign Out</button>
            </div>
          </div>

          <div class="login-minimal-brand" style="margin-bottom:16px;">
            <img src="/vitaran-logo.svg" alt="Vitaran Portal Emblem" />
            <h1 style="font-size:20px;">Initial Agency Setup Pending</h1>
            <p>Vitaran • LPG Agency Operations Portal</p>
          </div>

          <div class="alert-banner WARNING" role="status" style="margin-bottom:16px;padding:12px 14px;font-size:13px;">
            <div>
              <strong>Portal Not Yet Configured:</strong> Your Platform Admin is completing the initial agency configuration (agency identity, bottling plant, archive settings, and delivery zones). Operational access will open automatically as soon as setup is saved.
            </div>
          </div>

          <div class="info-strip" style="margin-bottom:16px;font-size:12.5px;flex-direction:column;align-items:flex-start;gap:4px;">
            <div><strong>Signed in as:</strong> ${escapeHtml(user?.full_name || 'Staff')}</div>
            <div style="color:var(--slate-600);">Role: ${escapeHtml(roleLabel)}</div>
          </div>

          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" id="setup-lock-refresh-btn" style="flex:1;min-width:140px;">Check Again</button>
            <button type="button" class="btn btn-outline" id="setup-lock-signout-footer-btn" style="flex:1;min-width:120px;">Sign Out</button>
          </div>
        </div>
      </div>
    `;

    app.querySelector('#setup-lock-theme-btn')?.addEventListener('click', () => {
      toggleTheme();
      render();
    });

    const handleSignOut = async () => {
      await api.logout();
      onNavigate('/');
    };
    app.querySelector('#setup-lock-signout-btn')?.addEventListener('click', handleSignOut);
    app.querySelector('#setup-lock-signout-footer-btn')?.addEventListener('click', handleSignOut);

    app.querySelector('#setup-lock-refresh-btn')?.addEventListener('click', () => {
      onNavigate('/home');
    });
  };

  render();
}

export async function renderFirstDeploySetupWizardView(user, existingConfig, onNavigate) {
  const app = document.getElementById('app');
  if (!app) return;

  const cfg = existingConfig && typeof existingConfig === 'object' ? existingConfig : {};
  const isRerun = cfg.setupCompleted === true;
  const initialAreas = Array.isArray(cfg.areas)
    ? cfg.areas
        .map((a, idx) => ({
          code: Number(a?.code) || idx + 1,
          zone: String(a?.zone || 'EAST').trim().toUpperCase() === 'WEST' ? 'WEST' : 'EAST',
          name: String(a?.name || '').trim(),
        }))
        .filter((a) => a.name)
    : [];

  const state = {
    step: 1, // 1 | 2 | 3 | 4
    agencyName: String(cfg.agencyName || '').trim(),
    shortCode: String(cfg.shortCode || '').trim().toUpperCase().slice(0, 8),
    distributorType: String(cfg.distributorType || 'LPG Distributorship').trim() || 'LPG Distributorship',
    sapCode: String(cfg.sapCode || '').trim(),
    activeConsumers: cfg.activeConsumers !== undefined && cfg.activeConsumers !== null ? String(cfg.activeConsumers) : '',
    address: String(cfg.address || '').trim(),
    emergencyHelpline: String(cfg.emergencyHelpline || '1906').trim() || '1906',
    selectedLogo: VALID_LOGO_IDS.includes(cfg.selectedLogo) ? cfg.selectedLogo : VALID_LOGO_IDS[0] || 'concept-1',

    bottlingPlantName: String(cfg.bottlingPlantName || '').trim(),
    fieldOfficerEmail: String(cfg.fieldOfficerEmail || '').trim(),
    eodArchiveEmail: String(cfg.eodArchiveEmail || '').trim(),
    eodArchiveCcEmail: String(cfg.eodArchiveCcEmail || '').trim(),
    eodArchiveFolder: String(cfg.eodArchiveFolder || '').trim(),
    externalHddLabel: String(cfg.externalHddLabel || '').trim(),
    zoneEast: String(cfg.zoneLabels?.EAST || 'Zone A').trim() || 'Zone A',
    zoneWest: String(cfg.zoneLabels?.WEST || 'Zone B').trim() || 'Zone B',

    delegatePockets: initialAreas.length === 0,
    pockets: initialAreas,
    newPocketName: '',
    newPocketZone: 'EAST',

    customResetPassword: '',
    showResetPw: false,
    submitting: false,
    errorMsg: '',
  };

  const STEPS = [
    { num: 1, short: 'Identity', title: '1. Agency Identity & Emblem' },
    { num: 2, short: 'Plant & Zones', title: '2. Bottling Plant, Archive & Zone Labels' },
    { num: 3, short: 'Pockets', title: '3. Initial Delivery Pockets' },
    { num: 4, short: 'Launch', title: '4. Security Baseline & Launch' },
  ];

  const syncCurrentStepFromDom = () => {
    if (state.step === 1) {
      const getVal = (id) => String(app.querySelector(id)?.value ?? '').trim();
      state.agencyName = getVal('#fd-agency-name');
      state.shortCode = getVal('#fd-short-code').toUpperCase().slice(0, 8);
      state.distributorType = getVal('#fd-distributor-type') || 'LPG Distributorship';
      state.sapCode = getVal('#fd-sap-code');
      state.activeConsumers = getVal('#fd-active-consumers');
      state.address = getVal('#fd-address');
      state.emergencyHelpline = getVal('#fd-helpline') || '1906';
      const checkedLogo = app.querySelector('input[name="fdSelectedLogo"]:checked')?.value;
      if (checkedLogo && VALID_LOGO_IDS.includes(checkedLogo)) {
        state.selectedLogo = checkedLogo;
      }
    } else if (state.step === 2) {
      const getVal = (id) => String(app.querySelector(id)?.value ?? '').trim();
      state.bottlingPlantName = getVal('#fd-bottling-plant');
      state.fieldOfficerEmail = getVal('#fd-fo-email');
      state.eodArchiveEmail = getVal('#fd-archive-email');
      state.eodArchiveCcEmail = getVal('#fd-archive-cc');
      state.eodArchiveFolder = getVal('#fd-archive-folder');
      state.externalHddLabel = getVal('#fd-hdd-label');
      state.zoneEast = getVal('#fd-zone-east') || 'Zone A';
      state.zoneWest = getVal('#fd-zone-west') || 'Zone B';
    } else if (state.step === 3) {
      const delegCb = app.querySelector('#fd-delegate-pockets');
      if (delegCb) state.delegatePockets = Boolean(delegCb.checked);
      const np = app.querySelector('#fd-new-pocket-name');
      const nz = app.querySelector('#fd-new-pocket-zone');
      if (np) state.newPocketName = np.value;
      if (nz) state.newPocketZone = nz.value === 'WEST' ? 'WEST' : 'EAST';
    } else if (state.step === 4) {
      const pwEl = app.querySelector('#fd-default-reset-pw');
      if (pwEl) state.customResetPassword = pwEl.value.trim();
    }
  };

  const validateStep = (stepNum) => {
    if (stepNum === 1) {
      if (!state.agencyName) return 'Agency Full Name is required.';
      if (state.shortCode.length < 2 || state.shortCode.length > 8) {
        return 'Short Code must be between 2 and 8 characters.';
      }
      if (!/^[A-Z0-9_-]{2,8}$/.test(state.shortCode)) {
        return 'Short Code should contain only letters, digits, hyphens, or underscores (2–8 chars).';
      }
      if (!state.sapCode) return 'Distributor / SAP Code is required.';
      if (!state.address) return 'Registered Address is required.';
      if (state.activeConsumers !== '') {
        const n = Number(state.activeConsumers);
        if (!Number.isFinite(n) || n < 0 || n > 1000000) {
          return 'Active Consumer Holding must be a number between 0 and 1,000,000.';
        }
      }
    }
    if (stepNum === 2) {
      if (!state.bottlingPlantName) return 'Bottling Plant Name is required.';
      if (!state.eodArchiveEmail) return 'EOD Archive Email is required.';
      const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRe.test(state.eodArchiveEmail)) return 'Please enter a valid EOD Archive Email address.';
      if (state.fieldOfficerEmail && !emailRe.test(state.fieldOfficerEmail)) {
        return 'Please enter a valid Field Officer Email address.';
      }
      if (state.eodArchiveCcEmail && !emailRe.test(state.eodArchiveCcEmail)) {
        return 'Please enter a valid CC Email address.';
      }
    }
    if (stepNum === 3) {
      if (!state.delegatePockets && state.pockets.length === 0) {
        return 'Add at least one delivery pocket, or check the delegation option to let Agency Head / Manager configure pockets on first login.';
      }
    }
    if (stepNum === 4) {
      if (state.customResetPassword) {
        const chk = validateStrongPassword(state.customResetPassword, user?.mobile_no || '');
        if (!chk.valid) return `Custom Default Reset Password: ${chk.error}`;
      }
    }
    return '';
  };

  const renderStepContent = () => {
    if (state.step === 1) {
      return `
        <div class="grid-2">
          <div class="form-row">
            <label class="form-label" for="fd-agency-name">Agency Full Name *</label>
            <input class="input" id="fd-agency-name" type="text" required maxlength="140" value="${escapeHtml(state.agencyName)}" placeholder="e.g. Sunrise Gas Agency" />
          </div>
          <div class="form-row">
            <label class="form-label" for="fd-short-code">Short Code (2–8 chars) *</label>
            <input class="input" id="fd-short-code" type="text" required minlength="2" maxlength="8" value="${escapeHtml(state.shortCode)}" placeholder="e.g. SGA" style="text-transform:uppercase;" />
          </div>
          <div class="form-row">
            <label class="form-label" for="fd-distributor-type">Distributorship Subtitle</label>
            <input class="input" id="fd-distributor-type" type="text" maxlength="80" value="${escapeHtml(state.distributorType)}" placeholder="LPG Distributorship" />
          </div>
          <div class="form-row">
            <label class="form-label" for="fd-sap-code">Distributor / SAP Code *</label>
            <input class="input" id="fd-sap-code" type="text" required maxlength="40" value="${escapeHtml(state.sapCode)}" placeholder="e.g. 10023456" />
          </div>
          <div class="form-row">
            <label class="form-label" for="fd-active-consumers">Active Consumer Holding</label>
            <input class="input" id="fd-active-consumers" type="number" min="0" max="1000000" value="${escapeHtml(state.activeConsumers)}" placeholder="e.g. 12500" />
          </div>
          <div class="form-row">
            <label class="form-label" for="fd-helpline">Emergency Helpline</label>
            <input class="input" id="fd-helpline" type="text" maxlength="20" value="${escapeHtml(state.emergencyHelpline)}" placeholder="1906" />
          </div>
        </div>
        <div class="form-row">
          <label class="form-label" for="fd-address">Registered Address *</label>
          <textarea class="input" id="fd-address" rows="2" required maxlength="300" placeholder="Full agency office &amp; godown address">${escapeHtml(state.address)}</textarea>
        </div>
        <div class="form-row" style="margin-bottom:0;">
          <div class="form-label" style="margin-bottom:6px;">Agency Emblem *</div>
          <div class="grid-3">
            ${VALID_LOGO_IDS.map((id, idx) => {
              const selected = state.selectedLogo === id;
              const imgSrc = resolveSafeEmblemSrc(id);
              const lbl = getEmblemLabel(id, idx);
              return `
                <label class="logo-pick-card ${selected ? 'selected' : ''}" data-fd-logo-card="${escapeHtml(id)}">
                  <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(lbl)}" />
                  <div style="font-size:11.5px;font-weight:700;">
                    <input type="radio" name="fdSelectedLogo" value="${escapeHtml(id)}" ${selected ? 'checked' : ''} /> ${escapeHtml(lbl)}
                  </div>
                </label>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }

    if (state.step === 2) {
      return `
        <div class="grid-2">
          <div class="form-row">
            <label class="form-label" for="fd-bottling-plant">Bottling Plant Name *</label>
            <input class="input" id="fd-bottling-plant" type="text" required maxlength="140" value="${escapeHtml(state.bottlingPlantName)}" placeholder="e.g. Regional LPG Bottling Plant" />
          </div>
          <div class="form-row">
            <label class="form-label" for="fd-fo-email">Field Officer Email (Optional)</label>
            <input class="input" id="fd-fo-email" type="email" maxlength="120" value="${escapeHtml(state.fieldOfficerEmail)}" placeholder="field.officer@example.com" />
          </div>
          <div class="form-row">
            <label class="form-label" for="fd-archive-email">EOD Archive Email *</label>
            <input class="input" id="fd-archive-email" type="email" required maxlength="120" value="${escapeHtml(state.eodArchiveEmail)}" placeholder="archive@agency.example" />
          </div>
          <div class="form-row">
            <label class="form-label" for="fd-archive-cc">Optional CC Email</label>
            <input class="input" id="fd-archive-cc" type="email" maxlength="120" value="${escapeHtml(state.eodArchiveCcEmail)}" placeholder="backup@agency.example" />
          </div>
          <div class="form-row">
            <label class="form-label" for="fd-archive-folder">Local Archive Folder (Optional)</label>
            <input class="input" id="fd-archive-folder" type="text" maxlength="180" value="${escapeHtml(state.eodArchiveFolder)}" placeholder="e.g. D:\\Vitaran_EOD_Archive" />
          </div>
          <div class="form-row">
            <label class="form-label" for="fd-hdd-label">External HDD Label (Optional)</label>
            <input class="input" id="fd-hdd-label" type="text" maxlength="80" value="${escapeHtml(state.externalHddLabel)}" placeholder="e.g. AGENCY_BACKUP_HDD_01" />
          </div>
        </div>
        <div class="info-strip" style="margin-top:4px;margin-bottom:0;flex-direction:column;align-items:stretch;gap:10px;">
          <div style="font-size:12.5px;font-weight:700;color:var(--slate-800);">Delivery Route Zone Labels</div>
          <div class="grid-2">
            <div class="form-row" style="margin-bottom:0;">
              <label class="form-label" for="fd-zone-east">Zone A Label</label>
              <input class="input" id="fd-zone-east" type="text" maxlength="40" value="${escapeHtml(state.zoneEast)}" placeholder="Zone A" />
            </div>
            <div class="form-row" style="margin-bottom:0;">
              <label class="form-label" for="fd-zone-west">Zone B Label</label>
              <input class="input" id="fd-zone-west" type="text" maxlength="40" value="${escapeHtml(state.zoneWest)}" placeholder="Zone B" />
            </div>
          </div>
        </div>
      `;
    }

    if (state.step === 3) {
      return `
        <label class="info-strip" style="cursor:pointer;margin-bottom:14px;align-items:flex-start;gap:10px;">
          <input type="checkbox" id="fd-delegate-pockets" ${state.delegatePockets ? 'checked' : ''} style="margin-top:3px;width:16px;height:16px;flex-shrink:0;" />
          <div style="font-size:13px;">
            <strong>Delegate initial delivery pockets to Agency Head / Manager on first login</strong>
            <div style="font-size:12px;color:var(--slate-600);margin-top:2px;">Check this if you prefer operational leadership to enter delivery pockets later. Uncheck to pre-load pockets now.</div>
          </div>
        </label>

        ${
          state.delegatePockets
            ? `<div class="alert-banner INFO" style="margin-bottom:0;font-size:12.5px;">
                <div>Delivery pockets will start empty and Agency Head / Manager will be prompted to configure them on operational launch.</div>
              </div>`
            : `<div class="info-strip" style="flex-direction:column;align-items:stretch;gap:10px;margin-bottom:12px;">
                <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;">
                  <div style="flex:2;min-width:160px;">
                    <label class="form-label" for="fd-new-pocket-name">Pocket / Area Name</label>
                    <input class="input" id="fd-new-pocket-name" type="text" maxlength="80" value="${escapeHtml(state.newPocketName)}" placeholder="e.g. Sector 4 Market" />
                  </div>
                  <div style="flex:1;min-width:130px;">
                    <label class="form-label" for="fd-new-pocket-zone">Assigned Zone</label>
                    <select class="input" id="fd-new-pocket-zone">
                      <option value="EAST" ${state.newPocketZone === 'EAST' ? 'selected' : ''}>${escapeHtml(state.zoneEast || 'Zone A')}</option>
                      <option value="WEST" ${state.newPocketZone === 'WEST' ? 'selected' : ''}>${escapeHtml(state.zoneWest || 'Zone B')}</option>
                    </select>
                  </div>
                  <button type="button" class="btn btn-primary" id="fd-add-pocket-btn">+ Add Pocket</button>
                </div>
              </div>
              <div style="display:flex;flex-direction:column;gap:8px;">
                ${
                  state.pockets.length
                    ? state.pockets
                        .map(
                          (p, idx) => `
                        <div class="info-strip" style="margin-bottom:0;justify-content:space-between;gap:8px;padding:8px 12px;">
                          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;">
                            <span class="badge ${p.zone === 'WEST' ? 'badge-amber' : 'badge-navy'}">${escapeHtml(p.zone === 'WEST' ? state.zoneWest : state.zoneEast)}</span>
                            <strong style="font-size:13px;word-break:break-word;">${escapeHtml(p.name)}</strong>
                          </div>
                          <button type="button" class="btn btn-sm btn-outline" data-fd-remove-pocket="${idx}">Remove</button>
                        </div>`
                        )
                        .join('')
                    : `<div style="font-size:12.5px;color:var(--slate-500);padding:8px 4px;">No delivery pockets added yet. Add pockets above or enable delegation.</div>`
                }
              </div>`
        }
      `;
    }

    // Step 4: Security Baseline & Launch
    const pwStatus = state.customResetPassword
      ? validateStrongPassword(state.customResetPassword, user?.mobile_no || '')
      : null;

    return `
      <div class="form-row">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <label class="form-label" for="fd-default-reset-pw" style="margin-bottom:0;">Custom Default Reset Password (Optional)</label>
          <button type="button" class="btn btn-sm btn-outline" id="fd-toggle-reset-pw" style="min-height:24px;font-size:11px;padding:2px 8px;">${state.showResetPw ? 'Hide' : 'Show'}</button>
        </div>
        <input class="input" id="fd-default-reset-pw" type="${state.showResetPw ? 'text' : 'password'}" value="${escapeHtml(state.customResetPassword)}" autocomplete="new-password" placeholder="Leave blank to keep system default" />
        <div style="font-size:11.5px;color:var(--slate-600);margin-top:4px;">
          If set, must be 8+ characters with at least 1 uppercase letter, 1 lowercase letter, and 1 number. Staff must still change it on first login.
        </div>
        ${
          pwStatus
            ? `<div id="fd-pw-live-hint" style="font-size:12px;font-weight:600;margin-top:4px;color:${pwStatus.valid ? 'var(--green-700)' : 'var(--red-700)'};">${escapeHtml(pwStatus.valid ? 'Strong password meets all requirements.' : pwStatus.error)}</div>`
            : `<div id="fd-pw-live-hint" style="font-size:12px;margin-top:4px;display:none;"></div>`
        }
      </div>

      <div class="info-strip" style="flex-direction:column;align-items:stretch;gap:10px;margin-bottom:0;">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding-bottom:10px;border-bottom:1px solid var(--slate-200);">
          <img src="${escapeHtml(resolveSafeEmblemSrc(state.selectedLogo))}" alt="Selected Emblem" style="width:44px;height:44px;border-radius:10px;object-fit:contain;background:var(--surface, #fff);padding:4px;border:1px solid var(--slate-200);" />
          <div style="min-width:0;flex:1;">
            <div style="font-size:15px;font-weight:700;color:var(--slate-900);word-break:break-word;">${escapeHtml(state.agencyName || '—')} <span class="badge badge-navy" style="margin-left:4px;">${escapeHtml(state.shortCode || '—')}</span></div>
            <div style="font-size:12px;color:var(--slate-600);">${escapeHtml(state.distributorType)} • SAP: ${escapeHtml(state.sapCode || '—')} • Helpline: ${escapeHtml(state.emergencyHelpline)}</div>
          </div>
        </div>
        <div class="grid-2" style="font-size:12.5px;gap:8px;">
          <div><strong>Consumers:</strong> ${escapeHtml(state.activeConsumers || '0')}</div>
          <div><strong>Bottling Plant:</strong> ${escapeHtml(state.bottlingPlantName || '—')}</div>
          <div><strong>EOD Archive Email:</strong> ${escapeHtml(state.eodArchiveEmail || '—')}</div>
          <div><strong>Route Zones:</strong> ${escapeHtml(state.zoneEast)} / ${escapeHtml(state.zoneWest)}</div>
          <div style="grid-column:1 / -1;"><strong>Registered Address:</strong> ${escapeHtml(state.address || '—')}</div>
          <div style="grid-column:1 / -1;">
            <strong>Initial Delivery Pockets:</strong>
            ${
              state.delegatePockets
                ? 'Delegated to Agency Head / Manager on first login'
                : `${state.pockets.length} pocket(s) pre-configured`
            }
          </div>
        </div>
      </div>
    `;
  };

  const render = () => {
    const curTheme = getTheme();
    const activeMeta = STEPS[state.step - 1];

    app.innerHTML = `
      <div class="login-shell" style="padding:16px 12px;align-items:flex-start;">
        <div class="card" style="width:100%;max-width:740px;margin:12px auto;padding:20px;">
          <div class="login-minimal-head" style="margin-bottom:14px;flex-wrap:wrap;gap:8px;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="badge badge-navy">Platform Admin Setup</span>
              ${isRerun ? `<button type="button" class="btn btn-sm btn-outline" id="fd-back-gov-btn">← Governance Console</button>` : ''}
            </div>
            <div style="display:flex;gap:8px;align-items:center;">
              <button type="button" class="glass-icon-btn" id="fd-theme-btn" aria-label="Toggle Theme">
                ${icon(curTheme === 'dark' ? 'sun' : 'moon', 16)}
              </button>
              <button type="button" class="btn btn-sm btn-outline" id="fd-signout-btn">Sign Out</button>
            </div>
          </div>

          <div style="display:flex;align-items:center;gap:12px;margin-bottom:16px;flex-wrap:wrap;">
            <img src="${escapeHtml(resolveSafeEmblemSrc(state.selectedLogo))}" alt="Vitaran Agency Emblem" style="width:44px;height:44px;border-radius:10px;object-fit:contain;" />
            <div style="min-width:0;flex:1;">
              <h1 style="margin:0;font-size:20px;line-height:1.25;">First-Deploy Agency Setup Wizard</h1>
              <p style="margin:3px 0 0;font-size:12.5px;color:var(--slate-600);">Configure your agency identity, bottling plant, archive destinations, and delivery zones to launch Vitaran.</p>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:18px;" role="tablist" aria-label="Setup Steps">
            ${STEPS.map((s) => {
              const isActive = s.num === state.step;
              const isDone = s.num < state.step;
              return `
                <button
                  type="button"
                  role="tab"
                  aria-selected="${isActive ? 'true' : 'false'}"
                  data-fd-step="${s.num}"
                  class="btn btn-sm ${isActive ? 'btn-primary' : isDone ? 'btn-success' : 'btn-outline'}"
                  style="width:100%;justify-content:center;font-size:11.5px;padding:7px 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"
                >
                  ${s.num}. ${escapeHtml(s.short)}
                </button>
              `;
            }).join('')}
          </div>

          <div style="margin-bottom:12px;">
            <h2 style="margin:0;font-size:16px;font-weight:700;color:var(--slate-900);">${escapeHtml(activeMeta.title)}</h2>
          </div>

          ${
            state.errorMsg
              ? `<div class="alert-banner CRITICAL" id="fd-error-banner" role="alert" style="margin-bottom:14px;padding:10px 12px;font-size:12.5px;">
                  <div>${escapeHtml(state.errorMsg)}</div>
                </div>`
              : ''
          }

          <form id="fd-setup-form" novalidate>
            ${renderStepContent()}

            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:18px;padding-top:14px;border-top:1px solid var(--slate-200);">
              <div>
                ${
                  state.step > 1
                    ? `<button type="button" class="btn btn-outline" id="fd-prev-btn">← Previous</button>`
                    : `<span style="font-size:12px;color:var(--slate-500);">Step ${state.step} of 4</span>`
                }
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                ${
                  state.step < 4
                    ? `<button type="submit" class="btn btn-primary" id="fd-next-btn">Next Step →</button>`
                    : `<button type="submit" class="btn btn-primary" id="fd-launch-btn" ${state.submitting ? 'disabled' : ''}>${
                        state.submitting ? 'Saving Setup…' : 'Save Agency Setup & Launch Portal'
                      }</button>`
                }
              </div>
            </div>
          </form>
        </div>
      </div>
    `;

    app.querySelector('#fd-theme-btn')?.addEventListener('click', () => {
      syncCurrentStepFromDom();
      toggleTheme();
      render();
    });

    app.querySelector('#fd-signout-btn')?.addEventListener('click', async () => {
      await api.logout();
      onNavigate('/');
    });

    app.querySelector('#fd-back-gov-btn')?.addEventListener('click', () => {
      onNavigate('/superadmin');
    });

    app.querySelectorAll('[data-fd-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = Number(btn.getAttribute('data-fd-step'));
        if (!target || target === state.step) return;
        syncCurrentStepFromDom();
        if (target > state.step) {
          for (let s = state.step; s < target; s += 1) {
            const err = validateStep(s);
            if (err) {
              state.errorMsg = err;
              render();
              return;
            }
          }
        }
        state.errorMsg = '';
        state.step = target;
        render();
      });
    });

    if (state.step === 1) {
      app.querySelectorAll('input[name="fdSelectedLogo"]').forEach((radio) => {
        radio.addEventListener('change', () => {
          syncCurrentStepFromDom();
          render();
        });
      });
    }

    if (state.step === 3) {
      app.querySelector('#fd-delegate-pockets')?.addEventListener('change', () => {
        syncCurrentStepFromDom();
        state.errorMsg = '';
        render();
      });

      const addPocket = () => {
        syncCurrentStepFromDom();
        const name = String(state.newPocketName || '').trim();
        if (!name) {
          state.errorMsg = 'Enter a delivery pocket name before clicking Add.';
          render();
          return;
        }
        const exists = state.pockets.some((p) => p.name.toLowerCase() === name.toLowerCase());
        if (exists) {
          state.errorMsg = `Pocket "${name}" is already in the list.`;
          render();
          return;
        }
        state.pockets.push({
          code: state.pockets.length + 1,
          zone: state.newPocketZone === 'WEST' ? 'WEST' : 'EAST',
          name,
        });
        state.newPocketName = '';
        state.errorMsg = '';
        render();
      };

      app.querySelector('#fd-add-pocket-btn')?.addEventListener('click', addPocket);
      app.querySelector('#fd-new-pocket-name')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addPocket();
        }
      });

      app.querySelectorAll('[data-fd-remove-pocket]').forEach((btn) => {
        btn.addEventListener('click', () => {
          syncCurrentStepFromDom();
          const idx = Number(btn.getAttribute('data-fd-remove-pocket'));
          if (idx >= 0 && idx < state.pockets.length) {
            state.pockets.splice(idx, 1);
            state.pockets = state.pockets.map((p, i) => ({ ...p, code: i + 1 }));
          }
          render();
        });
      });
    }

    if (state.step === 4) {
      app.querySelector('#fd-toggle-reset-pw')?.addEventListener('click', () => {
        syncCurrentStepFromDom();
        state.showResetPw = !state.showResetPw;
        render();
      });
      app.querySelector('#fd-default-reset-pw')?.addEventListener('input', (e) => {
        const val = String(e.target.value || '').trim();
        state.customResetPassword = val;
        const hint = app.querySelector('#fd-pw-live-hint');
        if (!hint) return;
        if (!val) {
          hint.style.display = 'none';
          hint.textContent = '';
          return;
        }
        const chk = validateStrongPassword(val, user?.mobile_no || '');
        hint.style.display = 'block';
        hint.style.color = chk.valid ? 'var(--green-700)' : 'var(--red-700)';
        hint.style.fontWeight = '600';
        hint.textContent = chk.valid ? 'Strong password meets all requirements.' : chk.error;
      });
    }

    app.querySelector('#fd-prev-btn')?.addEventListener('click', () => {
      syncCurrentStepFromDom();
      state.errorMsg = '';
      state.step = Math.max(1, state.step - 1);
      render();
    });

    app.querySelector('#fd-setup-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (state.submitting) return;
      syncCurrentStepFromDom();
      const err = validateStep(state.step);
      if (err) {
        state.errorMsg = err;
        render();
        return;
      }
      if (state.step < 4) {
        state.errorMsg = '';
        state.step += 1;
        render();
        return;
      }

      // Final validation across all steps before launch
      for (let s = 1; s <= 4; s += 1) {
        const stepErr = validateStep(s);
        if (stepErr) {
          state.errorMsg = stepErr;
          state.step = s;
          render();
          return;
        }
      }

      state.submitting = true;
      state.errorMsg = '';
      render();

      const payload = {
        agencyName: state.agencyName,
        shortCode: state.shortCode,
        distributorType: state.distributorType || 'LPG Distributorship',
        sapCode: state.sapCode,
        activeConsumers: state.activeConsumers === '' ? 0 : Math.max(0, Number(state.activeConsumers) || 0),
        address: state.address,
        emergencyHelpline: state.emergencyHelpline || '1906',
        selectedLogo: VALID_LOGO_IDS.includes(state.selectedLogo) ? state.selectedLogo : VALID_LOGO_IDS[0] || 'concept-1',
        bottlingPlantName: state.bottlingPlantName,
        fieldOfficerEmail: state.fieldOfficerEmail,
        eodArchiveEmail: state.eodArchiveEmail,
        eodArchiveCcEmail: state.eodArchiveCcEmail,
        eodArchiveFolder: state.eodArchiveFolder,
        externalHddLabel: state.externalHddLabel,
        zoneLabels: {
          EAST: state.zoneEast || 'Zone A',
          WEST: state.zoneWest || 'Zone B',
        },
        areas: state.delegatePockets
          ? []
          : state.pockets.map((p, idx) => ({
              code: idx + 1,
              zone: p.zone === 'WEST' ? 'WEST' : 'EAST',
              name: p.name,
            })),
      };

      try {
        await api.completeFirstDeploySetup(payload);
        if (state.customResetPassword) {
          await api.updateConfig({ defaultResetPassword: state.customResetPassword });
        }
        showToast('Agency setup saved! Portal launched.');
        onNavigate('/superadmin');
      } catch (submitErr) {
        state.submitting = false;
        state.errorMsg = submitErr?.message || 'Failed to save agency setup. Please try again.';
        render();
      }
    });
  };

  render();
}
