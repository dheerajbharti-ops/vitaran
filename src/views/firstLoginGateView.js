// ============================================================================
// FIRST-LOGIN SECURITY & STAFF ONBOARDING GATES
// 1. Mandatory Strong Password Change Gate (must_change_password === true)
// 2. First-Login Staff Details Onboarding & Phone Clash Gate (Manager & Supervisor)
// Never prints the agency default password anywhere on screen.
// ============================================================================
import { api } from '../lib/api.js';
import {
  ROLE_META,
  formatUserRolesLabel,
  getUserAssignedRoles,
  userHasRole,
} from '../data/areas.js';
import { escapeHtml, validateStrongPassword } from '../lib/crypto.js';
import { getTheme, toggleTheme } from '../lib/theme.js';
import { showToast } from '../components/layout.js';
import { icon } from '../components/icons.js';
import {
  openStaffOnboardingModal,
  pickPhonebookContact,
} from '../components/staffOnboarding.js';

export function renderForcePasswordChangeView(user, onNavigate) {
  const app = document.getElementById('app');
  let showPw = false;

  const render = () => {
    const curTheme = getTheme();
    app.innerHTML = `
      <div class="login-shell">
        <div class="login-card-minimal" style="max-width:460px;">
          <div class="login-minimal-head">
            <span class="badge badge-navy">${escapeHtml(ROLE_META[user.role]?.label || user.role)}</span>
            <div style="display:flex;gap:8px;align-items:center;">
              <button type="button" class="glass-icon-btn" id="fl-theme-btn" aria-label="Toggle Theme">
                ${icon(curTheme === 'dark' ? 'sun' : 'moon', 16)}
              </button>
              <button type="button" class="btn btn-sm btn-outline" id="fl-signout-btn">Sign Out</button>
            </div>
          </div>

          <div class="login-minimal-brand" style="margin-bottom:14px;">
            <img src="/vitaran-logo.svg" alt="VITARAN Central Distribution Hub Emblem" />
            <h1 style="font-size:20px;">Set Your Personal Password</h1>
            <p>${escapeHtml(user.full_name)} • ${escapeHtml(user.mobile_no)}</p>
          </div>

          <div class="alert-banner WARNING" style="margin-bottom:14px;padding:10px 12px;font-size:12.5px;">
            <div><strong>First-Login / Reset Password Update:</strong> Choose your new personal strong password below (no old password required).</div>
          </div>

          <form id="force-pw-form">
            <div class="form-row">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                <label class="form-label" for="fl-new-pw" style="margin-bottom:0;">New Strong Password *</label>
                <button type="button" class="btn btn-sm btn-outline" id="fl-toggle-pw" style="min-height:24px;font-size:11px;padding:2px 8px;">Show</button>
              </div>
              <input class="input" id="fl-new-pw" type="${showPw ? 'text' : 'password'}" required minlength="8" placeholder="8+ chars: Upper, lower, number, special ok" autocomplete="new-password" />
            </div>

            <div class="form-row">
              <label class="form-label" for="fl-conf-pw">Confirm New Password *</label>
              <input class="input" id="fl-conf-pw" type="${showPw ? 'text' : 'password'}" required minlength="8" placeholder="Re-enter new password" autocomplete="new-password" />
            </div>

            <div class="card" style="background:var(--slate-100);padding:10px 12px;margin-bottom:12px;font-size:12px;" id="fl-pw-rules">
              <div><strong style="color:var(--slate-800);">Password Combination Requirements:</strong></div>
              <div id="chk-len" style="margin-top:4px;color:var(--slate-600);">• Minimum 8 characters</div>
              <div id="chk-upper" style="color:var(--slate-600);">• At least 1 uppercase letter (A–Z)</div>
              <div id="chk-lower" style="color:var(--slate-600);">• At least 1 lowercase letter (a–z)</div>
              <div id="chk-num" style="color:var(--slate-600);">• At least 1 number (0–9) • Special characters allowed (!@#$%...)</div>
            </div>

            <div id="fl-pw-error" style="color:var(--red-700);font-size:12.5px;font-weight:600;margin-bottom:10px;display:none;"></div>

            <button type="submit" class="btn btn-primary btn-block" id="fl-submit-pw">Save Password & Continue</button>
          </form>
        </div>
      </div>
    `;

    app.querySelector('#fl-theme-btn')?.addEventListener('click', () => {
      toggleTheme();
      render();
    });

    app.querySelector('#fl-signout-btn')?.addEventListener('click', async () => {
      await api.logout();
      onNavigate('/');
    });

    app.querySelector('#fl-toggle-pw')?.addEventListener('click', () => {
      showPw = !showPw;
      const t = showPw ? 'text' : 'password';
      ['#fl-new-pw', '#fl-conf-pw'].forEach((sel) => {
        const el = app.querySelector(sel);
        if (el) el.type = t;
      });
    });

    const newPwEl = app.querySelector('#fl-new-pw');
    const updateChecklist = () => {
      const val = newPwEl?.value || '';
      const res = validateStrongPassword(val, user.mobile_no);
      const paint = (id, ok, text) => {
        const el = app.querySelector(id);
        if (!el) return;
        el.style.color = ok ? 'var(--green-700)' : 'var(--slate-600)';
        el.style.fontWeight = ok ? '600' : '400';
        el.textContent = `${ok ? '✓' : '•'} ${text}`;
      };
      paint('#chk-len', res.checks.length, 'Minimum 8 characters');
      paint('#chk-upper', res.checks.upper, 'At least 1 uppercase letter (A–Z)');
      paint('#chk-lower', res.checks.lower, 'At least 1 lowercase letter (a–z)');
      paint('#chk-num', res.checks.number, 'At least 1 number (0–9) • Special characters allowed (!@#$%...)');
    };
    newPwEl?.addEventListener('input', updateChecklist);

    app.querySelector('#force-pw-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = app.querySelector('#fl-pw-error');
      errEl.style.display = 'none';
      const newPw = app.querySelector('#fl-new-pw').value;
      const confPw = app.querySelector('#fl-conf-pw').value;

      if (newPw !== confPw) {
        errEl.textContent = 'New Password and Confirm Password do not match.';
        errEl.style.display = 'block';
        return;
      }
      const chk = validateStrongPassword(newPw, user.mobile_no);
      if (!chk.valid) {
        errEl.textContent = chk.error;
        errEl.style.display = 'block';
        return;
      }
      try {
        await api.changeOwnPassword(null, newPw);
        showToast('Strong personal password saved.');
        onNavigate('/home');
      } catch (err) {
        errEl.textContent = err.message;
        errEl.style.display = 'block';
      }
    });
  };

  render();
}

export async function renderFirstLoginStaffOnboardingView(user, onNavigate) {
  const app = document.getElementById('app');
  const isAgencyHead = userHasRole(user, ['AGENCY_HEAD']) && !userHasRole(user, ['SUPERADMIN']);
  const isMgr = !isAgencyHead && userHasRole(user, ['OPS_MANAGER']);
  const isSup = !isAgencyHead && !isMgr && userHasRole(user, ['SHIFT_SUPERVISOR']);
  const SUP_ALLOWED = ['GODOWN_KEEPER', 'BILLING_CLERK', 'ACCOUNTS', 'DRIVER', 'CO_DRIVER', 'MECHANIC'];
  const MGR_ASSIGNABLE_OPS = [...SUP_ALLOWED, 'SHIFT_SUPERVISOR'];

  // Ephemeral in-memory handover list for this one-time guided session ONLY (never persisted to localStorage/DB)
  const issuedHandovers = [];
  const pushHandover = (entry) => {
    if (!entry?.tempPassword) return;
    const idx = issuedHandovers.findIndex((h) => h.mobile_no === entry.mobile_no);
    if (idx >= 0) issuedHandovers[idx] = entry;
    else issuedHandovers.unshift(entry);
  };

  const renderHandoversBox = () => {
    if (!issuedHandovers.length) return '';
    return `
      <div class="card" id="ob-handovers-box" style="margin-bottom:16px;border:1.5px solid var(--amber-500);background:var(--amber-50, #fffbeb);">
        <div class="card-header" style="margin-bottom:8px;">
          <div>
            <h3 class="card-title" style="color:var(--amber-900, #78350f);">${icon('shield', 16)} <span>Visible Default Passwords — Share Directly With Staff Now</span></h3>
            <p class="card-subtitle">Shown only during this one-time onboarding flow. Copy &amp; hand over each temporary password securely; they will be required to set a personal password on first login.</p>
          </div>
          <span class="badge badge-amber">${issuedHandovers.length} Ready for Handover</span>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Name</th><th>Assigned Role(s)</th><th>10-Digit Mobile ID</th><th>One-Time Default Password</th><th>Action</th></tr></thead>
            <tbody>
              ${issuedHandovers
                .map(
                  (h, i) => `
                  <tr>
                    <td><strong>${escapeHtml(h.full_name)}</strong></td>
                    <td>${escapeHtml(h.roleLabel)}</td>
                    <td><code>${escapeHtml(h.mobile_no)}</code></td>
                    <td><code id="ob-pw-val-${i}" style="font-size:14px;font-weight:800;letter-spacing:0.4px;color:var(--navy-900);">${escapeHtml(h.tempPassword)}</code></td>
                    <td><button type="button" class="btn btn-sm btn-primary" data-copy-handover="${i}">Copy</button></td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  };

  const bindHandoverCopies = () => {
    app.querySelectorAll('[data-copy-handover]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-copy-handover'));
        const item = issuedHandovers[idx];
        if (!item) return;
        const msg = `${item.full_name} (${item.roleLabel}) | Login Mobile: ${item.mobile_no} | Temp Password: ${item.tempPassword}`;
        try {
          await navigator.clipboard?.writeText(msg);
          showToast(`Copied credentials for ${item.full_name}.`);
        } catch {
          showToast(`Hand over manually: ${item.mobile_no} -> ${item.tempPassword}`, 'info');
        }
      });
    });
  };

  const attachPhonePicker = (btnSelector, nameInpSelector, mobInpSelector) => {
    app.querySelector(btnSelector)?.addEventListener('click', async () => {
      const res = await pickPhonebookContact();
      if (!res.supported) {
        showToast('Phonebook Contact Picker works on mobile Chrome — enter Name & 10-digit Mobile directly.', 'info');
        return;
      }
      if (res.cancelled) return;
      const nEl = app.querySelector(nameInpSelector);
      const mEl = app.querySelector(mobInpSelector);
      if (nEl && res.name) nEl.value = res.name;
      if (mEl && res.mobile) mEl.value = res.mobile;
      showToast(res.mobile ? `Loaded "${res.name || 'Contact'}" (${res.mobile}) from Phonebook.` : 'Name loaded — enter 10-digit Indian mobile.');
    });
  };

  const loadAndRender = async () => {
    const [staff, vehicles, config] = await Promise.all([
      api.listStaff(),
      api.listVehicles(),
      api.getConfig(),
    ]);

    const delegOn = config?.headCapabilities?.delegate_staff_onboarding_to_mgr_sup !== false;
    const supDel = config?.onboardingDelegation || { enabled: true, roles: ['DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER'] };
    if (!isAgencyHead && (!delegOn || (isSup && supDel.enabled === false))) {
      await api.completeFirstLoginOnboarding();
      onNavigate('/home');
      return;
    }

    const activeStaff = staff.filter((s) => s.is_active);
    const mobileCounts = new Map();
    activeStaff.forEach((s) => {
      mobileCounts.set(s.mobile_no, [...(mobileCounts.get(s.mobile_no) || []), s.user_id]);
    });
    const clashMobiles = new Set([...mobileCounts.entries()].filter(([, ids]) => ids.length > 1).map(([m]) => m));
    const showErr = (msg) => {
      const errBox = app.querySelector('#ob-inline-err');
      if (errBox) {
        errBox.textContent = msg;
        errBox.style.display = 'block';
      }
      showToast(msg, 'err');
    };

    // -------------------------------------------------------------------------
    // MODE 1: Agency Head ONE-TIME GUIDED ONBOARDING (MANAGER + SUPERVISOR)
    // -------------------------------------------------------------------------
    if (isAgencyHead) {
      const managers = activeStaff.filter((s) => userHasRole(s, ['OPS_MANAGER']));
      const supervisors = activeStaff.filter((s) => userHasRole(s, ['SHIFT_SUPERVISOR']));
      const oicReady = managers.length > 0 && supervisors.length > 0 && clashMobiles.size === 0;

      const renderLeadershipList = (rows, label) => {
        if (!rows.length) return `<div class="alert-banner WARNING" style="margin-bottom:10px;font-size:12px;">No active ${escapeHtml(label)} onboarded yet. Add one below using Phonebook or manual entry.</div>`;
        return `
          <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:10px;">
            ${rows
              .map(
                (r) => `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;border-radius:8px;background:var(--slate-100);border:1px solid var(--slate-200);">
                <div style="font-size:12.5px;">
                  <strong>${escapeHtml(r.full_name)}</strong> (${escapeHtml(r.designation || label)})<br/>
                  <span style="color:var(--slate-600);">Mobile: <code>${escapeHtml(r.mobile_no)}</code> • Password Reset Eligible</span>
                </div>
                <button type="button" class="btn btn-sm btn-outline" data-head-issue-pw="${escapeHtml(r.user_id)}" data-head-role-lbl="${escapeHtml(label)}">
                  Issue Visible Default Password
                </button>
              </div>`
              )
              .join('')}
          </div>
        `;
      };

      app.innerHTML = `
        <div class="login-shell" style="align-items:flex-start;padding:24px 16px;">
          <div class="card" style="max-width:1020px;width:100%;margin:0 auto;">
            <div class="card-header" style="flex-wrap:wrap;gap:12px;">
              <div>
                <span class="badge badge-navy" style="margin-bottom:6px;">One-Time Guided Setup • Agency Head</span>
                <h2 class="card-title" style="font-size:20px;">Step 1: Onboard Manager &amp; Supervisor From Phonebook Contacts</h2>
                <p class="card-subtitle">Pick contacts from your phonebook or enter details manually to onboard your Manager &amp; Supervisor, view their default passwords, and hand them over securely. Once confirmed, this setup runs once only.</p>
              </div>
              <button type="button" class="btn btn-outline" id="ob-signout-btn">Sign Out</button>
            </div>

            ${renderHandoversBox()}

            <div class="grid-2" style="gap:14px;margin-bottom:16px;">
              <div class="card" style="margin:0;border:1px solid var(--slate-200);">
                <div class="card-header" style="margin-bottom:8px;">
                  <h3 class="card-title" style="font-size:15.5px;">1. Manager (${managers.length} active)</h3>
                  <button type="button" class="btn btn-sm btn-outline" id="ob-head-pick-mgr">${icon('user', 14)} <span>Phonebook</span></button>
                </div>
                ${renderLeadershipList(managers, 'Manager')}
                <form id="ob-head-mgr-form" style="display:flex;flex-direction:column;gap:8px;">
                  <input class="input" id="ob-mgr-name" required placeholder="Full Name (e.g. R. S. Chauhan)" />
                  <input class="input" id="ob-mgr-mob" required pattern="[6-9][0-9]{9}" maxlength="10" placeholder="10-Digit Mobile (9845XXXXXX)" />
                  <input class="input" id="ob-mgr-desig" value="Manager" placeholder="Designation" />
                  <button type="submit" class="btn btn-primary btn-sm">Onboard Manager &amp; Show Default Password</button>
                </form>
              </div>

              <div class="card" style="margin:0;border:1px solid var(--slate-200);">
                <div class="card-header" style="margin-bottom:8px;">
                  <h3 class="card-title" style="font-size:15.5px;">2. Supervisor (${supervisors.length} active)</h3>
                  <button type="button" class="btn btn-sm btn-outline" id="ob-head-pick-sup">${icon('user', 14)} <span>Phonebook</span></button>
                </div>
                ${renderLeadershipList(supervisors, 'Supervisor')}
                <form id="ob-head-sup-form" style="display:flex;flex-direction:column;gap:8px;">
                  <input class="input" id="ob-sup-name" required placeholder="Full Name (e.g. M. Venkatesh)" />
                  <input class="input" id="ob-sup-mob" required pattern="[6-9][0-9]{9}" maxlength="10" placeholder="10-Digit Mobile (9845XXXXXX)" />
                  <input class="input" id="ob-sup-desig" value="Supervisor" placeholder="Designation" />
                  <button type="submit" class="btn btn-primary btn-sm">Onboard Supervisor &amp; Show Default Password</button>
                </form>
              </div>
            </div>

            <div id="ob-inline-err" style="color:var(--red-700);font-size:13px;font-weight:600;margin-bottom:10px;display:none;"></div>

            <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
              <button type="button" class="btn btn-success" id="ob-confirm-continue" ${oicReady ? '' : 'disabled'}>
                ${icon('check', 16)} <span>Complete One-Time Setup &amp; Open /head Command</span>
              </button>
            </div>
          </div>
        </div>
      `;

      bindHandoverCopies();
      attachPhonePicker('#ob-head-pick-mgr', '#ob-mgr-name', '#ob-mgr-mob');
      attachPhonePicker('#ob-head-pick-sup', '#ob-sup-name', '#ob-sup-mob');

      app.querySelectorAll('[data-head-issue-pw]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const uid = btn.getAttribute('data-head-issue-pw');
          const roleLbl = btn.getAttribute('data-head-role-lbl') || 'Staff';
          const target = activeStaff.find((s) => s.user_id === uid);
          try {
            const res = await api.resetStaffPin(uid, null, { resetToDefault: true });
            const tempPw = res?._oneTimeTempPassword || res?.tempPassword;
            if (target && tempPw) {
              pushHandover({
                full_name: target.full_name,
                roleLabel: `${roleLbl} (${formatUserRolesLabel(target)})`,
                mobile_no: target.mobile_no,
                tempPassword: tempPw,
              });
              showToast(`New one-time default password generated for ${target.full_name}. Hand it over securely.`);
            }
            await loadAndRender();
          } catch (err) {
            showErr(err.message);
          }
        });
      });

      const handleOicCreate = async (roleKey, roleLbl, nameSel, mobSel, desigSel) => {
        const full_name = String(app.querySelector(nameSel)?.value || '').trim();
        const mobile_no = String(app.querySelector(mobSel)?.value || '').trim();
        const designation = String(app.querySelector(desigSel)?.value || roleLbl).trim();
        try {
          const created = await api.onboardStaff({
            full_name,
            mobile_no,
            designation,
            role: roleKey,
            assigned_roles: [roleKey],
            active_roles: [roleKey],
            pay_role: roleKey,
          });
          const tempPw = created?._oneTimeTempPassword || created?.tempPassword;
          if (tempPw) {
            pushHandover({ full_name, roleLabel: roleLbl, mobile_no, tempPassword: tempPw });
          }
          showToast(`Onboarded ${full_name} (${roleLbl}). Hand over the default password shown above.`);
          await loadAndRender();
        } catch (err) {
          showErr(err.message);
        }
      };

      app.querySelector('#ob-head-mgr-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        await handleOicCreate('OPS_MANAGER', 'Manager', '#ob-mgr-name', '#ob-mgr-mob', '#ob-mgr-desig');
      });
      app.querySelector('#ob-head-sup-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        await handleOicCreate('SHIFT_SUPERVISOR', 'Supervisor', '#ob-sup-name', '#ob-sup-mob', '#ob-sup-desig');
      });
      app.querySelector('#ob-signout-btn')?.addEventListener('click', async () => {
        await api.logout();
        onNavigate('/');
      });
      app.querySelector('#ob-confirm-continue')?.addEventListener('click', async () => {
        try {
          await api.completeFirstLoginOnboarding();
          showToast('One-time guided setup complete. Entering /head Command.');
          onNavigate('/head');
        } catch (err) {
          showErr(err.message);
        }
      });
      return;
    }

    // -------------------------------------------------------------------------
    // MODE 2 & 3: MANAGER (PRIMARY + SECONDARY ROLE + DELEGATE TO SUPERVISOR) OR SUPERVISOR (DELEGATED)
    // -------------------------------------------------------------------------
    const allowedQuickRoles = isMgr ? MGR_ASSIGNABLE_OPS : (Array.isArray(supDel.roles) && supDel.roles.length ? supDel.roles.filter((r) => SUP_ALLOWED.includes(r)) : SUP_ALLOWED);
    const operationalStaff = activeStaff.filter((s) => s.role_rank === 3);
    const canEditRow = (s) => {
      if (s.user_id === user.user_id || s.role_rank < 3) return false;
      if (isMgr) return s.role_rank === 3;
      if (isSup) return getUserAssignedRoles(s).every((r) => allowedQuickRoles.includes(r));
      return false;
    };

    app.innerHTML = `
      <div class="login-shell" style="align-items:flex-start;padding:24px 16px;">
        <div class="card" style="max-width:1040px;width:100%;margin:0 auto;">
          <div class="card-header" style="flex-wrap:wrap;gap:12px;">
            <div>
              <span class="badge badge-navy" style="margin-bottom:6px;">One-Time Guided Setup • ${escapeHtml(ROLE_META[user.role]?.short || user.role)}</span>
              <h2 class="card-title" style="font-size:20px;">${isMgr ? 'Onboard Staff (Primary & Secondary Role), Delegate & Pass Default Passwords' : 'Delegated Staff Onboarding & Roster Check'}</h2>
              <p class="card-subtitle">${
                isMgr
                  ? 'Select contacts from Phonebook or enter manually, assign a Primary Role + Optional Secondary Role, optionally delegate roles to Supervisor, and pass on the visible default passwords.'
                  : 'Onboard staff for the roles delegated to you by Manager, hand over their visible default passwords, and confirm the roster.'
              }</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" id="ob-add-staff-btn">${icon('userPlus', 15)} <span>Full Staff Modal</span></button>
              <button type="button" class="btn btn-outline btn-sm" id="ob-signout-btn">Sign Out</button>
            </div>
          </div>

          ${renderHandoversBox()}

          <div class="grid-${isMgr ? '2' : '1'}" style="gap:14px;margin-bottom:16px;">
            <div class="card" style="margin:0;border:1px solid var(--slate-200);">
              <div class="card-header" style="margin-bottom:8px;">
                <h3 class="card-title" style="font-size:15.5px;">Onboard Staff Member (${isMgr ? 'Primary + Optional Secondary Role' : 'Delegated Roles'})</h3>
                <button type="button" class="btn btn-sm btn-outline" id="ob-team-pick-phone">${icon('user', 14)} <span>Select from Phonebook</span></button>
              </div>
              <form id="ob-team-quick-form" style="display:flex;flex-direction:column;gap:8px;">
                <div class="grid-2" style="gap:8px;">
                  <input class="input" id="ob-q-name" required placeholder="Full Name" />
                  <input class="input" id="ob-q-mob" required pattern="[6-9][0-9]{9}" maxlength="10" placeholder="10-Digit Mobile" />
                </div>
                <div class="grid-${isMgr ? '2' : '1'}" style="gap:8px;">
                  <div class="form-row" style="margin:0;">
                    <label class="form-label" style="font-size:11.5px;">Primary Role *</label>
                    <select class="input" id="ob-q-primary">
                      ${allowedQuickRoles
                        .map((rk) => `<option value="${rk}">${escapeHtml(ROLE_META[rk]?.label || rk)}</option>`)
                        .join('')}
                    </select>
                  </div>
                  ${
                    isMgr
                      ? `<div class="form-row" style="margin:0;">
                          <label class="form-label" style="font-size:11.5px;">Optional Secondary Role</label>
                          <select class="input" id="ob-q-secondary">
                            <option value="">— None (Single Primary Role) —</option>
                            ${allowedQuickRoles
                              .map((rk) => `<option value="${rk}">${escapeHtml(ROLE_META[rk]?.label || rk)}</option>`)
                              .join('')}
                          </select>
                        </div>`
                      : ''
                  }
                </div>
                <button type="submit" class="btn btn-primary btn-sm">Onboard Staff &amp; Show Default Password</button>
              </form>
            </div>

            ${
              isMgr
                ? `<div class="card" style="margin:0;border:1px solid var(--slate-200);">
                    <div class="card-header" style="margin-bottom:8px;">
                      <h3 class="card-title" style="font-size:15.5px;">Delegate Staff Onboarding to Supervisor</h3>
                    </div>
                    <p style="font-size:12px;color:var(--slate-600);margin:0 0 8px;">Allow your Supervisor to onboard selected operational staff during their own first-login guided setup:</p>
                    <label style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:13px;margin-bottom:8px;cursor:pointer;">
                      <input type="checkbox" id="ob-del-enabled" ${supDel.enabled !== false ? 'checked' : ''} />
                      <span>Enable Onboarding Delegation to Supervisor</span>
                    </label>
                    <div style="display:grid;grid-template-columns:repeat(2,minmax(120px,1fr));gap:6px;margin-bottom:10px;">
                      ${SUP_ALLOWED.map(
                        (rk) => `
                        <label style="display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;">
                          <input type="checkbox" data-del-role="${rk}" ${(Array.isArray(supDel.roles) ? supDel.roles : []).includes(rk) ? 'checked' : ''} />
                          <span>${escapeHtml(ROLE_META[rk]?.short || rk)}</span>
                        </label>`
                      ).join('')}
                    </div>
                    <button type="button" class="btn btn-outline btn-sm" id="ob-save-deleg-btn">Save Supervisor Delegation Policy</button>
                  </div>`
                : ''
            }
          </div>

          ${
            clashMobiles.size > 0
              ? `<div class="alert-banner CRITICAL" style="margin-bottom:14px;">
                  ${icon('alert', 18)}
                  <div>
                    <strong>PHONE NUMBER CLASH DETECTED (${clashMobiles.size}):</strong>
                    Duplicate mobile numbers are highlighted in RED below. Resolve every clash before proceeding.
                  </div>
                </div>`
              : `<div class="alert-banner PASS" style="margin-bottom:14px;">
                  ${icon('check', 17)}
                  <div><strong>All ${operationalStaff.length} operational staff mobile numbers are unique.</strong> Review below and confirm to enter your workspace.</div>
                </div>`
          }

          <div class="table-wrap" style="margin-bottom:16px;">
            <table class="table">
              <thead>
                <tr>
                  <th>Staff Name</th>
                  <th>Role(s)</th>
                  <th>10-Digit Mobile (First Correct In)</th>
                  <th>Bay / Vehicle</th>
                  <th>Status / Save</th>
                </tr>
              </thead>
              <tbody>
                ${operationalStaff
                  .map((s) => {
                    const hasClash = clashMobiles.has(s.mobile_no);
                    const editable = canEditRow(s);
                    const rolesLbl = formatUserRolesLabel(s);
                    return `
                      <tr style="${hasClash ? 'background:rgba(220,38,38,0.08);' : ''}">
                        <td>
                          <strong>${escapeHtml(s.full_name)}</strong>
                          ${s.user_id === user.user_id ? ' <span class="badge badge-navy">You</span>' : ''}
                        </td>
                        <td>${escapeHtml(rolesLbl)}</td>
                        <td>
                          ${
                            editable
                              ? `<input class="input" data-mob-input="${escapeHtml(s.user_id)}" value="${escapeHtml(s.mobile_no)}" maxlength="10" pattern="[6-9][0-9]{9}" style="min-width:140px;${hasClash ? 'border-color:var(--red-600);' : ''}" />`
                              : `<strong>${escapeHtml(s.mobile_no)}</strong>`
                          }
                        </td>
                        <td>${escapeHtml(s.assigned_vehicle_reg || s.assigned_bay || '—')}</td>
                        <td>
                          ${
                            editable
                              ? `<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                                  <button type="button" class="btn btn-sm btn-outline" data-save-mob="${escapeHtml(s.user_id)}">Save Mobile</button>
                                  ${hasClash ? '<span class="badge badge-red">CLASH</span>' : '<span class="badge badge-green">Unique</span>'}
                                </div>`
                              : hasClash
                              ? '<span class="badge badge-red">CLASH</span>'
                              : '<span class="badge badge-slate">Verified</span>'
                          }
                        </td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>

          <div id="ob-inline-err" style="color:var(--red-700);font-size:13px;font-weight:600;margin-bottom:10px;display:none;"></div>

          <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-success" id="ob-confirm-continue" ${clashMobiles.size > 0 ? 'disabled' : ''}>
              ${icon('check', 16)} <span>Complete One-Time Setup &amp; Continue to ${escapeHtml(ROLE_META[user.role]?.home || 'Dashboard')}</span>
            </button>
          </div>
        </div>
      </div>
    `;

    bindHandoverCopies();
    attachPhonePicker('#ob-team-pick-phone', '#ob-q-name', '#ob-q-mob');

    app.querySelector('#ob-signout-btn')?.addEventListener('click', async () => {
      await api.logout();
      onNavigate('/');
    });

    app.querySelector('#ob-add-staff-btn')?.addEventListener('click', () => {
      openStaffOnboardingModal(user, vehicles, null, () => loadAndRender());
    });

    app.querySelector('#ob-team-quick-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const full_name = String(app.querySelector('#ob-q-name')?.value || '').trim();
      const mobile_no = String(app.querySelector('#ob-q-mob')?.value || '').trim();
      const primary = String(app.querySelector('#ob-q-primary')?.value || '').trim();
      const secondary = isMgr ? String(app.querySelector('#ob-q-secondary')?.value || '').trim() : '';
      const assigned_roles = secondary && secondary !== primary ? [primary, secondary] : [primary];
      try {
        const created = await api.onboardStaff({
          full_name,
          mobile_no,
          designation: assigned_roles.map((r) => ROLE_META[r]?.short || r).join(' + '),
          role: primary,
          assigned_roles,
          active_roles: assigned_roles,
          pay_role: primary,
        });
        const tempPw = created?._oneTimeTempPassword || created?.tempPassword;
        if (tempPw) {
          pushHandover({
            full_name,
            roleLabel: assigned_roles.map((r) => ROLE_META[r]?.short || r).join(' + '),
            mobile_no,
            tempPassword: tempPw,
          });
        }
        showToast(`Onboarded ${full_name}. Hand over the default password shown above.`);
        await loadAndRender();
      } catch (err) {
        showErr(err.message);
      }
    });

    app.querySelector('#ob-save-deleg-btn')?.addEventListener('click', async () => {
      const enabled = Boolean(app.querySelector('#ob-del-enabled')?.checked);
      const roles = [...app.querySelectorAll('[data-del-role]:checked')].map((el) => el.getAttribute('data-del-role'));
      try {
        await api.updateSupervisorOnboardingDelegation({ enabled, roles });
        showToast(enabled ? `Supervisor delegated to onboard: ${roles.map((r) => ROLE_META[r]?.short || r).join(', ') || 'None'}.` : 'Supervisor onboarding delegation turned OFF.');
        await loadAndRender();
      } catch (err) {
        showErr(err.message);
      }
    });

    app.querySelectorAll('[data-save-mob]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const uid = btn.getAttribute('data-save-mob');
        const inp = app.querySelector(`[data-mob-input="${uid}"]`);
        const newMob = String(inp?.value || '').trim();
        const errBox = app.querySelector('#ob-inline-err');
        if (errBox) errBox.style.display = 'none';
        try {
          await api.resolveStaffPhoneClash(uid, newMob);
          showToast(`Mobile updated cleanly (${newMob}).`);
          await loadAndRender();
        } catch (err) {
          showErr(err.message);
        }
      });
    });

    app.querySelector('#ob-confirm-continue')?.addEventListener('click', async () => {
      const errBox = app.querySelector('#ob-inline-err');
      if (errBox) errBox.style.display = 'none';
      try {
        await api.completeFirstLoginOnboarding();
        showToast('One-time staff roster verified. Entering default workspace.');
        onNavigate('/home');
      } catch (err) {
        showErr(err.message);
      }
    });
  };

  await loadAndRender();
}
