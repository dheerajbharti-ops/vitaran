// ============================================================================
// SHARED UI LAYOUT: DECLUTTERED LIQUID GLASS TOPBAR + SLIDE-OVER DRAWER
// PROGRESSIVE CHEVRON ARROWS (BRANCH ROLE ONLY) + SETTINGS + CAMERA PROFILE
// ============================================================================
import { api } from '../lib/api.js';
import {
  ROLE_META,
  VALID_IDEA_CATEGORIES,
  VALID_LOGO_IDS,
  canApprovePrintFormats,
  canDirectPrint,
  canPrintOrDownload,
  canSendToSupervisorPrint,
  clearActiveViewRole,
  filterAlertsForViewRole,
  filterMismatchesForViewRole,
  formatUserRolesLabel,
  getActiveViewRole,
  getDisplayNameForViewRole,
  getRoleBandMeta,
  getRoleScopedPaths,
  getRoleSearchCatalog,
  getUserActiveRoles,
  setActiveViewRole,
  userHasRole,
} from '../data/areas.js';
import {
  escapeHtml,
  formatIstDate,
  formatIstDateTime,
  getIstToday,
  getManagerReportAlertStatus,
  sanitizePrintableHtml,
  setActiveDownloadActor,
} from '../lib/crypto.js';

const EMBLEM_URL_MAP = {
  'concept-1': '/logos/emblem-1.svg',
  'concept-2': '/logos/emblem-2.svg',
  'concept-3': '/logos/emblem-3.svg',
  'emblem-1': '/logos/emblem-1.svg',
  'emblem-2': '/logos/emblem-2.svg',
  'emblem-3': '/logos/emblem-3.svg',
};

function resolveEmblemUrl(logoId) {
  return EMBLEM_URL_MAP[String(logoId || '').trim()] || '/vitaran-logo.svg';
}
import { getTheme, getThemePreference, setTheme, toggleTheme } from '../lib/theme.js';
import { bindLangSwitch, getLang, renderLangSwitchHtml, t } from '../lib/i18n.js';
import { icon } from './icons.js';
import { renderProgressiveArrows } from './taskFlowVisualizer.js';
import { avatarBadgeHtml, canUploadProfilePhoto, openMyProfileModal } from './profileCameraModal.js';
import { confirmDestructiveAction } from './confirmDestructive.js';
import { openAgencyConfigEditorModal } from './templateEditor.js';
import { deepLinkTo, setTopbarTitle } from './flowKit.js';
import { startGuidedTour, stopGuidedTour } from './guidedTour.js';

export function triggerFlameCelebration() {
  // Intentionally disabled in Vitaran institutional UI (calm toast feedback only).
}

export function showToast(message, type = 'ok') {
  let host = document.getElementById('vitaran-toast-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'vitaran-toast-host';
    host.className = 'toast-container no-print';
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', type === 'err' ? 'alert' : 'status');
  el.setAttribute('aria-live', type === 'err' ? 'assertive' : 'polite');
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

let _prevModalFocusEl = null;
let _modalKeyHandler = null;

export function openModal(title, bodyHtml, onMount) {
  closeModal();
  _prevModalFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop no-print';
  backdrop.id = 'vitaran-modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="vitaran-modal-title">
      <div class="card-header">
        <h3 class="card-title" id="vitaran-modal-title">${escapeHtml(title)}</h3>
        <button type="button" class="btn btn-sm btn-outline" id="vitaran-modal-close" aria-label="${escapeHtml(t('close'))}">
          ${icon('x', 15)}
          <span>${escapeHtml(t('close'))}</span>
        </button>
      </div>
      <div id="vitaran-modal-body">${bodyHtml}</div>
    </div>
  `;
  document.body.appendChild(backdrop);
  const closeBtn = backdrop.querySelector('#vitaran-modal-close');
  closeBtn?.addEventListener('click', closeModal);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });
  _modalKeyHandler = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
      return;
    }
    if (e.key === 'Tab') {
      const box = backdrop.querySelector('.modal-box');
      if (!box) return;
      const focusables = Array.from(
        box.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  document.addEventListener('keydown', _modalKeyHandler);
  if (onMount) onMount(backdrop.querySelector('#vitaran-modal-body'), closeModal);
  requestAnimationFrame(() => closeBtn?.focus());
}

export function closeModal() {
  if (_modalKeyHandler) {
    document.removeEventListener('keydown', _modalKeyHandler);
    _modalKeyHandler = null;
  }
  document.getElementById('vitaran-modal-backdrop')?.remove();
  if (_prevModalFocusEl && typeof _prevModalFocusEl.focus === 'function' && document.contains(_prevModalFocusEl)) {
    _prevModalFocusEl.focus();
  }
  _prevModalFocusEl = null;
}

let _activeShellUser = null;

export function getActiveShellUser() {
  return _activeShellUser;
}

export function clearActiveShellUser() {
  _activeShellUser = null;
  if (typeof document !== 'undefined') {
    document.documentElement.removeAttribute('data-view-role');
  }
}

export function printBtnLabel(user, directLabel = 'Print / Save A4 PDF', queueLabel = 'Send to Supervisor to Print') {
  return canDirectPrint(user) ? directLabel : queueLabel;
}

export function triggerPrint(landscape = false, standaloneHtml = '', actorUser = null, docMeta = null) {
  const actor = actorUser || _activeShellUser;
  if (!actor || !canSendToSupervisorPrint(actor)) {
    showToast('Executive view is strictly read-only. Printing is restricted to Supervisor.', 'err');
    return false;
  }
  const sourceHtml =
    standaloneHtml ||
    document.querySelector('.print-sheet')?.outerHTML ||
    document.querySelector('#vitaran-page-content')?.innerHTML ||
    document.querySelector('#vitaran-view-root')?.innerHTML ||
    '';
  const safeHtml = sanitizePrintableHtml(sourceHtml);
  const directAllowed = canDirectPrint(actor) || (docMeta?.directPrint === true && canPrintOrDownload(actor));

  if (typeof document !== 'undefined' && !docMeta?.skipPreviewModal && !docMeta?.directPrint && safeHtml) {
    let selectedVariant = 'STANDARD';
    let extractedBlankDraft = null;
    let photoDataUrl = null;
    const fmtKey = 'CUSTOM_AGENCY_FORM';
    const canApproveFmt = canApprovePrintFormats(actor);

    const buildVariantHtml = (variant) => {
      if (variant === 'EXTRACTED_BLANK' && extractedBlankDraft) {
        const cols = Array.isArray(extractedBlankDraft.table_columns) && extractedBlankDraft.table_columns.length
          ? extractedBlankDraft.table_columns
          : ['Sl.', 'Date', 'Particulars', 'Qty / Reading', 'Checked By', 'Sign'];
        const blankRows = Array.from({ length: 12 }, (_, idx) => idx + 1);
        return sanitizePrintableHtml(`
          <div class="print-sheet">
            <div style="border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:8px;">
              <h2 style="margin:0;font-size:15px;">${escapeHtml(extractedBlankDraft.header_line_1 || extractedBlankDraft.format_title || 'Vitaran LPG Agency — BLANK REGISTER')}</h2>
              <div style="font-size:11px;">${escapeHtml(extractedBlankDraft.header_line_2 || extractedBlankDraft.body_notes_format || 'Blank Photo-Generated Format')}</div>
            </div>
            <table class="print-table">
              <thead><tr>${cols.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead>
              <tbody>${blankRows.map((n) => `<tr style="height:30px;">${cols.map((_, ci) => `<td>${ci === 0 ? `${n}.` : ''}</td>`).join('')}</tr>`).join('')}</tbody>
            </table>
          </div>
        `);
      }
      if (variant === 'COMPACT') {
        return `<div class="print-variant-compact" style="font-size:10.5px;line-height:1.3;">${safeHtml}</div>`;
      }
      if (variant === 'LETTERHEAD') {
        return `<div class="print-variant-letterhead">
          <div style="border:2px solid #000;padding:8px 12px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;">
            <div>
              <strong style="font-size:14px;">Vitaran LPG Agency · Central Distribution Hub</strong>
              <div style="font-size:11px;">Official Controlled Register · ${escapeHtml(docMeta?.doc_title || 'Operational Document')}</div>
            </div>
            <div style="font-size:10.5px;text-align:right;">Date: ${escapeHtml(docMeta?.doc_date || getIstToday())}<br/>Sign / Seal Box</div>
          </div>
          ${safeHtml}
        </div>`;
      }
      return safeHtml;
    };

    openModal(
      `Print Preview & Template Options — ${docMeta?.doc_title || 'A4 Document'}`,
      `
        <div id="vitaran-print-preview-wrap" style="display:flex;flex-direction:column;gap:12px;">
          <div class="calm-between">
            <div class="calm-row">
              <label class="form-label" for="tp-style-sel" style="margin:0;">Template Style:</label>
              <select class="input" id="tp-style-sel" style="width:auto;min-height:36px;">
                <option value="STANDARD">Standard IOCL B&amp;W Format</option>
                <option value="COMPACT">Compact Single-Page Table</option>
                <option value="LETTERHEAD">Official Letterhead + Seal Frame</option>
              </select>
            </div>
            <button type="button" class="btn btn-sm btn-primary" id="btn-tp-proceed">
              ${icon('printer', 14)} <span>${escapeHtml(printBtnLabel(actor, 'Print / Save A4 PDF', 'Send to Supervisor Print Queue'))}</span>
            </button>
          </div>

          <details class="calm-disclosure" id="tp-photo-studio">
            <summary class="calm-disclosure-summary">
              <span>${icon('camera', 14)} Photo → Auto-Generate Blank Template (Supervisor / Manager Approval)</span>
              <span class="badge badge-slate">Optional</span>
            </summary>
            <div class="calm-disclosure-body" style="display:flex;flex-direction:column;gap:8px;">
              <div class="calm-row">
                <input type="file" accept="image/*" capture="environment" class="input" id="tp-photo-in" style="flex:1;min-width:200px;" />
                <button type="button" class="btn btn-sm btn-outline" id="btn-tp-extract">Auto-Generate Blank Template</button>
              </div>
              <div id="tp-extract-status" class="calm-muted">Take or upload a photo of any paper register to auto-generate a blank A4 table, then send for Supervisor/Manager approval.</div>
              <div id="tp-extract-actions" class="calm-row" style="display:none;justify-content:flex-end;">
                <button type="button" class="btn btn-sm btn-outline" id="btn-tp-submit-fmt">Send for Supervisor / Manager Approval</button>
                ${
                  canApproveFmt
                    ? `<button type="button" class="btn btn-sm btn-success" id="btn-tp-approve-fmt">Approve Blank Format &amp; Apply</button>`
                    : ''
                }
              </div>
            </div>
          </details>

          <div id="tp-preview-box" style="max-height:52vh;overflow:auto;border:1px solid var(--border-hairline);border-radius:8px;padding:10px;background:#fff;color:#000;">
            ${buildVariantHtml('STANDARD')}
          </div>
        </div>
      `,
      (mBody, close) => {
        const styleSel = mBody.querySelector('#tp-style-sel');
        const previewBox = mBody.querySelector('#tp-preview-box');
        const statusEl = mBody.querySelector('#tp-extract-status');
        const actionsEl = mBody.querySelector('#tp-extract-actions');

        const refreshPreview = () => {
          if (previewBox) previewBox.innerHTML = buildVariantHtml(selectedVariant);
        };

        styleSel?.addEventListener('change', () => {
          selectedVariant = styleSel.value;
          refreshPreview();
        });

        mBody.querySelector('#tp-photo-in')?.addEventListener('change', async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          try {
            const { compressCameraImage } = await import('../lib/imageCompress.js');
            const comp = await compressCameraImage(file, 'FORMAT');
            photoDataUrl = comp.dataUrl;
            if (statusEl) statusEl.textContent = `Photo ready (${Math.round(comp.sizeBytes / 1024)} KB). Click "Auto-Generate Blank Template".`;
          } catch (err) {
            showToast(err.message, 'err');
          }
        });

        mBody.querySelector('#btn-tp-extract')?.addEventListener('click', async () => {
          if (!photoDataUrl) {
            showToast('Capture or select a register photo first.', 'err');
            return;
          }
          try {
            const res = await api.extractPrintFormatFromPhoto(fmtKey, photoDataUrl);
            extractedBlankDraft = {
              format_title: res?.extracted?.format_title || 'Photo-Generated Agency Blank Register',
              header_line_1: res?.extracted?.header_line_1 || 'Vitaran LPG Agency — CONTROLLED BLANK REGISTER',
              header_line_2: res?.extracted?.header_line_2 || 'Auto-Generated Blank Register Format (Pending Approval)',
              table_columns: res?.extracted?.table_columns || ['Sl.', 'Date', 'Particulars', 'Qty', 'Remarks', 'Initials'],
              body_notes_format: res?.extracted?.body_notes_format || '',
            };
            if (!styleSel.querySelector('option[value="EXTRACTED_BLANK"]')) {
              const opt = document.createElement('option');
              opt.value = 'EXTRACTED_BLANK';
              opt.textContent = 'Photo-Generated Blank Register';
              styleSel.appendChild(opt);
            }
            selectedVariant = 'EXTRACTED_BLANK';
            styleSel.value = 'EXTRACTED_BLANK';
            refreshPreview();
            if (actionsEl) actionsEl.style.display = 'flex';
            if (statusEl) statusEl.textContent = `Generated ${extractedBlankDraft.table_columns.length}-column blank template (${res?.provider || 'OCR'}). Send for Supervisor / Manager approval or approve directly.`;
            showToast('Blank template generated from photo!');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });

        mBody.querySelector('#btn-tp-submit-fmt')?.addEventListener('click', async () => {
          if (!extractedBlankDraft) return;
          try {
            await api.saveAgencyPrintFormat(fmtKey, extractedBlankDraft, false);
            showToast('Blank template sent to Supervisor / Manager for approval ✓');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });

        mBody.querySelector('#btn-tp-approve-fmt')?.addEventListener('click', async () => {
          if (!extractedBlankDraft) return;
          try {
            await api.saveAgencyPrintFormat(fmtKey, extractedBlankDraft, false);
            await api.reviewAgencyPrintFormat(fmtKey, {
              action: 'APPROVE',
              remarks: 'Approved via Print Preview Photo Studio',
            });
            showToast('Blank template approved by Supervisor / Manager & ready to print ✓');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });

        mBody.querySelector('#btn-tp-proceed')?.addEventListener('click', () => {
          const finalHtml = buildVariantHtml(selectedVariant);
          close();
          triggerPrint(landscape, finalHtml, actor, { ...docMeta, skipPreviewModal: true });
        });
      }
    );
    return true;
  }

  if (!directAllowed) {
    if (!safeHtml) {
      showToast('No printable document content found to send to Supervisor.', 'err');
      return false;
    }
    const todayStr = getIstToday();
    api
      .sendDocumentToSupervisorPrintQueue({
        doc_key: docMeta?.doc_key || '',
        doc_type: docMeta?.doc_type || 'AGENCY_DOCUMENT',
        doc_title: docMeta?.doc_title || document.title || 'Agency Document',
        doc_date: docMeta?.doc_date || todayStr,
        folder_ref: docMeta?.folder_ref || 'Folder 8 — Agency Print Queue',
        landscape: Boolean(landscape),
        html_content: safeHtml,
      })
      .then(() => {
        showToast('Final document sent to Supervisor Print Queue ✓');
      })
      .catch((err) => {
        showToast(err?.message || 'Failed to send document to Supervisor Print Queue.', 'err');
      });
    return true;
  }

  let host = document.getElementById('vitaran-standalone-print-host');
  if (standaloneHtml || docMeta?.directPrint) {
    if (!host) {
      host = document.createElement('div');
      host.id = 'vitaran-standalone-print-host';
      document.body.appendChild(host);
    }
    host.innerHTML = safeHtml;
    document.body.classList.add('printing-standalone-doc');
  } else {
    document.body.classList.remove('printing-standalone-doc');
  }
  if (landscape) {
    document.body.classList.add('print-mode-landscape');
  } else {
    document.body.classList.remove('print-mode-landscape');
  }
  const cleanup = () => {
    document.body.classList.remove('printing-standalone-doc');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  return true;
}

export function getNavRoutesForUser(user) {
  if (!user) return [];
  const viewRole = getActiveViewRole(user);
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-view-role', viewRole || '');
  }
  const scoped = new Set(getRoleScopedPaths(viewRole));
  const all = [
    { path: '/superadmin', label: t('role_superadmin'), short: 'Platform Admin', group: t('nav_governance'), ico: 'shield', roles: ['SUPERADMIN'] },
    { path: '/executive', label: t('role_executive'), short: 'Executive View', group: t('nav_governance'), ico: 'dashboard', roles: ['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'] },
    { path: '/head', label: t('role_head'), short: 'Agency Head', group: t('nav_command'), ico: 'shield', roles: ['SUPERADMIN', 'AGENCY_HEAD'] },
    { path: '/manager', label: t('role_manager'), short: 'Manager', group: t('nav_command'), ico: 'dashboard', roles: ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER'] },
    { path: '/billing', label: t('role_billing'), short: t('br_billing'), group: t('nav_ops'), ico: 'receipt', roles: ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'BILLING_CLERK'] },
    { path: '/godown', label: t('role_godown'), short: t('br_godown'), group: t('nav_ops'), ico: 'warehouse', roles: ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'GODOWN_KEEPER', 'SHIFT_SUPERVISOR'] },
    { path: '/driver', label: t('role_driver'), short: t('br_driver'), group: t('nav_ops'), ico: 'truck', roles: ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'DRIVER', 'CO_DRIVER'] },
    { path: '/accounts', label: t('role_accounts'), short: t('br_accounts'), group: t('nav_ops'), ico: 'calculator', roles: ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'ACCOUNTS'] },
    { path: '/logbook', label: t('role_logbook'), short: 'Logbook', group: t('nav_vault'), ico: 'book', roles: ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'DRIVER', 'CO_DRIVER'] },
    { path: '/forms', label: t('role_forms'), short: 'Vault', group: t('nav_vault'), ico: 'folderCheck', roles: ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC'] },
    { path: '/training', label: t('role_training'), short: 'Knowledge', group: t('nav_vault'), ico: 'book', roles: ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC'] },
    { path: '/handover', label: 'Handing / Taking Over', short: 'Handing / Taking Over', group: t('nav_command'), ico: 'fileText', roles: ['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'] },
    { path: '/flow-3d', label: '3D Operations Flow', short: '3D Flow', group: t('nav_vault'), ico: 'cube3d', roles: ['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC'] },
    { path: '/help', label: 'Quick Help', short: 'Help', group: t('nav_vault'), ico: 'info', roles: ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'] },
  ];
  return all.filter((r) => userHasRole(user, r.roles) && scoped.has(r.path));
}

function computeProgressiveFlowSteps(todayTrips, dss, eodSignoff) {
  const hasTrips = todayTrips.length > 0;
  const allGateOut = hasTrips && todayTrips.every((t) => Boolean(t.godown_out_at));
  const anyStarted = todayTrips.some((t) => Boolean(t.driver_started_at));
  const anyInField = todayTrips.some((t) => t.driver_started_at && !t.driver_submitted_at);
  const allDriverClosed = hasTrips && todayTrips.every((t) => Boolean(t.driver_submitted_at));
  const allGateInAndTallied = hasTrips && todayTrips.every((t) => Boolean(t.godown_in_at) && Boolean(t.billing_in_at));
  const dssAccountsDone = Boolean(dss?.accounts_verified_at);
  const eodMgrDone = Boolean(eodSignoff?.is_locked) && Boolean(dss?.is_locked);
  const oicCountersigned = Boolean(eodSignoff?.head_countersigned_at);

  const raw = [
    { name: t('st_billing'), branchRole: t('br_billing'), session: 'MORNING', done: hasTrips, mode: 'pending' },
    { name: t('st_godown_out'), branchRole: 'Godown · Sup · Mgr', session: 'MORNING', done: allGateOut, mode: 'pending' },
    { name: t('st_delivery'), branchRole: 'Driver · Delivery · Mech', session: 'MORNING', done: allDriverClosed, working: anyStarted && !allDriverClosed, mode: 'doing' },
    { name: 'Gate In & Closing', branchRole: 'Driver · Mech · Godown', session: 'POST_LUNCH', done: allGateInAndTallied, mode: 'pending' },
    { name: 'Accounts & Mail PU', branchRole: 'Accounts · Sup Docs', session: 'POST_LUNCH', done: dssAccountsDone, mode: 'pending' },
    { name: t('st_eod_mgr'), branchRole: 'Manager Post-Lunch → Agency Head', session: 'POST_LUNCH', done: eodMgrDone, mode: 'pending' },
  ];

  let activeIdx = raw.findIndex((s) => s.working);
  if (activeIdx === -1) activeIdx = raw.findIndex((s) => !s.done);

  const steps = raw.map((s, idx) => {
    let state = 'upcoming';
    if (s.done && (activeIdx === -1 || idx < activeIdx)) state = 'done';
    else if (idx === activeIdx) state = 'active';
    else if (idx < activeIdx) state = 'done';
    return {
      ...s,
      state,
      activePrefix: s.working ? `${t('flow_doing_role', { role: '' }).replace(/:\s*$/, ': ')}` : `${t('flow_pending_role', { role: '' }).replace(/:\s*$/, ': ')}`,
    };
  });

  const activeStep = activeIdx >= 0 ? raw[activeIdx] : null;
  const pendingSummary = !activeStep
    ? t('flow_eod_sent')
    : activeStep.working
    ? t('flow_doing_role', { role: activeStep.branchRole })
    : t('flow_pending_role', { role: activeStep.branchRole });

  return { steps, pendingSummary };
}

export function openAppImprovementIdeasModal(user) {
  const renderIdeasCardsHtml = (ideas) => {
    if (!ideas?.length) {
      return `<p style="font-size:12.5px;color:var(--slate-600);margin:6px 0;">No feedback logged yet. Share the first suggestion above using text or voice typing.</p>`;
    }
    return ideas
      .map(
        (item) => `
      <div class="drawer-card" style="padding:10px 12px;margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            <span class="badge badge-navy">${escapeHtml(item.category || 'Workflow / Speed')}</span>
            <strong style="font-size:12.5px;">${escapeHtml(item.submitted_by_name)}</strong>
            <span class="badge badge-slate">${escapeHtml(ROLE_META[item.submitted_by_role]?.short || item.submitted_by_role)}</span>
          </div>
          <span style="font-size:11px;color:var(--slate-600);">${formatIstDateTime(item.created_at)}</span>
        </div>
        <div style="font-size:13px;line-height:1.45;white-space:pre-wrap;">${escapeHtml(item.idea_text)}</div>
      </div>
    `
      )
      .join('');
  };

  const SpeechRecognitionCtor =
    typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
  const appLang = typeof getLang === 'function' ? getLang() : 'en';
  let voiceLang = appLang === 'hi' ? 'hi-IN' : appLang === 'kn' ? 'kn-IN' : 'en-IN';
  let recognition = null;
  let isListening = false;

  openModal(
    'Improve App — Give Feedback',
    `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div class="info-strip" style="font-size:12.5px;">
          <span>Submitting as <strong>${escapeHtml(user.full_name)}</strong> · Type or speak your suggestion (permanent log).</span>
        </div>
        <form id="app-idea-form" class="drawer-card" style="padding:12px;">
          <div class="form-row">
            <label class="form-label" for="idea-cat-sel">Category</label>
            <select class="input" name="category" id="idea-cat-sel">
              ${VALID_IDEA_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
            </select>
          </div>
          <div class="form-row">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
              <label class="form-label" for="idea-txt-in" style="margin:0;">Your Feedback / Improvement Idea *</label>
              <div class="vt-voice-bar">
                <select id="idea-voice-lang" class="vt-voice-lang-sel" aria-label="Voice typing language" ${SpeechRecognitionCtor ? '' : 'disabled'}>
                  <option value="en-IN" ${voiceLang === 'en-IN' ? 'selected' : ''}>English (IN)</option>
                  <option value="hi-IN" ${voiceLang === 'hi-IN' ? 'selected' : ''}>हिन्दी</option>
                  <option value="kn-IN" ${voiceLang === 'kn-IN' ? 'selected' : ''}>ಕನ್ನಡ</option>
                </select>
                <button type="button" class="btn btn-sm btn-outline" id="btn-idea-voice" ${SpeechRecognitionCtor ? '' : 'disabled'} title="${SpeechRecognitionCtor ? 'Speak your feedback' : 'Voice typing not supported in this browser'}">
                  ${icon('mic', 14)}
                  <span id="btn-idea-voice-lbl">${SpeechRecognitionCtor ? 'Voice Type' : 'Voice Unavailable'}</span>
                </button>
              </div>
            </div>
            <textarea class="input" name="idea_text" id="idea-txt-in" required minlength="8" rows="4" placeholder="Speak using Voice Type or type what can be simplified, fixed, or improved..."></textarea>
            <div id="idea-voice-status" class="calm-muted" style="margin-top:4px;min-height:16px;">${SpeechRecognitionCtor ? 'Tap Voice Type to dictate in English, Hindi, or Kannada.' : 'Voice typing requires Chrome, Edge, or Safari; you can type normally above.'}</div>
          </div>
          <button type="submit" class="btn btn-primary btn-block">${icon('plus', 15)} <span>Submit Feedback</span></button>
        </form>
        <div>
          <strong style="font-size:13px;display:block;margin-bottom:6px;">Logged Feedback &amp; Ideas</strong>
          <div id="app-ideas-list" style="max-height:36vh;overflow:auto;">Loading feedback…</div>
        </div>
      </div>
    `,
    async (mBody) => {
      const listHost = mBody.querySelector('#app-ideas-list');
      const txtEl = mBody.querySelector('#idea-txt-in');
      const voiceBtn = mBody.querySelector('#btn-idea-voice');
      const voiceLbl = mBody.querySelector('#btn-idea-voice-lbl');
      const voiceStatus = mBody.querySelector('#idea-voice-status');
      const langSel = mBody.querySelector('#idea-voice-lang');

      const stopVoice = () => {
        if (recognition && isListening) {
          try {
            recognition.stop();
          } catch {
            // ignore
          }
        }
        isListening = false;
        voiceBtn?.classList.remove('btn-voice-active');
        if (voiceLbl) voiceLbl.textContent = 'Voice Type';
      };

      langSel?.addEventListener('change', () => {
        voiceLang = langSel.value || 'en-IN';
        if (isListening) {
          stopVoice();
        }
      });

      if (SpeechRecognitionCtor && voiceBtn) {
        voiceBtn.addEventListener('click', () => {
          if (isListening) {
            stopVoice();
            if (voiceStatus) voiceStatus.textContent = 'Voice typing paused. You can edit or submit your feedback.';
            return;
          }
          try {
            recognition = new SpeechRecognitionCtor();
            recognition.lang = voiceLang;
            recognition.continuous = true;
            recognition.interimResults = true;
            const baseText = txtEl ? txtEl.value.trim() : '';
            let finalSegment = '';

            recognition.onstart = () => {
              isListening = true;
              voiceBtn.classList.add('btn-voice-active');
              if (voiceLbl) voiceLbl.textContent = 'Stop Listening';
              if (voiceStatus) voiceStatus.textContent = `Listening (${voiceLang})… speak clearly now.`;
            };

            recognition.onresult = (event) => {
              let interim = '';
              for (let i = event.resultIndex; i < event.results.length; i += 1) {
                const transcript = event.results[i][0]?.transcript || '';
                if (event.results[i].isFinal) {
                  finalSegment += `${transcript} `;
                } else {
                  interim += transcript;
                }
              }
              if (txtEl) {
                const combined = [baseText, finalSegment.trim(), interim.trim()].filter(Boolean).join(' ');
                txtEl.value = combined;
              }
              if (voiceStatus && interim) {
                voiceStatus.textContent = `Hearing: "${interim.trim()}"`;
              }
            };

            recognition.onerror = (ev) => {
              stopVoice();
              if (voiceStatus) {
                voiceStatus.textContent =
                  ev.error === 'not-allowed'
                    ? 'Microphone permission denied. Allow mic access in browser settings or type above.'
                    : `Voice typing stopped (${ev.error || 'error'}). You can type or try again.`;
              }
            };

            recognition.onend = () => {
              isListening = false;
              voiceBtn.classList.remove('btn-voice-active');
              if (voiceLbl) voiceLbl.textContent = 'Voice Type';
            };

            recognition.start();
          } catch (err) {
            stopVoice();
            if (voiceStatus) voiceStatus.textContent = err?.message || 'Could not start voice typing.';
          }
        });
      }

      // Stop microphone if modal closes
      document.getElementById('vitaran-modal-close')?.addEventListener('click', stopVoice, { once: true });

      const refreshIdeas = async () => {
        try {
          const ideas = await api.listAppImprovementIdeas();
          if (listHost) listHost.innerHTML = renderIdeasCardsHtml(ideas);
        } catch (err) {
          if (listHost) listHost.innerHTML = `<div class="alert-banner CRITICAL">${escapeHtml(err.message)}</div>`;
        }
      };
      await refreshIdeas();

      mBody.querySelector('#app-idea-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        stopVoice();
        const fd = new FormData(e.target);
        try {
          await api.addAppImprovementIdea({
            category: fd.get('category'),
            idea_text: fd.get('idea_text'),
          });
          showToast('Thank you! Feedback logged.');
          e.target.reset();
          if (voiceStatus) voiceStatus.textContent = 'Feedback saved. Tap Voice Type to add another.';
          await refreshIdeas();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    }
  );
}

function openSettingsModal(user, config, sessionStatus, onNavigate, currentPath) {
  const curPref = getThemePreference();
  const curTheme = getTheme();
  const viewRole = getActiveViewRole(user);
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-view-role', viewRole || '');
  }
  const isAgencyHead =
    viewRole === 'SUPERADMIN' ||
    (viewRole === 'AGENCY_HEAD' && config?.headCapabilities?.cap_agency_identity_branding !== false);
  const safeLogoId = VALID_LOGO_IDS.includes(config?.selectedLogo) ? config.selectedLogo : 'concept-1';
  const logoUrl = resolveEmblemUrl(safeLogoId);

  const html = `
    <div class="v-stack">
      <div class="drawer-card">
        <div class="v-between" style="padding-bottom:10px;">
          <div class="v-row">
            ${icon('globe', 18)}
            <strong>${escapeHtml(t('language'))}</strong>
          </div>
          <div id="set-lang-mount">${renderLangSwitchHtml()}</div>
        </div>
        <div class="v-between" style="padding-top:10px;border-top:1px solid var(--v-border);">
          <div class="v-row">
            ${icon(curTheme === 'dark' ? 'moon' : 'sun', 18)}
            <strong>Appearance Theme</strong>
          </div>
          <div class="topbar-role-switcher" role="group" aria-label="Appearance Theme">
            <button type="button" class="role-switch-pill ${curPref === 'system' ? 'active' : ''}" data-set-theme-pref="system">System</button>
            <button type="button" class="role-switch-pill ${curPref === 'light' ? 'active' : ''}" data-set-theme-pref="light">Light</button>
            <button type="button" class="role-switch-pill ${curPref === 'dark' ? 'active' : ''}" data-set-theme-pref="dark">Dark</button>
          </div>
        </div>
      </div>

      <div class="drawer-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:10px;">
            ${avatarBadgeHtml(user, 42)}
            <div>
              <strong>${escapeHtml(user.full_name)}</strong>
              <div style="font-size:11.5px;color:var(--slate-600);">${escapeHtml(ROLE_META[user.role]?.label || user.role)}${['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(user.role) ? '' : ` • ${escapeHtml(user.mobile_no)}`}</div>
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-primary" id="set-open-profile">
            ${icon('user', 15)}
            <span>My Profile</span>
          </button>
        </div>
      </div>

      ${
        isAgencyHead
          ? `<div class="drawer-card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                <div style="display:flex;align-items:center;gap:10px;">
                  <img src="${logoUrl}" alt="Agency Emblem" style="width:36px;height:36px;border-radius:8px;background:#fff;padding:2px;object-fit:contain;" />
                  <div>
                    <strong>${viewRole === 'SUPERADMIN' ? 'Platform Admin — Agency Name, Icon &amp; Policy' : 'Agency Head — RSP &amp; Anti-Fraud Config'}</strong>
                    <div style="font-size:11.5px;color:var(--slate-600);">${viewRole === 'SUPERADMIN' ? 'Agency Name, Icon/Emblem &amp; policy controls (RSP rates remain Agency Head-only)' : 'Agency Head-only RSP rates &amp; anti-fraud controls (Agency Name &amp; Icon are Platform Admin-only)'}</div>
                  </div>
                </div>
                <button type="button" class="btn btn-sm btn-navy" id="set-open-head-cfg">
                  ${icon('settings', 15)}
                  <span>Configure</span>
                </button>
              </div>
            </div>`
          : ''
      }

      <div class="drawer-card">
        <div style="font-size:12px;color:var(--slate-600);">
          <strong>Session Policy:</strong> ${escapeHtml(t('session_policy_short', { idle: sessionStatus.idleMins, max: sessionStatus.maxHrs }))} (${sessionStatus.idleRemainingMins}m remaining)
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${
            !['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(user.role)
              ? `<button type="button" class="btn btn-sm btn-outline" id="set-open-ideas">
                  ${icon('mic', 14)}
                  <span>Improve App: Give Feedback</span>
                </button>`
              : ''
          }
          ${
            api.isDemoMode()
              ? `<button type="button" class="btn btn-sm btn-danger" id="set-reset-demo-btn">
                  ${icon('refresh', 14)}
                  <span>${escapeHtml(t('reset_demo'))}</span>
                </button>`
              : ''
          }
        </div>
      </div>
    </div>
  `;

  openModal(t('settings'), html, (mBody, close) => {
    bindLangSwitch(mBody, () => {
      close();
      onNavigate(currentPath);
    });

    mBody.querySelectorAll('[data-set-theme-pref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextPref = btn.getAttribute('data-set-theme-pref');
        const effective = setTheme(nextPref);
        mBody.querySelectorAll('[data-set-theme-pref]').forEach((b) => {
          b.classList.toggle('active', b.getAttribute('data-set-theme-pref') === nextPref);
        });
        const topThemeBtn = document.getElementById('topbar-theme-btn');
        if (topThemeBtn) {
          topThemeBtn.setAttribute('aria-label', effective === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme');
          topThemeBtn.querySelector('[data-theme-seg="light"]')?.classList.toggle('is-active', effective !== 'dark');
          topThemeBtn.querySelector('[data-theme-seg="dark"]')?.classList.toggle('is-active', effective === 'dark');
        }
        showToast(`Theme set to ${nextPref === 'system' ? `System (${effective})` : nextPref}.`, 'info');
      });
    });

    mBody.querySelector('#set-open-profile')?.addEventListener('click', () => {
      close();
      openMyProfileModal(user, () => onNavigate(currentPath));
    });

    mBody.querySelector('#set-open-head-cfg')?.addEventListener('click', () => {
      close();
      openAgencyConfigEditorModal(config, () => onNavigate(currentPath));
    });

    mBody.querySelector('#set-open-ideas')?.addEventListener('click', () => {
      close();
      openAppImprovementIdeasModal(user);
    });

    mBody.querySelector('#set-reset-demo-btn')?.addEventListener('click', async () => {
      const ok = await confirmDestructiveAction({
        title: 'Reset Demo Data?',
        warningText: 'This erases all test trips, checklists, directives, staff edits, and profile photos entered today and restores factory seed data.',
        confirmLabel: 'Reset Demo Data Now',
        actionCode: 'RESET_DEMO_DB',
        targetSummary: { triggered_by: user.full_name, route: currentPath },
      });
      if (!ok) return;
      api.resetDemo();
      showToast('Demo data reset to clean state.', 'info');
      onNavigate('/');
    });
  });
}

let _drawerKeyHandler = null;
let _drawerResizeHandler = null;
let _drawerEdgeTouchStart = null;
let _drawerEdgeTouchEnd = null;

export async function renderShell(user, currentPath, contentHtml, onNavigate) {
  if (typeof document !== 'undefined') {
    document.body.classList.remove('vitaran-drawer-open');
  }
  _activeShellUser = user;
  setActiveDownloadActor(user);
  const app = document.getElementById('app');
  const meta = ROLE_META[user.role] || { label: user.role, rank: 3 };
  const viewRole = getActiveViewRole(user);
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-view-role', viewRole || '');
  }
  const displayName = getDisplayNameForViewRole(user, viewRole);
  const activeRoles = getUserActiveRoles(user);
  const isSuperAdminView = viewRole === 'SUPERADMIN';
  const navItems = getNavRoutesForUser(user);
  const homeLabel =
    viewRole === 'SUPERADMIN'
      ? 'Platform Admin Home'
      : `${ROLE_META[viewRole]?.short || 'Portal'} Home`;
  const currentNav =
    currentPath === '/home'
      ? { path: '/home', label: homeLabel, short: 'Home' }
      : navItems.find((r) => r.path === currentPath) || navItems[0] || { label: 'Portal' };
  const today = getIstToday();
  const curTheme = getTheme();

  let alerts = [];
  let config = null;
  let todayTrips = [];
  let dss = null;
  let eodSignoff = null;
  let tasks = [];
  let managerReportsToday = [];
  let criticalMismatches = [];
  let sessionStatus = { maxHrs: 12, idleMins: 30, idleRemainingMins: 30 };

  try {
    if (isSuperAdminView) {
      [config, sessionStatus] = await Promise.all([
        api.getConfig(),
        api.getSessionStatus().catch(() => ({ maxHrs: 12, idleMins: 30, idleRemainingMins: 30 })),
      ]);
    } else {
      [alerts, config, todayTrips, dss, eodSignoff, tasks, sessionStatus, managerReportsToday, criticalMismatches] = await Promise.all([
        api.listAlerts(),
        api.getConfig(),
        api.listTrips({ fromDate: today, toDate: today }).catch(() => []),
        api.getDss(today).catch(() => null),
        api.getEodSignoff(today).catch(() => null),
        api.listTasks().catch(() => []),
        api.getSessionStatus().catch(() => ({ maxHrs: 12, idleMins: 30, idleRemainingMins: 30 })),
        viewRole === 'OPS_MANAGER' ? api.listManagerReports(today).catch(() => []) : Promise.resolve([]),
        api.listCriticalMismatches().catch(() => []),
      ]);
    }
  } catch {
    // non-blocking shell state
  }

  alerts = filterAlertsForViewRole(alerts, viewRole);
  criticalMismatches = filterMismatchesForViewRole(criticalMismatches, viewRole);

  const reportAlertStatus = viewRole === 'OPS_MANAGER' ? getManagerReportAlertStatus(managerReportsToday) : null;
  const overdueManagerItems = [];
  if (reportAlertStatus?.morningOverdue) {
    overdueManagerItems.push({
      type: 'MORNING',
      label: `Morning Report overdue since 10:30 AM IST (Current IST: ${reportAlertStatus.nowIst} hrs) — Review & submit to Agency Head.`,
      btn: 'Open Morning Report',
    });
  }
  if (reportAlertStatus?.eveningOverdue) {
    overdueManagerItems.push({
      type: 'EVENING',
      label: `Evening Report overdue since 17:30 HR IST (Current IST: ${reportAlertStatus.nowIst} hrs) — Review & submit to Agency Head.`,
      btn: 'Open Evening Report',
    });
  }

  const safeLogoId = VALID_LOGO_IDS.includes(config?.selectedLogo) ? config.selectedLogo : 'concept-1';
  const logoUrl = resolveEmblemUrl(safeLogoId);
  const isExecViewer = ['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(viewRole);
  const showConfigAck = Boolean(config?.pending_manager_ack && ['AGENCY_HEAD', 'OPS_MANAGER'].includes(viewRole));
  const groups = [t('nav_governance'), t('nav_command'), t('nav_ops'), t('nav_vault')];
  const { steps, pendingSummary } = computeProgressiveFlowSteps(todayTrips, dss, eodSignoff);

  const nowMs = Date.now();
  const visibleMismatches = (criticalMismatches || []).filter((m) => m.report_date === today || !m.resolved_at);
  const isSubordinateView = ['SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC'].includes(viewRole);
  const pendingSubTasks = isSubordinateView
    ? tasks.filter(
        (tItem) =>
          tItem.assigned_to_user_id === user.user_id &&
          tItem.status === 'PENDING' &&
          ((tItem.snooze_count || 0) >= 3 || !tItem.snoozed_until || new Date(tItem.snoozed_until).getTime() <= nowMs)
      )
    : [];
  const assignerRedLockedTasks = ['AGENCY_HEAD', 'OPS_MANAGER'].includes(viewRole)
    ? tasks.filter((tItem) => tItem.status === 'PENDING' && (tItem.snooze_count || 0) >= 3)
    : [];
  const ncoAuthTasks = viewRole === 'SHIFT_SUPERVISOR' ? tasks.filter((tItem) => tItem.status === 'AWAITING_SUP_AUTH') : [];

  const buildNavLinksHtml = () => {
    const allowedModules = [];
    const seenKeys = new Set();
    const pushItem = (modName, item) => {
      const k = `${modName}:${item.path}:${item.tab || ''}:${item.sub || ''}:${item.anchorId || ''}`;
      if (seenKeys.has(k)) return;
      seenKeys.add(k);
      let mod = allowedModules.find((m) => m.name === modName);
      if (!mod) {
        mod = { name: modName, items: [] };
        allowedModules.push(mod);
      }
      mod.items.push(item);
    };

    // Map permitted routes cleanly onto the 8 Vitaran Institutional Modules
    const modForPath = {
      '/executive': 'Overview',
      '/head': 'Overview',
      '/manager': 'Overview',
      '/billing': 'Counter & Billing',
      '/accounts': 'Counter & Billing',
      '/godown': 'Godown',
      '/driver': 'Vehicles & Drivers',
      '/logbook': 'Vehicles & Drivers',
      '/forms': 'Registers',
      '/training': 'Staff & Access',
      '/handover': 'Administration',
      '/superadmin': 'Administration',
      '/flow-3d': 'Administration',
      '/help': 'Administration',
    };

    navItems.forEach((n) => {
      pushItem(modForPath[n.path] || 'Overview', { path: n.path, label: n.label, ico: n.ico });
    });

    // Expose natural 8-module deep-links for Manager & Agency Head within their own permitted routes (zero RBAC change)
    if (viewRole === 'OPS_MANAGER') {
      pushItem('Counter & Billing', { path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'eod_dss', subKey: 'vitaran_mgr_esub', sub: 'cash_advance', label: 'Sales, Receipts & Expenses', ico: 'receipt' });
      pushItem('Godown', { path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'godown', label: 'Godown Checks & Stock', ico: 'warehouse' });
      pushItem('Reports', { path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'stack', anchorId: 'mgr-formal-reports-card', label: 'Morning / Evening Reports', ico: 'fileText' });
      pushItem('Staff & Access', { path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'team', subKey: 'vitaran_mgr_tsub', sub: 'attendance', label: 'Daily Attendance & Team', ico: 'users' });
    } else if (viewRole === 'AGENCY_HEAD') {
      pushItem('Agency Head Command', { path: '/head', tabKey: 'vitaran_head_tab', tab: 'digest', label: 'Command Digest (Read-Only)', ico: 'dashboard' });
      pushItem('Agency Head Command', { path: '/head', tabKey: 'vitaran_head_tab', tab: 'stats', label: 'Historical Stats & Load', ico: 'truck' });
      pushItem('Agency Head Decisions', { path: '/head', tabKey: 'vitaran_head_tab', tab: 'decisions', subKey: 'vitaran_head_dsub', sub: 'expenses', label: 'Expense Sanctions (≤/>₹5k)', ico: 'calculator' });
      pushItem('Agency Head Decisions', { path: '/head', tabKey: 'vitaran_head_tab', tab: 'decisions', subKey: 'vitaran_head_dsub', sub: 'directives', label: 'Issue Directives & Checks', ico: 'clipboard' });
      pushItem('Agency Head Decisions', { path: '/head', tabKey: 'vitaran_head_tab', tab: 'decisions', subKey: 'vitaran_head_dsub', sub: 'monthend', label: 'Month-End Countersigns', ico: 'checkSquare' });
      pushItem('Agency Head Decisions', { path: '/head', tabKey: 'vitaran_head_tab', tab: 'decisions', subKey: 'vitaran_head_dsub', sub: 'governance', label: 'Returns, Staff & Resets', ico: 'shield' });
    } else if (viewRole === 'SUPERADMIN') {
      pushItem('Platform Admin Governance', { path: '/superadmin', tabKey: 'vitaran_sa_tab', tab: 'exec', label: 'Leadership, Agency Head & Manager', ico: 'shield' });
      pushItem('Platform Admin Governance', { path: '/superadmin', tabKey: 'vitaran_sa_tab', tab: 'governance', label: 'Agency Name, Icon & Audit', ico: 'settings' });
      pushItem('Platform Admin Governance', { path: '/superadmin', tabKey: 'vitaran_sa_tab', tab: 'users', subKey: 'vitaran_sa_usub', sub: 'directory', label: 'Users & Logins', ico: 'users' });
      pushItem('Platform Admin Governance', { path: '/superadmin', tabKey: 'vitaran_sa_tab', tab: 'controls', subKey: 'vitaran_sa_csub', sub: 'head_caps', label: 'Controls & Role Gates', ico: 'lock' });
    }

    const ORDERED_MODULES = [
      'Overview',
      'Platform Admin Governance',
      'Agency Head Command',
      'Agency Head Decisions',
      'Counter & Billing',
      'Godown',
      'Vehicles & Drivers',
      'Registers',
      'Reports',
      'Staff & Access',
      'Administration',
    ];

    const MODULE_LABELS = {
      Overview: 'Overview',
      'Platform Admin Governance': 'Platform Admin Governance',
      'Agency Head Command': 'Agency Head Command',
      'Agency Head Decisions': 'Agency Head Decisions',
      'Counter & Billing': 'Counter & Billing',
      Godown: 'Godown',
      'Vehicles & Drivers': 'Fleet & Drivers',
      Registers: 'Registers',
      Reports: 'Reports',
      'Staff & Access': 'Staff & Access',
      Administration: 'Administration',
    };

    const homeLinkHtml = `
      <a href="/home" data-nav="/home" class="nav-link ${currentPath === '/home' ? 'active' : ''}">
        ${icon('grid', 17)}
        <span>Workflow Home</span>
      </a>
    `;

    return homeLinkHtml + ORDERED_MODULES
      .map((mName) => allowedModules.find((m) => m.name === mName))
      .filter(Boolean)
      .map((mod) => {
        const omitHeading = allowedModules.length <= 3 && viewRole !== 'SUPERADMIN';
        return `
          ${omitHeading ? '' : `<div class="sidebar-group-label">${escapeHtml(MODULE_LABELS[mod.name] || mod.name)}</div>`}
          ${mod.items
            .map((item) => {
              const isActive = !item.tab && currentPath === item.path;
              const dlAttrs = item.tab
                ? `data-shell-dl="1" data-deeplink-path="${escapeHtml(item.path)}" data-deeplink-tab-key="${escapeHtml(item.tabKey || '')}" data-deeplink-tab="${escapeHtml(item.tab || '')}" data-deeplink-sub-key="${escapeHtml(item.subKey || '')}" data-deeplink-sub="${escapeHtml(item.sub || '')}" data-deeplink-anchor="${escapeHtml(item.anchorId || '')}"`
                : `data-nav="${escapeHtml(item.path)}"`;
              return `
                <a href="${escapeHtml(item.path)}" ${dlAttrs} class="nav-link ${isActive ? 'active' : ''}">
                  ${icon(item.ico, 17)}
                  <span>${escapeHtml(item.label)}</span>
                </a>
              `;
            })
            .join('')}
        `;
      })
      .join('');
  };

  const buildMobileBottomItems = () => {
    const homePath = ROLE_META[viewRole]?.home || navItems[0]?.path || '/forms';
    const isTabActive = (path, tabKey, tabVal, subKey, subVal) => {
      if (currentPath !== path) return false;
      if (!tabKey || !tabVal) return true;
      const curTab = sessionStorage.getItem(tabKey);
      if (curTab !== tabVal) return false;
      if (subKey && subVal) return sessionStorage.getItem(subKey) === subVal;
      return true;
    };

    if (viewRole === 'OPS_MANAGER') {
      const mTab = sessionStorage.getItem('vitaran_mgr_tab') || 'stack';
      return [
        { label: 'Home', ico: 'dashboard', path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'stack', active: currentPath === '/manager' && mTab === 'stack' },
        { label: 'DSS & PAD', ico: 'receipt', path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'eod_dss', active: currentPath === '/manager' && mTab === 'eod_dss' },
        { label: 'Godown', ico: 'warehouse', path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'godown', active: currentPath === '/manager' && mTab === 'godown' },
        { label: 'Team/Att', ico: 'users', path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'team', active: currentPath === '/manager' && mTab === 'team' },
      ];
    }
    if (viewRole === 'AGENCY_HEAD') {
      const oTab = sessionStorage.getItem('vitaran_head_tab') || 'digest';
      return [
        { label: 'Brief', ico: 'dashboard', path: '/head', tabKey: 'vitaran_head_tab', tab: 'digest', active: currentPath === '/head' && oTab === 'digest' },
        { label: 'Stats', ico: 'truck', path: '/head', tabKey: 'vitaran_head_tab', tab: 'stats', active: currentPath === '/head' && oTab === 'stats' },
        { label: 'Decisions', ico: 'shield', path: '/head', tabKey: 'vitaran_head_tab', tab: 'decisions', active: currentPath === '/head' && oTab === 'decisions' },
      ];
    }
    if (viewRole === 'SHIFT_SUPERVISOR') {
      return [
        { label: 'Godown', ico: 'warehouse', path: '/godown', active: currentPath === '/godown' },
        { label: 'Filing/Att', ico: 'folderCheck', path: '/forms', tabKey: 'vitaran_forms_tab', tab: 'queue', active: isTabActive('/forms', 'vitaran_forms_tab', 'queue') || (currentPath === '/forms' && !sessionStorage.getItem('vitaran_forms_tab')) },
        { label: 'Logbook', ico: 'truck', path: '/logbook', active: currentPath === '/logbook' },
        { label: 'Handover', ico: 'clipboard', path: '/handover', active: currentPath === '/handover' },
      ];
    }
    if (viewRole === 'GODOWN_KEEPER') {
      const gTab = sessionStorage.getItem('vitaran_gdn_tab') || 'out';
      return [
        { label: 'Gate Out', ico: 'godownOut', cls: 'mbn-gate-out', path: '/godown', tabKey: 'vitaran_gdn_tab', tab: 'out', active: currentPath === '/godown' && gTab === 'out' },
        { label: 'Gate In', ico: 'godownIn', cls: 'mbn-gate-in', path: '/godown', tabKey: 'vitaran_gdn_tab', tab: 'in', active: currentPath === '/godown' && gTab === 'in' },
        { label: 'Stock/PAD', ico: 'calculator', path: '/godown', tabKey: 'vitaran_gdn_tab', tab: 'stock', active: currentPath === '/godown' && gTab === 'stock' },
        { label: 'Safety', ico: 'shield', path: '/godown', tabKey: 'vitaran_gdn_tab', tab: 'safety', active: currentPath === '/godown' && gTab === 'safety' },
      ];
    }
    if (viewRole === 'BILLING_CLERK') {
      const bTab = sessionStorage.getItem('vitaran_bill_tab') || 'morning';
      return [
        { label: 'Dispatch', ico: 'receipt', path: '/billing', tabKey: 'vitaran_bill_tab', tab: 'morning', active: currentPath === '/billing' && bTab === 'morning' },
        { label: 'Eve Tally', ico: 'calculator', path: '/billing', tabKey: 'vitaran_bill_tab', tab: 'evening', active: currentPath === '/billing' && bTab === 'evening' },
        { label: 'LGS Credit', ico: 'alert', path: '/billing', tabKey: 'vitaran_bill_tab', tab: 'credit', active: currentPath === '/billing' && bTab === 'credit' },
        { label: 'Forms', ico: 'folderCheck', path: '/forms', active: currentPath === '/forms' },
      ];
    }
    if (viewRole === 'ACCOUNTS') {
      const aTab = sessionStorage.getItem('vitaran_acct_tab') || 'dss';
      return [
        { label: 'DSS', ico: 'calculator', path: '/accounts', tabKey: 'vitaran_acct_tab', tab: 'dss', active: currentPath === '/accounts' && aTab === 'dss' },
        { label: 'PAD Ledger', ico: 'zap', path: '/accounts', tabKey: 'vitaran_acct_tab', tab: 'pad', active: currentPath === '/accounts' && aTab === 'pad' },
        { label: 'Credit SLA', ico: 'alert', path: '/accounts', tabKey: 'vitaran_acct_tab', tab: 'credits', active: currentPath === '/accounts' && aTab === 'credits' },
        { label: 'Expenses', ico: 'receipt', path: '/accounts', tabKey: 'vitaran_acct_tab', tab: 'expenses', active: currentPath === '/accounts' && aTab === 'expenses' },
      ];
    }
    if (viewRole === 'DRIVER' || viewRole === 'CO_DRIVER') {
      return [
        { label: 'My Trips', ico: 'truck', path: '/driver', active: currentPath === '/driver' },
        { label: 'Logbook', ico: 'clipboard', path: '/logbook', active: currentPath === '/logbook' },
        { label: 'Forms', ico: 'folderCheck', path: '/forms', active: currentPath === '/forms' },
        { label: 'Help', ico: 'book', path: '/help', active: currentPath === '/help' },
      ];
    }
    if (viewRole === 'MECHANIC') {
      return [
        { label: 'Workshop', ico: 'wrench', path: '/forms', tabKey: 'vitaran_forms_tab', tab: 'queue', active: currentPath === '/forms' },
        { label: 'Training', ico: 'shield', path: '/training', active: currentPath === '/training' },
        { label: 'Help', ico: 'book', path: '/help', active: currentPath === '/help' },
      ];
    }
    if (viewRole === 'EXECUTIVE_DIRECTOR' || viewRole === 'BOARD_CHAIR') {
      return [];
    }
    if (viewRole === 'SUPERADMIN') {
      const sTab = sessionStorage.getItem('vitaran_sa_tab') || 'exec';
      return [
        { label: 'Leadership', ico: 'shield', path: '/superadmin', tabKey: 'vitaran_sa_tab', tab: 'exec', active: currentPath === '/superadmin' && sTab === 'exec' },
        { label: 'Users', ico: 'users', path: '/superadmin', tabKey: 'vitaran_sa_tab', tab: 'users', active: currentPath === '/superadmin' && sTab === 'users' },
        { label: 'Controls', ico: 'settings', path: '/superadmin', tabKey: 'vitaran_sa_tab', tab: 'controls', active: currentPath === '/superadmin' && sTab === 'controls' },
        { label: 'Config', ico: 'clipboard', path: '/superadmin', tabKey: 'vitaran_sa_tab', tab: 'governance', active: currentPath === '/superadmin' && sTab === 'governance' },
      ];
    }
    return [{ label: 'Home', ico: 'dashboard', path: homePath, active: currentPath === homePath }];
  };

  const band = getRoleBandMeta(viewRole);
  const searchCatalog = getRoleSearchCatalog(viewRole);
  const showDailyFlowBar =
    !isSuperAdminView && !isExecViewer && ['/manager', '/billing', '/godown', '/driver', '/accounts'].includes(currentPath);
  const dailyFlowOpen = showDailyFlowBar && sessionStorage.getItem('vitaran_flow_collapsed') === '0';
  const navNoticesCount = isSuperAdminView || isExecViewer
    ? 0
    : overdueManagerItems.length +
      (showConfigAck ? 1 : 0) +
      alerts.length +
      visibleMismatches.length +
      pendingSubTasks.length +
      assignerRedLockedTasks.length +
      ncoAuthTasks.length;
  const urgentNoticesCount = isSuperAdminView || isExecViewer
    ? 0
    : overdueManagerItems.length +
      alerts.filter((a) => a.severity === 'CRITICAL').length +
      visibleMismatches.length +
      assignerRedLockedTasks.length +
      pendingSubTasks.filter((tItem) => (tItem.snooze_count || 0) >= 3).length;
  const immediateNoticesCount = urgentNoticesCount;
  const followUpNoticesCount = Math.max(0, navNoticesCount - immediateNoticesCount);
  const immediateAlerts = alerts.filter((a) => a.severity === 'CRITICAL');
  const followUpAlerts = alerts.filter((a) => a.severity !== 'CRITICAL');
  const immediateSubTasks = pendingSubTasks.filter((tItem) => (tItem.snooze_count || 0) >= 3);
  const followUpSubTasks = pendingSubTasks.filter((tItem) => (tItem.snooze_count || 0) < 3);

  const renderOperationalAlertCard = (a, tier) => {
    const isImmediate = tier === 'immediate';
    const isExpiry = a.alert_type === 'STATUTORY_EXPIRY';
    const isOverdueCredit = a.alert_type === 'CREDIT_OVERDUE_5D';
    const isAuditReminder = a.alert_type === 'IOCL_AUDIT_REMINDER';
    const isCashAdvAlert = ['CASH_ADVANCE_MISMATCH', 'CASH_ADVANCE_REQ_PENDING'].includes(a.alert_type);
    const isExpenseQueueAlert = ['EXPENSE_PENDING_ACCOUNTS', 'EXPENSE_ACCOUNTS_VERIFIED', 'EXPENSE_PENDING_HEAD'].includes(a.alert_type);
    const isLockAlert = a.alert_type === 'ACCOUNT_LOCKED_3_FAILURES';
    const isResetReqAlert = a.alert_type === 'PASSWORD_RESET_PENDING';
    const isTplApprovalAlert = a.alert_type === 'PRINT_FORMAT_PENDING_APPROVAL';
    const isPrintBacklogAlert = a.alert_type === 'PRINT_FILING_BACKLOG_3D';
    const isSupPrintQueueAlert = a.alert_type === 'SUPERVISOR_PRINT_QUEUE';
    const isSupPrintOverdue2dAlert = a.alert_type === 'SUPERVISOR_PRINT_OVERDUE_2D';
    const isPocketsSetupAlert = a.alert_type === 'DELIVERY_POCKETS_SETUP';
    const isEodArchiveAlert = ['EOD_WEEKLY_HDD_OVERDUE', 'EOD_ARCHIVE_FLAGGED', 'EOD_ARCHIVE_MANAGER_REVIEW'].includes(a.alert_type);
    const isAttApprovalAlert = a.alert_type === 'ATTENDANCE_PENDING_MANAGER';
    const isDeptVacancyAlert = a.alert_type === 'DEPT_VACANCY_CRITICAL';
    const isOicReportBuzzAlert = a.alert_type === 'HEAD_REPORT_REMINDER_BUZZ';
    const isFirstRunVetAlert = ['FIRST_RUN_VET_PENDING', 'FIRST_RUN_APPROVAL_PENDING'].includes(a.alert_type);
    const isPadAlert = ['PAD_INIT_REQUIRED', 'PAD_BALANCE_LOW', 'PAD_STOCK_DEBIT_NOTICE'].includes(a.alert_type);
    const isPlantStockInNotice = a.alert_type === 'PLANT_STOCK_IN_NOTICE';
    const isLgsDailyReminder = a.alert_type === 'LGS_CREDIT_DAILY_REMINDER';
    const isEssentialDataAlert = String(a.alert_type || '').startsWith('ESSENTIAL_DATA_');
    const isSdmsTrainingAlert = String(a.alert_type || '').startsWith('SDMS_TRAINING_');
    const tierCls = isImmediate ? 'CRITICAL alert-tier--immediate' : 'WARNING alert-tier--later';
    return `
      <div class="alert-banner ${tierCls}">
        <div class="alert-banner-main">
          ${icon(isImmediate ? 'alert' : 'bell', 17)}
          <div>
            <strong>[${escapeHtml(a.alert_type)}]</strong> ${escapeHtml(a.message)}
            <span style="font-size:11px;opacity:0.8;margin-left:6px;">(${formatIstDateTime(a.created_at)})</span>
          </div>
        </div>
        ${
          isSdmsTrainingAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge ${isImmediate ? 'badge-red' : 'badge-amber'}">${a.alert_type === 'SDMS_TRAINING_SUPERVISOR_TASK' ? 'Agency Head Direct Task → Supervisor' : a.alert_type === 'SDMS_TRAINING_TRACKING_INFO' ? 'Info / Tracking (Supervisor executing)' : 'Mandatory Sequential Training'}</span>
                ${viewRole === 'AGENCY_HEAD' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="decisions" data-deeplink-sub-key="vitaran_head_dsub" data-deeplink-sub="governance">Track Training →</button>` : `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/training" data-deeplink-tab-key="vitaran_trn_tab" data-deeplink-tab="supervised">${a.alert_type === 'SDMS_TRAINING_SUPERVISOR_TASK' ? 'Open Training Checklist →' : a.alert_type === 'SDMS_TRAINING_TRACKING_INFO' ? 'Track Progress →' : 'Resume Playlist →'}</button>`}
              </div>`
            : isPadAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge ${isImmediate ? 'badge-red' : 'badge-amber'}">IOCL PAD Ledger (&lt; ₹3L Refill)</span>
                ${['ACCOUNTS', 'OPS_MANAGER'].includes(viewRole) ? `<button type="button" class="btn btn-sm ${isImmediate ? 'btn-danger' : 'btn-primary'}" data-deeplink-path="/accounts" data-deeplink-tab-key="vitaran_acct_tab" data-deeplink-tab="pad" data-deeplink-anchor="acct-pad-card">Open PAD Ledger →</button>` : viewRole === 'AGENCY_HEAD' ? `<button type="button" class="btn btn-sm ${isImmediate ? 'btn-danger' : 'btn-primary'}" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="digest">Inspect PAD Digest →</button>` : ''}
              </div>`
            : isPlantStockInNotice
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge badge-amber">Godown → Billing Stock In</span>
                ${['BILLING_CLERK', 'OPS_MANAGER'].includes(viewRole) ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/billing" data-deeplink-tab-key="vitaran_bill_tab" data-deeplink-tab="morning" data-deeplink-anchor="billing-plant-stock-notice">Acknowledge Stock →</button>` : viewRole === 'AGENCY_HEAD' ? `<button type="button" class="btn btn-sm btn-outline" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="digest">View Stock Digest →</button>` : ''}
              </div>`
            : isLgsDailyReminder
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge ${isImmediate ? 'badge-red' : 'badge-amber'}">Daily Credit Follow-Up</span>
                ${viewRole === 'ACCOUNTS' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/accounts" data-deeplink-tab-key="vitaran_acct_tab" data-deeplink-tab="credits" data-deeplink-anchor="acct-credit-settlement-card">Forward / Clear UTR →</button>` : viewRole === 'SHIFT_SUPERVISOR' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/forms" data-deeplink-tab-key="vitaran_forms_tab" data-deeplink-tab="queue" data-deeplink-anchor="sup-lgs-credit-reminder-card">View LGS Due →</button>` : viewRole === 'OPS_MANAGER' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/accounts" data-deeplink-tab-key="vitaran_acct_tab" data-deeplink-tab="credits" data-deeplink-anchor="acct-credit-settlement-card">Open Credits →</button>` : `<button type="button" class="btn btn-sm btn-outline" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="digest">Review →</button>`}
              </div>`
            : isEssentialDataAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge ${isImmediate ? 'badge-red' : 'badge-amber'}">7-Day Essential Data SLA</span>
                ${viewRole === 'SHIFT_SUPERVISOR' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/forms" data-deeplink-tab-key="vitaran_forms_tab" data-deeplink-tab="queue" data-deeplink-anchor="essential-data-tracker-card">Monitor 7d Tracker →</button>` : viewRole === 'OPS_MANAGER' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/manager" data-deeplink-tab-key="vitaran_mgr_tab" data-deeplink-tab="stack" data-deeplink-sub-key="vitaran_mgr_ssub" data-deeplink-sub="stack_summary" data-deeplink-anchor="essential-data-tracker-card">Review Escalations →</button>` : viewRole === 'AGENCY_HEAD' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="decisions" data-deeplink-sub-key="vitaran_head_dsub" data-deeplink-sub="governance" data-deeplink-anchor="head-essential-data-section">Agency Head Action →</button>` : `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="${escapeHtml(ROLE_META[viewRole]?.home || '/forms')}">Complete Setup →</button>`}
              </div>`
            : isPocketsSetupAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge badge-amber">Agency Head / Manager Configurable (Supervisor Feed)</span>
                <button type="button" class="btn btn-sm btn-navy" data-open-pockets-setup="1">${['OPS_MANAGER', 'AGENCY_HEAD'].includes(viewRole) ? 'Approve / Enter Pockets →' : viewRole === 'SHIFT_SUPERVISOR' ? 'Feed Delivery Pockets →' : 'View Pockets →'}</button>
              </div>`
            : isEodArchiveAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge ${isImmediate ? 'badge-red' : 'badge-amber'}">EOD PC Save &amp; External HDD</span>
                ${viewRole === 'SHIFT_SUPERVISOR' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/forms" data-deeplink-tab-key="vitaran_forms_tab" data-deeplink-tab="queue" data-deeplink-anchor="eod-archive-monitor-card">Open EOD Archive →</button>` : viewRole === 'OPS_MANAGER' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/manager" data-deeplink-tab-key="vitaran_mgr_tab" data-deeplink-tab="stack" data-deeplink-sub-key="vitaran_mgr_ssub" data-deeplink-sub="stack_summary" data-deeplink-anchor="eod-archive-monitor-card">Monitor EOD Archive →</button>` : `<button type="button" class="btn btn-sm btn-outline" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="decisions" data-deeplink-sub-key="vitaran_head_dsub" data-deeplink-sub="governance">Inspect Archive →</button>`}
              </div>`
            : isAttApprovalAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge badge-amber">Supervisor → Manager Approval</span>
                ${viewRole === 'OPS_MANAGER' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/manager" data-deeplink-tab-key="vitaran_mgr_tab" data-deeplink-tab="team" data-deeplink-sub-key="vitaran_mgr_tsub" data-deeplink-sub="attendance" data-deeplink-anchor="mgr-attendance-card">Approve Attendance →</button>` : ''}
              </div>`
            : isDeptVacancyAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge badge-red">Zero-Vacancy Dept Gate</span>
                ${viewRole === 'OPS_MANAGER' ? `<button type="button" class="btn btn-sm btn-danger" data-deeplink-path="/manager" data-deeplink-tab-key="vitaran_mgr_tab" data-deeplink-tab="team" data-deeplink-sub-key="vitaran_mgr_tsub" data-deeplink-sub="attendance" data-deeplink-anchor="mgr-dept-coverage-card">Assign Cover / Onboard →</button>` : viewRole === 'SHIFT_SUPERVISOR' ? `<button type="button" class="btn btn-sm btn-danger" data-deeplink-path="/forms" data-deeplink-tab-key="vitaran_forms_tab" data-deeplink-tab="queue" data-deeplink-anchor="sup-dept-coverage-card">Assign Cover / Onboard →</button>` : `<button type="button" class="btn btn-sm btn-outline" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="digest">Inspect Strength →</button>`}
              </div>`
            : isOicReportBuzzAlert
            ? (() => {
                const buzzFlow = a.doc_type === 'EVENING_REPORT' ? 'evening' : 'morning';
                return `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                  <span class="badge badge-amber">Agency Head Buzz (${buzzFlow === 'evening' ? 'PM 17:30' : 'AM 10:30'})</span>
                  ${viewRole === 'OPS_MANAGER' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/manager" data-deeplink-tab-key="vitaran_mgr_tab" data-deeplink-tab="stack" data-deeplink-sub-key="vitaran_mgr_ssub" data-deeplink-sub="reports" data-deeplink-flow="${buzzFlow}" data-deeplink-anchor="vitaran-visual-report-flow">Open Visual Report Flow →</button>` : viewRole === 'SHIFT_SUPERVISOR' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/forms" data-deeplink-tab-key="vitaran_forms_tab" data-deeplink-tab="queue" data-deeplink-flow="${buzzFlow}" data-deeplink-anchor="vitaran-visual-report-flow">Prepare Flow Steps →</button>` : `<button type="button" class="btn btn-sm btn-outline" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="digest">Inspect Briefs →</button>`}
                </div>`;
              })()
            : isFirstRunVetAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge badge-amber">Driver / Godown / Accounts Setup</span>
                ${viewRole === 'SHIFT_SUPERVISOR' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/forms" data-deeplink-tab-key="vitaran_forms_tab" data-deeplink-tab="queue" data-deeplink-anchor="first-run-vetting-card">Vet Onboarding →</button>` : viewRole === 'OPS_MANAGER' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/manager" data-deeplink-tab-key="vitaran_mgr_tab" data-deeplink-tab="stack" data-deeplink-sub-key="vitaran_mgr_ssub" data-deeplink-sub="stack_summary" data-deeplink-anchor="first-run-vetting-card">Auth &amp; Approve →</button>` : ''}
              </div>`
            : isSupPrintOverdue2dAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge badge-red">&gt;2 Days Overdue — Flagged to Manager</span>
                <button type="button" class="btn btn-sm btn-danger" data-open-sup-print-queue="1">Open Supervisor Print Queue →</button>
              </div>`
            : isSupPrintQueueAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge badge-amber">Supervisor Print Queue</span>
                <button type="button" class="btn btn-sm btn-navy" data-open-sup-print-queue="1">Open Supervisor Print Queue →</button>
              </div>`
            : isPrintBacklogAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge badge-red">&gt;3 Days Filing Backlog</span>
                ${viewRole === 'AGENCY_HEAD' ? `<button type="button" class="btn btn-sm btn-danger" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="decisions" data-deeplink-sub-key="vitaran_head_dsub" data-deeplink-sub="governance">Review Backlog →</button>` : `<button type="button" class="btn btn-sm btn-danger" data-open-backlog-queue="1">Open Print &amp; Filing Queue →</button>`}
              </div>`
            : isOverdueCredit
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge badge-red">Overdue Credit • Clear on Accounts</span>
                ${['ACCOUNTS', 'OPS_MANAGER'].includes(viewRole) ? `<button type="button" class="btn btn-sm btn-danger" data-deeplink-path="/accounts" data-deeplink-tab-key="vitaran_acct_tab" data-deeplink-tab="credits" data-deeplink-anchor="acct-credit-settlement-card">Clear Payment →</button>` : viewRole === 'AGENCY_HEAD' ? `<button type="button" class="btn btn-sm btn-danger" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="digest">Review Digest →</button>` : ''}
              </div>`
            : isResetReqAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge badge-amber">Approve Default Reset</span>
                ${viewRole === 'OPS_MANAGER' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/manager" data-deeplink-tab-key="vitaran_mgr_tab" data-deeplink-tab="team" data-deeplink-sub-key="vitaran_mgr_tsub" data-deeplink-sub="staff" data-deeplink-anchor="vitaran-reset-requests-card">Review Reset →</button>` : viewRole === 'SHIFT_SUPERVISOR' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/godown" data-deeplink-anchor="vitaran-reset-requests-card">Review Reset →</button>` : viewRole === 'AGENCY_HEAD' ? `<button type="button" class="btn btn-sm btn-primary" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="decisions" data-deeplink-sub-key="vitaran_head_dsub" data-deeplink-sub="governance" data-deeplink-anchor="vitaran-reset-requests-card">Review Reset →</button>` : ''}
              </div>`
            : isLockAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge badge-red">3-Strike Security Lock</span>
                ${viewRole === 'OPS_MANAGER' ? `<button type="button" class="btn btn-sm btn-danger" data-deeplink-path="/manager" data-deeplink-tab-key="vitaran_mgr_tab" data-deeplink-tab="team" data-deeplink-sub-key="vitaran_mgr_tsub" data-deeplink-sub="staff">Unlock &amp; Reset PW →</button>` : viewRole === 'AGENCY_HEAD' ? `<button type="button" class="btn btn-sm btn-danger" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="decisions" data-deeplink-sub-key="vitaran_head_dsub" data-deeplink-sub="governance" data-deeplink-anchor="vitaran-reset-requests-card">Unlock on Agency Head →</button>` : ''}
              </div>`
            : isTplApprovalAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge badge-amber">Format Approval • 2d Expiry</span>
                ${viewRole === 'OPS_MANAGER' ? `<button type="button" class="btn btn-sm btn-navy" data-deeplink-path="/manager" data-deeplink-tab-key="vitaran_mgr_tab" data-deeplink-tab="eod_dss" data-deeplink-sub-key="vitaran_mgr_esub" data-deeplink-sub="cash_advance" data-deeplink-anchor="mgr-cash-advance-card">Review Format →</button>` : viewRole === 'SHIFT_SUPERVISOR' ? `<button type="button" class="btn btn-sm btn-navy" data-deeplink-path="/forms" data-deeplink-tab-key="vitaran_forms_tab" data-deeplink-tab="templates">Review Format →</button>` : viewRole === 'AGENCY_HEAD' ? `<button type="button" class="btn btn-sm btn-navy" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="decisions" data-deeplink-sub-key="vitaran_head_dsub" data-deeplink-sub="governance">View Format Status →</button>` : ''}
              </div>`
            : isCashAdvAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge ${isImmediate ? 'badge-red' : 'badge-amber'}">₹5,000 Imprest Corroboration</span>
                ${viewRole === 'ACCOUNTS' ? `<button type="button" class="btn btn-sm ${isImmediate ? 'btn-danger' : 'btn-navy'}" data-deeplink-path="/accounts" data-deeplink-tab-key="vitaran_acct_tab" data-deeplink-tab="imprest" data-deeplink-anchor="acct-cash-advance-card">Review on Accounts →</button>` : viewRole === 'AGENCY_HEAD' ? `<button type="button" class="btn btn-sm ${isImmediate ? 'btn-danger' : 'btn-navy'}" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="decisions" data-deeplink-sub-key="vitaran_head_dsub" data-deeplink-sub="expenses" data-deeplink-anchor="head-expense-sanctions-card">Review Imprest →</button>` : ''}
              </div>`
            : isExpenseQueueAlert
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge badge-amber">4-Stage Expense Chain</span>
                ${a.alert_type === 'EXPENSE_PENDING_ACCOUNTS' && viewRole === 'ACCOUNTS' ? `<button type="button" class="btn btn-sm btn-navy" data-deeplink-path="/accounts" data-deeplink-tab-key="vitaran_acct_tab" data-deeplink-tab="expenses" data-deeplink-anchor="acct-expense-verify-card">Cross-Verify →</button>` : a.alert_type === 'EXPENSE_ACCOUNTS_VERIFIED' && viewRole === 'OPS_MANAGER' ? `<button type="button" class="btn btn-sm btn-navy" data-deeplink-path="/manager" data-deeplink-tab-key="vitaran_mgr_tab" data-deeplink-tab="eod_dss" data-deeplink-sub-key="vitaran_mgr_esub" data-deeplink-sub="cash_advance" data-deeplink-anchor="mgr-cash-advance-card">Forward to Agency Head →</button>` : viewRole === 'AGENCY_HEAD' ? `<button type="button" class="btn btn-sm btn-navy" data-deeplink-path="/head" data-deeplink-tab-key="vitaran_head_tab" data-deeplink-tab="decisions" data-deeplink-sub-key="vitaran_head_dsub" data-deeplink-sub="expenses" data-deeplink-anchor="head-expense-sanctions-card">Agency Head Action →</button>` : ''}
              </div>`
            : isAuditReminder
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <span class="badge ${isImmediate ? 'badge-red' : 'badge-amber'}">Action: Manager • Info: Agency Head</span>
                <button type="button" class="btn btn-sm ${isImmediate ? 'btn-danger' : 'btn-navy'}" data-jump-audit-schedule="${escapeHtml(a.schedule_id || '')}">
                  ${viewRole === 'OPS_MANAGER' ? 'Record Action Date' : 'View Audit Schedule'}
                </button>
              </div>`
            : !isExecViewer && (ROLE_META[viewRole]?.rank ?? 3) <= 2
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-sm btn-outline" data-snooze-alert="${escapeHtml(a.alert_id)}">${escapeHtml(t('snooze_1d'))}</button>
                ${
                  isExpiry
                    ? `<button type="button" class="btn btn-sm btn-primary" data-renew-alert="${escapeHtml(a.alert_id)}">${escapeHtml(t('enter_renewed'))}</button>`
                    : `<button type="button" class="btn btn-sm btn-navy" data-resolve-alert="${escapeHtml(a.alert_id)}">${escapeHtml(t('resolve'))}</button>`
                }
              </div>`
            : ''
        }
      </div>
    `;
  };
  const doneStepsCount = steps.filter((s) => s.done).length;

  const mobileItems = buildMobileBottomItems();
  const MOBILE_ROLE_PILL = {
    SUPERADMIN: 'Platform Admin',
    EXECUTIVE_DIRECTOR: 'Exec Director',
    BOARD_CHAIR: 'Board Chair',
    AGENCY_HEAD: 'Agency Head',
    OPS_MANAGER: 'Manager',
    SHIFT_SUPERVISOR: 'Supervisor',
    GODOWN_KEEPER: 'Godown',
    BILLING_CLERK: 'Billing',
    ACCOUNTS: 'Accounts',
    DRIVER: 'Driver',
    CO_DRIVER: 'Co-Driver',
    MECHANIC: 'Mechanic',
  };
  const shortRoleLabel = MOBILE_ROLE_PILL[viewRole] || ROLE_META[viewRole]?.short || band.badge;

  app.innerHTML = `
    <div class="app-shell${isExecViewer ? ' exec-boardroom' : ''}">
      ${
        !isExecViewer
          ? `<div class="drawer-backdrop no-print" id="vitaran-drawer-backdrop"></div>
      <!-- UNIFIED LEFT PANEL (FIXED ON DESKTOP · SLIDE-OUT ON MOBILE) -->
      <aside class="app-sidebar no-print" id="vitaran-left-panel" aria-label="Navigation & Search">
        <div class="sidebar-brand" style="justify-content:space-between;">
          <div style="display:flex;align-items:center;gap:10px;min-width:0;">
            <img src="${logoUrl}" alt="VITARAN Central Distribution Hub Logo" class="brand-logo-img" />
            <div style="min-width:0;">
              <div class="sidebar-brand-title">${escapeHtml(isSuperAdminView ? 'SYS // CONTROL PLANE' : t('agency_name'))}</div>
              <div class="sidebar-brand-sub">${escapeHtml(isSuperAdminView ? `ROOT BACKEND · ${api.isDemoMode() ? 'SANDBOX' : 'LIVE'}` : `Central Distribution Hub · ${api.isDemoMode() ? t('demo_mode') : t('live_mode')}`)}</div>
            </div>
          </div>
          <button type="button" class="glass-icon-btn sidebar-toggle-btn" id="btn-close-drawer" aria-label="${escapeHtml(t('close'))}" title="Hide Menu">
            ${icon('x', 18)}
          </button>
        </div>

        <div class="left-search-wrap">
          <input type="search" id="vitaran-left-search" class="left-search-input" aria-label="Search modules, tasks, or settings" placeholder="Search pages, tasks, settings… (/)" autocomplete="off" />
          <div id="vitaran-left-search-results" class="left-search-results"></div>
        </div>

        <nav class="sidebar-nav" aria-label="Primary Navigation">
          ${buildNavLinksHtml()}
        </nav>

        <div class="sidebar-footer" style="display:flex;flex-direction:column;gap:8px;padding:10px 12px;">
          <button type="button" class="btn btn-sm btn-outline btn-block" id="drawer-tour-btn" style="min-height:40px;justify-content:flex-start;">
            ${icon('helpCircle', 14)} <span>How does this work?</span>
          </button>
          ${
            !isExecViewer && viewRole !== 'EXECUTIVE_DIRECTOR' && viewRole !== 'BOARD_CHAIR'
              ? `<button type="button" class="btn btn-sm btn-outline btn-block" id="drawer-flow3d-btn" style="min-height:38px;justify-content:flex-start;">
                  ${icon('globe', 14)} <span>3D Operations Flow</span>
                </button>`
              : ''
          }
          <button type="button" class="btn btn-sm btn-outline btn-block" id="drawer-ideas-btn" style="min-height:40px;justify-content:flex-start;">
            ${icon('mic', 14)} <span>Improve App: Give Feedback</span>
          </button>
          ${
            showDailyFlowBar
              ? `<button type="button" class="btn btn-sm btn-outline btn-block ${dailyFlowOpen ? 'is-active' : ''}" id="btn-vitaran-flow-open" aria-expanded="${dailyFlowOpen ? 'true' : 'false'}" aria-controls="vitaran-flow-curtain" style="min-height:40px;justify-content:space-between;">
                  <span style="display:inline-flex;align-items:center;gap:6px;">${icon('zap', 14)} Daily Flow</span>
                  <span class="badge ${doneStepsCount === steps.length ? 'badge-green' : 'badge-navy'}">${doneStepsCount}/${steps.length}</span>
                </button>`
              : ''
          }
          <div style="display:flex;gap:6px;align-items:center;">
            <button type="button" class="btn btn-sm btn-outline" style="flex:1;min-height:44px;" id="drawer-settings-btn">
              ${icon('settings', 14)} <span>${escapeHtml(t('settings'))}</span>
            </button>
            <button type="button" class="btn btn-sm btn-outline" id="drawer-theme-btn" style="min-height:44px;padding:4px 10px;" title="Toggle Light / Dark Theme" aria-label="Toggle Theme">
              ${icon(curTheme === 'dark' ? 'sun' : 'moon', 14)}
            </button>
          </div>
          <button type="button" class="btn btn-danger btn-sm btn-block mobile-only-menu-btn" id="sidebar-logout-btn">
            ${icon('logOut', 14)}
            <span>${escapeHtml(t('logout'))}</span>
          </button>
        </div>
      </aside>`
          : ''
      }

      <div class="app-main">
        <div class="vitaran-sticky-chrome no-print">
          <!-- 2PX INSTITUTIONAL HAIRLINE -->
          <div id="vitaran-role-band" class="role-hairline role-band--${escapeHtml(band.theme)} no-print"></div>

          <!-- DECLUTTERED TOPBAR: MENU + HOME + ROUTE | SEARCH + ALERTS + ACCOUNT -->
          <header class="app-topbar">
            <div class="topbar-left">
              ${
                !isExecViewer
                  ? `<button type="button" class="glass-icon-btn sidebar-toggle-btn" id="btn-open-drawer" aria-label="Toggle Navigation Menu" title="Menu" aria-expanded="false" aria-controls="vitaran-left-panel">
                      ${icon('menu', 19)}
                    </button>`
                  : ''
              }
              ${
                isExecViewer && currentPath === '/flow-3d'
                  ? `<a href="/executive" data-nav="/executive" class="btn btn-sm btn-ghost topbar-home-btn" id="btn-topbar-exec-back" title="Back to Executive Boardroom">${icon('arrowLeft', 14)} <span>Boardroom</span></a>`
                  : isExecViewer || currentPath === '/home'
                  ? `<img src="${logoUrl}" alt="VITARAN Central Distribution Hub Logo" class="brand-logo-img" style="width:28px;height:28px;" />`
                  : `<a href="/home" data-nav="/home" class="btn btn-sm btn-ghost topbar-home-btn" id="btn-topbar-home" title="Back to Workflow Tiles" aria-label="Workflow Home">
                      ${icon('grid', 15)}
                      <span class="topbar-hide-xs">Home</span>
                    </a>`
              }
              <h1 class="topbar-route-title">${escapeHtml(currentNav.label)}</h1>
              ${!(activeRoles.length > 1 || (Array.isArray(user._linkedAccounts) && user._linkedAccounts.length > 1)) ? `<span class="vk-band-role-chip">${escapeHtml(shortRoleLabel.toUpperCase())}</span>` : ''}
              ${isExecViewer ? `<span class="vk-band-readonly-chip">View Only</span>` : ''}
              ${
                activeRoles.length > 1
                  ? `<div class="topbar-role-switcher" role="group" aria-label="Switch Role View">
                      ${activeRoles
                        .map((r) => {
                          const rLabel = r === 'SUPERADMIN' ? 'Platform Admin' : r === 'AGENCY_HEAD' ? 'AGENCY_HEAD' : ROLE_META[r]?.short || r;
                          return `<button type="button" class="role-switch-pill ${r === viewRole ? 'active' : ''}" data-switch-view-role="${escapeHtml(r)}">${escapeHtml(rLabel)}</button>`;
                        })
                        .join('')}
                    </div>`
                  : ''
              }
              ${
                Array.isArray(user._linkedAccounts) && user._linkedAccounts.length > 1
                  ? `<div class="topbar-role-switcher" role="group" aria-label="Switch Linked Account" title="Switch linked appointment">
                      ${user._linkedAccounts
                        .map((acc) => {
                          const accLbl = acc.role === 'SUPERADMIN' ? 'Platform Admin' : acc.role === 'AGENCY_HEAD' ? 'AGENCY_HEAD' : ROLE_META[acc.role]?.short || acc.role;
                          return `<button type="button" class="role-switch-pill ${acc.user_id === user.user_id ? 'active' : ''}" data-switch-linked-uid="${escapeHtml(acc.user_id)}">${escapeHtml(accLbl)}</button>`;
                        })
                        .join('')}
                    </div>`
                  : ''
              }
            </div>

            <div class="topbar-right">
              <a href="/flow-3d" data-nav="/flow-3d" class="btn btn-sm topbar-flow3d-btn ${currentPath === '/flow-3d' ? 'is-active' : ''}" id="btn-topbar-flow3d" title="Interactive 3D Play View (Live Operational Flow)" aria-label="3D Play View">
                ${icon('cube3d', 15)}
                <span class="topbar-hide-xs">3D Play</span>
              </a>
              <button type="button" class="vitaran-theme-pill" id="topbar-theme-btn" title="Switch Light / Dark Mode" aria-label="${curTheme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}">
                <span class="vitaran-theme-seg ${curTheme !== 'dark' ? 'is-active' : ''}" data-theme-seg="light">${icon('sun', 13)} <span class="vitaran-theme-seg-lbl">Light</span></span>
                <span class="vitaran-theme-seg ${curTheme === 'dark' ? 'is-active' : ''}" data-theme-seg="dark">${icon('moon', 13)} <span class="vitaran-theme-seg-lbl">Dark</span></span>
              </button>
              ${
                !isExecViewer
                  ? `<button type="button" class="btn btn-sm btn-outline topbar-search-btn" id="btn-topbar-search" aria-label="Search workflows and tasks" title="Search (/)">
                      ${icon('search', 15)}
                      <span class="topbar-hide-xs">Search</span>
                      <kbd class="topbar-kbd topbar-hide-xs">/</kbd>
                    </button>
                    <details class="topbar-popover ${immediateNoticesCount > 0 ? 'topbar-popover--urgent' : ''} no-print" id="vitaran-alerts-collapsible">`
                  : `<details style="display:none;" id="vitaran-alerts-collapsible">`
              }
                <summary aria-label="${immediateNoticesCount} Immediate, ${followUpNoticesCount} Follow-Up Alerts">
                  ${icon(immediateNoticesCount > 0 ? 'alert' : 'bell', 15)}
                  <span class="topbar-hide-xs">Alerts</span>
                  ${
                    navNoticesCount === 0
                      ? `<span class="badge badge-slate">0</span>`
                      : `${immediateNoticesCount > 0 ? `<span class="vk-alert-red-pill" title="Red Priority Alerts">● ${immediateNoticesCount} Red</span>` : ''}${followUpNoticesCount > 0 ? `<span class="vk-alert-yellow-pill" title="Yellow Alerts">● ${followUpNoticesCount} Yellow</span>` : ''}`
                  }
                </summary>
                <div class="topbar-popover-panel" role="region" aria-label="Active Alerts Panel">
                  <div class="topbar-popover-head">
                    <span>Alerts</span>
                    <div style="display:flex;align-items:center;gap:6px;">
                      ${immediateNoticesCount > 0 ? `<span class="badge badge-red">${immediateNoticesCount} Immediate</span>` : ''}
                      ${followUpNoticesCount > 0 ? `<span class="badge badge-amber">${followUpNoticesCount} Follow-Up</span>` : ''}
                      ${navNoticesCount === 0 ? `<span class="badge badge-green">Clear</span>` : ''}
                      <button type="button" class="btn btn-sm btn-ghost" id="btn-close-alerts-popover" aria-label="Close Alerts" style="min-height:32px;padding:2px 8px;">${icon('x', 15)}</button>
                    </div>
                  </div>
                  <div class="alerts-collapsible-body">
          ${
            navNoticesCount === 0
              ? `<div class="taste-alerts-empty">
                  ${icon('check', 18)}
                  <span>All clear. No active alerts right now.</span>
                </div>`
              : ''
          }
          ${
            immediateNoticesCount > 0
              ? `<section class="alerts-tier-group" aria-label="Immediate Alerts">
                  <div class="alerts-tier-heading alerts-tier-heading--immediate">
                    <span class="alerts-tier-label"><span class="alerts-tier-dot alerts-tier-dot--immediate" aria-hidden="true"></span>Immediate Action</span>
                    <span class="badge badge-red">${immediateNoticesCount}</span>
                  </div>
                  ${
                    overdueManagerItems.length
                      ? `<div id="vitaran-persistent-report-alerts">
                          ${overdueManagerItems
                            .map(
                              (item) => `
                            <div class="persistent-report-alert alert-tier--immediate" role="alert">
                              <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:220px;">
                                ${icon('alert', 18)}
                                <div>
                                  <strong>ACTION REQUIRED (${escapeHtml(item.type)} REPORT):</strong>
                                  ${escapeHtml(item.label)}
                                </div>
                              </div>
                              <button type="button" class="btn btn-sm btn-danger" data-open-report-nav="${escapeHtml(item.type)}">
                                ${escapeHtml(item.btn)}
                              </button>
                            </div>
                          `
                            )
                            .join('')}
                        </div>`
                      : ''
                  }
                  ${
                    visibleMismatches.length
                      ? `<div class="alerts-strip no-print" id="vitaran-critical-mismatches-strip">
                          ${visibleMismatches
                            .map(
                              (m) => `
                            <div class="alert-banner CRITICAL alert-tier--immediate" role="alert">
                              <div class="alert-banner-main">
                                ${icon('alert', 18)}
                                <div>
                                  <strong>[${escapeHtml(m.domain)} CRITICAL MISMATCH — ${m.resolved_at ? 'MANAGER REASON RECORDED' : 'MANAGER REASON REQUIRED'}]:</strong>
                                  ${escapeHtml(m.entity_ref)} • Expected: <strong>${escapeHtml(m.expected_summary)}</strong> | Entered: <strong>${escapeHtml(m.entered_summary)}</strong> (<strong>${escapeHtml(m.variance_text)}</strong>)<br/>
                                  <span style="font-size:12px;">
                                    <strong>${escapeHtml(m.logged_by_name)} Remarks:</strong> ${escapeHtml(m.staff_remarks)}
                                    ${m.resolved_at ? ` • <strong>Manager Reason (${escapeHtml(m.resolved_by_name)}):</strong> ${escapeHtml(m.manager_reason)}` : ''}
                                  </span>
                                </div>
                              </div>
                              ${
                                !isExecViewer && !m.resolved_at && (ROLE_META[viewRole]?.rank ?? 3) <= 2
                                  ? `<button type="button" class="btn btn-sm btn-danger" data-resolve-mismatch="${escapeHtml(m.mismatch_id)}">Enter Manager Reason</button>`
                                  : `<span class="badge ${m.resolved_at ? 'badge-amber' : 'badge-red'}">${m.resolved_at ? 'REASON RECORDED' : 'OPEN MISMATCH'}</span>`
                              }
                            </div>
                          `
                            )
                            .join('')}
                        </div>`
                      : ''
                  }
                  ${
                    immediateAlerts.length
                      ? `<div class="alerts-strip no-print" id="vitaran-alerts-strip-immediate">
                          ${immediateAlerts.map((a) => renderOperationalAlertCard(a, 'immediate')).join('')}
                        </div>`
                      : ''
                  }
                  ${
                    immediateSubTasks.length
                      ? `<div class="alerts-strip sub-tasks-strip no-print">
                          ${immediateSubTasks
                            .map(
                              (tItem) => `
                            <div class="alert-banner CRITICAL alert-tier--immediate" role="alert">
                              <div class="alert-banner-main">
                                ${icon('alert', 17)}
                                <div>
                                  <strong>[RED PENDING — SNOOZE LOCKED (3/3 DAYS)]:</strong>
                                  ${escapeHtml(tItem.title)}
                                  <span class="badge badge-red" style="margin-left:6px;">${escapeHtml(t('due_label'))} ${formatIstDate(tItem.due_date)}</span>
                                </div>
                              </div>
                              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                                <span class="badge badge-red">No Snooze Allowed</span>
                                <button type="button" class="btn btn-sm btn-success" data-done-task="${escapeHtml(tItem.task_id)}">${escapeHtml(t('mark_done'))}</button>
                              </div>
                            </div>
                          `
                            )
                            .join('')}
                        </div>`
                      : ''
                  }
                  ${
                    assignerRedLockedTasks.length
                      ? `<div class="alerts-strip no-print" id="vitaran-assigner-red-tasks">
                          ${assignerRedLockedTasks
                            .map(
                              (tItem) => `
                            <div class="alert-banner CRITICAL alert-tier--immediate" role="alert">
                              <div class="alert-banner-main">
                                ${icon('alert', 17)}
                                <div>
                                  <strong>[RED PENDING TO ASSIGNER — SNOOZE LOCKED (3/3 DAYS)]:</strong>
                                  "${escapeHtml(tItem.title)}" assigned to <strong>${escapeHtml(tItem.assigned_to_name)}</strong>
                                  <span class="badge badge-red" style="margin-left:6px;">Cannot be snoozed by anyone</span>
                                </div>
                              </div>
                            </div>
                          `
                            )
                            .join('')}
                        </div>`
                      : ''
                  }
                </section>`
              : ''
          }
          ${
            followUpNoticesCount > 0
              ? `<section class="alerts-tier-group" aria-label="Follow-Up Alerts">
                  <div class="alerts-tier-heading alerts-tier-heading--later">
                    <span class="alerts-tier-label"><span class="alerts-tier-dot alerts-tier-dot--later" aria-hidden="true"></span>Follow-Up / Longer Term</span>
                    <span class="badge badge-amber">${followUpNoticesCount}</span>
                  </div>
                  ${
                    showConfigAck
                      ? `<div class="alerts-strip no-print">
                          <div class="alert-banner WARNING alert-tier--later">
                            <div class="alert-banner-main">
                              ${icon('bell', 18)}
                              <div>
                                <strong>Agency Head UPDATE PENDING CONFIRMATION:</strong>
                                ${escapeHtml(config.updated_by_name || 'Agency Head')} updated agency settings or templates.
                              </div>
                            </div>
                            ${
                              ['OPS_MANAGER', 'AGENCY_HEAD'].includes(viewRole)
                                ? `<button type="button" class="btn btn-sm btn-navy" id="btn-ack-head-cfg">${escapeHtml(t('ack_head_cfg'))}</button>`
                                : ''
                            }
                          </div>
                        </div>`
                      : ''
                  }
                  ${
                    followUpAlerts.length
                      ? `<div class="alerts-strip no-print" id="vitaran-alerts-strip">
                          ${followUpAlerts.map((a) => renderOperationalAlertCard(a, 'later')).join('')}
                        </div>`
                      : ''
                  }
                  ${
                    followUpSubTasks.length
                      ? `<div class="alerts-strip sub-tasks-strip no-print">
                          ${followUpSubTasks
                            .map((tItem) => {
                              const sCount = Number(tItem.snooze_count || 0);
                              return `
                            <div class="alert-banner WARNING alert-tier--later">
                              <div class="alert-banner-main">
                                ${icon('bell', 17)}
                                <div>
                                  <strong>[${escapeHtml(t('assigned_task'))}]:</strong>
                                  ${escapeHtml(tItem.title)}
                                  <span class="badge badge-amber" style="margin-left:6px;">${escapeHtml(t('due_label'))} ${formatIstDate(tItem.due_date)}</span>
                                </div>
                              </div>
                              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                                <button type="button" class="btn btn-sm btn-outline" data-snooze-task="${escapeHtml(tItem.task_id)}">${escapeHtml(t('snooze_1d'))} (${sCount}/3)</button>
                                <button type="button" class="btn btn-sm btn-success" data-done-task="${escapeHtml(tItem.task_id)}">${escapeHtml(t('mark_done'))}</button>
                              </div>
                            </div>
                          `;
                            })
                            .join('')}
                        </div>`
                      : ''
                  }
                  ${
                    ncoAuthTasks.length
                      ? `<div class="alerts-strip sub-tasks-strip no-print">
                          ${ncoAuthTasks
                            .map(
                              (tItem) => `
                            <div class="alert-banner WARNING alert-tier--later">
                              <div class="alert-banner-main">
                                ${icon('shield', 17)}
                                <div>
                                  <strong>[${escapeHtml(t('sup_auth_needed'))}]:</strong>
                                  ${escapeHtml(tItem.assigned_to_name)} — "<strong>${escapeHtml(tItem.title)}</strong>"
                                  <span class="badge badge-amber" style="margin-left:6px;">${escapeHtml(t('due_label'))} ${formatIstDate(tItem.due_date)}</span>
                                  <div style="font-size:11.5px;margin-top:2px;">Note: ${escapeHtml(tItem.completion_note || '—')}</div>
                                </div>
                              </div>
                              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                                <button type="button" class="btn btn-sm btn-outline" data-sup-reject-task="${escapeHtml(tItem.task_id)}">${escapeHtml(t('sup_reject_btn'))}</button>
                                <button type="button" class="btn btn-sm btn-navy" data-sup-auth-task="${escapeHtml(tItem.task_id)}">${escapeHtml(t('sup_auth_btn'))}</button>
                              </div>
                            </div>
                          `
                            )
                            .join('')}
                        </div>`
                      : ''
                  }
                </section>`
              : ''
          }
                  </div>
                </div>
              </details>
              <button type="button" class="avatar-chip-btn" id="btn-open-profile" title="My Profile, Icon & Password" style="min-height:32px;">
                <span class="avatar-rel">
                  ${avatarBadgeHtml({ ...user, role: viewRole, full_name: displayName }, 26)}
                  ${canUploadProfilePhoto(viewRole) ? `<span class="avatar-cam-dot">${icon('camera', 8)}</span>` : ''}
                </span>
                <span class="avatar-meta-txt topbar-hide-xs">
                  <strong>${escapeHtml(displayName)}</strong>
                </span>
              </button>
              <button type="button" class="btn btn-sm btn-ghost topbar-logout-btn" id="topbar-logout-btn" title="${escapeHtml(t('logout'))}" aria-label="${escapeHtml(t('logout'))}">
                ${icon('logOut', 14)}
                <span class="topbar-logout-txt topbar-hide-xs">${escapeHtml(t('logout'))}</span>
              </button>
            </div>
          </header>
          ${
            showDailyFlowBar
              ? `<section class="daily-flow-bar ${dailyFlowOpen ? 'is-open' : ''} no-print" id="vitaran-flow-curtain" role="region" aria-label="Daily LPG Operations Pipeline" aria-hidden="${dailyFlowOpen ? 'false' : 'true'}">
                  <div class="daily-flow-head">
                    <div class="daily-flow-title-group">
                      <span class="daily-flow-title">
                        <svg class="lpg-mini-flame" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c2.8 4.1 6.5 7.2 6.5 12a6.5 6.5 0 1 1-13 0c0-4.8 3.7-7.9 6.5-12z" fill="#f97316"/><path d="M12 9.5c1.4 2 3 3.6 3 5.7a3 3 0 1 1-6 0c0-2.1 1.6-3.7 3-5.7z" fill="#38bdf8"/></svg>
                        <span>Daily LPG Pipeline</span>
                      </span>
                      ${(() => {
                        const istHour = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }));
                        const isPostLunch = istHour >= 13;
                        return `<span class="badge ${isPostLunch ? 'badge-amber' : 'badge-navy'}">${isPostLunch ? 'Post-Lunch Session' : 'Morning Session'}</span>`;
                      })()}
                      <span class="badge ${doneStepsCount === steps.length ? 'badge-green' : 'badge-navy'}">${doneStepsCount}/${steps.length} Done</span>
                      ${pendingSummary ? `<span class="daily-flow-next">${escapeHtml(pendingSummary)}</span>` : ''}
                    </div>
                    <button type="button" class="btn btn-sm btn-ghost daily-flow-close" id="btn-vitaran-flow-close" aria-label="Hide Daily Flow">
                      ${icon('x', 14)}
                      <span>Hide</span>
                    </button>
                  </div>
                  ${(() => {
                    const istHour = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }));
                    const isPostLunch = istHour >= 13;
                    return `<div class="lpg-session-bands" aria-label="Morning vs Post-Lunch Sessions">
                      <div class="lpg-session-band ${!isPostLunch ? 'is-now' : ''}">
                        <strong>SESSION 1 · MORNING</strong>
                        <span>Billing · Gate Pass · Route Dispatch</span>
                      </div>
                      <div class="lpg-session-band ${isPostLunch ? 'is-now' : ''}">
                        <strong>SESSION 2 · POST-LUNCH</strong>
                        <span>Driver/Delivery/Mech/Godown Closing · Mail PU · Manager EOD</span>
                      </div>
                    </div>`;
                  })()}
                  <div class="lpg-pipe-track" role="list">
                    ${steps
                      .map((s, idx) => {
                        const isDone = s.state === 'done';
                        const isActive = s.state === 'active';
                        const cls = isDone ? 'is-done' : isActive ? 'is-active' : 'is-upcoming';
                        const stepName = s.name || s.label || `Step ${idx + 1}`;
                        const roleHint = s.branchRole || '';
                        const pipeLeftCls = idx === 0 ? 'is-hidden' : isDone || isActive ? 'is-lit' : 'is-idle';
                        const pipeRightCls = idx === steps.length - 1 ? 'is-hidden' : isDone ? 'is-lit' : 'is-idle';
                        const nodeInner = isActive
                          ? `<svg class="lpg-burner-flame" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.8c3 4.4 7 7.6 7 12.6a7 7 0 1 1-14 0c0-5 4-8.2 7-12.6z" fill="#f97316"/><path d="M12 8.8c1.6 2.3 3.4 4.1 3.4 6.5a3.4 3.4 0 1 1-6.8 0c0-2.4 1.8-4.2 3.4-6.5z" fill="#38bdf8"/></svg>`
                          : isDone
                          ? icon('check', 13)
                          : `<span>${idx + 1}</span>`;
                        return `<div class="lpg-pipe-stage ${cls}" role="listitem" title="${escapeHtml(stepName)}${roleHint ? ` (${escapeHtml(roleHint)})` : ''}">
                          <div class="lpg-pipe-rail">
                            <span class="lpg-pipe-seg ${pipeLeftCls}" aria-hidden="true"></span>
                            <span class="lpg-pipe-node" aria-hidden="true">${nodeInner}</span>
                            <span class="lpg-pipe-seg ${pipeRightCls}" aria-hidden="true"></span>
                          </div>
                          <div class="lpg-pipe-meta">
                            <span class="lpg-pipe-name">${escapeHtml(stepName)}</span>
                            ${roleHint ? `<span class="lpg-pipe-role">${escapeHtml(roleHint)}</span>` : ''}
                          </div>
                        </div>`;
                      })
                      .join('')}
                  </div>
                </section>`
              : ''
          }
          ${
            urgentNoticesCount > 0 && currentPath !== '/home'
              ? `<div class="calm-critical-bar no-print" id="vitaran-critical-tripwire" role="status">
                  <div class="calm-critical-msg">
                    <span class="calm-dot calm-dot--danger" aria-hidden="true"></span>
                    <span>${urgentNoticesCount} urgent ${urgentNoticesCount === 1 ? 'item requires' : 'items require'} immediate attention</span>
                  </div>
                  <button type="button" class="btn btn-sm btn-danger" id="btn-open-urgent-popover">Review →</button>
                </div>`
              : ''
          }
        </div>

        <main class="page-wrap">
          <div id="vitaran-page-content">${contentHtml}</div>
        </main>
      </div>

      ${
        !isExecViewer
          ? `<nav class="mobile-bottom-nav no-print" aria-label="Mobile Primary Navigation">
              ${mobileItems
                .map((item) =>
                  item.tab
                    ? `<button type="button" class="mobile-nav-item ${item.active ? 'active' : ''}${item.cls ? ` ${escapeHtml(item.cls)}` : ''}" data-shell-dl="1" data-deeplink-path="${escapeHtml(item.path)}" data-deeplink-tab-key="${escapeHtml(item.tabKey || '')}" data-deeplink-tab="${escapeHtml(item.tab || '')}" data-deeplink-sub-key="${escapeHtml(item.subKey || '')}" data-deeplink-sub="${escapeHtml(item.sub || '')}">
                        ${icon(item.ico, 19)}
                        <span>${escapeHtml(item.label)}</span>
                      </button>`
                    : `<a href="${escapeHtml(item.path)}" data-nav="${escapeHtml(item.path)}" class="mobile-nav-item ${item.active ? 'active' : ''}${item.cls ? ` ${escapeHtml(item.cls)}` : ''}">
                        ${icon(item.ico, 19)}
                        <span>${escapeHtml(item.label)}</span>
                      </a>`
                )
                .join('')}
              <button type="button" class="mobile-nav-item" id="mobile-nav-more-btn" aria-label="Open Navigation Menu" aria-controls="vitaran-left-panel">
                ${icon('menu', 19)}
                <span>Menu</span>
              </button>
            </nav>`
          : ''
      }
    </div>
  `;

  if (typeof document !== 'undefined') {
    document.documentElement?.setAttribute?.('data-agency-name', config?.agencyName || 'Vitaran');
    setTopbarTitle(currentNav.label);
  }

  // Unified Left Panel (desktop collapsible + mobile/tablet slide-in/slide-out) + Left Search + Role Switcher + Always-Visible Logout
  const shellEl = app.querySelector('.app-shell');
  const leftPanel = app.querySelector('#vitaran-left-panel');
  const backdrop = app.querySelector('#vitaran-drawer-backdrop');
  const openDrawerBtn = app.querySelector('#btn-open-drawer');
  const closeDrawerBtn = app.querySelector('#btn-close-drawer');
  const DESKTOP_COLLAPSE_KEY = 'vitaran_sidebar_collapsed';
  const isDesktopViewport = () => window.matchMedia('(min-width: 1024px)').matches;

  const setDesktopCollapsed = (collapsed) => {
    shellEl?.classList.toggle('sidebar-collapsed', collapsed);
    leftPanel?.setAttribute('aria-hidden', collapsed ? 'true' : 'false');
    openDrawerBtn?.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    try {
      localStorage.setItem(DESKTOP_COLLAPSE_KEY, collapsed ? '1' : '0');
    } catch {
      // non-fatal
    }
  };

  const setDrawerOpen = (open) => {
    leftPanel?.classList.toggle('open', open);
    backdrop?.classList.toggle('open', open);
    document.body.classList.toggle('vitaran-drawer-open', open);
    leftPanel?.setAttribute('aria-hidden', open ? 'false' : 'true');
    openDrawerBtn?.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      closeDrawerBtn?.focus();
    }
  };

  const syncSidebarState = () => {
    if (isDesktopViewport()) {
      leftPanel?.classList.remove('open');
      backdrop?.classList.remove('open');
      document.body.classList.remove('vitaran-drawer-open');
      let collapsed = true;
      try {
        collapsed = localStorage.getItem(DESKTOP_COLLAPSE_KEY) !== '0';
      } catch {
        collapsed = true;
      }
      setDesktopCollapsed(collapsed);
    } else {
      shellEl?.classList.remove('sidebar-collapsed');
      setDrawerOpen(Boolean(leftPanel?.classList.contains('open')));
    }
  };
  syncSidebarState();

  openDrawerBtn?.addEventListener('click', () => {
    if (isDesktopViewport()) {
      const nextCollapsed = !shellEl?.classList.contains('sidebar-collapsed');
      setDesktopCollapsed(nextCollapsed);
      if (nextCollapsed) openDrawerBtn?.focus();
    } else {
      const nextOpen = !leftPanel?.classList.contains('open');
      setDrawerOpen(nextOpen);
    }
  });
  app.querySelector('#mobile-nav-more-btn')?.addEventListener('click', () => {
    setDrawerOpen(!leftPanel?.classList.contains('open'));
  });
  closeDrawerBtn?.addEventListener('click', () => {
    if (isDesktopViewport()) {
      setDesktopCollapsed(true);
    } else {
      setDrawerOpen(false);
    }
    openDrawerBtn?.focus({ preventScroll: true });
  });
  backdrop?.addEventListener('click', () => {
    setDrawerOpen(false);
    openDrawerBtn?.focus({ preventScroll: true });
  });

  if (_drawerKeyHandler) {
    document.removeEventListener('keydown', _drawerKeyHandler);
  }
  _drawerKeyHandler = (e) => {
    if (e.key === 'Escape' && !isDesktopViewport() && leftPanel?.classList.contains('open')) {
      e.preventDefault();
      setDrawerOpen(false);
      openDrawerBtn?.focus({ preventScroll: true });
    }
  };
  document.addEventListener('keydown', _drawerKeyHandler);

  if (_drawerResizeHandler) {
    window.removeEventListener('resize', _drawerResizeHandler);
  }
  _drawerResizeHandler = () => syncSidebarState();
  window.addEventListener('resize', _drawerResizeHandler);

  let touchStartX = null;
  let touchStartY = null;
  leftPanel?.addEventListener(
    'touchstart',
    (e) => {
      if (isDesktopViewport() || !e.touches?.length) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    },
    { passive: true }
  );
  leftPanel?.addEventListener(
    'touchend',
    (e) => {
      if (isDesktopViewport() || touchStartX === null || !e.changedTouches?.length) {
        touchStartX = null;
        touchStartY = null;
        return;
      }
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      touchStartX = null;
      touchStartY = null;
      if (dx < -50 && Math.abs(dx) > Math.abs(dy)) {
        setDrawerOpen(false);
      }
    },
    { passive: true }
  );

  if (_drawerEdgeTouchStart) {
    document.removeEventListener('touchstart', _drawerEdgeTouchStart);
  }
  if (_drawerEdgeTouchEnd) {
    document.removeEventListener('touchend', _drawerEdgeTouchEnd);
  }
  let edgeStartX = null;
  let edgeStartY = null;
  _drawerEdgeTouchStart = (e) => {
    if (isDesktopViewport() || leftPanel?.classList.contains('open') || !e.touches?.length) {
      edgeStartX = null;
      edgeStartY = null;
      return;
    }
    const x = e.touches[0].clientX;
    if (x <= 28) {
      edgeStartX = x;
      edgeStartY = e.touches[0].clientY;
    } else {
      edgeStartX = null;
      edgeStartY = null;
    }
  };
  _drawerEdgeTouchEnd = (e) => {
    if (isDesktopViewport() || edgeStartX === null || !e.changedTouches?.length) {
      edgeStartX = null;
      edgeStartY = null;
      return;
    }
    const dx = e.changedTouches[0].clientX - edgeStartX;
    const dy = e.changedTouches[0].clientY - edgeStartY;
    edgeStartX = null;
    edgeStartY = null;
    if (dx > 50 && Math.abs(dx) > Math.abs(dy)) {
      setDrawerOpen(true);
    }
  };
  document.addEventListener('touchstart', _drawerEdgeTouchStart, { passive: true });
  document.addEventListener('touchend', _drawerEdgeTouchEnd, { passive: true });

  app.querySelectorAll('[data-shell-dl="1"]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      document.querySelectorAll('.topbar-popover[open]').forEach((p) => { p.open = false; });
      if (!isDesktopViewport()) setDrawerOpen(false);
      deepLinkTo(onNavigate, {
        path: el.getAttribute('data-deeplink-path'),
        tabKey: el.getAttribute('data-deeplink-tab-key'),
        tab: el.getAttribute('data-deeplink-tab'),
        subKey: el.getAttribute('data-deeplink-sub-key'),
        sub: el.getAttribute('data-deeplink-sub'),
        anchorId: el.getAttribute('data-deeplink-anchor'),
      });
    });
  });

  const runCatalogAction = async (item) => {
    if (!isDesktopViewport()) setDrawerOpen(false);
    if (!item) return;
    if (item.action === 'tour') {
      startGuidedTour(user, onNavigate, { force: true });
      return;
    }
    if (item.action === 'profile') {
      openMyProfileModal(user, () => onNavigate(currentPath));
      return;
    }
    if (item.action === 'settings') {
      openSettingsModal(user, config, sessionStatus, onNavigate, currentPath);
      return;
    }
    if (item.action === 'ideas') {
      openAppImprovementIdeasModal(user);
      return;
    }
    if (item.action === 'pockets') {
      try {
        const [{ openAreasEditorModal }, cfg] = await Promise.all([
          import('./reportModal.js'),
          api.getConfig(user),
        ]);
        openAreasEditorModal(cfg, () => onNavigate(currentPath), user);
      } catch (err) {
        showToast(err.message, 'err');
      }
      return;
    }
    deepLinkTo(onNavigate, {
      path: item.path,
      tabKey: item.tabStorageKey,
      tab: item.tabValue,
      subKey: item.subStorageKey,
      sub: item.subValue,
      anchorId: item.anchorId,
    });
  };

  const searchIn = app.querySelector('#vitaran-left-search');
  const searchResultsEl = app.querySelector('#vitaran-left-search-results');
  const renderSearchHits = (q) => {
    if (!searchResultsEl) return;
    const cleanQ = String(q || '').trim().toLowerCase();
    if (!cleanQ) {
      searchResultsEl.innerHTML = '';
      return;
    }
    const hits = searchCatalog
      .filter((it) => `${it.label} ${it.group} ${it.keywords}`.toLowerCase().includes(cleanQ))
      .slice(0, 8);
    if (!hits.length) {
      searchResultsEl.innerHTML = `<div style="font-size:11.5px;color:var(--slate-500);padding:4px 6px;">No matching feature for "${escapeHtml(cleanQ)}".</div>`;
      return;
    }
    searchResultsEl.innerHTML = hits
      .map(
        (it) => `<button type="button" class="left-search-item" data-search-item-id="${escapeHtml(it.id)}">
            <span class="left-search-item-grp">${escapeHtml(it.group)}</span>
            <span>${escapeHtml(it.label)}</span>
          </button>`
      )
      .join('');
    searchResultsEl.querySelectorAll('[data-search-item-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const match = searchCatalog.find((x) => x.id === btn.getAttribute('data-search-item-id'));
        if (searchIn) searchIn.value = '';
        searchResultsEl.innerHTML = '';
        runCatalogAction(match);
      });
    });
  };
  searchIn?.addEventListener('input', (e) => renderSearchHits(e.target.value));
  searchIn?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const firstBtn = searchResultsEl?.querySelector('[data-search-item-id]');
      if (firstBtn) {
        e.preventDefault();
        firstBtn.click();
      }
    } else if (e.key === 'Escape') {
      searchIn.value = '';
      renderSearchHits('');
    }
  });
  const openQuickSearchModal = () => {
    openModal(
      'Search Workflows & Tasks',
      `
        <div class="taste-search-modal">
          <div class="taste-search-input-wrap">
            ${icon('search', 16)}
            <input type="search" id="vitaran-cmd-search-input" class="input" placeholder="Type a workflow, form, report, or setting…" autocomplete="off" />
          </div>
          <div id="vitaran-cmd-search-list" class="taste-search-list" role="listbox" aria-label="Search Results"></div>
        </div>
      `,
      (mBody, close) => {
        const inputEl = mBody.querySelector('#vitaran-cmd-search-input');
        const listEl = mBody.querySelector('#vitaran-cmd-search-list');

        const renderList = (q) => {
          if (!listEl) return;
          const cleanQ = String(q || '').trim().toLowerCase();
          const hits = cleanQ
            ? searchCatalog.filter((it) => `${it.label} ${it.group} ${it.keywords}`.toLowerCase().includes(cleanQ)).slice(0, 12)
            : searchCatalog.slice(0, 10);
          if (!hits.length) {
            listEl.innerHTML = `<div class="taste-search-empty">No matching workflow for "${escapeHtml(cleanQ)}".</div>`;
            return;
          }
          listEl.innerHTML = hits
            .map(
              (it) => `
              <button type="button" class="taste-search-item" data-cmd-item-id="${escapeHtml(it.id)}" role="option">
                <span class="taste-search-item-main">
                  <span class="taste-search-item-label">${escapeHtml(it.label)}</span>
                  <span class="taste-search-item-group">${escapeHtml(it.group)}</span>
                </span>
                ${icon('chevronRight', 15)}
              </button>
            `
            )
            .join('');
          listEl.querySelectorAll('[data-cmd-item-id]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const match = searchCatalog.find((x) => x.id === btn.getAttribute('data-cmd-item-id'));
              close();
              runCatalogAction(match);
            });
          });
        };

        renderList('');
        requestAnimationFrame(() => inputEl?.focus());
        inputEl?.addEventListener('input', (e) => renderList(e.target.value));
        inputEl?.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            const firstBtn = listEl?.querySelector('[data-cmd-item-id]');
            if (firstBtn) {
              e.preventDefault();
              firstBtn.click();
            }
          }
        });
      }
    );
  };

  app.querySelector('#btn-topbar-search')?.addEventListener('click', openQuickSearchModal);
  app.querySelector('#mobile-nav-search-btn')?.addEventListener('click', openQuickSearchModal);
  app.querySelector('#mobile-nav-alerts-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const alertsDet = app.querySelector('#vitaran-alerts-collapsible');
    if (alertsDet) {
      alertsDet.open = !alertsDet.open;
    }
  });

  if (window._vitaranSlashHandler) {
    window.removeEventListener('keydown', window._vitaranSlashHandler);
    window._vitaranSlashHandler = null;
  }
  if (!isExecViewer) {
    window._vitaranSlashHandler = (e) => {
      const isMetaK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';
      const isSlash = e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
      if (isMetaK || isSlash) {
        e.preventDefault();
        openQuickSearchModal();
      }
    };
    window.addEventListener('keydown', window._vitaranSlashHandler);
  }

  app.querySelectorAll('[data-quick-item-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const match = searchCatalog.find((x) => x.id === btn.getAttribute('data-quick-item-id'));
      runCatalogAction(match);
    });
  });

  app.querySelectorAll('[data-switch-view-role]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopGuidedTour(false);
      const nextRole = btn.getAttribute('data-switch-view-role');
      setActiveViewRole(user, nextRole);
      onNavigate('/home');
    });
  });

  app.querySelectorAll('[data-switch-linked-uid]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetUid = btn.getAttribute('data-switch-linked-uid');
      if (!targetUid || targetUid === user.user_id) return;
      try {
        stopGuidedTour(false);
        const nextUser = await api.switchLinkedAccount(targetUid);
        showToast(`Switched to ${nextUser.role === 'SUPERADMIN' ? 'Platform Admin' : ROLE_META[nextUser.role]?.label || nextUser.role} (${nextUser.full_name})`);
        onNavigate('/home');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });

  requestAnimationFrame(() => {
    app.querySelector('.tabs .tab-btn.active, .tabs-bar .tab-btn.active')?.scrollIntoView({
      inline: 'nearest',
      block: 'nearest',
    });
  });

  bindLangSwitch(app, () => onNavigate(currentPath));

  const popovers = Array.from(app.querySelectorAll('.topbar-popover'));
  popovers.forEach((pop) => {
    pop.addEventListener('toggle', () => {
      if (pop.open) {
        popovers.forEach((other) => {
          if (other !== pop) other.open = false;
        });
      }
    });
  });
  app.querySelector('#btn-open-urgent-popover')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const alertsDet = app.querySelector('#vitaran-alerts-collapsible');
    if (alertsDet) {
      alertsDet.open = !alertsDet.open;
    }
  });
  app.querySelector('#btn-close-alerts-popover')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const alertsDet = app.querySelector('#vitaran-alerts-collapsible');
    if (alertsDet) alertsDet.open = false;
  });
  if (window._vitaranPopoverDocClick) {
    document.removeEventListener('click', window._vitaranPopoverDocClick);
  }
  window._vitaranPopoverDocClick = (e) => {
    if (!e.target?.closest?.('.topbar-popover') && !e.target?.closest?.('#btn-open-urgent-popover')) {
      document.querySelectorAll('.topbar-popover[open]').forEach((el) => {
        el.open = false;
      });
    }
  };
  document.addEventListener('click', window._vitaranPopoverDocClick);
  if (window._vitaranPopoverEsc) {
    document.removeEventListener('keydown', window._vitaranPopoverEsc);
  }
  window._vitaranPopoverEsc = (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.topbar-popover[open]').forEach((el) => {
        el.open = false;
      });
      if (leftPanel?.classList.contains('open')) {
        setDrawerOpen(false);
      }
    }
  };
  document.addEventListener('keydown', window._vitaranPopoverEsc);

  const syncThemeToggleBtns = (effective) => {
    const topBtn = app.querySelector('#topbar-theme-btn');
    if (topBtn) {
      topBtn.setAttribute('aria-label', effective === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme');
      topBtn.querySelector('[data-theme-seg="light"]')?.classList.toggle('is-active', effective !== 'dark');
      topBtn.querySelector('[data-theme-seg="dark"]')?.classList.toggle('is-active', effective === 'dark');
    }
    const drBtn = app.querySelector('#drawer-theme-btn');
    if (drBtn) {
      drBtn.innerHTML = effective === 'dark' ? icon('sun', 14) : icon('moon', 14);
    }
  };

  app.querySelector('#topbar-theme-btn')?.addEventListener('click', () => {
    const effective = toggleTheme();
    syncThemeToggleBtns(effective);
    showToast(`Switched to ${effective === 'dark' ? 'Dark' : 'Light'} theme`, 'info');
  });

  app.querySelector('#drawer-theme-btn')?.addEventListener('click', () => {
    const effective = toggleTheme();
    syncThemeToggleBtns(effective);
    showToast(`Switched to ${effective === 'dark' ? 'Dark' : 'Light'} theme`, 'info');
  });

  app.querySelector('#btn-open-settings')?.addEventListener('click', () =>
    openSettingsModal(user, config, sessionStatus, onNavigate, currentPath)
  );
  app.querySelector('#drawer-settings-btn')?.addEventListener('click', () => {
    setDrawerOpen(false);
    openSettingsModal(user, config, sessionStatus, onNavigate, currentPath);
  });

  app.querySelector('#drawer-tour-btn')?.addEventListener('click', () => {
    setDrawerOpen(false);
    startGuidedTour(user, onNavigate, { force: true });
  });

  app.querySelector('#drawer-flow3d-btn')?.addEventListener('click', () => {
    setDrawerOpen(false);
    onNavigate('/flow-3d');
  });

  app.querySelector('#drawer-ideas-btn')?.addEventListener('click', () => {
    setDrawerOpen(false);
    openAppImprovementIdeasModal(user);
  });

  const openProfileFlow = () => {
    setDrawerOpen(false);
    openMyProfileModal(user, () => onNavigate(currentPath));
  };
  app.querySelector('#btn-open-profile')?.addEventListener('click', openProfileFlow);
  app.querySelector('#drawer-profile-btn')?.addEventListener('click', openProfileFlow);

  const ROUTE_HUB_TAB_KEYS = {
    '/head': 'vitaran_head_tab',
    '/manager': 'vitaran_mgr_tab',
    '/godown': 'vitaran_gdn_tab',
    '/billing': 'vitaran_bill_tab',
    '/accounts': 'vitaran_acct_tab',
    '/driver': 'vitaran_drv_tab',
    '/forms': 'vitaran_forms_tab',
    '/executive': 'vitaran_exec_tab',
    '/superadmin': 'vitaran_sa_tab',
  };

  app.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      setDrawerOpen(false);
      const targetPath = el.getAttribute('data-nav');
      const hubKey = ROUTE_HUB_TAB_KEYS[targetPath];
      if (hubKey) {
        try {
          sessionStorage.removeItem(hubKey);
        } catch {
          // ignore storage error
        }
      }
      onNavigate(targetPath);
    });
  });

  app.querySelectorAll('[data-deeplink-path]:not([data-shell-dl])').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.topbar-popover[open]').forEach((el) => { el.open = false; });
      setDrawerOpen(false);
      const fl = btn.getAttribute('data-deeplink-flow');
      if (fl) {
        try {
          sessionStorage.setItem('vitaran_report_flow_banner', fl);
        } catch {
          // ignore
        }
      }
      deepLinkTo(onNavigate, {
        path: btn.getAttribute('data-deeplink-path'),
        tabKey: btn.getAttribute('data-deeplink-tab-key'),
        tab: btn.getAttribute('data-deeplink-tab'),
        subKey: btn.getAttribute('data-deeplink-sub-key'),
        sub: btn.getAttribute('data-deeplink-sub'),
        anchorId: btn.getAttribute('data-deeplink-anchor'),
      });
    });
  });

  app.querySelectorAll('[data-jump-audit-schedule]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.topbar-popover[open]').forEach((el) => { el.open = false; });
      setDrawerOpen(false);
      if (viewRole === 'OPS_MANAGER') {
        deepLinkTo(onNavigate, {
          path: '/manager',
          tabKey: 'vitaran_mgr_tab',
          tab: 'compliance',
          subKey: 'vitaran_mgr_csub',
          sub: 'audits',
        });
      } else {
        deepLinkTo(onNavigate, {
          path: '/head',
          tabKey: 'vitaran_head_tab',
          tab: 'decisions',
          subKey: 'vitaran_head_dsub',
          sub: 'governance',
        });
      }
    });
  });

  app.querySelectorAll('[data-open-backlog-queue]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setDrawerOpen(false);
      sessionStorage.setItem('vitaran_forms_focus', 'backlog');
      onNavigate('/forms');
    });
  });

  app.querySelectorAll('[data-open-sup-print-queue]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setDrawerOpen(false);
      sessionStorage.setItem('vitaran_forms_focus', 'print-queue');
      onNavigate('/forms');
    });
  });

  app.querySelectorAll('[data-open-pockets-setup]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      setDrawerOpen(false);
      try {
        const [{ openAreasEditorModal }, cfg] = await Promise.all([
          import('./reportModal.js'),
          api.getConfig(user),
        ]);
        openAreasEditorModal(cfg, () => onNavigate(currentPath), user);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });

  const doLogout = async () => {
    stopGuidedTour(false);
    clearActiveViewRole();
    clearActiveShellUser();
    setActiveDownloadActor(null);
    await api.logout();
    onNavigate('/');
  };
  app.querySelector('#topbar-logout-btn')?.addEventListener('click', doLogout);
  app.querySelector('#sidebar-logout-btn')?.addEventListener('click', doLogout);

  // Toggleable Daily Flow strip (visible by default on web & mobile)
  const flowCurtain = app.querySelector('#vitaran-flow-curtain');
  const flowOpenBtn = app.querySelector('#btn-vitaran-flow-open');
  const flowCloseBtn = app.querySelector('#btn-vitaran-flow-close');
  const setFlowCurtainOpen = (open, restoreFocus = false) => {
    if (!flowCurtain) return;
    flowCurtain.classList.toggle('is-open', Boolean(open));
    flowCurtain.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (flowOpenBtn) {
      flowOpenBtn.classList.toggle('is-active', Boolean(open));
      flowOpenBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    try {
      sessionStorage.setItem('vitaran_flow_collapsed', open ? '0' : '1');
    } catch {
      // ignore storage error
    }
    if (!open && restoreFocus) {
      flowOpenBtn?.focus();
    }
  };
  flowOpenBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = flowCurtain?.classList.contains('is-open');
    setFlowCurtainOpen(!isOpen, Boolean(isOpen));
  });
  flowCloseBtn?.addEventListener('click', () => setFlowCurtainOpen(false, true));

  app.querySelector('#btn-ack-head-cfg')?.addEventListener('click', async () => {
    try {
      await api.confirmConfigByManager();
      showToast('Agency Head update acknowledged and logged.');
      onNavigate(currentPath);
    } catch (err) {
      showToast(err.message, 'err');
    }
  });

  app.querySelectorAll('[data-snooze-alert]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api.snoozeAlert1Day(btn.getAttribute('data-snooze-alert'));
        showToast('Alert snoozed for 24 hours (logged in audit trail).', 'info');
        onNavigate(currentPath);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });

  app.querySelectorAll('[data-resolve-alert]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api.acknowledgeAlert(btn.getAttribute('data-resolve-alert'), `Resolved by ${user.full_name}`);
        showToast('Operational alert resolved.');
        onNavigate(currentPath);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });

  app.querySelectorAll('[data-renew-alert]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const al = alerts.find((x) => x.alert_id === btn.getAttribute('data-renew-alert'));
      if (!al) return;
      openModal(
        `Enter Renewed Compliance Details — ${al.vehicle_reg_no || 'Agency'}`,
        `
        <form id="renew-expiry-form">
          <p style="font-size:12.5px;color:var(--slate-600);margin-top:0;">
            Expiry alerts cannot be dismissed without renewal. Enter the renewed certificate details (must be valid >15 days from today).
          </p>
          <div class="grid-2">
            <div class="form-row">
              <label class="form-label">Document Type</label>
              <input class="input" name="doc_type" value="${escapeHtml(al.doc_type || 'PUC')}" readonly />
            </div>
            <div class="form-row">
              <label class="form-label">Vehicle Reg No</label>
              <input class="input" name="vehicle_reg_no" value="${escapeHtml(al.vehicle_reg_no || '')}" readonly />
            </div>
            <div class="form-row">
              <label class="form-label">New Certificate / Policy No *</label>
              <input class="input" name="new_no" required placeholder="e.g. KA04-PUC-2026-NEW" />
            </div>
            <div class="form-row">
              <label class="form-label">New Valid Upto Date *</label>
              <input class="input" type="date" name="new_valid_upto" required />
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-block">Save Renewed Details & Clear Expiry</button>
        </form>
      `,
        (mBody, close) => {
          mBody.querySelector('#renew-expiry-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            try {
              await api.renewExpiringDoc({
                alertId: al.alert_id,
                vehicle_reg_no: fd.get('vehicle_reg_no'),
                doc_type: fd.get('doc_type'),
                new_no: fd.get('new_no'),
                new_valid_upto: fd.get('new_valid_upto'),
              });
              showToast('Renewed certificate saved & expiry alert cleared!');
              close();
              onNavigate(currentPath);
            } catch (err) {
              showToast(err.message, 'err');
            }
          });
        }
      );
    });
  });

  app.querySelectorAll('[data-snooze-task]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await api.snoozeTask1Day(btn.getAttribute('data-snooze-task'));
        if ((res?.snooze_count || 0) >= 3) {
          showToast('Task reached 3 continuous days snooze — locked RED Pending for assignee & assigner.', 'err');
        } else {
          showToast(`Task snoozed 1 day (${res?.snooze_count || 1}/3).`, 'info');
        }
        onNavigate(currentPath);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });

  app.querySelectorAll('[data-resolve-mismatch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mId = btn.getAttribute('data-resolve-mismatch');
      const mItem = criticalMismatches.find((x) => x.mismatch_id === mId);
      if (!mItem) return;
      openModal(
        `Enter Manager Reason — ${mItem.domain} Critical Mismatch`,
        `
          <form id="mgr-mismatch-reason-form">
            <div class="alert-banner CRITICAL" style="margin-bottom:10px;font-size:12.5px;">
              <div>
                <strong>Expected:</strong> ${escapeHtml(mItem.expected_summary)} | <strong>Entered:</strong> ${escapeHtml(mItem.entered_summary)} (${escapeHtml(mItem.variance_text)})<br/>
                <strong>${escapeHtml(mItem.logged_by_name)} Remarks:</strong> ${escapeHtml(mItem.staff_remarks)}
              </div>
            </div>
            <div class="form-row">
              <label class="form-label" for="mgr-reason-txt">Manager Reason & Resolution Note (>= 8 chars) *</label>
              <textarea class="input" id="mgr-reason-txt" required placeholder="Explain root cause & physical verification result..."></textarea>
            </div>
            <button type="submit" class="btn btn-primary btn-block">Save Manager Reason & Log Trail</button>
          </form>
        `,
        (mBody, close) => {
          mBody.querySelector('#mgr-mismatch-reason-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
              await api.resolveCriticalMismatch(mId, mBody.querySelector('#mgr-reason-txt').value);
              showToast('Manager Reason saved to critical mismatch audit trail.');
              close();
              onNavigate(currentPath);
            } catch (err) {
              showToast(err.message, 'err');
            }
          });
        }
      );
    });
  });

  app.querySelectorAll('[data-done-task]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api.completeTask(btn.getAttribute('data-done-task'), `Completed by ${user.full_name}`);
      showToast('Marked Done! Routed to Supervisor for authorization.');
      onNavigate(currentPath);
    });
  });

  app.querySelectorAll('[data-sup-auth-task]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api.authorizeTaskBySupervisor(btn.getAttribute('data-sup-auth-task'));
      showToast('Authorized by Supervisor! Sent to Manager for Final OK.');
      onNavigate(currentPath);
    });
  });

  app.querySelectorAll('[data-sup-reject-task]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api.rejectTaskToStaff(btn.getAttribute('data-sup-reject-task'), 'Verification incomplete — please recheck and mark Done again.');
      showToast('Returned to assigned staff.', 'info');
      onNavigate(currentPath);
    });
  });

  app.querySelectorAll('[data-open-report-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const repType = btn.getAttribute('data-open-report-nav');
      sessionStorage.setItem('vitaran_mgr_auto_report', repType);
      deepLinkTo(onNavigate, {
        path: '/manager',
        tabKey: 'vitaran_mgr_tab',
        tab: 'stack',
        anchorId: 'mgr-formal-reports-card',
      });
    });
  });

  if (window._vitaranReportTimer) {
    clearInterval(window._vitaranReportTimer);
    window._vitaranReportTimer = null;
  }
  if (userHasRole(user, ['OPS_MANAGER']) && (!reportAlertStatus?.morningSubmitted || !reportAlertStatus?.eveningSubmitted)) {
    window._vitaranReportTimer = setInterval(async () => {
      try {
        const latestReps = await api.listManagerReports(getIstToday());
        const st = getManagerReportAlertStatus(latestReps);
        const nowMissingMorning = st.morningOverdue && !reportAlertStatus?.morningOverdue;
        const nowMissingEvening = st.eveningOverdue && !reportAlertStatus?.eveningOverdue;
        if (nowMissingMorning || nowMissingEvening) {
          onNavigate(currentPath);
        }
      } catch {
        // ignore background tick error
      }
    }, 30000);
  }

  return app.querySelector('#vitaran-page-content');
}
