// ============================================================================
// FIRST-TIME ROLE DATA SEEDING & 3-STAGE MAKER-CHECKER VETTING COMPONENT
// Maker (Driver / Godown Keeper / Accounts) -> Supervisor Vet -> Manager Auth & Approve
// Strict CSP safe: zero inline event handlers, full escapeHtml
// ============================================================================
import { api } from '../lib/api.js';
import { ROLE_META, userHasRole } from '../data/areas.js';
import { escapeHtml, formatIstDate, formatIstDateTime, getIstDateOffset, getIstToday, validateDocUpload } from '../lib/crypto.js';
import { compressCameraImage, compressUploadIfImage } from '../lib/imageCompress.js';
import { getTheme, toggleTheme } from '../lib/theme.js';
import { openModal, showToast } from './layout.js';
import { icon } from './icons.js';

function statusBadgeHtml(st) {
  if (st === 'APPROVED') return `<span class="badge badge-green">Approved by Manager ✓</span>`;
  if (st === 'PENDING_MANAGER') return `<span class="badge badge-navy">Vetted by Supervisor · Pending Manager Auth</span>`;
  if (st === 'RETURNED') return `<span class="badge badge-red">Returned — Re-submit</span>`;
  return `<span class="badge badge-amber">Pending Supervisor Vet</span>`;
}

function onboardingShellWrap(user, roleTitle, badgeText, innerHtml) {
  const curTheme = getTheme();
  return `
    <div class="login-shell" style="align-items:flex-start;padding:24px 16px;">
      <div class="card" style="max-width:920px;width:100%;margin:0 auto;">
        <div class="card-header" style="flex-wrap:wrap;gap:12px;">
          <div>
            <span class="badge badge-navy" style="margin-bottom:6px;">${escapeHtml(badgeText)}</span>
            <h2 class="card-title" style="font-size:20px;">${escapeHtml(roleTitle)}</h2>
            <p class="card-subtitle">${escapeHtml(user.full_name)} · ${escapeHtml(ROLE_META[user.role]?.label || user.role)} · ${escapeHtml(user.mobile_no)}</p>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button type="button" class="glass-icon-btn" id="ob-role-theme-btn" aria-label="Toggle Theme">
              ${icon(curTheme === 'dark' ? 'sun' : 'moon', 16)}
            </button>
            <button type="button" class="btn btn-outline btn-sm" id="ob-role-signout-btn">Sign Out</button>
          </div>
        </div>
        ${innerHtml}
      </div>
    </div>
  `;
}

function bindShellControls(app, onNavigate, rerender) {
  app.querySelector('#ob-role-theme-btn')?.addEventListener('click', () => {
    toggleTheme();
    rerender();
  });
  app.querySelector('#ob-role-signout-btn')?.addEventListener('click', async () => {
    await api.logout();
    onNavigate('/');
  });
}

async function processDocFileForUpload(folder, file) {
  if (!file) return null;
  validateDocUpload(file);
  const comp = await compressUploadIfImage(file, folder.toUpperCase());
  const up = await api.uploadPrivateDoc(folder, file.name, comp.blob);
  return up?.path || null;
}

function buildVehicleOnboardingFormHtml({ defaultOdo = 0 } = {}) {
  const defInsExpiry = getIstDateOffset(365);
  const defPucExpiry = getIstDateOffset(180);
  return `
    <form id="ob-vehicle-form" style="display:flex;flex-direction:column;gap:10px;">
      <div class="grid-3">
        <div class="form-row">
          <label class="form-label" for="ob-veh-reg">Vehicle Registration No. *</label>
          <input class="input" id="ob-veh-reg" name="vehicle_reg_no" required placeholder="e.g. XX-00-XX-0000" style="text-transform:uppercase;" />
        </div>
        <div class="form-row">
          <label class="form-label" for="ob-veh-type">Vehicle Type *</label>
          <input class="input" id="ob-veh-type" name="vehicle_type" required value="3-Wheeler LPG Delivery Auto" placeholder="3-Wheeler / LCV Truck" />
        </div>
        <div class="form-row">
          <label class="form-label" for="ob-veh-odo">Current Odometer (km) *</label>
          <input class="input" id="ob-veh-odo" type="number" min="0" name="last_odometer_km" value="${Number(defaultOdo || 0)}" required />
        </div>
      </div>

      <div class="card" style="margin:0;padding:10px 12px;border:1px solid var(--slate-200);">
        <strong style="font-size:12.5px;display:block;margin-bottom:8px;">Mandatory Vehicle Insurance Details</strong>
        <div class="grid-4">
          <div class="form-row">
            <label class="form-label" for="ob-ins-pol">Insurance Policy No. *</label>
            <input class="input" id="ob-ins-pol" name="insurance_policy_no" required placeholder="Policy No." />
          </div>
          <div class="form-row">
            <label class="form-label" for="ob-ins-name">Insurer Name</label>
            <input class="input" id="ob-ins-name" name="insurer_name" placeholder="e.g. New India Assurance" />
          </div>
          <div class="form-row">
            <label class="form-label" for="ob-ins-exp">Insurance Valid Upto *</label>
            <input class="input" id="ob-ins-exp" type="date" name="insurance_valid_upto" value="${escapeHtml(defInsExpiry)}" required />
          </div>
          <div class="form-row">
            <label class="form-label" for="ob-ins-file">Insurance Copy (PDF/Img)</label>
            <input class="input" id="ob-ins-file" type="file" accept="image/*,.pdf" />
          </div>
        </div>
      </div>

      <div class="card" style="margin:0;padding:10px 12px;border:1px solid var(--slate-200);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong style="font-size:12.5px;">Mandatory PUC Certificate Details</strong>
          <span class="badge badge-navy">Mandatory</span>
        </div>
        <div class="grid-4">
          <div class="form-row">
            <label class="form-label" for="ob-puc-no">PUC Certificate No. *</label>
            <input class="input" id="ob-puc-no" name="puc_cert_no" required placeholder="e.g. PUC-KA04-..." />
          </div>
          <div class="form-row">
            <label class="form-label" for="ob-puc-exp">PUC Valid Upto *</label>
            <input class="input" id="ob-puc-exp" type="date" name="puc_valid_upto" value="${defPucExpiry}" required />
          </div>
          <div class="form-row">
            <label class="form-label" for="ob-fire-exp">Fire Extinguisher Due</label>
            <input class="input" id="ob-fire-exp" type="date" name="fire_extinguisher_due" />
          </div>
          <div class="form-row">
            <label class="form-label" for="ob-puc-file">PUC Copy (PDF/Img)</label>
            <input class="input" id="ob-puc-file" type="file" accept="image/*,.pdf" />
          </div>
        </div>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button type="submit" class="btn btn-primary" id="btn-ob-submit-veh">
          ${icon('plus', 15)} <span>Submit Vehicle &amp; Docs → Supervisor Vet &amp; Manager Approval</span>
        </button>
      </div>
    </form>
  `;
}

function bindVehicleOnboardingForm(container, onSuccess) {
  container.querySelector('#ob-vehicle-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const fd = new FormData(form);
    const insFile = container.querySelector('#ob-ins-file')?.files?.[0] || null;
    const pucFile = container.querySelector('#ob-puc-file')?.files?.[0] || null;
    try {
      const insuranceDocPath = insFile ? await processDocFileForUpload('insurance', insFile) : null;
      const pucDocPath = pucFile ? await processDocFileForUpload('puc', pucFile) : null;
      const saved = await api.submitVehicleOnboarding({
        vehicle_reg_no: fd.get('vehicle_reg_no'),
        vehicle_type: fd.get('vehicle_type'),
        last_odometer_km: Number(fd.get('last_odometer_km') || 0),
        insurance_policy_no: fd.get('insurance_policy_no'),
        insurer_name: fd.get('insurer_name'),
        insurance_valid_upto: fd.get('insurance_valid_upto'),
        insurance_doc_path: insuranceDocPath,
        puc_cert_no: fd.get('puc_cert_no'),
        puc_valid_upto: fd.get('puc_valid_upto') || null,
        puc_doc_path: pucDocPath,
        fire_extinguisher_due: fd.get('fire_extinguisher_due') || null,
      });
      showToast(
        saved.onboarding_status === 'APPROVED'
          ? `Vehicle ${saved.vehicle_reg_no} registered & approved ✓`
          : saved.onboarding_status === 'PENDING_MANAGER'
          ? `Vehicle ${saved.vehicle_reg_no} submitted for Manager Approval ✓`
          : `Vehicle ${saved.vehicle_reg_no} submitted → routed for Supervisor vetting & Manager approval ✓`
      );
      if (onSuccess) await onSuccess(saved);
    } catch (err) {
      showToast(err.message, 'err');
    }
  });
}

export function openAddVehicleOnboardingModal(user, onSaved) {
  openModal(
    'Add Delivery Vehicle & Compliance Docs (Mandatory Insurance & PUC)',
    `
      <div class="alert-banner INFO" style="margin-bottom:12px;font-size:12.5px;">
        <div><strong>Approval Chain:</strong> Vehicle &amp; documents submitted by Driver are vetted by <strong>Supervisor</strong> first and then authorized &amp; approved by <strong>Manager</strong>.</div>
      </div>
      ${buildVehicleOnboardingFormHtml()}
    `,
    (mBody, close) => {
      bindVehicleOnboardingForm(mBody, async (saved) => {
        close();
        if (onSaved) await onSaved(saved);
      });
    }
  );
}

// ---------------------------------------------------------------------------
// 1. FIRST-TIME DRIVER / CO-DRIVER VEHICLE & DOCS SEEDING VIEW
// ---------------------------------------------------------------------------
export async function renderDriverVehicleOnboardingView(user, onNavigate) {
  const app = document.getElementById('app');

  const render = async () => {
    const vehicles = await api.listVehicles().catch(() => []);
    const canContinue = vehicles.length > 0;
    const inner = `
      <div class="alert-banner INFO" style="margin-bottom:14px;">
        <div>
          <strong>First-Time Driver Setup:</strong> Enter your Agency Delivery Vehicle No(s), Insurance details, and mandatory PUC Certificate.
          Supervisor will vet the details and Manager will authorize &amp; approve them.
        </div>
      </div>

      ${
        vehicles.length
          ? `<div class="table-wrap" style="margin-bottom:14px;">
              <table class="table">
                <thead><tr><th>Vehicle No.</th><th>Insurance</th><th>PUC (Mandatory)</th><th>Approval Status</th></tr></thead>
                <tbody>
                  ${vehicles
                    .map(
                      (v) => `<tr>
                        <td><strong>${escapeHtml(v.vehicle_reg_no)}</strong><div class="calm-muted">${escapeHtml(v.vehicle_type || '')} · Odo ${v.last_odometer_km || 0} km</div></td>
                        <td>${escapeHtml(v.insurance_policy_no)}<div class="calm-muted">Valid: ${v.insurance_valid_upto ? formatIstDate(v.insurance_valid_upto) : '—'}</div></td>
                        <td>${v.puc_cert_no ? `${escapeHtml(v.puc_cert_no)} (${v.puc_valid_upto ? formatIstDate(v.puc_valid_upto) : '—'})` : '<span class="calm-muted">Missing (Required)</span>'}</td>
                        <td>${statusBadgeHtml(v.onboarding_status || 'APPROVED')}</td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
          : `<div class="alert-banner WARNING" style="margin-bottom:14px;">No vehicles registered yet. Add your first delivery vehicle below to continue.</div>`
      }

      ${buildVehicleOnboardingFormHtml()}

      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:16px;padding-top:12px;border-top:1px solid var(--slate-200);">
        <span class="calm-muted">${canContinue ? 'You can add another vehicle or enter the Driver workspace.' : 'Submit at least 1 vehicle above to unlock your workspace.'}</span>
        <button type="button" class="btn btn-primary" id="btn-ob-drv-finish" ${canContinue ? '' : 'disabled'}>
          ${icon('check', 15)} <span>Continue to Driver Dashboard →</span>
        </button>
      </div>
    `;
    app.innerHTML = onboardingShellWrap(user, 'First-Login Setup: Add Delivery Vehicle & Insurance / PUC', 'First-Time Driver Onboarding', inner);
    bindShellControls(app, onNavigate, render);
    bindVehicleOnboardingForm(app, render);
    app.querySelector('#btn-ob-drv-finish')?.addEventListener('click', async () => {
      try {
        await api.completeRoleFirstRunSetup();
        showToast('Driver first-login setup saved ✓');
        onNavigate(ROLE_META[user.role]?.home || '/driver');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  };

  await render();
}

// ---------------------------------------------------------------------------
// 2. FIRST-TIME GODOWN KEEPER OPENING STOCK SEEDING VIEW
// ---------------------------------------------------------------------------
export async function renderGodownStockOnboardingView(user, onNavigate) {
  const app = document.getElementById('app');
  const today = getIstToday();

  const render = async () => {
    const stocks = await api.listStockEntries('ALL').catch(() => []);
    const initialSeeds = (stocks || []).filter((s) => s.entry_type === 'OPENING_STOCK');
    const inner = `
      <div class="alert-banner INFO" style="margin-bottom:14px;">
        <div>
          <strong>First-Time Godown Stock Seeding:</strong> Enter the physical opening count of cylinders, PRs, and Suraksha hoses inside the godown.
          It routes to <strong>Supervisor</strong> for vetting and <strong>Manager</strong> for final authorization &amp; approval.
        </div>
      </div>

      ${
        initialSeeds.length
          ? `<div class="info-strip" style="margin-bottom:14px;">
              <div>
                <strong>Opening Stock Logged (${formatIstDate(initialSeeds[0].entry_date)}):</strong>
                14.2kg: ${initialSeeds[0].filled_14kg} · 19kg: ${initialSeeds[0].filled_19kg} · 5kg: ${initialSeeds[0].filled_5kg} · Empty: ${initialSeeds[0].empty_total}
              </div>
              ${statusBadgeHtml(initialSeeds[0].onboarding_status || 'APPROVED')}
            </div>`
          : ''
      }

      <form id="ob-godown-stock-form" style="display:flex;flex-direction:column;gap:10px;">
        <div class="grid-3">
          <div class="form-row">
            <label class="form-label" for="ob-gdn-14">14.2 kg Filled Cylinders *</label>
            <input class="input" id="ob-gdn-14" type="number" min="0" name="filled_14kg" required value="0" />
          </div>
          <div class="form-row">
            <label class="form-label" for="ob-gdn-19">19 kg Commercial Filled *</label>
            <input class="input" id="ob-gdn-19" type="number" min="0" name="filled_19kg" required value="0" />
          </div>
          <div class="form-row">
            <label class="form-label" for="ob-gdn-5">5 kg Mini Filled *</label>
            <input class="input" id="ob-gdn-5" type="number" min="0" name="filled_5kg" required value="0" />
          </div>
        </div>
        <div class="grid-3">
          <div class="form-row">
            <label class="form-label" for="ob-gdn-emp">Empty Cylinders *</label>
            <input class="input" id="ob-gdn-emp" type="number" min="0" name="empty_total" required value="0" />
          </div>
          <div class="form-row">
            <label class="form-label" for="ob-gdn-pr">Pressure Regulators (PR) *</label>
            <input class="input" id="ob-gdn-pr" type="number" min="0" name="pr_stock_qty" required value="0" />
          </div>
          <div class="form-row">
            <label class="form-label" for="ob-gdn-hose">Suraksha Hoses *</label>
            <input class="input" id="ob-gdn-hose" type="number" min="0" name="suraksha_hose_qty" required value="0" />
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:8px;">
          <button type="submit" class="btn btn-primary" id="btn-ob-gdn-submit">
            ${icon('check', 15)} <span>${initialSeeds.length ? 'Re-submit Opening Stock' : 'Seed Opening Stock → Supervisor & Manager Approval'}</span>
          </button>
          <button type="button" class="btn btn-outline" id="btn-ob-gdn-skip">
            ${initialSeeds.length ? 'Continue to Godown Workspace →' : 'Skip & Continue to Godown →'}
          </button>
        </div>
      </form>
    `;
    app.innerHTML = onboardingShellWrap(user, 'First-Login Setup: Initial Godown Physical Stock Seed', 'First-Time Godown Onboarding', inner);
    bindShellControls(app, onNavigate, render);

    app.querySelector('#ob-godown-stock-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api.submitInitialGodownStock({
          entry_date: today,
          filled_14kg: Number(fd.get('filled_14kg') || 0),
          filled_19kg: Number(fd.get('filled_19kg') || 0),
          filled_5kg: Number(fd.get('filled_5kg') || 0),
          empty_total: Number(fd.get('empty_total') || 0),
          pr_stock_qty: Number(fd.get('pr_stock_qty') || 0),
          suraksha_hose_qty: Number(fd.get('suraksha_hose_qty') || 0),
        });
        await api.completeRoleFirstRunSetup();
        showToast('Initial Godown Stock seeded → sent for Supervisor vetting & Manager approval ✓');
        onNavigate(ROLE_META[user.role]?.home || '/godown');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    app.querySelector('#btn-ob-gdn-skip')?.addEventListener('click', async () => {
      try {
        await api.completeRoleFirstRunSetup();
        onNavigate(ROLE_META[user.role]?.home || '/godown');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  };

  await render();
}

// ---------------------------------------------------------------------------
// 3. FIRST-TIME ACCOUNTS EXPENSE APPROVAL FORMAT UPLOAD VIEW
// ---------------------------------------------------------------------------
export async function renderAccountsFormatOnboardingView(user, onNavigate) {
  const app = document.getElementById('app');

  const render = async () => {
    const config = await api.getConfig().catch(() => null);
    const fmt = config?.accountsExpenseFormat || null;
    const inner = `
      <div class="alert-banner INFO" style="margin-bottom:14px;">
        <div>
          <strong>First-Time Accounts Setup:</strong> Upload the signed Station Expense Approval Format (PDF or Image) used to cross-verify all agency expenses.
          Your upload goes to <strong>Supervisor</strong> for vetting and <strong>Manager</strong> for authorization &amp; approval.
        </div>
      </div>

      ${
        fmt
          ? `<div class="info-strip" style="margin-bottom:14px;">
              <div><strong>Current Uploaded Format:</strong> ${escapeHtml(fmt.name)} <span class="calm-muted">(${formatIstDateTime(fmt.uploadedAt)})</span></div>
              ${statusBadgeHtml(fmt.onboarding_status || 'APPROVED')}
            </div>`
          : ''
      }

      <form id="ob-acct-fmt-form" style="display:flex;flex-direction:column;gap:10px;">
        <div class="grid-2">
          <div class="form-row">
            <label class="form-label" for="ob-acct-fmt-name">Station Expense Format Title *</label>
            <input class="input" id="ob-acct-fmt-name" required value="${escapeHtml(fmt?.name || 'VITARAN Station Expense Approval Format')}" />
          </div>
          <div class="form-row">
            <label class="form-label" for="ob-acct-fmt-file">Upload Format File (Image or PDF &le; 350KB) *</label>
            <input class="input" id="ob-acct-fmt-file" type="file" accept="image/*,.pdf" required />
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:8px;">
          <button type="submit" class="btn btn-primary" id="btn-ob-acct-submit">
            ${icon('check', 15)} <span>Upload Station Format → Supervisor &amp; Manager Approval</span>
          </button>
          <button type="button" class="btn btn-outline" id="btn-ob-acct-skip">
            ${fmt ? 'Continue to Accounts Workspace →' : 'Skip & Upload Later on Expenses Tab →'}
          </button>
        </div>
      </form>
    `;
    app.innerHTML = onboardingShellWrap(user, 'First-Login Setup: Station Expense Approval Format', 'First-Time Accounts Onboarding', inner);
    bindShellControls(app, onNavigate, render);

    app.querySelector('#ob-acct-fmt-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = app.querySelector('#ob-acct-fmt-file')?.files?.[0];
      if (!file) {
        showToast('Select a valid image or PDF format file first.', 'err');
        return;
      }
      const fmtName = app.querySelector('#ob-acct-fmt-name')?.value?.trim() || file.name;
      try {
        const mime = String(file.type || '').toLowerCase();
        const isPdf = mime === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        let dataUrl = null;
        let storagePath = null;
        let blob = null;
        if (isPdf) {
          if (file.size > 350 * 1024) throw new Error('PDF format file must be <= 350 KB (or upload JPEG/PNG).');
          dataUrl = await new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result || ''));
            fr.onerror = () => reject(new Error('Failed to read PDF file.'));
            fr.readAsDataURL(file);
          });
        } else {
          const comp = await compressCameraImage(file, 'EXPENSE APPROVAL FORMAT');
          dataUrl = comp.dataUrl;
          blob = comp.blob;
        }
        if (!api.isDemoMode() && (blob || isPdf)) {
          const up = await api.uploadPrivateDoc('expense-formats', file.name, isPdf ? file : blob);
          storagePath = up?.path || null;
        }
        await api.saveAccountsExpenseFormat({ name: fmtName, path: storagePath, dataUrl });
        await api.completeRoleFirstRunSetup();
        showToast('Station Expense Approval Format uploaded → sent for Supervisor vetting & Manager approval ✓');
        onNavigate(ROLE_META[user.role]?.home || '/accounts');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    app.querySelector('#btn-ob-acct-skip')?.addEventListener('click', async () => {
      try {
        await api.completeRoleFirstRunSetup();
        onNavigate(ROLE_META[user.role]?.home || '/accounts');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  };

  await render();
}

// ---------------------------------------------------------------------------
// 4. SHARED FIRST-RUN & NEW VEHICLE VETTING QUEUE (SUPERVISOR VET -> MANAGER AUTH)
// ---------------------------------------------------------------------------
export function renderFirstRunVettingQueueCardHtml({ queue, viewRole } = {}) {
  if (!queue || !queue.totalPendingCount) return '';
  const isMgr = ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'].includes(viewRole);
  const isSup = viewRole === 'SHIFT_SUPERVISOR';

  const actionButtons = (kind, id, status) => {
    if (status === 'RETURNED') return `<span class="badge badge-red">Returned to Maker</span>`;
    if (status === 'PENDING_SUPERVISOR' && (isSup || isMgr)) {
      return `
        <div class="calm-row" style="gap:6px;flex-wrap:wrap;">
          ${isSup ? `<button type="button" class="btn btn-sm btn-primary" data-fr-act="SUPERVISOR_VET" data-fr-kind="${kind}" data-fr-id="${escapeHtml(id)}">Vet &amp; Forward → Manager</button>` : ''}
          ${isMgr ? `<button type="button" class="btn btn-sm btn-primary" data-fr-act="MANAGER_APPROVE" data-fr-kind="${kind}" data-fr-id="${escapeHtml(id)}">Auth &amp; Approve Directly ✓</button>` : ''}
          <button type="button" class="btn btn-sm btn-outline" data-fr-act="RETURN" data-fr-kind="${kind}" data-fr-id="${escapeHtml(id)}">Return</button>
        </div>`;
    }
    if (status === 'PENDING_MANAGER') {
      if (isMgr) {
        return `
          <div class="calm-row" style="gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm btn-primary" data-fr-act="MANAGER_APPROVE" data-fr-kind="${kind}" data-fr-id="${escapeHtml(id)}">Authorize &amp; Approve ✓</button>
            <button type="button" class="btn btn-sm btn-outline" data-fr-act="RETURN" data-fr-kind="${kind}" data-fr-id="${escapeHtml(id)}">Return</button>
          </div>`;
      }
      return `<span class="badge badge-navy">Vetted ✓ · Awaiting Manager Auth</span>`;
    }
    return statusBadgeHtml(status);
  };

  const rows = [
    ...(queue.vehicles || []).map((v) => ({
      kind: 'VEHICLE',
      id: v.vehicle_id || v.vehicle_reg_no,
      title: `Vehicle: ${v.vehicle_reg_no} (${v.vehicle_type || 'Delivery'})`,
      details: `Ins: ${v.insurance_policy_no || '—'} (Valid ${v.insurance_valid_upto ? formatIstDate(v.insurance_valid_upto) : '—'}) · PUC: ${v.puc_cert_no ? `${v.puc_cert_no} (${v.puc_valid_upto ? formatIstDate(v.puc_valid_upto) : '—'})` : 'Missing (Required)'} · Submitted by ${v.submitted_by_name || 'Driver'}`,
      status: v.onboarding_status,
    })),
    ...(queue.initialStocks || []).map((s) => ({
      kind: 'STOCK',
      id: s.entry_id,
      title: `Initial Godown Stock (${formatIstDate(s.entry_date)})`,
      details: `14.2kg: ${s.filled_14kg} · 19kg: ${s.filled_19kg} · 5kg: ${s.filled_5kg} · Empty: ${s.empty_total} · PR: ${s.pr_stock_qty} · Hoses: ${s.suraksha_hose_qty} · By ${s.entered_by_name || 'Godown Keeper'}`,
      status: s.onboarding_status,
    })),
    ...(queue.accountsFormat
      ? [
          {
            kind: 'ACCOUNTS_FORMAT',
            id: 'main',
            title: `Accounts Format: ${queue.accountsFormat.name || 'Station Expense Approval Format'}`,
            details: `Uploaded by ${queue.accountsFormat.uploadedByName || 'Accounts'} on ${formatIstDateTime(queue.accountsFormat.uploadedAt)}`,
            status: queue.accountsFormat.onboarding_status,
          },
        ]
      : []),
  ];

  return `
    <div class="card no-print" id="first-run-vetting-card" style="margin-top:14px;">
      <div class="card-header">
        <div>
          <h3 class="card-title">${icon('shield', 17)} <span>Role Setup Vetting &amp; Authorization Queue (Driver Vehicles · Godown Stock · Accounts Format)</span></h3>
          <p class="card-subtitle">Maker Submits → Supervisor Vets → Manager Authorizes &amp; Approves.</p>
        </div>
        <div class="calm-row" style="gap:6px;">
          <span class="badge badge-amber">${queue.pendingSupervisorCount} Supervisor Vet</span>
          <span class="badge badge-navy">${queue.pendingManagerCount} Manager Auth</span>
        </div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Setup Item &amp; Details</th><th>Stage</th><th>Action</th></tr></thead>
          <tbody>
            ${rows
              .map(
                (r) => `<tr>
                  <td><strong>${escapeHtml(r.title)}</strong><div class="calm-muted">${escapeHtml(r.details)}</div></td>
                  <td>${statusBadgeHtml(r.status)}</td>
                  <td>${actionButtons(r.kind, r.id, r.status)}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

export function bindFirstRunVettingQueueCard(container, { onRefresh } = {}) {
  if (!container) return;
  container.querySelectorAll('[data-fr-act]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.getAttribute('data-fr-act');
      const kind = btn.getAttribute('data-fr-kind');
      const id = btn.getAttribute('data-fr-id');

      const executeReview = async (remarks = '') => {
        if (kind === 'VEHICLE') await api.reviewVehicleOnboarding(id, { action, remarks });
        else if (kind === 'STOCK') await api.reviewInitialGodownStock(id, { action, remarks });
        else if (kind === 'ACCOUNTS_FORMAT') await api.reviewAccountsFormatOnboarding({ action, remarks });
        showToast(
          action === 'MANAGER_APPROVE'
            ? 'Setup item authorized & approved by Manager ✓'
            : action === 'SUPERVISOR_VET'
            ? 'Setup item vetted by Supervisor → forwarded for Manager Auth ✓'
            : 'Setup item returned for correction.'
        );
        if (onRefresh) onRefresh();
      };

      if (action === 'RETURN') {
        openModal(
          'Return Setup Submission for Correction',
          `<form id="fr-return-form" style="display:flex;flex-direction:column;gap:10px;">
            <div class="form-row">
              <label class="form-label" for="fr-ret-rem">Reason for Returning (>= 4 chars) *</label>
              <input class="input" id="fr-ret-rem" required minlength="4" placeholder="e.g. Policy number mismatch or unclear scan" />
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="submit" class="btn btn-danger">Return to Maker</button>
            </div>
          </form>`,
          (mBody, close) => {
            mBody.querySelector('#fr-return-form')?.addEventListener('submit', async (e) => {
              e.preventDefault();
              const rem = mBody.querySelector('#fr-ret-rem')?.value || '';
              try {
                await executeReview(rem);
                close();
              } catch (err) {
                showToast(err.message, 'err');
              }
            });
          }
        );
        return;
      }

      try {
        await executeReview('');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });
}
