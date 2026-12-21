// ============================================================================
// DAILY MANAGER REPORT COMPOSER, AREAS DROPDOWN EDITOR, PHOTO ATTACHMENTS & A4 VIEWER
// Morning Agency Readiness Report (10:30 AM IST), Evening Agency Operations Report (17:30 HR IST)
// & Additional Photo Reports. Strict CSP safe. Shared by /manager, /head & /forms.
// ============================================================================
import { api } from '../lib/api.js';
import {
  DEFAULT_AGENCY_PRINT_FORMATS,
  EXPENSE_CATEGORIES,
  getActiveViewRole,
  IOCL_RECEIPT_GODOWN_CHECKS,
  IOCL_RECEIPT_MANAGER_CHECKS,
  HEAD_SANCTION_LIMIT_INR,
  ROLE_META,
  canApprovePrintFormats,
  canPrintOrDownload,
  canSendToSupervisorPrint,
  evaluateDepartmentCoverage,
  formatExpenseFundingLabel,
  inferPocketZone,
  userHasRole,
} from '../data/areas.js';
import { escapeHtml, formatInr, formatIstDate, formatIstDateTime, getIstToday, sanitizeImageSrc, sanitizeSafeUrl } from '../lib/crypto.js';
import { compressCameraImage } from '../lib/imageCompress.js';
import { getActiveShellUser, openModal, printBtnLabel, showToast, triggerPrint } from './layout.js';
import { icon, vitaranPrintEmblemSvg } from './icons.js';
import { renderDepartmentCoverageCardHtml } from './deptCoverageCard.js';
import { openStaffOnboardingModal } from './staffOnboarding.js';

export function canCustomizePrintFormats(user) {
  return userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN']);
}

export function formatStudioBtnHtml(id, formatKey = 'SANCTION_UPTO_5000', label = 'Share / Fresh Format') {
  return `<button type="button" class="btn btn-sm btn-outline" id="${escapeHtml(id)}" data-open-format-studio="${escapeHtml(formatKey)}">${icon('printer', 14)} <span>${escapeHtml(label)}</span></button>`;
}

const MORNING_ROLES = [
  'Manager',
  'Supervisor',
  'Accounts',
  'Billing Clerk',
  'Godown Incharge',
  'Driver',
  'Co-Driver',
  'Mechanic',
  'MS / Helper',
  'Showroom / Desk',
  'Absent / Leave',
];

function mapRoleToMorningOption(role) {
  switch (role) {
    case 'OPS_MANAGER':
      return 'Manager';
    case 'SHIFT_SUPERVISOR':
      return 'Supervisor';
    case 'ACCOUNTS':
      return 'Accounts';
    case 'BILLING_CLERK':
      return 'Billing Clerk';
    case 'GODOWN_KEEPER':
      return 'Godown Incharge';
    case 'DRIVER':
      return 'Driver';
    case 'CO_DRIVER':
      return 'Co-Driver';
    case 'MECHANIC':
      return 'Mechanic';
    default:
      return ROLE_META[role]?.short || role || 'MS / Helper';
  }
}

function reportTypeLabel(type) {
  if (type === 'MORNING') return 'MORNING AGENCY READINESS REPORT (DUE 10:30 AM IST)';
  if (type === 'EVENING') return 'EVENING AGENCY OPERATIONS REPORT (DUE 17:30 HR IST)';
  return 'ADDITIONAL FIELD / INCIDENT REPORT';
}

export function renderZonedPocketPillsHtml(areas = [], selectedCodes = [], dataAttr = 'data-garea', highlightZone = null) {
  const east = (areas || []).filter((a) => inferPocketZone(a) === 'EAST');
  const west = (areas || []).filter((a) => inferPocketZone(a) === 'WEST');
  const renderGroup = (zoneKey, title, list) => `
    <div style="padding:8px 10px;border-radius:8px;border:1px solid ${highlightZone === zoneKey ? 'var(--navy-700)' : 'var(--slate-200)'};background:${highlightZone === zoneKey ? 'rgba(11,53,120,0.04)' : 'var(--slate-50, #f8fafc)'};">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
        <strong style="font-size:12px;color:var(--navy-800);">${escapeHtml(title)}</strong>
        ${highlightZone === zoneKey ? `<span class="badge badge-navy" style="font-size:10px;">Active Vehicle Route</span>` : ''}
      </div>
      <div class="pill-group">
        ${
          list.length
            ? list
                .map(
                  (a) => `
                <button type="button" class="tap-pill saffron ${selectedCodes.includes(a.code) ? 'selected' : ''}" ${dataAttr}="${a.code}">
                  ${a.code}. ${escapeHtml(String(a.name || '').trim())}
                </button>
              `
                )
                .join('')
            : `<span style="font-size:11.5px;color:var(--slate-500);">No pockets configured in this zone</span>`
        }
      </div>
    </div>
  `;
  return `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;">
      ${renderGroup('EAST', 'Zone East (Eastbound Vehicle)', east)}
      ${renderGroup('WEST', 'Zone West (Westbound Vehicle)', west)}
    </div>
  `;
}

export function openAreasEditorModal(config, onSaved, actorUser = null) {
  const actor = actorUser || getActiveShellUser();
  const activeView = getActiveViewRole(actor);
  const isSuperAdminView = activeView === 'SUPERADMIN';
  const isDirectEditor = !isSuperAdminView && userHasRole(actor, ['AGENCY_HEAD', 'OPS_MANAGER']);
  const isSupervisor = !isSuperAdminView && !isDirectEditor && userHasRole(actor, ['SHIFT_SUPERVISOR']);
  const canEditRows = isDirectEditor || isSupervisor;
  const gov = config?.areasGovernance || {};
  const seedAreas =
    gov.status === 'PENDING_MANAGER_APPROVAL' && Array.isArray(gov.pendingAreas) && gov.pendingAreas.length
      ? gov.pendingAreas
      : config?.areas || [];
  let draftAreas = seedAreas.map((a) => ({
    code: Number(a.code),
    zone: inferPocketZone(a),
    name: String(a.name || ''),
  }));

  const govBannerHtml =
    gov.status === 'PENDING_MANAGER_APPROVAL'
      ? `<div class="alert-banner WARNING" style="margin:0;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div style="font-size:12px;">
            <strong>Pending Agency Head / Manager Approval:</strong> Fed by <strong>${escapeHtml(gov.submittedByName || 'Supervisor')}</strong> (Supervisor) at ${escapeHtml(formatIstDateTime(gov.submittedAt))}.
          </div>
          ${
            isDirectEditor
              ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                  <button type="button" class="btn btn-sm btn-success" id="btn-approve-pending-areas">${icon('check', 13)} <span>Approve Supervisor Pockets ✓</span></button>
                  <input class="input" id="areas-review-rem" style="min-height:32px;min-width:140px;" placeholder="Return reason (if returning)" />
                  <button type="button" class="btn btn-sm btn-danger" id="btn-return-pending-areas">Return to Supervisor</button>
                </div>`
              : `<span class="badge badge-amber">Awaiting Agency Head / Manager Approval</span>`
          }
        </div>`
      : gov.firstRunConfirmed !== true
      ? `<div class="alert-banner WARNING" style="margin:0;font-size:12px;">
          <div><strong>First-Run Delivery Pockets Setup:</strong> Vehicle 1 covers <strong>Zone East</strong> (e.g. 6th Camp, 7th Camp, Offrs Enclave East, KV Complex) and Vehicle 2 covers <strong>Zone West</strong> (e.g. Domestic Area West, Suraksha Vihar). Configured by <strong>Agency Head / Manager</strong> (or fed by <strong>Supervisor</strong> for approval).</div>
        </div>`
      : `<div class="alert-banner INFO" style="margin:0;font-size:12px;">
          <div><strong>Approved Delivery Pockets ✓</strong> by <strong>${escapeHtml(gov.approvedByName || 'Agency Head / Manager')}</strong> (${escapeHtml(gov.approvedByRole || 'OPS_MANAGER')}) at ${escapeHtml(formatIstDateTime(gov.approvedAt))}</div>
        </div>`;

  const html = `
    <div style="display:flex;flex-direction:column;gap:12px;">
      ${govBannerHtml}
      <p class="card-subtitle" style="margin:0;">
        Delivery Pockets Master — grouped by <strong>Zone East</strong> vs <strong>Zone West</strong> routes; configurable by <strong>Agency Head</strong> and <strong>Manager</strong> (or fed by <strong>Supervisor</strong> for approval).
      </p>
      <div class="table-wrap">
        <table class="table" id="areas-edit-table">
          <thead><tr><th style="width:76px;">Code</th><th style="width:170px;">Direction / Zone</th><th>Pocket / Delivery Area Name</th><th style="width:70px;">Remove</th></tr></thead>
          <tbody id="areas-edit-tbody"></tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        ${
          canEditRows
            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-sm btn-outline" id="btn-add-area-east">
                  ${icon('plus', 14)} <span>Add East Pocket</span>
                </button>
                <button type="button" class="btn btn-sm btn-outline" id="btn-add-area-west">
                  ${icon('plus', 14)} <span>Add West Pocket</span>
                </button>
              </div>
              <button type="button" class="btn btn-primary" id="btn-save-areas-backend">
                ${icon('check', 15)} <span>${isDirectEditor ? 'Save & Approve Delivery Areas Directly' : 'Submit Delivery Areas for Agency Head / Manager Approval'}</span>
              </button>`
            : `<span class="badge badge-slate">View Only — Configured by Agency Head or Manager (or fed by Supervisor for approval)</span>`
        }
      </div>
    </div>
  `;

  openModal('First-Run & Master Delivery Pockets Setup (East / West)', html, (mBody, close) => {
    const tbody = mBody.querySelector('#areas-edit-tbody');

    const syncFromDom = () => {
      const rows = Array.from(tbody.querySelectorAll('tr'));
      draftAreas = rows.map((tr, idx) => ({
        code: Number(tr.querySelector('.area-code-in')?.value || idx + 1),
        zone: tr.querySelector('.area-zone-in')?.value === 'WEST' ? 'WEST' : 'EAST',
        name: String(tr.querySelector('.area-name-in')?.value || ''),
      }));
    };

    const renderRows = () => {
      tbody.innerHTML = draftAreas
        .map(
          (a, idx) => `
        <tr>
          <td><input type="number" min="1" class="input area-code-in" style="min-height:36px;padding:6px 8px;" value="${escapeHtml(a.code)}" ${canEditRows ? '' : 'readonly'} /></td>
          <td>
            <select class="input area-zone-in" style="min-height:36px;padding:6px 8px;" ${canEditRows ? '' : 'disabled'}>
              <option value="EAST" ${a.zone === 'EAST' ? 'selected' : ''}>Zone East</option>
              <option value="WEST" ${a.zone === 'WEST' ? 'selected' : ''}>Zone West</option>
            </select>
          </td>
          <td><input type="text" class="input area-name-in" style="min-height:36px;padding:6px 10px;" value="${escapeHtml(a.name)}" placeholder="e.g. 6th Camp / Suraksha Vihar..." ${canEditRows ? '' : 'readonly'} /></td>
          <td>
            ${canEditRows ? `<button type="button" class="btn btn-sm btn-outline" data-del-area="${idx}" title="Remove pocket">${icon('x', 13)}</button>` : '—'}
          </td>
        </tr>
      `
        )
        .join('');

      tbody.querySelectorAll('[data-del-area]').forEach((btn) => {
        btn.addEventListener('click', () => {
          syncFromDom();
          const idx = Number(btn.getAttribute('data-del-area'));
          if (draftAreas.length <= 1) {
            showToast('At least one Delivery Pocket must remain.', 'err');
            return;
          }
          draftAreas.splice(idx, 1);
          renderRows();
        });
      });
    };

    renderRows();

    const addPocketRow = (zone) => {
      syncFromDom();
      const maxCode = draftAreas.reduce((m, a) => Math.max(m, Number(a.code || 0)), 0);
      draftAreas.push({ code: maxCode + 1, zone, name: '' });
      renderRows();
    };
    mBody.querySelector('#btn-add-area-east')?.addEventListener('click', () => addPocketRow('EAST'));
    mBody.querySelector('#btn-add-area-west')?.addEventListener('click', () => addPocketRow('WEST'));

    mBody.querySelector('#btn-approve-pending-areas')?.addEventListener('click', async () => {
      try {
        const res = await api.reviewDeliveryAreas({ action: 'APPROVE', remarks: 'Supervisor delivery pockets approved by Manager' });
        showToast(`Approved ${(res.areas || []).length} Delivery Pockets for station dispatch!`);
        close();
        if (onSaved) onSaved(res.areas || res);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    mBody.querySelector('#btn-return-pending-areas')?.addEventListener('click', async () => {
      const rem = mBody.querySelector('#areas-review-rem')?.value || '';
      try {
        const res = await api.reviewDeliveryAreas({ action: 'RETURN', remarks: rem });
        showToast('Delivery Pockets submission returned to Supervisor.');
        close();
        if (onSaved) onSaved(res.areas || res);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    mBody.querySelector('#btn-save-areas-backend')?.addEventListener('click', async () => {
      syncFromDom();
      try {
        const saved = await api.updateDeliveryAreas(draftAreas);
        const list = Array.isArray(saved) ? saved : saved.areas || draftAreas;
        showToast(
          saved?.status === 'PENDING_MANAGER_APPROVAL'
            ? `Submitted ${draftAreas.length} Delivery Pockets for Manager approval!`
            : `Saved & approved ${list.length} Delivery Pockets directly!`
        );
        close();
        if (onSaved) onSaved(list);
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });
}

function renderStructuredSectionsHtml(payload = {}, forPrint = false) {
  const clsTable = forPrint ? 'print-table' : 'table';
  const wrapStart = forPrint ? '' : '<div class="table-wrap">';
  const wrapEnd = forPrint ? '' : '</div>';
  const secHead = (title) =>
    forPrint
      ? `<h4 style="margin:10px 0 4px;font-size:12px;">${escapeHtml(title)}</h4>`
      : `<h4 style="margin:12px 0 6px;font-size:13px;font-weight:600;color:var(--slate-900);">${escapeHtml(title)}</h4>`;

  const parts = [];

  if (Array.isArray(payload.departmentCoverage) && payload.departmentCoverage.length) {
    parts.push(`
      ${secHead('Zero-Vacancy 6-Department Coverage & Handover Verification')}
      ${wrapStart}
      <table class="${clsTable}">
        <thead><tr><th>Department</th><th>Primary On-Duty</th><th>Status</th><th>Covered By (Handover / Secondary)</th></tr></thead>
        <tbody>
          ${payload.departmentCoverage
            .map(
              (d) => `
            <tr>
              <td><strong>${escapeHtml(d.label)}</strong></td>
              <td>${escapeHtml(String(d.onDutyPrimaryCount ?? 0))} / ${escapeHtml(String(d.primaryCount ?? 0))}</td>
              <td>${escapeHtml(d.statusLabel || d.status || '—')}</td>
              <td><strong>${escapeHtml((d.coveredBy || []).join(', ') || 'VACANT')}</strong></td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      ${wrapEnd}
    `);
  }

  if (Array.isArray(payload.staffAttendance) && payload.staffAttendance.length) {
    const presentCnt = payload.staffAttendance.filter((s) => s.status === 'Present').length;
    const absentCnt = payload.staffAttendance.length - presentCnt;
    parts.push(`
      ${secHead(`1. Staff Attendance & Role Assignment (${presentCnt} Present / ${absentCnt} Absent)`)}
      ${wrapStart}
      <table class="${clsTable}">
        <thead><tr><th>Staff Name</th><th>Regular Role</th><th>Today Status</th><th>Assigned Role Today</th></tr></thead>
        <tbody>
          ${payload.staffAttendance
            .map(
              (s) => `
            <tr>
              <td><strong>${escapeHtml(s.name)}</strong></td>
              <td>${escapeHtml(s.baseRole || '—')}</td>
              <td>${escapeHtml(s.status)}</td>
              <td><strong>${escapeHtml(s.assignedRole)}</strong></td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      ${wrapEnd}
    `);
  }

  if (Array.isArray(payload.driversOut) && payload.driversOut.length) {
    parts.push(`
      ${secHead('2. Drivers Out — Cylinders Nos. & Assigned Delivery Areas')}
      ${wrapStart}
      <table class="${clsTable}">
        <thead><tr><th>Vehicle & Driver</th><th>Cylinder Nos. Out</th><th>Delivery Areas Assigned</th></tr></thead>
        <tbody>
          ${payload.driversOut
            .map(
              (d) => `
            <tr>
              <td><strong>${escapeHtml(d.vehicle || 'Delivery Vehicle')}</strong> — ${escapeHtml(d.driverName)}</td>
              <td><strong>${escapeHtml(d.cylinderNos)}</strong></td>
              <td>${escapeHtml((d.areaLabels || []).join('; ') || '—')}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      ${wrapEnd}
    `);
  }

  if (payload.eveningDeliveries || payload.eveningSales || payload.eveningStock) {
    const ed = payload.eveningDeliveries || {};
    const es = payload.eveningSales || {};
    const estk = payload.eveningStock || {};
    parts.push(`
      ${secHead("1. Today's Deliveries, 100% Cashless Sales & Current Stock Summary")}
      ${wrapStart}
      <table class="${clsTable}">
        <thead><tr><th>Category</th><th>Verified Entries</th></tr></thead>
        <tbody>
          <tr><td><strong>Today's Deliveries & Out-of-Campus Pending</strong></td><td>${escapeHtml(ed.summary || '—')}${ed.outcampus ? ` • ${escapeHtml(ed.outcampus)}` : ''}</td></tr>
          <tr><td><strong>100% Cashless Sales (Zero Cash)</strong></td><td>${escapeHtml(es.summary || '—')}</td></tr>
          <tr><td><strong>Current Stock Position</strong></td><td>${escapeHtml(estk.summary || '—')}</td></tr>
        </tbody>
      </table>
      ${wrapEnd}
    `);
  }

  if (Array.isArray(payload.oicPointsProgress) && payload.oicPointsProgress.length) {
    parts.push(`
      ${secHead('Progress on Agency Head Points / Directives')}
      ${wrapStart}
      <table class="${clsTable}">
        <thead><tr><th>Agency Head Point / Directive</th><th>Due / Status</th><th>Current Progress Update</th></tr></thead>
        <tbody>
          ${payload.oicPointsProgress
            .map(
              (p) => `
            <tr>
              <td><strong>${escapeHtml(p.title)}</strong></td>
              <td>${escapeHtml(p.status)}${p.dueDate ? ` (Due ${escapeHtml(p.dueDate)})` : ''}</td>
              <td>${escapeHtml(p.progress || '—')}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      ${wrapEnd}
    `);
  }

  if (Array.isArray(payload.routineChecklist) && payload.routineChecklist.length) {
    parts.push(`
      ${secHead('Routine Actions — Supervisor Office Auth, System Verification & Manager Done ✓')}
      ${wrapStart}
      <table class="${clsTable}">
        <thead><tr><th>Routine Action / Office Register</th><th>Supervisor Office Auth</th><th>System Verification of Entries</th><th>Manager Done ✓</th></tr></thead>
        <tbody>
          ${payload.routineChecklist
            .map(
              (r) => `
            <tr>
              <td><strong>${escapeHtml(r.label)}</strong></td>
              <td>${escapeHtml(r.ncoAuthText)}</td>
              <td>${escapeHtml(r.systemStatus)}</td>
              <td><strong>${r.managerDone ? 'DONE ✓' : 'NOT TICKED'}</strong></td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      ${wrapEnd}
    `);
  }

  if (Array.isArray(payload.actionPlan) && payload.actionPlan.length) {
    parts.push(`
      ${secHead("Today's Action Plan")}
      ${
        forPrint
          ? `<ul style="margin:4px 0 8px 18px;font-size:11.5px;">${payload.actionPlan.map((a) => `<li>[${escapeHtml(a.source === 'PENDING_TASK' ? 'Pending Task' : 'Action Line')}] ${escapeHtml(a.text)}</li>`).join('')}</ul>`
          : `${wrapStart}<table class="${clsTable}"><thead><tr><th>Source</th><th>Action Item</th></tr></thead><tbody>${payload.actionPlan.map((a) => `<tr><td><span class="badge badge-slate">${escapeHtml(a.source === 'PENDING_TASK' ? 'Pending Task' : 'New Line')}</span></td><td>${escapeHtml(a.text)}</td></tr>`).join('')}</tbody></table>${wrapEnd}`
      }
    `);
  }

  if (Array.isArray(payload.taskDelegations) && payload.taskDelegations.length) {
    parts.push(`
      ${secHead('Delegation of Tasks Given')}
      ${wrapStart}
      <table class="${clsTable}">
        <thead><tr><th>Assignee</th><th>Role</th><th>Delegated Task</th><th>Due Date</th><th>Status</th></tr></thead>
        <tbody>
          ${payload.taskDelegations
            .map(
              (t) => `
            <tr>
              <td><strong>${escapeHtml(t.assignee)}</strong></td>
              <td>${escapeHtml(t.role)}</td>
              <td>${escapeHtml(t.title)}</td>
              <td>${escapeHtml(t.dueDate || '—')}</td>
              <td>${escapeHtml(t.status)}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      ${wrapEnd}
    `);
  }

  if (payload.morningRoleTasking) {
    const mrt = payload.morningRoleTasking;
    const sup = mrt.supervisor || null;
    const ops = Array.isArray(mrt.operationalRoles) ? mrt.operationalRoles : [];
    parts.push(`
      ${secHead('Daily Role Tasking (Mandatory Supervisor Tasking + Auto-Fed Ops & Over-and-Above Delegations)')}
      ${wrapStart}
      <table class="${clsTable}">
        <thead><tr><th>Role &amp; Assignee</th><th>Tasking Mode</th><th>Assigned Work / Fields of Work</th></tr></thead>
        <tbody>
          ${
            sup
              ? `<tr>
                  <td><strong>Supervisor (${escapeHtml(sup.assigneeName || 'Shift Supervisor')})</strong></td>
                  <td><strong>${escapeHtml(sup.category || 'Supervisory Tasking')}</strong> <span class="badge badge-navy">Delegated</span></td>
                  <td>${escapeHtml(sup.taskDetail || '—')}${sup.fieldsOfWork ? `<br/><span style="font-size:11.5px;color:var(--slate-600);"><strong>Fields of Work:</strong> ${escapeHtml(sup.fieldsOfWork)}</span>` : ''}</td>
                </tr>`
              : ''
          }
          ${ops
            .map(
              (r) => `
            <tr>
              <td><strong>${escapeHtml(r.roleLabel)}</strong>${r.assigneeName ? `<div style="font-size:11px;color:var(--slate-600);">${escapeHtml(r.assigneeName)}</div>` : ''}</td>
              <td>${r.hasOverAndAbove ? `<strong>${escapeHtml(r.overCategory || 'Over-and-Above')}</strong> <span class="badge badge-amber">Delegated</span>` : `<span class="badge badge-green">Routine Auto-Fed</span>`}</td>
              <td>
                <span>${escapeHtml(r.routineSummary || 'Auto-generated from live system transactions')}</span>
                ${
                  r.hasOverAndAbove
                    ? `<div style="margin-top:3px;"><strong>Over-and-Above Task:</strong> ${escapeHtml(r.overTaskDetail || '—')}${r.overFieldsOfWork ? ` · <strong>Fields of Work:</strong> ${escapeHtml(r.overFieldsOfWork)}` : ''}</div>`
                    : ''
                }
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      ${wrapEnd}
    `);
  }

  if (Array.isArray(payload.eveningRoleOutputs) && payload.eveningRoleOutputs.length) {
    parts.push(`
      ${secHead('Role-Wise Daily Output vs. Morning Tasking (Auto-Fed & Approved Delegation Progress — Agency Head Visibility)')}
      ${wrapStart}
      <table class="${clsTable}">
        <thead><tr><th>Role &amp; Assignee</th><th>Morning Tasking</th><th>Evening Output (Auto-Fed + Progress)</th><th>Delegation &amp; Manager Approval (Agency Head Only)</th></tr></thead>
        <tbody>
          ${payload.eveningRoleOutputs
            .map(
              (row) => `
            <tr>
              <td><strong>${escapeHtml(row.roleLabel)}</strong>${row.assigneeName ? `<div style="font-size:11px;color:var(--slate-600);">${escapeHtml(row.assigneeName)}</div>` : ''}</td>
              <td>${escapeHtml(row.morningTask || 'Routine Auto-Fed')}${row.fieldsOfWork ? `<div style="font-size:11px;color:var(--slate-600);"><strong>Fields:</strong> ${escapeHtml(row.fieldsOfWork)}</div>` : ''}</td>
              <td>
                <div>${escapeHtml(row.autoOutput || '—')}</div>
                ${row.progressRemarks ? `<div style="font-size:11.5px;color:var(--slate-700);margin-top:2px;"><strong>Progress:</strong> ${escapeHtml(row.progressRemarks)}</div>` : ''}
              </td>
              <td>
                <strong>${escapeHtml(row.progressStatus || 'AUTO-FED ✓')}</strong>
                ${row.doneByDelegation ? `<div style="font-size:11px;color:var(--v-brand-navy,#1d4ed8);font-weight:700;">Done via Delegation → ${escapeHtml(row.assigneeName || row.roleLabel)}</div>` : `<div style="font-size:11px;color:var(--slate-600);">System Auto-Fed</div>`}
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      ${wrapEnd}
    `);
  }

  if (Array.isArray(payload.additionalEodRows) && payload.additionalEodRows.length) {
    parts.push(`
      ${secHead('Additional End-of-Day Work / Output Rows')}
      ${wrapStart}
      <table class="${clsTable}">
        <thead><tr><th>Role / Person</th><th>Category &amp; Fields of Work</th><th>Output / Details</th><th>Execution Mode (Agency Head Only)</th></tr></thead>
        <tbody>
          ${payload.additionalEodRows
            .map(
              (r) => `
            <tr>
              <td><strong>${escapeHtml(r.roleOrPerson || 'Agency')}</strong></td>
              <td>${escapeHtml(r.category || 'Additional Work')}${r.fieldsOfWork ? `<div style="font-size:11px;color:var(--slate-600);"><strong>Fields:</strong> ${escapeHtml(r.fieldsOfWork)}</div>` : ''}</td>
              <td>${escapeHtml(r.details || '—')}</td>
              <td>${r.doneByDelegation ? `<strong>Done via Delegation</strong>` : 'Direct / Routine'}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      ${wrapEnd}
    `);
  }

  if (payload.morningTaskProgressNote) {
    parts.push(`
      ${secHead('Task Progress Confirmation (Manager OK)')}
      <div style="border:1px solid #d1d5db;border-radius:8px;padding:8px 10px;font-size:12.5px;margin-bottom:8px;">
        <strong>Status:</strong> ${escapeHtml(payload.morningTaskProgressNote)}
      </div>
    `);
  }

  if (payload.supervisorItCctvTask) {
    const st = payload.supervisorItCctvTask;
    parts.push(`
      ${secHead('Supervisor Daily IT / CCTV / Surprise Task (Authenticated by Manager)')}
      <div style="border:1px solid #d1d5db;border-radius:8px;padding:8px 10px;font-size:12.5px;margin-bottom:8px;">
        <strong>${escapeHtml(st.title)}</strong> (${escapeHtml(st.category || 'Supervisor Task')})<br/>
        <span>EOD Outcome: <strong>${escapeHtml(st.outcome || st.status)}</strong> · Checked: ${escapeHtml(String(st.checked ?? '—'))} · Defects: ${escapeHtml(String(st.defects ?? '—'))}</span><br/>
        <span style="color:var(--slate-600);">${escapeHtml(st.findings || '—')}</span><br/>
        <span><strong>Manager Authentication:</strong> ${escapeHtml(st.managerAuth || 'Pending')}</span>
      </div>
    `);
  }

  if (Array.isArray(payload.metrics) && payload.metrics.length) {
    parts.push(`
      ${secHead('Operational Checkpoints Summary')}
      ${wrapStart}
      <table class="${clsTable}">
        <thead><tr><th>Operational Checkpoint</th><th>Verified Status / Figure</th></tr></thead>
        <tbody>
          ${payload.metrics.map((m) => `<tr><td><strong>${escapeHtml(m.label)}</strong></td><td>${escapeHtml(m.value)}</td></tr>`).join('')}
        </tbody>
      </table>
      ${wrapEnd}
    `);
  }

  return parts.join('');
}

export function buildFormalReportPrintHtml(report, config) {
  const photos = Array.isArray(report.photos_json) ? report.photos_json : [];

  return `
    <div class="print-sheet">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
        <div style="display:flex;align-items:center;gap:10px;">
          ${vitaranPrintEmblemSvg(38)}
          <div>
            <h2 style="margin:0;font-size:15px;">${escapeHtml(config?.agencyName || 'Vitaran LPG Agency')} — ${escapeHtml(reportTypeLabel(report.report_type))}</h2>
            <div style="font-size:11px;">${escapeHtml(report.title)}</div>
          </div>
        </div>
        <div style="text-align:right;font-size:11px;">
          <strong>Date:</strong> ${escapeHtml(formatIstDate(report.report_date))}<br/>
          <strong>SAP Code:</strong> ${escapeHtml(config?.sapCode || '000000')}
        </div>
      </div>

      ${renderStructuredSectionsHtml(report.report_payload_json || {}, true)}

      <div style="border:1px solid #000;padding:9px;margin-top:10px;font-size:12px;">
        <strong>Manager Remarks & Action Summary:</strong><br/>
        <div style="margin-top:4px;white-space:pre-wrap;">${escapeHtml(report.summary_notes || 'All station parameters checked and verified.')}</div>
      </div>

      ${
        photos.length
          ? `<div style="margin-top:10px;">
              <strong style="font-size:12px;">Attached Supporting Photos (${photos.length}):</strong>
              <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:6px;">
                ${photos
                  .slice(0, 6)
                  .map((p, i) => {
                    const safeSrc = sanitizeImageSrc(p?.dataUrl || p);
                    return `
                  <div style="border:1px solid #000;padding:4px;width:180px;">
                    ${
                      safeSrc
                        ? `<img src="${escapeHtml(safeSrc)}" alt="Photo ${i + 1}" style="width:100%;height:130px;object-fit:cover;" />`
                        : `<div style="padding:12px;font-size:10px;color:#b91c1c;">Blocked invalid image source</div>`
                    }
                    <div style="font-size:10px;margin-top:3px;">${escapeHtml(p?.name || `Photo ${i + 1}`)}</div>
                  </div>
                `;
                  })
                  .join('')}
              </div>
            </div>`
          : ''
      }

      <div style="border:1px solid #000;padding:8px;margin-top:10px;font-size:11px;">
        <strong>Submission & Command Status:</strong><br/>
        Submitted By: ${escapeHtml(report.submitted_by_name)} at ${escapeHtml(formatIstDateTime(report.submitted_at))}<br/>
        Agency Head Review: ${
          report.head_acknowledged_at
            ? `Acknowledged by ${escapeHtml(report.head_acknowledged_name)} at ${escapeHtml(formatIstDateTime(report.head_acknowledged_at))} — Remarks: ${escapeHtml(report.head_remarks || 'Approved')}`
            : 'Pending Agency Head Acknowledgement'
        }
      </div>

      <div class="sig-grid" style="grid-template-columns:repeat(2,1fr);">
        <div class="sig-box">
          <div><strong>Submitted By (Manager)</strong><br/>${escapeHtml(report.submitted_by_name)}</div>
          <div class="sig-line">Manager Signature & Date</div>
        </div>
        <div class="sig-box">
          <div><strong>Reviewed By Agency Head</strong><br/>${escapeHtml(report.head_acknowledged_name || 'Agency Head')}</div>
          <div class="sig-line">Agency Head Signature & Seal</div>
        </div>
      </div>
    </div>
  `;
}

export function buildMonthlyAttendancePrintHtml(config, monthKey, summaryRows = [], signoff = null, records = []) {
  const rows = summaryRows?.length ? summaryRows : signoff?.summary_json || [];
  const [yrStr, moStr] = String(monthKey || '2026-11').split('-');
  const yr = Number(yrStr) || new Date().getFullYear();
  const mo = Number(moStr) || 1;
  const daysInMonth = new Date(yr, mo, 0).getDate() || 30;
  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  const dayMap = new Map();
  (records || []).forEach((rec) => {
    if (!rec?.user_id || !rec?.attendance_date) return;
    if (!String(rec.attendance_date).startsWith(`${yrStr}-${moStr}`)) return;
    const dNum = Number(String(rec.attendance_date).slice(8, 10));
    const code = rec.status === 'PRESENT' ? 'P' : rec.status === 'PRESENT_LATE' ? 'PL' : rec.status === 'ABSENT' ? 'A' : '';
    if (code) dayMap.set(`${rec.user_id}:${dNum}`, code);
  });

  return `
    <div class="print-sheet">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;gap:10px;">
          ${vitaranPrintEmblemSvg(36)}
          <div>
            <h2 style="margin:0;font-size:14px;">${escapeHtml(config?.agencyName || 'Vitaran LPG Agency')} — MONTHLY ATTENDANCE REGISTER (${escapeHtml(monthKey)})</h2>
            <div style="font-size:10px;">Central Distribution Hub • Names Top-to-Down × Days 1–${daysInMonth} • Legend: <strong>P</strong> = Present | <strong>PL</strong> = Present (Late) | <strong>A</strong> = Absent | · = Unmarked</div>
          </div>
        </div>
        <div style="text-align:right;font-size:10.5px;">
          <strong>SAP Code:</strong> ${escapeHtml(config?.sapCode || '000000')}<br/>
          <strong>Status:</strong> ${escapeHtml(signoff?.status || 'DRAFT')}
        </div>
      </div>

      <table class="print-table" style="font-size:9px;">
        <thead>
          <tr>
            <th style="min-width:128px;">Employee Name &amp; Role</th>
            ${days.map((d) => `<th style="text-align:center;padding:2px;font-size:7.5pt;min-width:17px;">${d}</th>`).join('')}
            <th style="text-align:center;padding:2px 4px;">P</th>
            <th style="text-align:center;padding:2px 4px;">PL</th>
            <th style="text-align:center;padding:2px 4px;">A</th>
            <th style="text-align:center;padding:2px 4px;">Pay</th>
            <th style="text-align:center;padding:2px 4px;">3+ Late</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map((r, idx) => {
              const cells = days
                .map((d) => {
                  const code = dayMap.get(`${r.user_id}:${d}`) || '·';
                  return `<td style="text-align:center;padding:2px 1px;font-size:8pt;font-weight:${code === '·' ? '400' : '700'};">${code}</td>`;
                })
                .join('');
              return `
                <tr>
                  <td style="padding:3px 5px;white-space:nowrap;"><strong>${idx + 1}. ${escapeHtml(r.full_name)}</strong><br/><span style="font-size:8px;">${escapeHtml(r.role_label || ROLE_META[r.role]?.short || r.role)}</span></td>
                  ${cells}
                  <td style="text-align:center;padding:2px 4px;">${Number(r.presentCount || 0)}</td>
                  <td style="text-align:center;padding:2px 4px;"><strong>${Number(r.lateCount || 0)}</strong></td>
                  <td style="text-align:center;padding:2px 4px;">${Number(r.absentCount || 0)}</td>
                  <td style="text-align:center;padding:2px 4px;"><strong>${Number(r.payableDays ?? Number(r.presentCount || 0) + Number(r.lateCount || 0))}</strong></td>
                  <td style="text-align:center;padding:2px 4px;">${r.flagged3Lates ? 'FLAG Agency Head' : 'OK'}</td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>

      <div style="border:1px solid #000;padding:6px 8px;margin-top:8px;font-size:10.5px;">
        <strong>Authentication Trail:</strong>
        Manager (Daily Auth): ${signoff?.manager_authenticated_at ? `${escapeHtml(signoff.manager_authenticated_name)} at ${escapeHtml(formatIstDateTime(signoff.manager_authenticated_at))}` : 'Pending'} •
        Agency Head (Month-End): ${signoff?.head_countersigned_at ? `${escapeHtml(signoff.head_countersigned_name)} at ${escapeHtml(formatIstDateTime(signoff.head_countersigned_at))}` : 'End-of-Month Review'}
        ${signoff?.remarks ? ` • Notes: ${escapeHtml(signoff.remarks)}` : ''}
      </div>

      <div class="sig-grid" style="grid-template-columns:repeat(2,1fr);margin-top:12px;">
        <div class="sig-box" style="min-height:76px;">
          <div><strong>Manager (Daily Authority)</strong><br/>${escapeHtml(signoff?.manager_authenticated_name || 'Authenticated By')}</div>
          <div class="sig-line">Manager Sign &amp; Date</div>
        </div>
        <div class="sig-box" style="min-height:76px;">
          <div><strong>Agency Head (Month-End)</strong><br/>${escapeHtml(signoff?.head_countersigned_name || 'End-of-Month Review')}</div>
          <div class="sig-line">Month-End Sign &amp; Seal</div>
        </div>
      </div>
    </div>
  `;
}

export function openManagerReportModal({
  reportType = 'MORNING',
  today,
  user,
  config,
  metrics = [],
  staff = [],
  vehicles = [],
  todayTrips = [],
  stockEntries = [],
  creditSalesList = [],
  padState = null,
  todayMorningReport = null,
  attendanceSummary = [],
  directives = [],
  tasks = [],
  officeFilings = [],
  ncoOfficeAuth = null,
  criticalMismatches = [],
  eodSignoff = null,
  dss = null,
  outcampusRec = null,
  todayChecklists = [],
  surpriseChecks = [],
  employeeTrainings = [],
  itSecurityLogs = [],
  openingTotal = 0,
  plantTotal = 0,
  netDeliveredTotal = 0,
  netClosingStock = 0,
  handoverCases = [],
  defaultNotes = '',
  onSubmitted,
  onAreasUpdated,
  onJumpGate = null,
}) {
  const isMorning = reportType === 'MORNING';
  const isEvening = reportType === 'EVENING';
  const isAdd = reportType === 'ADDITIONAL';
  const defaultTitle = isMorning
    ? `Morning Agency Readiness Report (${formatIstDate(today)})`
    : isEvening
    ? `Evening Agency Operations Report (${formatIstDate(today)})`
    : `Additional Operational / Inspection Report (${formatIstDate(today)})`;

  let currentAreas = Array.isArray(config?.areas) ? [...config.areas] : [];
  let attachedPhotos = [];

  // Morning 3-Step Readiness Gate (1. P marked & Manager approved if marked by Supervisor, 2. Gate Pass, 3. Task Progress OK)
  const attMap = new Map((attendanceSummary || []).map((r) => [r.user_id, r]));
  const presentRows = (attendanceSummary || []).filter((r) => ['PRESENT', 'PRESENT_LATE'].includes(r.statusOnDate));
  const pendingSupAttRows = (attendanceSummary || []).filter((r) => r.statusOnDate && r.approvalStatusOnDate === 'PENDING_MANAGER_APPROVAL');
  let gateAttendanceOk = presentRows.length > 0 && pendingSupAttRows.length === 0;
  const gatePassOk = (todayTrips || []).some((tr) => Boolean(tr.gate_out_authorized_at));
  let gateTasksOk = false;

  // Shared Directives Progress
  const taskDirectives = directives.filter((d) => d.directive_type === 'TASK');
  const oicProgressState = taskDirectives.map((d) => ({
    directiveId: d.directive_id,
    title: d.title,
    status: d.status,
    dueDate: d.due_date ? formatIstDate(d.due_date) : '',
    progress: d.manager_completion_remarks || (d.status === 'REPORTED_TO_HEAD' ? 'Reported completed to Agency Head' : 'In progress — tracked for completion'),
  }));

  // Morning State — auto-populated directly from live Attendance + Billing/Godown/Driver Gate Pass flow
  let activeStaff = (staff || []).filter((s) => s.is_active);
  const secondaryAssignments = {};
  const computeModalDeptEval = () =>
    evaluateDepartmentCoverage({
      staff: activeStaff,
      attendanceSummary,
      staffState: isMorning ? staffState : null,
      secondaryAssignments,
      handoverCases,
      today,
    });
  const staffState = activeStaff.map((s) => {
    const rec = attMap.get(s.user_id);
    const attStatus =
      rec?.statusOnDate === 'PRESENT'
        ? 'Present'
        : rec?.statusOnDate === 'PRESENT_LATE'
        ? 'Present (Late)'
        : rec?.statusOnDate === 'ABSENT'
        ? 'Absent'
        : 'Unmarked';
    return {
      userId: s.user_id,
      name: s.full_name,
      baseRole: ROLE_META[s.role]?.short || s.role,
      status: attStatus,
      assignedRole: mapRoleToMorningOption(rec?.daily_role_override_role || rec?.pay_role || s.role),
    };
  });

  const driversList = activeStaff.filter((s) => ['DRIVER', 'CO_DRIVER'].includes(s.role));
  const driversOutState = todayTrips.map((tr) => {
    const c14 = Number(tr.filled_out_14kg || tr.invoice_issued_14kg || 0);
    const c19 = Number(tr.filled_out_19kg || tr.invoice_issued_19kg || 0);
    const c5 = Number(tr.filled_out_5kg || tr.invoice_issued_5kg || 0);
    const tot = c14 + c19 + c5;
    const areaCodes = Array.isArray(tr.driver_areas_covered) && tr.driver_areas_covered.length
      ? tr.driver_areas_covered.map(Number)
      : Array.isArray(tr.area_codes)
      ? tr.area_codes.map(Number)
      : [];
    return {
      vehicle: tr.vehicle_reg_no || vehicles[0]?.vehicle_reg_no || 'Delivery Vehicle',
      driverName: tr.driver_name || 'Unassigned',
      cylinderNos: `${c14}×14.2kg, ${c19}×19kg, ${c5}×5kg (${tot} total)${tr.gate_out_authorized_at ? ' · Gate Pass OK' : ' · Wait Gate Pass'}`,
      areaCodes,
    };
  });

  const pendingTasks = tasks.filter((tItem) => tItem.status !== 'REPORTED_TO_HEAD');
  const selectedPendingIds = new Set(pendingTasks.map((tItem) => tItem.task_id));
  const customActionLines = [];
  const taskDelegationsState = tasks.slice(0, 12).map((tItem) => ({
    assignee: tItem.assigned_to_name,
    role: ROLE_META[tItem.assigned_to_role]?.short || tItem.assigned_to_role || 'Staff',
    title: tItem.title,
    dueDate: formatIstDate(tItem.due_date),
    status: tItem.status,
  }));

  // Morning Role Tasking (Mandatory Supervisor Tasking + Auto-Fed Ops + Optional Over-and-Above Delegation)
  const SUP_TASK_CATEGORIES = [
    'Supervisory Rounds & Gate Auth',
    'Office Documents (Specify Fields of Work)',
    'IT / CCTV & Surprise Check',
    'EOD Print & Filing Stack',
    'Delivery / Maintenance Work',
  ];
  const OVER_ABOVE_CATEGORIES = [
    'Office Documents (Specify Fields of Work)',
    'Delivery / Maintenance Work',
    'Special Follow-Up / Reconciliation',
  ];
  const firstActiveByRoles = (roleList) =>
    activeStaff.find((s) => roleList.includes(s.role)) || null;
  const supStaffRec = firstActiveByRoles(['SHIFT_SUPERVISOR']);
  const billStaffRec = firstActiveByRoles(['BILLING_CLERK']);
  const gdnStaffRec = firstActiveByRoles(['GODOWN_KEEPER']);
  const drvStaffRec = firstActiveByRoles(['DRIVER', 'CO_DRIVER']);
  const acctStaffRec = firstActiveByRoles(['ACCOUNTS']);

  const priorMorningTasking = todayMorningReport?.report_payload_json?.morningRoleTasking || null;

  const morningSupTaskState = {
    assigneeId: supStaffRec?.user_id || '',
    assigneeName: supStaffRec?.full_name || 'Supervisor (Shift Supervisor)',
    category: priorMorningTasking?.supervisor?.category || SUP_TASK_CATEGORIES[0],
    fieldsOfWork: priorMorningTasking?.supervisor?.fieldsOfWork || '',
    taskDetail:
      priorMorningTasking?.supervisor?.taskDetail ||
      'Verify morning/evening Gate Pass odometer photos, monitor 7-day compliance & file daily office stack (Folders 1–7)',
  };

  const morningOpsRolesState = [
    {
      key: 'billing',
      roleLabel: 'Billing Clerk',
      assigneeId: billStaffRec?.user_id || '',
      assigneeName: billStaffRec?.full_name || 'Billing Desk',
      routineSummary: 'Routine Billing (Auto-Fed: Morning POS invoices, DSS Stage 1, LGS Credit & Plant Stock-In Ack)',
      hasOverAndAbove: false,
      overCategory: OVER_ABOVE_CATEGORIES[0],
      overFieldsOfWork: '',
      overTaskDetail: '',
    },
    {
      key: 'godown',
      roleLabel: 'Godown Keeper',
      assigneeId: gdnStaffRec?.user_id || '',
      assigneeName: gdnStaffRec?.full_name || 'Godown Gate',
      routineSummary: 'Godown Loading Out / In (Auto-Fed: Gate Out loads, Gate In returns, Plant SQC & Safety Check)',
      hasOverAndAbove: false,
      overCategory: OVER_ABOVE_CATEGORIES[1],
      overFieldsOfWork: '',
      overTaskDetail: '',
    },
    {
      key: 'driver',
      roleLabel: 'Driver / Delivery',
      assigneeId: drvStaffRec?.user_id || '',
      assigneeName: driversList.map((d) => d.full_name).join(', ') || 'Delivery Crew',
      routineSummary: `Cylinder Delivery (Auto-Fed from Gate Pass: ${todayTrips.length} trip(s) out)`,
      hasOverAndAbove: false,
      overCategory: OVER_ABOVE_CATEGORIES[1],
      overFieldsOfWork: '',
      overTaskDetail: '',
    },
    {
      key: 'accounts',
      roleLabel: 'Accounts',
      assigneeId: acctStaffRec?.user_id || '',
      assigneeName: acctStaffRec?.full_name || 'Accounts Desk',
      routineSummary: 'Routine Accounts & PAD (Auto-Fed: DSS Stage 2, PAD Ledger < ₹3L alert & LGS Credit tracking)',
      hasOverAndAbove: false,
      overCategory: OVER_ABOVE_CATEGORIES[0],
      overFieldsOfWork: '',
      overTaskDetail: '',
    },
  ];
  if (Array.isArray(priorMorningTasking?.operationalRoles)) {
    morningOpsRolesState.forEach((r) => {
      const prev = priorMorningTasking.operationalRoles.find((p) => p.key === r.key);
      if (prev) {
        r.hasOverAndAbove = Boolean(prev.hasOverAndAbove);
        if (prev.overCategory) r.overCategory = prev.overCategory;
        if (prev.overFieldsOfWork) r.overFieldsOfWork = prev.overFieldsOfWork;
        if (prev.overTaskDetail) r.overTaskDetail = prev.overTaskDetail;
      }
    });
  }

  // Evening Role-Wise Auto-Fed Outputs + Morning Tasking Match + Manager Approve-Only (Agency Head Visibility)
  const inv14 = todayTrips.reduce((s, tr) => s + Number(tr.invoice_issued_14kg || 0), 0);
  const inv19 = todayTrips.reduce((s, tr) => s + Number(tr.invoice_issued_19kg || 0), 0);
  const inv5 = todayTrips.reduce((s, tr) => s + Number(tr.invoice_issued_5kg || 0), 0);
  const out14 = todayTrips.reduce((s, tr) => s + Number(tr.filled_out_14kg || 0), 0);
  const out19 = todayTrips.reduce((s, tr) => s + Number(tr.filled_out_19kg || 0), 0);
  const out5 = todayTrips.reduce((s, tr) => s + Number(tr.filled_out_5kg || 0), 0);
  const empRetTot = todayTrips.reduce((s, tr) => s + Number(tr.godown_empty_returned || tr.driver_empty_returned || 0), 0);
  const undelTot = todayTrips.reduce((s, tr) => s + Number(tr.undelivered_count || 0), 0);
  const totalKmRun = todayTrips.reduce((s, tr) => {
    const st = Number(tr.start_odometer_km || 0);
    const en = Number(tr.end_odometer_km || 0);
    return s + (en > st ? en - st : 0);
  }, 0);
  const plantToday = (stockEntries || []).filter((s) => s.entry_type === 'PLANT_RECEIPT');
  const plantAckCnt = plantToday.filter((s) => Boolean(s.billing_acknowledged_at)).length;
  const lgsPendingCnt = (creditSalesList || []).filter((c) => c.status === 'CREDIT_PENDING').length;
  const gateAuthBySupCnt = todayTrips.filter((tr) => Boolean(tr.gate_out_authorized_at)).length;
  const supApprovedTasks = tasks.filter(
    (tItem) => tItem.assigned_to_role === 'SHIFT_SUPERVISOR' && ['MANAGER_OK_FOR_EOD', 'REPORTED_TO_HEAD', 'AWAITING_MANAGER_OK'].includes(tItem.status)
  );
  const findApprovedDelegationsForRole = (roleList) =>
    tasks.filter(
      (tItem) => roleList.includes(tItem.assigned_to_role) && ['MANAGER_OK_FOR_EOD', 'REPORTED_TO_HEAD'].includes(tItem.status)
    );

  const eveningRoleOutputsState = [
    {
      key: 'supervisor',
      roleLabel: 'Supervisor (Shift Supervisor)',
      assigneeName: morningSupTaskState.assigneeName,
      morningTask: `${morningSupTaskState.category}: ${morningSupTaskState.taskDetail}`,
      fieldsOfWork: morningSupTaskState.fieldsOfWork,
      autoOutput: `Gate Passes Auth: ${gateAuthBySupCnt}/${todayTrips.length} · Office Filings: ${(officeFilings || []).filter((f) => f.filing_date === today && f.filed_by_role === 'SHIFT_SUPERVISOR').length}${supApprovedTasks.length ? ` · Delegated Tasks: ${supApprovedTasks.map((x) => `${x.title} (${x.status})`).join('; ')}` : ''}`,
      progressStatus: 'DONE_APPROVED',
      progressRemarks: supApprovedTasks.length
        ? supApprovedTasks.map((x) => x.manager_ok_remarks || x.completion_note || x.title).join(' | ')
        : 'Supervisor tasking verified & approved by Manager',
      doneByDelegation: true,
      editable: true,
    },
    (() => {
      const mOp = morningOpsRolesState.find((x) => x.key === 'billing');
      const del = findApprovedDelegationsForRole(['BILLING_CLERK']);
      const hasDel = Boolean(mOp?.hasOverAndAbove || del.length);
      return {
        key: 'billing',
        roleLabel: 'Billing Clerk',
        assigneeName: mOp?.assigneeName || 'Billing Desk',
        morningTask: mOp?.hasOverAndAbove ? `Routine Billing + [${mOp.overCategory}] ${mOp.overTaskDetail}` : 'Routine Billing (Auto-Fed)',
        fieldsOfWork: mOp?.hasOverAndAbove ? mOp.overFieldsOfWork : '',
        autoOutput: `Invoices: ${inv14}×14.2kg / ${inv19}×19kg / ${inv5}×5kg (${inv14 + inv19 + inv5} total) · DSS Stage 1: ${dss ? formatInr(dss.gross_sales_inr) : 'Pending'} · Plant Stock-In Ack: ${plantAckCnt}/${plantToday.length}${del.length ? ` · Approved Delegation: ${del.map((d) => d.title).join('; ')}` : ''}`,
        progressStatus: hasDel ? 'DONE_APPROVED' : 'AUTO_FED_OK',
        progressRemarks: del.length ? del.map((d) => d.manager_ok_remarks || d.completion_note).filter(Boolean).join(' | ') : '',
        doneByDelegation: hasDel,
        editable: hasDel,
      };
    })(),
    (() => {
      const mOp = morningOpsRolesState.find((x) => x.key === 'godown');
      const del = findApprovedDelegationsForRole(['GODOWN_KEEPER']);
      const hasDel = Boolean(mOp?.hasOverAndAbove || del.length);
      return {
        key: 'godown',
        roleLabel: 'Godown Keeper',
        assigneeName: mOp?.assigneeName || 'Godown Gate',
        morningTask: mOp?.hasOverAndAbove ? `Godown Gate + [${mOp.overCategory}] ${mOp.overTaskDetail}` : 'Godown Loading Out / In (Auto-Fed)',
        fieldsOfWork: mOp?.hasOverAndAbove ? mOp.overFieldsOfWork : '',
        autoOutput: `Loaded Out: ${out14}×14.2 / ${out19}×19 / ${out5}×5 (${out14 + out19 + out5} cyl) · Returned In: ${empRetTot}E + ${undelTot}F · Plant Inward: +${plantTotal} · Closing: ${netClosingStock} (${eodSignoff?.is_locked ? 'EOD Locked ✓' : 'Open'})${del.length ? ` · Approved Delegation: ${del.map((d) => d.title).join('; ')}` : ''}`,
        progressStatus: hasDel ? 'DONE_APPROVED' : 'AUTO_FED_OK',
        progressRemarks: del.length ? del.map((d) => d.manager_ok_remarks || d.completion_note).filter(Boolean).join(' | ') : '',
        doneByDelegation: hasDel,
        editable: hasDel,
      };
    })(),
    (() => {
      const mOp = morningOpsRolesState.find((x) => x.key === 'driver');
      const del = findApprovedDelegationsForRole(['DRIVER', 'CO_DRIVER', 'MECHANIC']);
      const hasDel = Boolean(mOp?.hasOverAndAbove || del.length);
      return {
        key: 'driver',
        roleLabel: 'Driver / Delivery',
        assigneeName: mOp?.assigneeName || 'Delivery Crew',
        morningTask: mOp?.hasOverAndAbove ? `Deliveries + [${mOp.overCategory}] ${mOp.overTaskDetail}` : 'Cylinder Delivery (Auto-Fed from Gate Pass)',
        fieldsOfWork: mOp?.hasOverAndAbove ? mOp.overFieldsOfWork : '',
        autoOutput: `Trips: ${todayTrips.filter((t) => t.forwarded_to_head).length}/${todayTrips.length} Verified · Delivered: ${netDeliveredTotal} cyl · Empties Ret: ${empRetTot} · Undelivered: ${undelTot} · Run: ${totalKmRun} km${del.length ? ` · Approved Delegation: ${del.map((d) => d.title).join('; ')}` : ''}`,
        progressStatus: hasDel ? 'DONE_APPROVED' : 'AUTO_FED_OK',
        progressRemarks: del.length ? del.map((d) => d.manager_ok_remarks || d.completion_note).filter(Boolean).join(' | ') : '',
        doneByDelegation: hasDel,
        editable: hasDel,
      };
    })(),
    (() => {
      const mOp = morningOpsRolesState.find((x) => x.key === 'accounts');
      const del = findApprovedDelegationsForRole(['ACCOUNTS']);
      const hasDel = Boolean(mOp?.hasOverAndAbove || del.length);
      return {
        key: 'accounts',
        roleLabel: 'Accounts',
        assigneeName: mOp?.assigneeName || 'Accounts Desk',
        morningTask: mOp?.hasOverAndAbove ? `Routine Accounts + [${mOp.overCategory}] ${mOp.overTaskDetail}` : 'Routine Accounts & PAD (Auto-Fed)',
        fieldsOfWork: mOp?.hasOverAndAbove ? mOp.overFieldsOfWork : '',
        autoOutput: `DSS Stage 2: ${dss?.is_locked ? 'Locked ✓' : dss?.accounts_verified_at ? 'Verified ✓' : 'Pending'} · PAD Bal: ${padState?.initiated ? `${formatInr(padState.currentBalanceInr)}${padState.isLow ? ' (LOW <₹3L!)' : ''}` : 'Not Initiated'} · Pending LGS Credit: ${lgsPendingCnt}${del.length ? ` · Approved Delegation: ${del.map((d) => d.title).join('; ')}` : ''}`,
        progressStatus: hasDel ? 'DONE_APPROVED' : 'AUTO_FED_OK',
        progressRemarks: del.length ? del.map((d) => d.manager_ok_remarks || d.completion_note).filter(Boolean).join(' | ') : '',
        doneByDelegation: hasDel,
        editable: hasDel,
      };
    })(),
  ];

  const additionalEodRowsState = [];

  // Evening State (Deliveries, 100% Cashless Sales, Current Stock, 4-Column Routine Checklist)
  const corrobDone = todayTrips.filter((t) => t.forwarded_to_head).length;
  const openGdnMismatches = criticalMismatches.filter((m) => m.domain === 'GODOWN' && !m.resolved_at);
  const openAcctMismatches = criticalMismatches.filter((m) => m.domain === 'ACCOUNTS' && !m.resolved_at);
  const ncoFilingsToday = officeFilings.filter((f) => f.filing_date === today && f.filed_by_role === 'SHIFT_SUPERVISOR');
  const ncoTaskClears = tasks.filter((t) => Boolean(t.sup_auth_at)).length;
  const gdnLockedCnt = todayChecklists.filter((c) => Boolean(c.mgr_authenticated_at)).length;

  const eveningDeliveriesSummary = `${corrobDone}/${todayTrips.length} Trips Corroborated • Net Delivered: ${netDeliveredTotal} cyl • Undelivered: ${todayTrips.reduce((s, t) => s + Number(t.undelivered_count || 0), 0)} cyl`;
  const eveningOutcampusText = outcampusRec
    ? `Out-of-Campus Pending: 0–6d (${outcampusRec.band_0_6_count}), 7–9d (${outcampusRec.band_7_9_count}${outcampusRec.reason_7_9 ? ` — ${outcampusRec.reason_7_9}` : ''}), >9d (${outcampusRec.band_gt_9_count}${outcampusRec.reason_gt_9 ? ` — ${outcampusRec.reason_gt_9}` : ''})`
    : 'Out-of-Campus Pending evening ageing not saved yet';
  const eveningSalesSummary = dss
    ? `Gross: ${formatInr(dss.gross_sales_inr)} | IOCL UPI: ${formatInr(dss.iocl_upi_total_inr)} | POS: ${formatInr(dss.pos_total_inr)} | Prepaid: ${formatInr(dss.prepaid_total_inr || 0)} (100% Cashless • ${dss.is_locked ? 'LOCKED ✓' : dss.accounts_verified_at ? 'ACCTS VERIFIED ✓' : 'STAGE 1'})`
    : 'Daily Sales Summary not prepared yet today';
  const eveningStockSummary = `Opening: ${openingTotal} + Plant: +${plantTotal} − Delivered: −${netDeliveredTotal} = System Closing: ${netClosingStock} ${eodSignoff ? `(Physical Counted: ${eodSignoff.physical_counted_total}, LOCKED ✓)` : '(EOD Lock Pending)'}`;

  const routineRowsState = [
    {
      key: 'corrob',
      label: '4-Way Trip Corroboration (Billing + Godown + Driver + Digital)',
      ncoAuthText: 'Manager Direct',
      systemStatus: corrobDone === todayTrips.length && todayTrips.length > 0 ? `VERIFIED ✓ (${corrobDone}/${todayTrips.length})` : `PENDING (${corrobDone}/${todayTrips.length})`,
      systemOk: corrobDone === todayTrips.length && todayTrips.length > 0,
      managerDone: corrobDone === todayTrips.length && todayTrips.length > 0,
    },
    {
      key: 'sales',
      label: '100% Cashless Sales Tally, Bank/SDMS & 2-Page DSS',
      ncoAuthText: 'Billing & Accounts',
      systemStatus: openAcctMismatches.length
        ? `RED MISMATCH (${openAcctMismatches.length} open)`
        : dss?.is_locked
        ? 'LOCKED & MATCHED ✓'
        : dss?.accounts_verified_at
        ? 'ACCTS VERIFIED ✓'
        : 'PENDING ACCTS/SIGN',
      systemOk: !openAcctMismatches.length && Boolean(dss?.accounts_verified_at || dss?.is_locked),
      managerDone: !openAcctMismatches.length && Boolean(dss?.is_locked),
    },
    {
      key: 'stock',
      label: 'Current Stock Lock & Direct Godown Safety Checks',
      ncoAuthText: 'Godown → Manager Direct',
      systemStatus: openGdnMismatches.length
        ? `RED MISMATCH (${openGdnMismatches.length} open)`
        : eodSignoff?.is_locked && gdnLockedCnt === todayChecklists.length
        ? 'VERIFIED & LOCKED ✓'
        : `EOD:${eodSignoff?.is_locked ? 'OK' : 'Open'} | Gdn:${gdnLockedCnt}/${todayChecklists.length}`,
      systemOk: !openGdnMismatches.length && Boolean(eodSignoff?.is_locked),
      managerDone: !openGdnMismatches.length && Boolean(eodSignoff?.is_locked),
    },
    {
      key: 'outcampus',
      label: 'Out-of-Campus Pending Ageing (0–6d / 7–9d / >9d + Reasons)',
      ncoAuthText: 'Manager Direct',
      systemStatus: outcampusRec ? `LOGGED ✓ (0–6d:${outcampusRec.band_0_6_count}, 7–9d:${outcampusRec.band_7_9_count}, >9d:${outcampusRec.band_gt_9_count})` : 'PENDING UPDATE',
      systemOk: Boolean(outcampusRec),
      managerDone: Boolean(outcampusRec),
    },
    {
      key: 'sup_office',
      label: 'Office Documentation, Vehicle Checklists & Statutory Vault',
      ncoAuthText: ncoOfficeAuth
        ? `Authenticated by Supervisor ✓ (${ncoOfficeAuth.auth_by_name})`
        : ncoFilingsToday.length
        ? `Supervisor Filed ${ncoFilingsToday.length} doc(s)`
        : 'Pending Supervisor Office Auth',
      systemStatus: ncoOfficeAuth || ncoFilingsToday.length ? `VERIFIED ✓ (${ncoFilingsToday.length} filed, Pre-Auth ${ncoOfficeAuth ? 'OK' : 'Pending'})` : 'NO FILINGS YET',
      systemOk: Boolean(ncoOfficeAuth || ncoFilingsToday.length),
      managerDone: Boolean(ncoOfficeAuth || ncoFilingsToday.length),
    },
    {
      key: 'tasks',
      label: 'Subordinate Delegated Tasks & Supervisor Gate Verification',
      ncoAuthText: ncoTaskClears ? `Supervisor Cleared (${ncoTaskClears} tasks)` : 'Queue Clear / Standby',
      systemStatus: `${tasks.filter((t) => t.status === 'PENDING' && (t.snooze_count || 0) >= 3).length ? 'RED 3D-SNOOZE LOCKED! • ' : ''}${tasks.filter((t) => t.status === 'MANAGER_OK_FOR_EOD').length} Ready / ${tasks.filter((t) => t.status === 'PENDING').length} Pending`,
      systemOk: tasks.filter((t) => t.status === 'PENDING' && (t.snooze_count || 0) >= 3).length === 0,
      managerDone: false,
    },
    {
      key: 'surprise_checks',
      label: 'Daily IOCL Surprise, IT & CCTV Checks (Supervisor EOD → Manager Auth)',
      ncoAuthText: (() => {
        const supRec = (surpriseChecks || []).find((r) => r.check_date === today && r.target_domain === 'SUPERVISOR');
        return supRec
          ? supRec.manager_authenticated_at
            ? `Sup Done & Mgr Auth (${supRec.manager_authenticated_name})`
            : `Sup: ${supRec.status}`
          : 'Sup: Awaiting Agency Head';
      })(),
      systemStatus: (() => {
        const mgrRec = (surpriseChecks || []).find((r) => r.check_date === today && r.target_domain === 'MANAGER');
        const supRec = (surpriseChecks || []).find((r) => r.check_date === today && r.target_domain === 'SUPERVISOR');
        return `Mgr: ${mgrRec ? mgrRec.outcome || mgrRec.status : 'Pending'} | Sup IT/CCTV: ${supRec ? supRec.outcome || supRec.status : 'Pending'}`;
      })(),
      systemOk: (() => {
        const mgrRec = (surpriseChecks || []).find((r) => r.check_date === today && r.target_domain === 'MANAGER');
        const supRec = (surpriseChecks || []).find((r) => r.check_date === today && r.target_domain === 'SUPERVISOR');
        return Boolean(mgrRec?.submitted_at && (supRec?.manager_authenticated_at || supRec?.status === 'REVIEWED_HEAD'));
      })(),
      managerDone: (() => {
        const mgrRec = (surpriseChecks || []).find((r) => r.check_date === today && r.target_domain === 'MANAGER');
        const supRec = (surpriseChecks || []).find((r) => r.check_date === today && r.target_domain === 'SUPERVISOR');
        return Boolean(mgrRec?.submitted_at && (!supRec || supRec.manager_authenticated_at || supRec.status === 'REVIEWED_HEAD'));
      })(),
    },
    {
      key: 'employee_training',
      label: 'Employee Training Register Maintained & Reported to Agency Head',
      ncoAuthText: 'Manager → Agency Head Register',
      systemStatus: `${(employeeTrainings || []).length} session(s) · ${(employeeTrainings || []).filter((r) => !r.head_acknowledged_at).length} pending Agency Head Ack`,
      systemOk: (employeeTrainings || []).length > 0,
      managerDone: (employeeTrainings || []).length > 0,
    },
    {
      key: 'it_security',
      label: 'Supervisor IT Security, PC User Logs & Lower-Privilege IOCL Profiles',
      ncoAuthText: (() => {
        const latestIt = (itSecurityLogs || []).find((x) => x.log_date === today) || (itSecurityLogs || [])[0];
        return latestIt ? `Endorsed: ${latestIt.endorsed_by_name} (${formatIstDate(latestIt.log_date)})` : 'Supervisor Endorsement Due';
      })(),
      systemStatus: `${(itSecurityLogs || []).filter((x) => x.lower_priv_verified).length}/${(itSecurityLogs || []).length} Least-Privilege OK`,
      systemOk: (itSecurityLogs || []).length > 0 && (itSecurityLogs || []).every((x) => x.lower_priv_verified !== false),
      managerDone: (itSecurityLogs || []).length > 0,
    },
    {
      key: 'driver_eod_auth',
      label: 'Driver EOD Trip Return & Odometer Photos Authenticated by Manager',
      ncoAuthText: 'Manager EOD Sign-Off',
      systemStatus: `${todayTrips.filter((tr) => tr.forwarded_to_head).length} / ${todayTrips.length} Authenticated`,
      systemOk: todayTrips.length > 0 && todayTrips.every((tr) => Boolean(tr.forwarded_to_head)),
      managerDone: todayTrips.length > 0 && todayTrips.every((tr) => Boolean(tr.forwarded_to_head)),
    },
  ];

  const bodyHtml = `
    <div id="mgr-rep-modal-wrap" style="display:flex;flex-direction:column;gap:14px;">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
        <span class="badge badge-navy">${escapeHtml(reportTypeLabel(reportType))}</span>
        ${isMorning ? `<span class="badge badge-slate" id="morn-att-badge"></span>` : ''}
      </div>

      <div class="form-row" style="margin-bottom:0;">
        <label class="form-label" for="rep-title-in">Report Subject / Title *</label>
        <input class="input" id="rep-title-in" value="${escapeHtml(defaultTitle)}" required />
      </div>

      ${
        isMorning
          ? `
        <div class="drawer-card" id="morn-readiness-gate" style="border:1.5px solid ${gateAttendanceOk && gatePassOk ? 'var(--v-brand-navy)' : 'var(--v-danger)'};">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <strong style="font-size:13.5px;">Morning Report 3-Step Readiness Gate (Due 10:30 AM IST)</strong>
            <span class="badge ${gateAttendanceOk && gatePassOk ? 'badge-amber' : 'badge-red'}" id="morn-gate-status-badge">
              ${gateAttendanceOk && gatePassOk ? 'Confirm Step 3 OK to Send' : 'Complete Prerequisites'}
            </span>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;font-size:12.5px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;" id="morn-gate-att-row">
              <span id="morn-gate-att-txt"><strong>1. Staff Attendance Marked &amp; Manager Approved:</strong> ${
                pendingSupAttRows.length > 0
                  ? `${pendingSupAttRows.length} entry(s) marked by Supervisor awaiting Manager Approval before Agency Head Morning Report`
                  : gateAttendanceOk
                  ? 'Marked & Manager Approved ✓'
                  : 'Pending — mark Present (P) on Staff & Attendance first'
              }</span>
              ${
                pendingSupAttRows.length > 0
                  ? `<button type="button" class="btn btn-sm btn-primary" id="btn-morn-approve-sup-att">Approve Supervisor Attendance (${pendingSupAttRows.length}) &amp; Log ✓</button>`
                  : gateAttendanceOk
                  ? `<span class="badge badge-green">OK ✓</span>`
                  : `<button type="button" class="btn btn-sm btn-outline" id="btn-morn-jump-att">Mark Attendance →</button>`
              }
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <span><strong>2. Driver Delivery Gate Pass Generated:</strong> ${gatePassOk ? 'Generated after Driver fill-in (auto-populated below)' : 'Pending — authorize Gate Pass after Driver fills trip start'}</span>
              ${
                gatePassOk
                  ? `<span class="badge badge-green">OK ✓</span>`
                  : `<button type="button" class="btn btn-sm btn-outline" id="btn-morn-jump-gp">Authorize Gate Pass →</button>`
              }
            </div>
            <div style="border-top:1px dashed var(--slate-300);padding-top:8px;">
              <label class="form-label" for="morn-task-prog-in" style="font-size:12px;">3. Progress on Agency Head / Agency Tasks (Defaults to Yesterday's Status)</label>
              <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                <input class="input" id="morn-task-prog-in" value="Same as yesterday's status — continuing active follow-up" style="flex:1;min-width:220px;" />
                <label style="display:inline-flex;align-items:center;gap:6px;padding:8px 12px;border:1px solid var(--slate-300);border-radius:8px;cursor:pointer;font-weight:600;background:var(--surface-solid);">
                  <input type="checkbox" id="morn-task-ok-chk" />
                  <span>Clicked OK by Manager</span>
                </label>
              </div>
            </div>
          </div>
          <div id="morn-gate-hint" style="font-size:12px;color:var(--red-700);margin-top:4px;font-weight:600;"></div>
        </div>

        <!-- 1. STAFF PRESENT / ABSENT & ROLES ASSIGNED -->
        <div id="rep-dept-coverage-host"></div>
        <div class="drawer-card" id="morn-sec-staff">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:13px;">1. Staff Attendance & Roles Assigned Today</strong>
            <span style="font-size:11.5px;color:var(--slate-600);">Mark Present/Absent & confirm role (Driver, Accounts, MS/Helper, etc.)</span>
          </div>
          <div class="table-wrap">
            <table class="table" style="font-size:12.5px;">
              <thead><tr><th>Staff Member</th><th>Present / Absent</th><th>Role Assigned Today</th></tr></thead>
              <tbody id="morn-staff-tbody"></tbody>
            </table>
          </div>
        </div>

        <!-- 1B. DAILY ROLE TASKING (MANDATORY SUPERVISOR TASKING + AUTO-FED OPS + OPTIONAL OVER-AND-ABOVE) -->
        <div class="drawer-card" id="morn-sec-role-tasking" style="border-left:4px solid var(--v-brand-navy);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <div>
              <strong style="font-size:13px;">1B. Daily Role Tasking — Supervisor (Mandatory) &amp; Operational Roles (Auto-Fed)</strong>
              <div style="font-size:11.5px;color:var(--slate-600);">Supervisor has no system-generated cylinder/invoice work, so Manager must assign daily Supervisor tasking. Billing, Godown, Driver &amp; Accounts are 100% auto-fed unless over-and-above delegation is added.</div>
            </div>
            <span class="badge badge-navy">Max Auto-Fed</span>
          </div>

          <div class="v-panel" style="padding:10px 12px;margin-bottom:10px;background:var(--v-bg-subtle);border-left:3px solid var(--v-accent-lpg);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
              <strong style="font-size:12.5px;">Supervisor Daily Tasking — ${escapeHtml(morningSupTaskState.assigneeName)} *</strong>
              <span class="badge badge-amber">Mandatory Daily Delegation</span>
            </div>
            <div class="grid-2" style="gap:8px;">
              <div class="form-row" style="margin-bottom:0;">
                <label class="form-label" for="morn-sup-cat" style="font-size:12px;">Work Category *</label>
                <select class="input" id="morn-sup-cat" style="min-height:38px;font-size:12.5px;">
                  ${SUP_TASK_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${morningSupTaskState.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
                </select>
              </div>
              <div class="form-row" id="morn-sup-fields-wrap" style="margin-bottom:0;display:${morningSupTaskState.category.includes('Office Documents') ? 'block' : 'none'};">
                <label class="form-label" for="morn-sup-fields" style="font-size:12px;">Fields of Work (Required for Office Documents) *</label>
                <input class="input" id="morn-sup-fields" style="min-height:38px;font-size:12.5px;" value="${escapeHtml(morningSupTaskState.fieldsOfWork)}" placeholder="e.g. Folder 2 &amp; 5 — KYC / Statutory Register, pending count" />
              </div>
            </div>
            <div class="form-row" style="margin-top:8px;margin-bottom:0;">
              <label class="form-label" for="morn-sup-task" style="font-size:12px;">Specific Supervisor Tasking for Today *</label>
              <input class="input" id="morn-sup-task" style="min-height:38px;font-size:12.5px;" value="${escapeHtml(morningSupTaskState.taskDetail)}" placeholder="Specify today's tasking for Supervisor (min 5 chars)..." required />
            </div>
          </div>

          <div id="morn-ops-roles-wrap" style="display:flex;flex-direction:column;gap:8px;"></div>
        </div>

        <!-- 2. DRIVERS OUT WITH NOS. & AREAS DROPDOWN -->
        <div class="drawer-card" id="morn-sec-drivers">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div>
              <strong style="font-size:13px;">2. Drivers Out — Cylinder Nos. & Areas Covered</strong>
              <div style="font-size:11.5px;color:var(--slate-600);">Select areas from backend dropdown; Manager/Supervisor/Agency Head can edit master list.</div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm btn-outline" id="btn-morn-manage-areas">Manage Areas Dropdown</button>
              <button type="button" class="btn btn-sm btn-outline" id="btn-morn-add-driver">${icon('plus', 13)} <span>Add Dispatch</span></button>
            </div>
          </div>
          <div id="morn-drivers-list" style="display:flex;flex-direction:column;gap:8px;"></div>
        </div>

        <!-- 3. CURRENT PROGRESS ON Agency Head POINTS -->
        <div class="drawer-card" id="morn-sec-head">
          <strong style="font-size:13px;">3. Current Progress on Agency Head Points / Directives</strong>
          <div id="morn-head-list" style="display:flex;flex-direction:column;gap:8px;"></div>
        </div>

        <!-- 4. TODAY'S ACTION PLAN (SELECT PENDING TASKS + ADD NEW LINES) -->
        <div class="drawer-card" id="morn-sec-plan">
          <strong style="font-size:13px;">4. Today's Action Plan (Select Pending Tasks & Add New Lines)</strong>
          <div id="morn-pending-tasks-wrap" style="display:flex;flex-direction:column;gap:6px;"></div>
          <div style="display:flex;gap:8px;margin-top:6px;">
            <input class="input" id="morn-new-line-in" style="min-height:38px;" placeholder="Add new action plan line for today..." />
            <button type="button" class="btn btn-sm btn-outline" id="btn-morn-add-line" style="white-space:nowrap;">${icon('plus', 14)} <span>Add Line</span></button>
          </div>
          <div id="morn-custom-lines-wrap" style="display:flex;flex-direction:column;gap:4px;"></div>
        </div>

        <!-- 5. DELEGATION OF TASKS GIVEN -->
        <div class="drawer-card" id="morn-sec-delegation">
          <strong style="font-size:13px;">5. Delegation of Tasks Given (${taskDelegationsState.length})</strong>
          ${
            taskDelegationsState.length
              ? `<div class="table-wrap">
                  <table class="table" style="font-size:12px;">
                    <thead><tr><th>Assignee & Role</th><th>Delegated Task</th><th>Due Date</th><th>Status</th></tr></thead>
                    <tbody>
                      ${taskDelegationsState
                        .map(
                          (t) => `
                        <tr>
                          <td><strong>${escapeHtml(t.assignee)}</strong><br/><span style="font-size:11px;color:var(--slate-600);">${escapeHtml(t.role)}</span></td>
                          <td>${escapeHtml(t.title)}</td>
                          <td>${escapeHtml(t.dueDate)}</td>
                          <td><span class="badge badge-slate">${escapeHtml(t.status)}</span></td>
                        </tr>
                      `
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>`
              : `<span style="font-size:12px;color:var(--slate-600);">No active delegated tasks recorded yet.</span>`
          }
        </div>
      `
          : ''
      }

      ${
        isEvening
          ? `
        <!-- EVENING REPORT SECTIONS -->
        <div id="rep-dept-coverage-host"></div>
        <div class="drawer-card">
          <strong style="font-size:13px;">1. Today's Deliveries, 100% Cashless Sales & Current Stock</strong>
          <div class="table-wrap">
            <table class="table" style="font-size:12.5px;">
              <tbody>
                <tr><td style="width:210px;"><strong>Today's Deliveries</strong></td><td>${escapeHtml(eveningDeliveriesSummary)}<br/><span style="font-size:11.5px;color:var(--slate-600);">${escapeHtml(eveningOutcampusText)}</span></td></tr>
                <tr><td><strong>100% Cashless Sales</strong></td><td>${escapeHtml(eveningSalesSummary)}</td></tr>
                <tr><td><strong>Current Stock Position</strong></td><td>${escapeHtml(eveningStockSummary)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="drawer-card" id="eve-role-outputs-card" style="border-left:4px solid var(--v-ok);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <div>
              <strong style="font-size:13px;">1B. Role-Wise Daily Output vs. Morning Tasking (Auto-Fed + Approved Delegation for Agency Head)</strong>
              <div style="font-size:11.5px;color:var(--slate-600);">Billing, Godown, Driver &amp; Accounts outputs are auto-generated with zero extra load. Manager approves Supervisor &amp; delegated progress (no re-delegation) — shown to Agency Head as Done via Delegation.</div>
            </div>
            <button type="button" class="btn btn-sm btn-outline" id="btn-eve-add-extra-row">${icon('plus', 14)} <span>+ Add Additional EOD Row</span></button>
          </div>
          <div id="eve-role-outputs-list" style="display:flex;flex-direction:column;gap:8px;"></div>
          <div id="eve-extra-rows-wrap" style="display:flex;flex-direction:column;gap:8px;margin-top:8px;"></div>
        </div>

        <div class="drawer-card">
          <strong style="font-size:13px;">2. Progress on Agency Head Points / Directives</strong>
          <div id="eve-head-list" style="display:flex;flex-direction:column;gap:8px;"></div>
        </div>

        <div class="drawer-card" id="eve-routine-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div>
              <strong style="font-size:13px;">3. Routine Actions Checklist (Supervisor Office Auth • System Verification • Manager Done)</strong>
              <div style="font-size:11.5px;color:var(--slate-600);">Supervisor pre-authenticates office files to lighten Manager load; review System Verification then tick Done.</div>
            </div>
            <button type="button" class="btn btn-sm btn-outline" id="btn-eve-tick-verified">Tick All System-Verified</button>
          </div>
          <div class="table-wrap">
            <table class="table" style="font-size:12.5px;">
              <thead>
                <tr>
                  <th>Routine Action / Register</th>
                  <th>Supervisor Office Auth</th>
                  <th>System Verification</th>
                  <th>Manager Done ✓</th>
                </tr>
              </thead>
              <tbody id="eve-routine-tbody"></tbody>
            </table>
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:600;cursor:pointer;margin-top:4px;">
            <input type="checkbox" id="eve-mgr-auth-chk" checked />
            <span>Authenticated by Manager (${escapeHtml(user.full_name)}) after reviewing System Verification & Supervisor Auth.</span>
          </label>
        </div>
      `
          : ''
      }

      ${
        metrics.length && !isEvening
          ? `<div class="drawer-card" style="padding:10px 12px;">
              <strong style="font-size:12.5px;color:var(--slate-700);">6. Station Stock & Fleet Snapshot</strong>
              <div class="table-wrap" style="margin-top:6px;">
                <table class="table" style="font-size:12.5px;">
                  <tbody>
                    ${metrics.map((m) => `<tr><td><strong>${escapeHtml(m.label)}</strong></td><td>${escapeHtml(m.value)}</td></tr>`).join('')}
                  </tbody>
                </table>
              </div>
            </div>`
          : ''
      }

      <div class="form-row" style="margin-bottom:0;">
        <label class="form-label" for="rep-notes-in">Manager Remarks & Observations ${isAdd ? '*' : '(Optional)'}</label>
        <textarea class="input" id="rep-notes-in" placeholder="${isAdd ? 'Enter inspection findings, corrective action, or incident summary...' : 'Add brief operational remarks for Agency Head...'}">${escapeHtml(defaultNotes)}</textarea>
      </div>

      <div class="drawer-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div>
            <strong style="font-size:13px;">Supporting Photos (Optional)</strong>
            <div style="font-size:11.5px;color:var(--slate-600);">Attach bay, safety, weighbridge, or incident photos for Agency Head review.</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <label class="btn btn-sm btn-outline" for="rep-photo-file" style="cursor:pointer;">
              ${icon('camera', 14)} <span>Add / Snap Photos</span>
            </label>
            <input type="file" accept="image/*" multiple id="rep-photo-file" style="display:none;" />
          </div>
        </div>
        <div class="report-photo-grid" id="rep-photo-preview-grid"></div>
      </div>

      <div id="eve-gate-hint" style="font-size:12px;color:var(--red-700);font-weight:600;"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
        ${
          canSendToSupervisorPrint(user)
            ? `<button type="button" class="btn btn-outline" id="btn-rep-preview-print">
                ${icon('printer', 15)} <span>${escapeHtml(printBtnLabel(user, 'Preview / Print A4', 'Send Report Draft to Supervisor Print'))}</span>
              </button>`
            : ''
        }
        <button type="button" class="btn btn-primary" id="btn-rep-formal-send">
          ${icon('check', 15)} <span>Submit Report to Agency Head</span>
        </button>
      </div>
    </div>
  `;

  openModal(
    isMorning
      ? 'Morning Agency Readiness Report (Due 10:30 AM IST)'
      : isEvening
      ? 'Evening Agency Operations Report (Due 17:30 HR IST)'
      : 'Send Additional Report (+ Photos)',
    bodyHtml,
    (mBody, close) => {
      const grid = mBody.querySelector('#rep-photo-preview-grid');
      const titleIn = mBody.querySelector('#rep-title-in');
      const notesIn = mBody.querySelector('#rep-notes-in');
      const fileIn = mBody.querySelector('#rep-photo-file');

      const updateAttendanceBadge = () => {
        const badge = mBody.querySelector('#morn-att-badge');
        if (!badge) return;
        const pCount = staffState.filter((s) => s.status === 'Present').length;
        const aCount = staffState.length - pCount;
        badge.textContent = `Staff: ${pCount} Present • ${aCount} Absent`;
      };

      const renderStaffRows = () => {
        const tbody = mBody.querySelector('#morn-staff-tbody');
        if (!tbody) return;
        tbody.innerHTML = staffState
          .map(
            (s, idx) => `
          <tr>
            <td><strong>${escapeHtml(s.name)}</strong><br/><span style="font-size:11px;color:var(--slate-600);">${escapeHtml(s.baseRole)}</span></td>
            <td>
              <select class="input" style="min-height:44px;padding:4px 8px;font-size:12.5px;" data-att-idx="${idx}">
                <option value="Present" ${s.status === 'Present' ? 'selected' : ''}>Present (P)</option>
                <option value="Present (Late)" ${s.status === 'Present (Late)' ? 'selected' : ''}>Present Late (L)</option>
                <option value="Absent" ${s.status === 'Absent' ? 'selected' : ''}>Absent (A)</option>
                <option value="Unmarked" ${s.status === 'Unmarked' ? 'selected' : ''}>Unmarked</option>
              </select>
            </td>
            <td>
              <select class="input" style="min-height:34px;padding:4px 8px;font-size:12.5px;" data-role-idx="${idx}">
                ${MORNING_ROLES.map((rOpt) => `<option value="${escapeHtml(rOpt)}" ${s.assignedRole === rOpt ? 'selected' : ''}>${escapeHtml(rOpt)}</option>`).join('')}
              </select>
            </td>
          </tr>
        `
          )
          .join('');

        tbody.querySelectorAll('[data-att-idx]').forEach((sel) => {
          sel.addEventListener('change', (e) => {
            const i = Number(sel.getAttribute('data-att-idx'));
            staffState[i].status = e.target.value;
            if (e.target.value === 'Absent') {
              staffState[i].assignedRole = 'Absent / Leave';
            } else {
              const orig = activeStaff[i];
              if (orig) staffState[i].assignedRole = mapRoleToMorningOption(orig.role);
            }
            renderStaffRows();
            renderDeptCoverageHost();
          });
        });

        tbody.querySelectorAll('[data-role-idx]').forEach((sel) => {
          sel.addEventListener('change', (e) => {
            staffState[Number(sel.getAttribute('data-role-idx'))].assignedRole = e.target.value;
            renderDeptCoverageHost();
          });
        });

        updateAttendanceBadge();
      };

      const areaNameForCode = (code) => {
        const found = currentAreas.find((a) => Number(a.code) === Number(code));
        return found ? `${found.code}. ${found.name}` : `Area ${code}`;
      };

      const renderDriversOut = () => {
        const listEl = mBody.querySelector('#morn-drivers-list');
        if (!listEl) return;
        if (!driversOutState.length) {
          listEl.innerHTML = `<span style="font-size:12px;color:var(--slate-600);">No driver dispatches added yet. Click "Add Dispatch" above.</span>`;
          return;
        }
        listEl.innerHTML = driversOutState
          .map(
            (d, dIdx) => `
          <div style="border:1px solid var(--slate-200);border-radius:10px;padding:10px;background:var(--surface-solid);display:flex;flex-direction:column;gap:8px;">
            <div class="grid-2" style="gap:8px;">
              <div>
                <label class="form-label" style="font-size:11.5px;margin-bottom:2px;">Driver & Vehicle</label>
                <div style="display:flex;gap:6px;">
                  <select class="input" style="min-height:36px;padding:4px 8px;font-size:12.5px;" data-drv-veh="${dIdx}">
                    ${vehicles.map((v) => `<option value="${escapeHtml(v.vehicle_reg_no)}" ${v.vehicle_reg_no === d.vehicle ? 'selected' : ''}>${escapeHtml(v.vehicle_reg_no)}</option>`).join('')}
                  </select>
                  <select class="input" style="min-height:36px;padding:4px 8px;font-size:12.5px;" data-drv-name="${dIdx}">
                    ${driversList.map((dr) => `<option value="${escapeHtml(dr.full_name)}" ${dr.full_name === d.driverName ? 'selected' : ''}>${escapeHtml(dr.full_name)}</option>`).join('')}
                  </select>
                </div>
              </div>
              <div>
                <label class="form-label" style="font-size:11.5px;margin-bottom:2px;">Cylinder Nos. Out</label>
                <input class="input" style="min-height:36px;padding:4px 8px;font-size:12.5px;" data-drv-cyl="${dIdx}" value="${escapeHtml(d.cylinderNos)}" />
              </div>
            </div>
            <div>
              <label class="form-label" style="font-size:11.5px;margin-bottom:4px;">Delivery Areas (Add from Backend Dropdown)</label>
              <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:6px;">
                ${
                  d.areaCodes.length
                    ? d.areaCodes
                        .map(
                          (c) => `
                      <span class="badge badge-navy" style="gap:5px;">
                        ${escapeHtml(areaNameForCode(c))}
                        <button type="button" data-rm-area="${dIdx}:${c}" style="background:none;border:none;color:inherit;cursor:pointer;font-weight:700;padding:0 2px;">×</button>
                      </span>
                    `
                        )
                        .join('')
                    : `<span style="font-size:11.5px;color:var(--slate-500);">No areas selected yet</span>`
                }
              </div>
              <select class="input" style="min-height:36px;padding:4px 8px;font-size:12.5px;" data-add-area-sel="${dIdx}">
                <option value="">+ Select area from backend dropdown...</option>
                ${currentAreas.map((a) => `<option value="${escapeHtml(a.code)}">${escapeHtml(a.code)}. ${escapeHtml(a.name)}</option>`).join('')}
              </select>
            </div>
          </div>
        `
          )
          .join('');

        listEl.querySelectorAll('[data-drv-veh]').forEach((sel) => {
          sel.addEventListener('change', (e) => {
            driversOutState[Number(sel.getAttribute('data-drv-veh'))].vehicle = e.target.value;
          });
        });
        listEl.querySelectorAll('[data-drv-name]').forEach((sel) => {
          sel.addEventListener('change', (e) => {
            driversOutState[Number(sel.getAttribute('data-drv-name'))].driverName = e.target.value;
          });
        });
        listEl.querySelectorAll('[data-drv-cyl]').forEach((inp) => {
          inp.addEventListener('input', (e) => {
            driversOutState[Number(inp.getAttribute('data-drv-cyl'))].cylinderNos = e.target.value;
          });
        });
        listEl.querySelectorAll('[data-add-area-sel]').forEach((sel) => {
          sel.addEventListener('change', (e) => {
            const dIdx = Number(sel.getAttribute('data-add-area-sel'));
            const code = Number(e.target.value);
            if (code && !driversOutState[dIdx].areaCodes.includes(code)) {
              driversOutState[dIdx].areaCodes.push(code);
              driversOutState[dIdx].areaCodes.sort((x, y) => x - y);
            }
            renderDriversOut();
          });
        });
        listEl.querySelectorAll('[data-rm-area]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const [dIdx, code] = btn.getAttribute('data-rm-area').split(':').map(Number);
            driversOutState[dIdx].areaCodes = driversOutState[dIdx].areaCodes.filter((x) => x !== code);
            renderDriversOut();
          });
        });
      };

      const renderOicPoints = (containerSel) => {
        const listEl = mBody.querySelector(containerSel);
        if (!listEl) return;
        if (!oicProgressState.length) {
          listEl.innerHTML = `<span style="font-size:12px;color:var(--slate-600);">No active Agency Head directives pending.</span>`;
          return;
        }
        listEl.innerHTML = oicProgressState
          .map(
            (p, idx) => `
          <div style="border:1px solid var(--slate-200);border-radius:10px;padding:8px 10px;background:var(--surface-solid);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
              <strong style="font-size:12.5px;">${escapeHtml(p.title)}</strong>
              <span class="badge badge-slate">${escapeHtml(p.status)}</span>
            </div>
            <input class="input" style="min-height:36px;padding:4px 8px;font-size:12.5px;" data-head-prog="${idx}" value="${escapeHtml(p.progress)}" placeholder="Today's progress on this point..." />
          </div>
        `
          )
          .join('');
        listEl.querySelectorAll('[data-head-prog]').forEach((inp) => {
          inp.addEventListener('input', (e) => {
            oicProgressState[Number(inp.getAttribute('data-head-prog'))].progress = e.target.value;
          });
        });
      };

      const renderActionPlan = () => {
        const pendWrap = mBody.querySelector('#morn-pending-tasks-wrap');
        const customWrap = mBody.querySelector('#morn-custom-lines-wrap');
        if (pendWrap) {
          pendWrap.innerHTML = pendingTasks.length
            ? pendingTasks
                .map(
                  (tItem) => `
                <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;padding:6px 8px;border:1px solid var(--slate-200);border-radius:8px;background:var(--surface-solid);cursor:pointer;">
                  <input type="checkbox" data-plan-task="${escapeHtml(tItem.task_id)}" ${selectedPendingIds.has(tItem.task_id) ? 'checked' : ''} />
                  <span style="flex:1;"><strong>${escapeHtml(tItem.title)}</strong> — ${escapeHtml(tItem.assigned_to_name)} (Due ${formatIstDate(tItem.due_date)})</span>
                  <span class="badge badge-amber">${escapeHtml(tItem.status)}</span>
                </label>
              `
                )
                .join('')
            : `<span style="font-size:12px;color:var(--slate-600);">No open pending tasks to pull in — add custom action lines below.</span>`;

          pendWrap.querySelectorAll('[data-plan-task]').forEach((chk) => {
            chk.addEventListener('change', (e) => {
              const id = chk.getAttribute('data-plan-task');
              if (e.target.checked) selectedPendingIds.add(id);
              else selectedPendingIds.delete(id);
            });
          });
        }

        if (customWrap) {
          customWrap.innerHTML = customActionLines
            .map(
              (line, idx) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 9px;border:1px solid var(--slate-200);border-radius:8px;background:var(--surface-solid);font-size:12.5px;">
              <span>• ${escapeHtml(line)}</span>
              <button type="button" class="btn btn-sm btn-outline" style="min-height:24px;padding:2px 7px;" data-del-line="${idx}">×</button>
            </div>
          `
            )
            .join('');
          customWrap.querySelectorAll('[data-del-line]').forEach((btn) => {
            btn.addEventListener('click', () => {
              customActionLines.splice(Number(btn.getAttribute('data-del-line')), 1);
              renderActionPlan();
            });
          });
        }
      };

      const renderEveningRoutine = () => {
        const tbody = mBody.querySelector('#eve-routine-tbody');
        if (!tbody) return;
        tbody.innerHTML = routineRowsState
          .map(
            (r, idx) => `
          <tr>
            <td><strong>${escapeHtml(r.label)}</strong></td>
            <td><span class="badge ${r.ncoAuthText.includes('✓') || r.ncoAuthText.includes('Cleared') ? 'badge-green' : 'badge-slate'}">${escapeHtml(r.ncoAuthText)}</span></td>
            <td><span class="badge ${r.systemStatus.includes('RED') ? 'badge-red' : r.systemOk ? 'badge-green' : 'badge-amber'}">${escapeHtml(r.systemStatus)}</span></td>
            <td>
              <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                <input type="checkbox" data-eve-done="${idx}" ${r.managerDone ? 'checked' : ''} />
                <span>${r.managerDone ? 'Done ✓' : 'Tick Done'}</span>
              </label>
            </td>
          </tr>
        `
          )
          .join('');
        tbody.querySelectorAll('[data-eve-done]').forEach((chk) => {
          chk.addEventListener('change', (e) => {
            routineRowsState[Number(chk.getAttribute('data-eve-done'))].managerDone = e.target.checked;
            renderEveningRoutine();
          });
        });
      };

      const renderMorningOpsRoles = () => {
        const wrap = mBody.querySelector('#morn-ops-roles-wrap');
        if (!wrap) return;
        wrap.innerHTML = morningOpsRolesState
          .map(
            (r, idx) => `
          <div style="border:1px solid var(--slate-200);border-radius:8px;padding:8px 10px;background:var(--surface-solid);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <div>
                <strong style="font-size:12.5px;">${escapeHtml(r.roleLabel)}</strong>
                <span style="font-size:11.5px;color:var(--slate-600);"> (${escapeHtml(r.assigneeName)})</span>
                <div style="font-size:11.5px;color:var(--slate-600);">${escapeHtml(r.routineSummary)}</div>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="badge badge-green">Auto-Fed</span>
                <button type="button" class="btn btn-sm btn-outline" data-morn-toggle-over="${idx}">
                  ${r.hasOverAndAbove ? 'Remove Over-and-Above' : '+ Delegate Over-and-Above'}
                </button>
              </div>
            </div>
            ${
              r.hasOverAndAbove
                ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--slate-300);display:flex;flex-direction:column;gap:6px;">
                    <div class="grid-2" style="gap:8px;">
                      <div class="form-row" style="margin-bottom:0;">
                        <label class="form-label" style="font-size:11.5px;">Over-and-Above Category</label>
                        <select class="input" style="min-height:36px;font-size:12px;" data-morn-over-cat="${idx}">
                          ${OVER_ABOVE_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${r.overCategory === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
                        </select>
                      </div>
                      ${
                        r.overCategory.includes('Office Documents')
                          ? `<div class="form-row" style="margin-bottom:0;">
                              <label class="form-label" style="font-size:11.5px;">Fields of Work (Required) *</label>
                              <input class="input" style="min-height:36px;font-size:12px;" data-morn-over-fields="${idx}" value="${escapeHtml(r.overFieldsOfWork)}" placeholder="Register / Voucher / Consumer File..." />
                            </div>`
                          : ''
                      }
                    </div>
                    <input class="input" style="min-height:36px;font-size:12px;" data-morn-over-detail="${idx}" value="${escapeHtml(r.overTaskDetail)}" placeholder="Specify over-and-above task delegated to ${escapeHtml(r.roleLabel)}..." />
                  </div>`
                : ''
            }
          </div>
        `
          )
          .join('');
        wrap.querySelectorAll('[data-morn-toggle-over]').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const idx = Number(btn.getAttribute('data-morn-toggle-over'));
            morningOpsRolesState[idx].hasOverAndAbove = !morningOpsRolesState[idx].hasOverAndAbove;
            renderMorningOpsRoles();
            syncMorningGate();
          });
        });
        wrap.querySelectorAll('[data-morn-over-cat]').forEach((sel) => {
          sel.addEventListener('change', (e) => {
            const idx = Number(sel.getAttribute('data-morn-over-cat'));
            morningOpsRolesState[idx].overCategory = e.target.value;
            renderMorningOpsRoles();
            syncMorningGate();
          });
        });
        wrap.querySelectorAll('[data-morn-over-fields]').forEach((inp) => {
          inp.addEventListener('input', (e) => {
            morningOpsRolesState[Number(inp.getAttribute('data-morn-over-fields'))].overFieldsOfWork = e.target.value;
            syncMorningGate();
          });
        });
        wrap.querySelectorAll('[data-morn-over-detail]').forEach((inp) => {
          inp.addEventListener('input', (e) => {
            morningOpsRolesState[Number(inp.getAttribute('data-morn-over-detail'))].overTaskDetail = e.target.value;
            syncMorningGate();
          });
        });
      };

      const renderEveningRoleOutputs = () => {
        const listEl = mBody.querySelector('#eve-role-outputs-list');
        if (!listEl) return;
        listEl.innerHTML = eveningRoleOutputsState
          .map(
            (row, idx) => `
          <div style="border:1px solid var(--slate-200);border-radius:8px;padding:10px;background:var(--surface-solid);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
              <div>
                <strong style="font-size:12.5px;">${escapeHtml(row.roleLabel)}</strong>
                <span style="font-size:11.5px;color:var(--slate-600);"> (${escapeHtml(row.assigneeName)})</span>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                ${
                  row.doneByDelegation
                    ? `<span class="badge badge-navy">Done via Delegation (Agency Head Only)</span>`
                    : `<span class="badge badge-green">100% Auto-Fed ✓</span>`
                }
              </div>
            </div>
            <div style="font-size:12px;color:var(--slate-700);margin-bottom:3px;"><strong>Morning Task:</strong> ${escapeHtml(row.morningTask)}${row.fieldsOfWork ? ` · <strong>Fields:</strong> ${escapeHtml(row.fieldsOfWork)}` : ''}</div>
            <div style="font-size:12px;color:var(--slate-800);"><strong>Auto-Generated Output:</strong> ${escapeHtml(row.autoOutput)}</div>
            ${
              row.editable
                ? `<div class="grid-2" style="gap:8px;margin-top:8px;">
                    <select class="input" style="min-height:36px;font-size:12px;" data-eve-role-status="${idx}">
                      <option value="DONE_APPROVED" ${row.progressStatus === 'DONE_APPROVED' ? 'selected' : ''}>Done &amp; Approved by Manager ✓</option>
                      <option value="PARTIAL_APPROVED" ${row.progressStatus === 'PARTIAL_APPROVED' ? 'selected' : ''}>Partial Progress Approved</option>
                      <option value="CARRY_FORWARD" ${row.progressStatus === 'CARRY_FORWARD' ? 'selected' : ''}>Carry-Forward to Tomorrow</option>
                    </select>
                    <input class="input" style="min-height:36px;font-size:12px;" data-eve-role-rem="${idx}" value="${escapeHtml(row.progressRemarks)}" placeholder="Manager verification remark on delegated progress..." />
                  </div>`
                : ''
            }
          </div>
        `
          )
          .join('');
        listEl.querySelectorAll('[data-eve-role-status]').forEach((sel) => {
          sel.addEventListener('change', (e) => {
            eveningRoleOutputsState[Number(sel.getAttribute('data-eve-role-status'))].progressStatus = e.target.value;
          });
        });
        listEl.querySelectorAll('[data-eve-role-rem]').forEach((inp) => {
          inp.addEventListener('input', (e) => {
            eveningRoleOutputsState[Number(inp.getAttribute('data-eve-role-rem'))].progressRemarks = e.target.value;
          });
        });
      };

      const renderAdditionalEodRows = () => {
        const wrap = mBody.querySelector('#eve-extra-rows-wrap');
        if (!wrap) return;
        if (!additionalEodRowsState.length) {
          wrap.innerHTML = '';
          return;
        }
        wrap.innerHTML = additionalEodRowsState
          .map(
            (r, idx) => `
          <div style="border:1px dashed var(--v-brand-navy);border-radius:8px;padding:8px 10px;background:var(--v-bg-subtle);display:flex;flex-direction:column;gap:6px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong style="font-size:12px;">Additional EOD Row #${idx + 1}</strong>
              <button type="button" class="btn btn-sm btn-ghost" data-del-extra-row="${idx}" style="min-height:28px;padding:2px 8px;">Remove</button>
            </div>
            <div class="grid-2" style="gap:6px;">
              <input class="input" style="min-height:36px;font-size:12px;" data-extra-role="${idx}" value="${escapeHtml(r.roleOrPerson)}" placeholder="Role / Staff Name (e.g. Supervisor / Billing / Maint.)" />
              <select class="input" style="min-height:36px;font-size:12px;" data-extra-cat="${idx}">
                <option value="Delivery / Maintenance Work" ${r.category === 'Delivery / Maintenance Work' ? 'selected' : ''}>Delivery / Maintenance Work</option>
                <option value="Office Documents (Specify Fields of Work)" ${r.category === 'Office Documents (Specify Fields of Work)' ? 'selected' : ''}>Office Documents (Specify Fields of Work)</option>
                <option value="Additional Operational Output" ${r.category === 'Additional Operational Output' ? 'selected' : ''}>Additional Operational Output</option>
              </select>
            </div>
            ${
              r.category.includes('Office Documents')
                ? `<input class="input" style="min-height:36px;font-size:12px;" data-extra-fields="${idx}" value="${escapeHtml(r.fieldsOfWork)}" placeholder="Fields of Work (Register / Doc Type / Count) *" />`
                : ''
            }
            <input class="input" style="min-height:36px;font-size:12px;" data-extra-det="${idx}" value="${escapeHtml(r.details)}" placeholder="Enter work output / progress details..." />
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;">
              <input type="checkbox" data-extra-del="${idx}" ${r.doneByDelegation ? 'checked' : ''} />
              <span>Mark as Done via Delegation (visible to Agency Head only)</span>
            </label>
          </div>
        `
          )
          .join('');
        wrap.querySelectorAll('[data-del-extra-row]').forEach((b) =>
          b.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            additionalEodRowsState.splice(Number(b.getAttribute('data-del-extra-row')), 1);
            renderAdditionalEodRows();
          })
        );
        wrap.querySelectorAll('[data-extra-role]').forEach((el) =>
          el.addEventListener('input', (e) => (additionalEodRowsState[Number(el.getAttribute('data-extra-role'))].roleOrPerson = e.target.value))
        );
        wrap.querySelectorAll('[data-extra-cat]').forEach((el) =>
          el.addEventListener('change', (e) => {
            additionalEodRowsState[Number(el.getAttribute('data-extra-cat'))].category = e.target.value;
            renderAdditionalEodRows();
          })
        );
        wrap.querySelectorAll('[data-extra-fields]').forEach((el) =>
          el.addEventListener('input', (e) => (additionalEodRowsState[Number(el.getAttribute('data-extra-fields'))].fieldsOfWork = e.target.value))
        );
        wrap.querySelectorAll('[data-extra-det]').forEach((el) =>
          el.addEventListener('input', (e) => (additionalEodRowsState[Number(el.getAttribute('data-extra-det'))].details = e.target.value))
        );
        wrap.querySelectorAll('[data-extra-del]').forEach((el) =>
          el.addEventListener('change', (e) => (additionalEodRowsState[Number(el.getAttribute('data-extra-del'))].doneByDelegation = e.target.checked))
        );
      };

      if (isMorning) {
        renderStaffRows();
        renderMorningOpsRoles();
        renderDriversOut();
        renderOicPoints('#morn-head-list');
        renderActionPlan();

        const supCatEl = mBody.querySelector('#morn-sup-cat');
        const supFieldsWrap = mBody.querySelector('#morn-sup-fields-wrap');
        const supFieldsEl = mBody.querySelector('#morn-sup-fields');
        const supTaskEl = mBody.querySelector('#morn-sup-task');
        supCatEl?.addEventListener('change', (e) => {
          morningSupTaskState.category = e.target.value;
          if (supFieldsWrap) supFieldsWrap.style.display = morningSupTaskState.category.includes('Office Documents') ? 'block' : 'none';
          syncMorningGate();
        });
        supFieldsEl?.addEventListener('input', (e) => {
          morningSupTaskState.fieldsOfWork = e.target.value;
          syncMorningGate();
        });
        supTaskEl?.addEventListener('input', (e) => {
          morningSupTaskState.taskDetail = e.target.value;
          syncMorningGate();
        });

        mBody.querySelector('#btn-morn-add-driver')?.addEventListener('click', () => {
          driversOutState.push({
            vehicle: vehicles[0]?.vehicle_reg_no || 'Delivery Vehicle',
            driverName: driversList[0]?.full_name || 'Driver',
            cylinderNos: '40×14.2kg (40 total)',
            areaCodes: currentAreas[0] ? [Number(currentAreas[0].code)] : [],
          });
          renderDriversOut();
        });

        mBody.querySelector('#btn-morn-add-line')?.addEventListener('click', () => {
          const inp = mBody.querySelector('#morn-new-line-in');
          const val = String(inp?.value || '').trim();
          if (!val) return;
          customActionLines.push(val);
          inp.value = '';
          renderActionPlan();
        });

        mBody.querySelector('#btn-morn-manage-areas')?.addEventListener('click', () => {
          openAreasEditorModal({ ...config, areas: currentAreas }, (updatedAreas) => {
            if (onAreasUpdated) onAreasUpdated(updatedAreas);
            openManagerReportModal({
              reportType,
              today,
              user,
              config: { ...config, areas: updatedAreas },
              metrics,
              staff,
              vehicles,
              todayTrips,
              stockEntries,
              creditSalesList,
              padState,
              todayMorningReport,
              attendanceSummary,
              directives,
              tasks,
              officeFilings,
              ncoOfficeAuth,
              criticalMismatches,
              eodSignoff,
              dss,
              outcampusRec,
              todayChecklists,
              openingTotal,
              plantTotal,
              netDeliveredTotal,
              netClosingStock,
              defaultNotes,
              onSubmitted,
              onAreasUpdated,
            });
          });
        });
      }

      if (isEvening) {
        renderEveningRoleOutputs();
        renderAdditionalEodRows();
        mBody.querySelector('#btn-eve-add-extra-row')?.addEventListener('click', () => {
          additionalEodRowsState.push({
            roleOrPerson: '',
            category: 'Delivery / Maintenance Work',
            fieldsOfWork: '',
            details: '',
            doneByDelegation: false,
          });
          renderAdditionalEodRows();
        });
        renderOicPoints('#eve-head-list');
        renderEveningRoutine();
        mBody.querySelector('#btn-eve-tick-verified')?.addEventListener('click', () => {
          routineRowsState.forEach((r) => {
            if (r.systemOk || r.ncoAuthText.includes('✓')) r.managerDone = true;
          });
          renderEveningRoutine();
        });
      }

      const renderPhotoThumbs = () => {
        if (!attachedPhotos.length) {
          grid.innerHTML = `<span style="font-size:12px;color:var(--slate-500);">No photos attached yet (optional, max 6).</span>`;
          return;
        }
        grid.innerHTML = attachedPhotos
          .map((p, idx) => {
            const safeSrc = sanitizeImageSrc(p?.dataUrl);
            return `
          <div class="report-photo-item">
            ${safeSrc ? `<img src="${escapeHtml(safeSrc)}" alt="${escapeHtml(p.name)}" />` : `<span style="font-size:10px;color:var(--red-700);">Invalid image</span>`}
            <button type="button" class="report-photo-del" data-del-rep-photo="${idx}" title="Remove photo">×</button>
          </div>
        `;
          })
          .join('');
        grid.querySelectorAll('[data-del-rep-photo]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.getAttribute('data-del-rep-photo'));
            attachedPhotos.splice(idx, 1);
            renderPhotoThumbs();
          });
        });
      };
      renderPhotoThumbs();

      fileIn?.addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        for (const f of files) {
          if (attachedPhotos.length >= 6) {
            showToast('Maximum 6 photos allowed per report.', 'err');
            break;
          }
          try {
            const compressed = await compressCameraImage(f, `MGR-${reportType}`);
            const safeImg = sanitizeImageSrc(compressed.dataUrl);
            if (!safeImg) throw new Error('Compressed image URI failed validation.');
            attachedPhotos.push({ name: f.name || `Photo ${attachedPhotos.length + 1}`, dataUrl: safeImg });
          } catch (err) {
            showToast(`Could not process ${f.name}: ${err.message}`, 'err');
          }
        }
        fileIn.value = '';
        renderPhotoThumbs();
      });

      const formatDepartmentCoveragePayload = () => {
        const evalRes = computeModalDeptEval();
        return evalRes.departments.map((d) => ({
          key: d.key,
          label: d.label,
          primaryCount: d.primaryStaff.length,
          onDutyPrimaryCount: d.onDutyPrimary.length,
          status: d.status,
          statusLabel:
            d.status === 'HANDOVER_COVERED'
              ? `Handed Over / Taken Over${d.handoverRef ? ` (${d.handoverRef})` : ''}`
              : d.status === 'PRIMARY_ON_DUTY'
              ? 'Primary On-Duty ✓'
              : d.status === 'SECONDARY_COVERED'
              ? 'Secondary Assignment ✓'
              : 'VACANT',
          coveredBy: d.coveredBy.map(
            (c) => `${c.name} (${c.mode === 'SECONDARY' ? 'Secondary Cover' : c.mode === 'HANDOVER' ? 'Handed/Taken Over' : 'Primary'})`
          ),
          isVacant: d.isVacant,
        }));
      };

      const buildPayload = () => {
        if (isMorning) {
          const actionPlan = [
            ...pendingTasks
              .filter((tItem) => selectedPendingIds.has(tItem.task_id))
              .map((tItem) => ({ source: 'PENDING_TASK', text: `${tItem.title} (${tItem.assigned_to_name})` })),
            ...customActionLines.map((line) => ({ source: 'NEW_LINE', text: line })),
          ];
          const driversOut = driversOutState.map((d) => ({
            ...d,
            areaLabels: d.areaCodes.map(areaNameForCode),
          }));
          const taskProgNote = mBody.querySelector('#morn-task-prog-in')?.value?.trim() || "Same as yesterday's status";
          return {
            morningTaskProgressNote: `${taskProgNote} (Manager OK)`,
            departmentCoverage: formatDepartmentCoveragePayload(),
            morningRoleTasking: {
              supervisor: {
                assigneeId: morningSupTaskState.assigneeId,
                assigneeName: morningSupTaskState.assigneeName,
                category: morningSupTaskState.category,
                fieldsOfWork: morningSupTaskState.category.includes('Office Documents') ? String(morningSupTaskState.fieldsOfWork || '').trim() : '',
                taskDetail: String(morningSupTaskState.taskDetail || '').trim(),
              },
              operationalRoles: morningOpsRolesState.map((r) => ({
                key: r.key,
                roleLabel: r.roleLabel,
                assigneeName: r.assigneeName,
                routineSummary: r.routineSummary,
                hasOverAndAbove: Boolean(r.hasOverAndAbove),
                overCategory: r.hasOverAndAbove ? r.overCategory : '',
                overFieldsOfWork: r.hasOverAndAbove && r.overCategory.includes('Office Documents') ? String(r.overFieldsOfWork || '').trim() : '',
                overTaskDetail: r.hasOverAndAbove ? String(r.overTaskDetail || '').trim() : '',
              })),
            },
            staffAttendance: staffState,
            driversOut,
            oicPointsProgress: oicProgressState,
            actionPlan,
            taskDelegations: taskDelegationsState,
            metrics,
          };
        }
        if (isEvening) {
          const supTaskRec = (surpriseChecks || []).find((r) => r.check_date === today && r.target_domain === 'SUPERVISOR');
          const cleanExtraRows = additionalEodRowsState
            .filter((r) => String(r.details || '').trim() || String(r.roleOrPerson || '').trim())
            .map((r) => ({
              roleOrPerson: String(r.roleOrPerson || 'Agency').trim(),
              category: r.category,
              fieldsOfWork: r.category.includes('Office Documents') ? String(r.fieldsOfWork || '').trim() : '',
              details: String(r.details || '').trim(),
              doneByDelegation: Boolean(r.doneByDelegation),
            }));
          return {
            departmentCoverage: formatDepartmentCoveragePayload(),
            eveningDeliveries: { summary: eveningDeliveriesSummary, outcampus: eveningOutcampusText },
            eveningSales: { summary: eveningSalesSummary },
            eveningStock: { summary: eveningStockSummary },
            eveningRoleOutputs: eveningRoleOutputsState.map((row) => ({
              key: row.key,
              roleLabel: row.roleLabel,
              assigneeName: row.assigneeName,
              morningTask: row.morningTask,
              fieldsOfWork: row.fieldsOfWork,
              autoOutput: row.autoOutput,
              progressStatus:
                row.progressStatus === 'DONE_APPROVED'
                  ? 'Done & Approved ✓'
                  : row.progressStatus === 'PARTIAL_APPROVED'
                  ? 'Partial Approved'
                  : row.progressStatus === 'CARRY_FORWARD'
                  ? 'Carry-Forward'
                  : 'Auto-Fed ✓',
              progressRemarks: String(row.progressRemarks || '').trim(),
              doneByDelegation: Boolean(row.doneByDelegation),
            })),
            additionalEodRows: cleanExtraRows,
            supervisorItCctvTask: supTaskRec
              ? {
                  title: supTaskRec.selected_check_title,
                  category: supTaskRec.selected_check_category,
                  status: supTaskRec.status,
                  outcome: supTaskRec.outcome,
                  checked: supTaskRec.items_checked_count,
                  defects: supTaskRec.defects_found_count,
                  findings: supTaskRec.findings_remarks,
                  managerAuth: supTaskRec.manager_authenticated_at
                    ? `${supTaskRec.manager_authenticated_name} (${formatIstDateTime(supTaskRec.manager_authenticated_at)})`
                    : 'Pending Manager Auth',
                }
              : null,
            oicPointsProgress: oicProgressState,
            routineChecklist: routineRowsState,
          };
        }
        return { metrics };
      };

      const sendBtn = mBody.querySelector('#btn-rep-formal-send');
      const syncEveningGate = () => {
        if (!isEvening || !sendBtn) return;
        const evalRes = computeModalDeptEval();
        const vacantLabels = evalRes.vacantDepartments.map((d) => d.label);
        sendBtn.disabled = vacantLabels.length > 0;
        const eveHint = mBody.querySelector('#eve-gate-hint');
        if (eveHint) {
          eveHint.textContent = vacantLabels.length
            ? `Report blocked — assign Secondary Cover or Onboard staff for vacant dept(s): ${vacantLabels.join(', ')}`
            : '';
        }
      };

      const renderDeptCoverageHost = () => {
        const host = mBody.querySelector('#rep-dept-coverage-host');
        if (!host) return;
        const evalRes = computeModalDeptEval();
        host.innerHTML = renderDepartmentCoverageCardHtml({
          deptEval: evalRes,
          staff: activeStaff,
          attendanceSummary,
          staffState: isMorning ? staffState : null,
          user,
          secondaryAssignments,
          mode: 'report',
          id: 'rep-dept-coverage-card',
        });
        host.querySelectorAll('[data-dept-sec-assign]').forEach((sel) => {
          sel.addEventListener('change', () => {
            const deptKey = sel.getAttribute('data-dept-sec-assign');
            const roleKey = sel.getAttribute('data-dept-role-key') || '';
            const uid = sel.value || '';
            if (uid) {
              secondaryAssignments[deptKey] = { userId: uid, roleKey };
            } else {
              delete secondaryAssignments[deptKey];
            }
            renderDeptCoverageHost();
            syncMorningGate();
            syncEveningGate();
          });
        });
        host.querySelectorAll('[data-dept-onboard]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const defaultRole = btn.getAttribute('data-dept-role-key') || 'DRIVER';
            openStaffOnboardingModal(
              user,
              vehicles || [],
              null,
              async () => {
                try {
                  const latest = await api.listStaff();
                  activeStaff = (latest || []).filter((s) => s.is_active);
                  activeStaff.forEach((s) => {
                    if (!staffState.some((row) => row.userId === s.user_id)) {
                      staffState.push({
                        userId: s.user_id,
                        name: s.full_name,
                        baseRole: ROLE_META[s.role]?.short || s.role,
                        status: 'Present',
                        assignedRole: mapRoleToMorningOption(s.role),
                      });
                    }
                  });
                  renderStaffRows();
                  renderDeptCoverageHost();
                  syncMorningGate();
                  syncEveningGate();
                } catch (err) {
                  showToast(err.message, 'err');
                }
              },
              { defaultRole }
            );
          });
        });
      };

      const syncMorningGate = () => {
        if (!isMorning || !sendBtn) return;
        const missing = [];
        if (!gateAttendanceOk) missing.push('1. Mark Attendance (P)');
        if (!gatePassOk) missing.push('2. Generate Gate Pass after Driver fill-in');
        if (!gateTasksOk) missing.push('3. Click OK on Task Progress');
        const evalRes = computeModalDeptEval();
        if (evalRes.vacantDepartments.length > 0) {
          missing.push(`Vacant Dept(s) — Force Secondary Cover or Onboard: ${evalRes.vacantDepartments.map((d) => d.label).join(', ')}`);
        }
        if (String(morningSupTaskState.taskDetail || '').trim().length < 5) {
          missing.push('4. Enter Supervisor Morning Tasking (>=5 chars)');
        }
        if (morningSupTaskState.category.includes('Office Documents') && String(morningSupTaskState.fieldsOfWork || '').trim().length < 3) {
          missing.push('Supervisor Office Documents: Specify Fields of Work');
        }
        const badOverDoc = morningOpsRolesState.find(
          (r) => r.hasOverAndAbove && r.overCategory.includes('Office Documents') && String(r.overFieldsOfWork || '').trim().length < 3
        );
        if (badOverDoc) {
          missing.push(`${badOverDoc.roleLabel} Office Documents: Specify Fields of Work`);
        }
        sendBtn.disabled = missing.length > 0;
        const hintEl = mBody.querySelector('#morn-gate-hint');
        if (hintEl) {
          hintEl.textContent = missing.length ? `Locked until complete: ${missing.join(' · ')}` : '';
        }
        const badgeEl = mBody.querySelector('#morn-gate-status-badge');
        if (badgeEl) {
          badgeEl.className = `badge ${missing.length ? 'badge-red' : 'badge-green'}`;
          badgeEl.textContent = missing.length ? 'Complete Prerequisites' : 'Ready to Send ✓';
        }
      };
      if (isMorning || isEvening) {
        renderDeptCoverageHost();
      }
      if (isEvening) {
        syncEveningGate();
      }
      if (isMorning) {
        mBody.querySelector('#morn-task-ok-chk')?.addEventListener('change', (e) => {
          gateTasksOk = Boolean(e.target.checked);
          syncMorningGate();
        });
        mBody.querySelector('#btn-morn-jump-att')?.addEventListener('click', () => {
          close();
          if (typeof onJumpGate === 'function') onJumpGate('team:attendance');
        });
        mBody.querySelector('#btn-morn-approve-sup-att')?.addEventListener('click', async () => {
          try {
            const res = await api.approveSupervisorAttendance({ attendance_date: today });
            gateAttendanceOk = presentRows.length > 0;
            const attRowEl = mBody.querySelector('#morn-gate-att-row');
            if (attRowEl) {
              attRowEl.innerHTML = `<span><strong>1. Staff Attendance Marked &amp; Manager Approved:</strong> Approved ${res.approved_count} Supervisor entry(s) &amp; logged ✓</span><span class="badge badge-green">OK ✓</span>`;
            }
            syncMorningGate();
            showToast(`Approved ${res.approved_count} Supervisor attendance entry(s) & logged ✓`);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
        mBody.querySelector('#btn-morn-jump-gp')?.addEventListener('click', () => {
          close();
          if (typeof onJumpGate === 'function') onJumpGate('stack:trips');
        });
        syncMorningGate();
      }

      mBody.querySelector('#btn-rep-preview-print')?.addEventListener('click', () => {
        const draft = {
          report_date: today,
          report_type: reportType,
          title: titleIn.value.trim() || defaultTitle,
          summary_notes: notesIn.value.trim(),
          report_payload_json: buildPayload(),
          photos_json: attachedPhotos.slice(0, 6),
          submitted_by_name: user.full_name,
          submitted_at: new Date().toISOString(),
        };
        triggerPrint(false, buildFormalReportPrintHtml(draft, config), user, {
          doc_key: `MANAGER_REPORT_DRAFT:${reportType}:${today}`,
          doc_type: 'MANAGER_REPORT',
          doc_title: `${reportType} Report Draft (${today})`,
          doc_date: today,
          folder_ref: 'Folder 9 — Manager Daily Reports',
          skipPreviewModal: true,
        });
      });

      mBody.querySelector('#btn-rep-formal-send')?.addEventListener('click', async () => {
        const cleanTitle = titleIn.value.trim();
        const cleanNotes = notesIn.value.trim();
        if (!cleanTitle) {
          showToast('Report title is required.', 'err');
          return;
        }
        if (isEvening && !mBody.querySelector('#eve-mgr-auth-chk')?.checked) {
          showToast('Tick the Manager authentication confirmation checkbox first.', 'err');
          return;
        }
        if (isEvening) {
          const badExtraDoc = additionalEodRowsState.find(
            (r) =>
              (String(r.details || '').trim() || String(r.roleOrPerson || '').trim()) &&
              r.category.includes('Office Documents') &&
              String(r.fieldsOfWork || '').trim().length < 3
          );
          if (badExtraDoc) {
            showToast('Specify Fields of Work (>= 3 chars) for Office Documents in Additional EOD Row.', 'err');
            return;
          }
        }
        if (isAdd && cleanNotes.length < 6 && attachedPhotos.length === 0) {
          showToast('Enter remarks (>= 6 chars) or attach at least 1 photo for Additional Report.', 'err');
          return;
        }
        if (isMorning || isEvening) {
          const evalRes = computeModalDeptEval();
          if (evalRes.vacantDepartments.length > 0) {
            showToast(
              `No department can go vacant: ${evalRes.vacantDepartments.map((d) => d.label).join(', ')}. Assign Secondary Cover or Onboard staff first.`,
              'err'
            );
            return;
          }
          for (const [deptKey, sec] of Object.entries(secondaryAssignments)) {
            if (sec?.userId && sec?.roleKey) {
              try {
                await api.assignDailyRoleOverride(sec.userId, sec.roleKey, `Forced secondary department cover (${deptKey})`);
              } catch (ovErr) {
                showToast(ovErr.message, 'err');
                return;
              }
            }
          }
        }
        try {
          await api.submitManagerReport({
            reportType,
            title: cleanTitle,
            summaryNotes: cleanNotes || 'Verified and submitted on schedule.',
            payload: buildPayload(),
            photos: attachedPhotos.slice(0, 6),
          });
          showToast(`${isMorning ? 'Morning Agency Readiness' : isEvening ? 'Evening Agency Operations' : 'Additional'} Report submitted to Agency Head!`);
          close();
          if (onSubmitted) onSubmitted();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    }
  );
}

export function openViewManagerReportModal({ report, config, canAcknowledge = false, onAcknowledged }) {
  const photos = Array.isArray(report.photos_json) ? report.photos_json : [];

  const bodyHtml = `
    <div style="display:flex;flex-direction:column;gap:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="badge badge-navy">${escapeHtml(reportTypeLabel(report.report_type))}</span>
        <span class="badge ${report.head_acknowledged_at ? 'badge-green' : 'badge-amber'}">
          ${report.head_acknowledged_at ? 'Acknowledged by Agency Head ✓' : 'Awaiting Agency Head Review'}
        </span>
      </div>

      <div>
        <h3 style="margin:0;font-size:16px;font-weight:600;">${escapeHtml(report.title)}</h3>
        <div style="font-size:12px;color:var(--slate-600);margin-top:2px;">
          Submitted by <strong>${escapeHtml(report.submitted_by_name)}</strong> at ${escapeHtml(formatIstDateTime(report.submitted_at))}
        </div>
      </div>

      ${renderStructuredSectionsHtml(report.report_payload_json || {}, false)}

      <div class="drawer-card">
        <strong style="font-size:12.5px;">Manager Remarks</strong>
        <div style="font-size:13.5px;white-space:pre-wrap;">${escapeHtml(report.summary_notes || '—')}</div>
      </div>

      ${
        photos.length
          ? `<div class="drawer-card">
              <strong style="font-size:12.5px;">Attached Photos (${photos.length})</strong>
              <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;">
                ${photos
                  .slice(0, 6)
                  .map((p, idx) => {
                    const safeSrc = sanitizeImageSrc(p?.dataUrl || p);
                    return `
                  <div style="border:1px solid var(--slate-200);border-radius:10px;overflow:hidden;background:var(--surface-solid);">
                    ${
                      safeSrc
                        ? `<img src="${escapeHtml(safeSrc)}" alt="Photo ${idx + 1}" style="width:100%;height:140px;object-fit:cover;display:block;" />`
                        : `<div style="padding:14px;font-size:11px;color:var(--red-700);">Blocked invalid image source</div>`
                    }
                    <div style="padding:4px 8px;font-size:11px;color:var(--slate-600);">${escapeHtml(p?.name || `Photo ${idx + 1}`)}</div>
                  </div>
                `;
                  })
                  .join('')}
              </div>
            </div>`
          : ''
      }

      ${
        report.head_acknowledged_at
          ? `<div class="alert-banner INFO">
              <div>
                <strong>Acknowledged by ${escapeHtml(report.head_acknowledged_name)}</strong> at ${escapeHtml(formatIstDateTime(report.head_acknowledged_at))}<br/>
                Remarks: ${escapeHtml(report.head_remarks || 'Approved')}
              </div>
            </div>`
          : canAcknowledge
          ? `<form id="head-ack-report-form" class="drawer-card">
              <label class="form-label" for="head-rep-ack-note">Agency Head Review Remarks</label>
              <input class="input" id="head-rep-ack-note" value="Reviewed and noted." />
              <button type="submit" class="btn btn-primary btn-block" style="margin-top:8px;">
                ${icon('check', 15)} <span>Acknowledge & Sign Off Report</span>
              </button>
            </form>`
          : ''
      }

      <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;">
        ${
          canCustomizePrintFormats(getActiveShellUser())
            ? `<button type="button" class="btn btn-sm btn-outline" id="btn-view-rep-format">${icon('printer', 14)} <span>Share / Fresh Format</span></button>`
            : ''
        }
        ${
          canSendToSupervisorPrint(getActiveShellUser())
            ? `<button type="button" class="btn btn-outline" id="btn-view-rep-print">
                ${icon('printer', 15)} <span>${escapeHtml(printBtnLabel(getActiveShellUser(), 'Print Report (A4)', 'Send Report to Supervisor Print'))}</span>
              </button>`
            : `<span class="badge badge-slate">Print: Operational Staff Only</span>`
        }
      </div>
    </div>
  `;

  openModal('Daily Report — Review & A4 Print', bodyHtml, (mBody, close) => {
    mBody.querySelector('#btn-view-rep-print')?.addEventListener('click', () => {
      const act = getActiveShellUser();
      triggerPrint(false, buildFormalReportPrintHtml(report, config), act, {
        doc_key: `MANAGER_REPORT:${report.report_id || report.report_date}`,
        doc_type: 'MANAGER_REPORT',
        doc_title: `${report.report_type} Report — ${report.title}`,
        doc_date: report.report_date || getIstToday(),
        folder_ref: 'Folder 9 — Manager Daily Reports',
        skipPreviewModal: true,
      });
    });
    mBody.querySelector('#btn-view-rep-format')?.addEventListener('click', async () => {
      try {
        const [u, fmts] = await Promise.all([api.getCurrentUser(), api.listAgencyPrintFormats()]);
        openAgencyPrintFormatStudioModal(config, fmts, u, null, 'DAILY_CLOSING_REGISTERS');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
    mBody.querySelector('#head-ack-report-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const note = mBody.querySelector('#head-rep-ack-note')?.value || 'Reviewed and noted.';
      try {
        await api.acknowledgeManagerReport(report.report_id, note);
        showToast('Report acknowledged by Agency Head!');
        close();
        if (onAcknowledged) onAcknowledged();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });
}

export function buildIoclStockReceiptReportHtml(config, entry, printFormats = null) {
  const gdnMap = entry?.godown_receipt_checks_json || {};
  const mgrMap = entry?.manager_receipt_checks_json || {};
  const customFmt = printFormats?.IOCL_RECEIPT_CHECK || null;
  const totCyls =
    Number(entry?.filled_14kg || 0) + Number(entry?.filled_19kg || 0) + Number(entry?.filled_5kg || 0);
  const payLabel =
    entry?.payment_status === 'CLEARED'
      ? `CLEARED (UTR: ${entry.payment_ref || 'Recorded'})`
      : entry?.payment_status === 'CREDIT'
      ? `CREDIT — 5-Day SLA Due ${formatIstDate(entry.payment_due_date)}`
      : `PAID (${entry?.payment_ref || 'Portal / RTGS'})`;

  const renderCheckRows = (defs, map, fallbackTs, fallbackName) =>
    defs
      .map((c) => {
        const rec = map?.[c.key];
        const done = Boolean(rec === true || (rec && rec.checked));
        const ts = rec?.checked_at || (done ? fallbackTs : null);
        const by = rec?.checked_by || (done ? fallbackName : '—');
        return `
          <tr>
            <td style="text-align:center;font-weight:700;">${c.step}</td>
            <td><strong>${escapeHtml(c.title)}</strong><br/><span style="font-size:10px;color:#333;">${escapeHtml(c.desc)}</span></td>
            <td style="text-align:center;font-weight:700;">${done ? '✓ CONFIRMED' : 'PENDING'}</td>
            <td style="font-size:10.5px;">${escapeHtml(by || '—')}<br/>${ts ? escapeHtml(formatIstDateTime(ts)) : 'Pending'}</td>
          </tr>
        `;
      })
      .join('');

  return `
    <div class="print-sheet">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
        <div style="display:flex;align-items:center;gap:10px;">
          ${vitaranPrintEmblemSvg(40)}
          <div>
            <h2 style="margin:0;font-size:15px;">${escapeHtml(customFmt?.header_line_1 || `${config?.agencyName || 'Vitaran LPG Agency'} — IOCL PLANT STOCK RECEIPT INSPECTION & SQC CHECK REPORT`)}</h2>
            <div style="font-size:10.5px;">${escapeHtml(customFmt?.header_line_2 || 'Central Distribution Hub • OISD-STD-144 / IOCL MDG Two-Stage Receipt Verification (Godown Keeper → Manager)')}</div>
          </div>
        </div>
        <div style="text-align:right;font-size:10.5px;">
          <strong>Form:</strong> ${escapeHtml(customFmt?.form_code || 'VITARAN/OISD-144/RCPT-05')}<br/>
          <strong>SAP Code:</strong> ${escapeHtml(config?.sapCode || '000000')}<br/>
          <strong>Receipt Date:</strong> ${formatIstDate(entry?.entry_date)}<br/>
          <strong>Entry ID:</strong> ${escapeHtml(entry?.entry_id || '—')}
        </div>
      </div>

      <table class="print-table" style="margin-bottom:10px;">
        <thead>
          <tr>
            <th>Plant Truck No</th>
            <th>IOCL Challan / Tax Invoice</th>
            <th>Payment Status &amp; Amount</th>
            <th>Filled Cylinders Received</th>
            <th>Empty Return / SQC Check</th>
            <th>Unloading Labour</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>${escapeHtml(entry?.plant_truck_no || '—')}</strong></td>
            <td><strong>${escapeHtml(entry?.challan_no || '—')}</strong></td>
            <td>${escapeHtml(payLabel)}<br/>Invoice: <strong>${formatInr(entry?.invoice_amount_inr || 0)}</strong></td>
            <td>
              14.2kg: <strong>${Number(entry?.filled_14kg || 0)}</strong> |
              19kg: <strong>${Number(entry?.filled_19kg || 0)}</strong> |
              5kg: <strong>${Number(entry?.filled_5kg || 0)}</strong><br/>
              Total Full: <strong>${totCyls}</strong>
            </td>
            <td>
              Empty Ret: <strong>${Number(entry?.empty_total || 0)}</strong><br/>
              SQC Weighed: <strong>${Number(entry?.sqc_cylinders_weighed || 0)}</strong> |
              Underwt: <strong>${Number(entry?.sqc_underweight_count || 0)}</strong> |
              Leaky/Def: <strong>${Number(entry?.sqc_leak_defective_count || 0)}</strong><br/>
              Scale Calibrated: <strong>${entry?.sqc_calibrated_scale_ok === false ? 'NO' : 'YES ✓'}</strong>
            </td>
            <td>
              <strong>${formatInr(entry?.labour_charges_inr || 0)}</strong><br/>
              <span style="font-size:10px;">${escapeHtml(entry?.labour_remarks || '—')}</span>
              ${
                Number(entry?.labour_charges_inr || 0) > 0
                  ? `<br/><span style="font-size:9.5px;">Paid By: <strong>${escapeHtml(entry?.labour_logged_by_name || 'Manager')}</strong> (${escapeHtml(entry?.labour_logged_by_role === 'SHIFT_SUPERVISOR' ? 'Supervisor' : entry?.labour_logged_by_role === 'AGENCY_HEAD' ? 'AGENCY_HEAD' : 'Manager')}) • Source: <strong>${entry?.labour_paid_from_advance ? '₹5,000 Cash Advance' : 'Direct'}</strong></span>`
                  : ''
              }
            </td>
          </tr>
        </tbody>
      </table>

      <h4 style="margin:8px 0 4px;font-size:12px;">STAGE 1 — GODOWN KEEPER PLANT UNLOADING &amp; SQC CHECKS (FIRST IN SEQUENCE)</h4>
      <table class="print-table" style="margin-bottom:10px;">
        <thead>
          <tr><th style="width:42px;text-align:center;">Step</th><th>IOCL Safety, Seal, Count &amp; SQC Check Item</th><th style="width:104px;text-align:center;">Status</th><th style="width:165px;">Verified By &amp; Timestamp</th></tr>
        </thead>
        <tbody>
          ${renderCheckRows(IOCL_RECEIPT_GODOWN_CHECKS, gdnMap, entry?.godown_checks_completed_at, entry?.godown_checks_completed_name || entry?.entered_by_name)}
        </tbody>
      </table>

      <h4 style="margin:8px 0 4px;font-size:12px;">STAGE 2 — MANAGER STEP-BY-STEP SEQUENTIAL VERIFICATION REPORT</h4>
      <table class="print-table" style="margin-bottom:8px;">
        <thead>
          <tr><th style="width:42px;text-align:center;">Step</th><th>Manager Sequential Audit &amp; Compliance Check</th><th style="width:104px;text-align:center;">Status</th><th style="width:165px;">Verified By &amp; Timestamp</th></tr>
        </thead>
        <tbody>
          ${renderCheckRows(IOCL_RECEIPT_MANAGER_CHECKS, mgrMap, entry?.manager_checks_completed_at, entry?.manager_checks_completed_name)}
        </tbody>
      </table>

      <div style="border:1px solid #000;padding:7px 9px;font-size:11px;margin-bottom:10px;">
        <strong>Manager Inspection Remarks:</strong> ${escapeHtml(entry?.manager_receipt_remarks || 'All IOCL unloading, SQC weighing, OISD-144 stacking, and stock ledger entries verified satisfactorily.')}
      </div>

      <div class="sig-grid" style="grid-template-columns:repeat(2,1fr);margin-top:12px;">
        <div class="sig-box" style="min-height:78px;">
          <div><strong>1. Godown Keeper (Stage 1 First Check)</strong><br/>${escapeHtml(entry?.godown_checks_completed_name || entry?.entered_by_name || 'Godown Keeper')}${entry?.godown_checks_completed_at ? ` • ${escapeHtml(formatIstDateTime(entry.godown_checks_completed_at))}` : ''}</div>
          <div class="sig-line">Godown Keeper Signature &amp; Date</div>
        </div>
        <div class="sig-box" style="min-height:78px;">
          <div><strong>2. Manager (Stage 2 Final Check)</strong><br/>${escapeHtml(entry?.manager_checks_completed_name || 'Pending Manager Verification')}${entry?.manager_checks_completed_at ? ` • ${escapeHtml(formatIstDateTime(entry.manager_checks_completed_at))}` : ''}</div>
          <div class="sig-line">Manager Signature &amp; Seal</div>
        </div>
      </div>
    </div>
  `;
}

// ============================================================================
// EXPENSE SANCTION / RECOMMENDATION A4 VOUCHER & PHOTO-TO-TEMPLATE FORMAT STUDIO
// Strictly B&W ink-friendly A4 proformas with safe escaped token substitution.
// ============================================================================
function renderEscapedMultiline(str) {
  return escapeHtml(str || '').replaceAll('\n', '<br/>');
}

function interpolateFormatTokens(templateStr, tokens = {}) {
  const safeStr = String(templateStr || '');
  return safeStr.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, k) =>
    Object.prototype.hasOwnProperty.call(tokens, k) ? String(tokens[k]) : ''
  );
}

export function buildBlankFormatPrintHtml(config, formatObj) {
  const fmt = {
    ...DEFAULT_AGENCY_PRINT_FORMATS.CUSTOM_AGENCY_FORM,
    ...(formatObj || {}),
  };
  const cols = Array.isArray(fmt.table_columns) && fmt.table_columns.length
    ? fmt.table_columns
    : ['S.No', 'Date', 'Particulars', 'Reference', 'Amount (₹)'];
  const sigLabels = [fmt.signatory_1_label, fmt.signatory_2_label, fmt.signatory_3_label, fmt.signatory_4_label]
    .map((s) => String(s || '').trim())
    .filter(Boolean);

  return `
    <div class="print-sheet">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
        <div style="display:flex;align-items:center;gap:10px;">
          ${vitaranPrintEmblemSvg(40)}
          <div>
            <h2 style="margin:0;font-size:15px;">${escapeHtml(fmt.header_line_1 || config?.agencyName || 'Vitaran LPG Agency')}</h2>
            <div style="font-size:10.5px;">${escapeHtml(fmt.header_line_2 || '')}</div>
          </div>
        </div>
        <div style="text-align:right;font-size:10.5px;">
          <strong>Form Code:</strong> ${escapeHtml(fmt.form_code || 'VITARAN/FORM-01')}<br/>
          <strong>SAP Code:</strong> ${escapeHtml(config?.sapCode || '000000')}<br/>
          <strong>Blank Proforma Date:</strong> ______ / ______ / 20____
        </div>
      </div>

      ${fmt.subject_prefix ? `<div style="border:1px solid #000;padding:6px 8px;margin-bottom:8px;font-size:11.5px;"><strong>Subject:</strong> ${escapeHtml(fmt.subject_prefix)}</div>` : ''}
      ${fmt.authority_clause ? `<p style="font-size:11px;margin:0 0 8px 0;">${escapeHtml(fmt.authority_clause)}</p>` : ''}

      <table class="print-table" style="margin-bottom:10px;">
        <thead>
          <tr>${cols.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr>
        </thead>
        <tbody>
          ${[1, 2, 3, 4]
            .map(
              () => `<tr>${cols.map(() => `<td style="height:26px;">&nbsp;</td>`).join('')}</tr>`
            )
            .join('')}
        </tbody>
      </table>

      ${
        fmt.body_notes_format
          ? `<div style="border:1px solid #000;padding:8px 10px;font-size:11px;line-height:1.55;margin-bottom:12px;">
              <strong>Certification / Clauses / Notes:</strong><br/>
              ${renderEscapedMultiline(fmt.body_notes_format)}
            </div>`
          : ''
      }

      <div class="sig-grid" style="grid-template-columns:repeat(${Math.max(2, Math.min(4, sigLabels.length || 3))},1fr);margin-top:14px;">
        ${(sigLabels.length ? sigLabels : ['Prepared By', 'Checked By', 'Approving Authority'])
          .map(
            (lbl) => `
          <div class="sig-box" style="min-height:82px;">
            <div><strong>${escapeHtml(lbl)}</strong></div>
            <div class="sig-line">Signature, Name, Designation &amp; Date</div>
          </div>`
          )
          .join('')}
      </div>

      ${fmt.footer_note ? `<div style="margin-top:10px;font-size:10px;border-top:1px dashed #666;padding-top:6px;">${escapeHtml(fmt.footer_note)}</div>` : ''}
    </div>
  `;
}

export function buildExpenseSanctionPrintHtml(config, expense, printFormats = null) {
  if (!expense || !['SANCTIONED_HEAD', 'RECOMMENDED_BY_HEAD'].includes(expense.status)) {
    throw new Error('Printable Sanction / Recommendation voucher is generated after Agency Head approval or recommendation.');
  }
  const amt = Number(expense.amount_inr || 0);
  const isRec = amt > HEAD_SANCTION_LIMIT_INR || expense.status === 'RECOMMENDED_BY_HEAD';
  const fmtKey = isRec ? 'RECOMMEND_ABOVE_5000' : 'SANCTION_UPTO_5000';
  const fmt = {
    ...DEFAULT_AGENCY_PRINT_FORMATS[fmtKey],
    ...(printFormats?.[fmtKey] || {}),
  };
  const catLabel = EXPENSE_CATEGORIES[expense.category] || expense.category || 'Expense';
  const fundingLabel = formatExpenseFundingLabel(expense);

  const tokenValues = {
    AMOUNT: formatInr(amt),
    CATEGORY: catLabel,
    DESCRIPTION: expense.description || '',
    VOUCHER: expense.bill_voucher_no || 'N/A',
    DATE: formatIstDate(expense.expense_date),
    FUNDING_SOURCE: fundingLabel,
    SANCTION_NO: expense.head_sanction_no || expense.expense_id,
    INITIATED_BY: expense.logged_by_name || 'Manager',
    VERIFIED_BY: expense.accounts_verified_name || 'Accounts Clerk',
    HEAD_NAME: expense.head_action_name || 'Agency Head',
  };

  const renderedBody = interpolateFormatTokens(fmt.body_notes_format, tokenValues);
  const cols = Array.isArray(fmt.table_columns) && fmt.table_columns.length === 5
    ? fmt.table_columns
    : ['Date', 'Voucher / Ref No', 'Particulars & Justification', 'Funding Head', 'Amount (₹)'];

  const sig1 = fmt.signatory_1_label || 'Initiated By — Manager';
  const sig2 = fmt.signatory_2_label || 'Cross-Verified By — Accounts Clerk';
  const sig3 = fmt.signatory_3_label || (isRec ? 'Recommended By — Agency Head' : 'Sanctioned — Agency Head (≤ ₹5,000)');
  const sig4 = isRec ? (fmt.signatory_4_label || 'SANCTIONED / NOT SANCTIONED — Higher Competent Authority') : '';

  return `
    <div class="print-sheet">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
        <div style="display:flex;align-items:center;gap:10px;">
          ${vitaranPrintEmblemSvg(40)}
          <div>
            <h2 style="margin:0;font-size:15px;">${escapeHtml(fmt.header_line_1 || `${config?.agencyName || 'Vitaran LPG Agency'} — ${isRec ? 'RECOMMENDATION PROFORMA' : 'SANCTION VOUCHER'}`)}</h2>
            <div style="font-size:10.5px;">${escapeHtml(fmt.header_line_2 || '')}</div>
          </div>
        </div>
        <div style="text-align:right;font-size:10.5px;">
          <strong>Form:</strong> ${escapeHtml(fmt.form_code || (isRec ? 'VITARAN/FIN/EXP-REC-02' : 'VITARAN/FIN/EXP-SANC-01'))} (v${Number(fmt.template_version || 1)} ${escapeHtml(fmt.approval_status || 'APPROVED')})<br/>
          <strong>Ref No:</strong> ${escapeHtml(expense.head_sanction_no || expense.expense_id)}<br/>
          <strong>SAP Code:</strong> ${escapeHtml(config?.sapCode || '000000')}<br/>
          <strong>Print Time (IST):</strong> ${formatIstDateTime(new Date().toISOString())}
        </div>
      </div>

      <div style="border:1.5px solid #000;padding:6px 9px;margin-bottom:8px;font-size:11.5px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
        <div><strong>Subject:</strong> ${escapeHtml(fmt.subject_prefix || (isRec ? 'RECOMMENDATION ABOVE ₹5,000' : 'EXPENDITURE SANCTION UP TO ₹5,000'))}</div>
        <div><strong>Classification:</strong> ${isRec ? 'EXCEEDS ₹5,000 Agency Head POWER — RECOMMENDED TO HIGHER AUTHORITY' : 'SANCTIONED BY Agency Head (UP TO ₹5,000)'}</div>
      </div>

      <p style="font-size:11px;margin:0 0 8px 0;">${escapeHtml(fmt.authority_clause || '')}</p>

      <table class="print-table" style="margin-bottom:10px;">
        <thead>
          <tr>
            <th>${escapeHtml(cols[0])}</th>
            <th>${escapeHtml(cols[1])}</th>
            <th>${escapeHtml(cols[2])}</th>
            <th>${escapeHtml(cols[3])}</th>
            <th style="text-align:right;">${escapeHtml(cols[4])}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>${formatIstDate(expense.expense_date)}</td>
            <td>${escapeHtml(expense.bill_voucher_no || '—')}</td>
            <td>
              <strong>${escapeHtml(catLabel)}</strong><br/>
              ${escapeHtml(expense.description || '')}
              ${expense.justification ? `<br/><span style="font-size:10px;">Justification: ${escapeHtml(expense.justification)}</span>` : ''}
            </td>
            <td>${escapeHtml(fundingLabel)}</td>
            <td style="text-align:right;font-weight:800;font-size:13px;">${formatInr(amt)}</td>
          </tr>
        </tbody>
      </table>

      <div style="border:1px solid #000;padding:8px 10px;font-size:11px;line-height:1.5;margin-bottom:10px;">
        ${renderEscapedMultiline(renderedBody)}
      </div>

      <div style="border:1px solid #000;padding:7px 9px;font-size:10.5px;margin-bottom:12px;">
        <strong>Digital Scrutiny &amp; 4-Stage Authorization Audit Trail:</strong><br/>
        1. <strong>Initiated (Manager):</strong> ${escapeHtml(expense.logged_by_name || '—')} @ ${formatIstDateTime(expense.created_at)}<br/>
        2. <strong>Cross-Verified (Accounts → Returned to Manager):</strong> ${escapeHtml(expense.accounts_verified_name || '—')} @ ${formatIstDateTime(expense.accounts_verified_at)} ${expense.accounts_remarks ? `— "${escapeHtml(expense.accounts_remarks)}"` : ''}<br/>
        3. <strong>Reviewed &amp; Forwarded (Manager → Agency Head):</strong> ${escapeHtml(expense.manager_forwarded_name || expense.logged_by_name || '—')} @ ${formatIstDateTime(expense.manager_forwarded_at || expense.accounts_verified_at)} ${expense.manager_forward_remarks ? `— "${escapeHtml(expense.manager_forward_remarks)}"` : ''}<br/>
        4. <strong>Agency Head Action (${isRec ? 'RECOMMENDED (> ₹5,000)' : 'SANCTIONED (≤ ₹5,000)'}):</strong> ${escapeHtml(expense.head_action_name || '—')} @ ${formatIstDateTime(expense.head_action_at)} ${expense.head_remarks ? `— "${escapeHtml(expense.head_remarks)}"` : ''}
      </div>

      ${
        isRec
          ? `<div style="border:1.5px solid #000;padding:8px 10px;font-size:11px;margin-bottom:12px;">
              <strong>COMPETENT HIGHER AUTHORITY DECISION (> ₹5,000):</strong>
              &nbsp;&nbsp;[ &nbsp; ] SANCTIONED &nbsp;&nbsp;&nbsp; [ &nbsp; ] RETURNED / NOT SANCTIONED
              <div style="margin-top:8px;">Remarks / Sanction Letter Ref: _______________________________________________________________</div>
            </div>`
          : ''
      }

      <div class="sig-grid" style="grid-template-columns:repeat(${isRec ? 4 : 3},1fr);margin-top:12px;">
        <div class="sig-box" style="min-height:80px;">
          <div><strong>${escapeHtml(sig1)}</strong><br/>${escapeHtml(expense.logged_by_name || '')}</div>
          <div class="sig-line">Physical Sign &amp; Date</div>
        </div>
        <div class="sig-box" style="min-height:80px;">
          <div><strong>${escapeHtml(sig2)}</strong><br/>${escapeHtml(expense.accounts_verified_name || '')}</div>
          <div class="sig-line">Physical Sign &amp; Date</div>
        </div>
        <div class="sig-box" style="min-height:80px;">
          <div><strong>${escapeHtml(sig3)}</strong><br/>${escapeHtml(expense.head_action_name || '')}</div>
          <div class="sig-line">${isRec ? 'Agency Head Recommendation Sign' : 'Agency Head Sanction Sign & Stamp'}</div>
        </div>
        ${
          isRec
            ? `<div class="sig-box" style="min-height:80px;">
                <div><strong>${escapeHtml(sig4)}</strong></div>
                <div class="sig-line">Higher Authority Sign &amp; Seal</div>
              </div>`
            : ''
        }
      </div>

      ${fmt.footer_note ? `<div style="margin-top:10px;font-size:10px;border-top:1px dashed #666;padding-top:6px;">${escapeHtml(fmt.footer_note)}</div>` : ''}
    </div>
  `;
}

export function openExpenseSanctionPreviewModal(config, expense, printFormats = null) {
  const html = buildExpenseSanctionPrintHtml(config, expense, printFormats);
  const isRec = Number(expense?.amount_inr || 0) > HEAD_SANCTION_LIMIT_INR || expense?.status === 'RECOMMENDED_BY_HEAD';
  const fmtKey = isRec ? 'RECOMMEND_ABOVE_5000' : 'SANCTION_UPTO_5000';
  const activeActor = getActiveShellUser();
  const canPrint = canPrintOrDownload(activeActor);
  const canSendPrint = canSendToSupervisorPrint(activeActor);
  const acctImg = expense?.accounts_approval_format_data_url ? sanitizeImageSrc(expense.accounts_approval_format_data_url) : null;
  const acctPdf =
    !acctImg &&
    typeof expense?.accounts_approval_format_data_url === 'string' &&
    expense.accounts_approval_format_data_url.length <= 500000 &&
    /^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/i.test(expense.accounts_approval_format_data_url)
      ? expense.accounts_approval_format_data_url
      : null;
  const hasAcctUpload = Boolean(acctImg || acctPdf || expense?.accounts_approval_format_path || expense?.accounts_approval_format_name);

  openModal(
    `${isRec ? 'Expenditure Recommendation (> ₹5,000)' : 'Expenditure Sanction (≤ ₹5,000)'} — ${expense.head_sanction_no || expense.expense_id}`,
    `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
        <span class="badge ${isRec ? 'badge-amber' : 'badge-green'}">${isRec ? 'Above ₹5,000 • Agency Head Recommended for Higher Authority' : 'Up to ₹5,000 • Sanctioned by Agency Head'}</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm btn-outline" id="btn-exp-share-format">${icon('printer', 14)} <span>Share / Fresh Format</span></button>
          ${
            canSendPrint
              ? `<button type="button" class="btn btn-sm btn-primary" id="btn-print-exp-sanction">${icon('printer', 14)} <span>${escapeHtml(printBtnLabel(activeActor, 'Print / Save A4 PDF', 'Send Order to Supervisor Print'))}</span></button>`
              : `<span class="badge badge-slate">Print / PDF: Operational Staff Only</span>`
          }
        </div>
      </div>
      ${
        hasAcctUpload
          ? `<div class="drawer-card" id="exp-sanction-acct-fmt-box" style="margin-bottom:8px;padding:8px 10px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                <strong style="font-size:12px;">Accounts Uploaded Expense Approval Format${expense.accounts_approval_format_name ? `: ${escapeHtml(expense.accounts_approval_format_name)}` : ''}</strong>
                <span class="badge badge-navy">Mandatory Accounts Enclosure</span>
              </div>
              ${acctImg ? `<img src="${escapeHtml(acctImg)}" style="max-width:100%;max-height:220px;border-radius:8px;border:1px solid var(--slate-300);" alt="Accounts Expense Approval Format" />` : ''}
              ${acctPdf ? `<div style="font-size:12px;color:var(--slate-600);">PDF enclosure attached (${escapeHtml(expense.accounts_approval_format_name || 'approval-format.pdf')}).${canPrint ? ` <a href="${escapeHtml(acctPdf)}" download="${escapeHtml(expense.accounts_approval_format_name || 'approval-format.pdf')}" class="btn btn-sm btn-outline" style="margin-left:6px;">Download PDF</a>` : ''}</div>` : ''}
              <div id="exp-sanction-acct-signed-mount"></div>
            </div>`
          : ''
      }
      <div style="max-height:72vh;overflow:auto;background:#fff;border:1px solid var(--slate-300);border-radius:8px;padding:8px;">
        ${html}
      </div>
    `,
    async (mBody) => {
      mBody.querySelector('#btn-print-exp-sanction')?.addEventListener('click', () =>
        triggerPrint(false, html, activeActor, {
          doc_key: `EXPENSE_ORDER:${expense.expense_id}`,
          doc_type: 'EXPENSE_ORDER',
          doc_title: `${isRec ? 'Recommendation (>₹5k)' : 'Sanction (≤₹5k)'} — ${expense.head_sanction_no || expense.description}`,
          doc_date: expense.expense_date || getIstToday(),
          folder_ref: 'Folder 9 — Expenditure Sanction File',
          skipPreviewModal: true,
        })
      );
      mBody.querySelector('#btn-exp-share-format')?.addEventListener('click', async () => {
        try {
          const [u, fmts] = await Promise.all([api.getCurrentUser(), api.listAgencyPrintFormats()]);
          openAgencyPrintFormatStudioModal(config, fmts, u, null, fmtKey);
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
      if (expense?.accounts_approval_format_path && !acctImg && !acctPdf) {
        const mount = mBody.querySelector('#exp-sanction-acct-signed-mount');
        if (mount) {
          try {
            const url = await api.getSignedDocUrl(expense.accounts_approval_format_path);
            const sImg = sanitizeImageSrc(url);
            const sHref = sanitizeSafeUrl(url);
            mount.innerHTML = `${
              sImg ? `<img src="${escapeHtml(sImg)}" style="max-width:100%;max-height:220px;border-radius:8px;margin-top:4px;" alt="Accounts Expense Approval Format" />` : ''
            }${
              canPrint && sHref
                ? `<a href="${escapeHtml(sHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline" style="margin-top:6px;">Open / Download Format</a>`
                : sHref
                ? `<span class="badge badge-slate" style="margin-top:4px;">Download restricted to Supervisor / Manager</span>`
                : ''
            }`;
          } catch {
            mount.innerHTML = `<span style="font-size:11.5px;color:var(--slate-600);">Stored path: ${escapeHtml(expense.accounts_approval_format_path)}</span>`;
          }
        }
      }
    }
  );
}

export async function openAccountsFormatPreviewModal(expense, viewerUser = null) {
  const actor = viewerUser || getActiveShellUser();
  const canDl = canPrintOrDownload(actor);
  const name = expense?.accounts_approval_format_name || 'Expense Approval Format';
  const dataUrl = expense?.accounts_approval_format_data_url || '';
  const imgSrc = dataUrl ? sanitizeImageSrc(dataUrl) : null;
  const pdfSrc =
    !imgSrc &&
    typeof dataUrl === 'string' &&
    dataUrl.length <= 500000 &&
    /^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/i.test(dataUrl)
      ? dataUrl
      : null;

  let bodyHtml = '';
  if (imgSrc) {
    bodyHtml = `<img src="${escapeHtml(imgSrc)}" style="max-width:100%;border-radius:10px;border:1px solid var(--slate-300);" alt="${escapeHtml(name)}" />`;
  } else if (pdfSrc) {
    bodyHtml = `
      <div class="alert-banner INFO" style="margin-bottom:8px;">
        <div>PDF Expense Approval Format: <strong>${escapeHtml(name)}</strong></div>
      </div>
      ${
        canDl
          ? `<a href="${escapeHtml(pdfSrc)}" download="${escapeHtml(name)}" class="btn btn-sm btn-primary">Download Approval Format PDF</a>`
          : `<span class="badge badge-slate">Download restricted to Supervisor / Manager</span>`
      }
    `;
  } else if (expense?.accounts_approval_format_path) {
    try {
      const url = await api.getSignedDocUrl(expense.accounts_approval_format_path);
      const sImg = sanitizeImageSrc(url);
      const sHref = sanitizeSafeUrl(url);
      bodyHtml = `${
        sImg ? `<img src="${escapeHtml(sImg)}" style="max-width:100%;border-radius:10px;margin-bottom:8px;" alt="${escapeHtml(name)}" />` : ''
      }${
        canDl && sHref
          ? `<a href="${escapeHtml(sHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline">Open / Download Approval Format</a>`
          : sHref
          ? `<span class="badge badge-slate">Download restricted to Supervisor / Manager</span>`
          : `<div class="alert-banner WARNING">Signed format URL is unavailable.</div>`
      }`;
    } catch (err) {
      bodyHtml = `<div class="alert-banner WARNING">${escapeHtml(err.message)}</div>`;
    }
  } else {
    bodyHtml = `<div class="alert-banner WARNING">No Accounts Expense Approval Format file attached yet.</div>`;
  }

  openModal(
    `Accounts Expense Approval Format — ${expense?.head_sanction_no || expense?.expense_id || ''}`,
    `
      <div style="font-size:12px;color:var(--slate-600);margin-bottom:8px;">
        Uploaded by <strong>${escapeHtml(expense?.accounts_verified_name || 'Accounts Clerk')}</strong> • File: <strong>${escapeHtml(name)}</strong>
      </div>
      ${bodyHtml}
    `
  );
}

export function buildDriverGatePassPrintHtml(config, trip, printFormats = null) {
  const fmt = {
    ...DEFAULT_AGENCY_PRINT_FORMATS.DRIVER_GATE_PASS,
    ...(printFormats?.DRIVER_GATE_PASS || {}),
  };
  const areasStr = Array.isArray(trip?.area_codes) && trip.area_codes.length ? trip.area_codes.join(', ') : 'Assigned';
  const expectedVal = formatInr(trip?.expected_invoice_value_inr || 0);
  return `
    <div class="print-sheet">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
        <div style="display:flex;align-items:center;gap:10px;">
          ${vitaranPrintEmblemSvg(38)}
          <div>
            <h2 style="margin:0;font-size:15px;">${escapeHtml(fmt.header_line_1 || 'Vitaran LPG Agency — DRIVER LOADING & GATE PASS')}</h2>
            <div style="font-size:10.5px;">${escapeHtml(fmt.header_line_2 || '')}</div>
          </div>
        </div>
        <div style="text-align:right;font-size:10.5px;">
          <strong>Form:</strong> ${escapeHtml(fmt.form_code || 'VITARAN/OPS/GATE-PASS-03')} (v${Number(fmt.template_version || 1)} ${escapeHtml(fmt.approval_status || 'APPROVED')})<br/>
          <strong>Ref No:</strong> ${escapeHtml(trip?.trip_id || 'PASS')}<br/>
          <strong>Print Time (IST):</strong> ${formatIstDateTime(new Date().toISOString())}
        </div>
      </div>
      <div style="border:1.5px solid #000;padding:6px 9px;margin-bottom:8px;font-size:11px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
        <div><strong>Driver:</strong> ${escapeHtml(trip?.driver_name || '—')} | <strong>Co-Driver:</strong> ${escapeHtml(trip?.co_driver_name || '—')}</div>
        <div><strong>Gate Out:</strong> ${trip?.godown_out_at ? formatIstDateTime(trip.godown_out_at) : 'Pending'} | <strong>Start Odo:</strong> ${escapeHtml(String(trip?.start_odometer_km ?? 'Pending'))} km</div>
      </div>
      <div style="border:1px solid #000;padding:6px 9px;margin-bottom:8px;font-size:10.5px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
        <div>
          <strong>Pre-Gate Inspection:</strong>
          [${trip?.gate_chk_driver_docs || trip?.gate_out_authorized_at ? '✓' : ' '}] Driver Documents &nbsp;|&nbsp;
          [${trip?.gate_chk_chain_secured || trip?.gate_out_authorized_at ? '✓' : ' '}] Loading Secured by Chain &nbsp;|&nbsp;
          [${trip?.gate_chk_vehicle_fit || trip?.gate_out_authorized_at ? '✓' : ' '}] Vehicle Fit
        </div>
        <div>
          <strong>Gate Pass Auth:</strong>
          ${
            trip?.gate_out_authorized_at
              ? `${escapeHtml(trip.gate_out_authorized_name || 'Authorized')} (${trip.gate_chk_mode === 'MANAGER_DIRECT_AUTO' ? 'Direct Approved by Manager' : 'Supervisor Stepwise Checked'}) · ${escapeHtml(formatIstDateTime(trip.gate_out_authorized_at))}`
              : 'Pending Authorization'
          }
        </div>
      </div>
      <table class="print-table" style="margin-bottom:10px;">
        <thead>
          <tr><th>Vehicle &amp; Area Codes</th><th>14.2 kg Filled</th><th>19 kg Filled</th><th>5 kg Filled</th><th>POS ID / Expected ₹</th></tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>${escapeHtml(trip?.vehicle_reg_no || '—')}</strong><br/>Areas: ${escapeHtml(areasStr)}</td>
            <td>${Number(trip?.filled_out_14kg ?? trip?.invoice_issued_14kg ?? 0)}</td>
            <td>${Number(trip?.filled_out_19kg ?? trip?.invoice_issued_19kg ?? 0)}</td>
            <td>${Number(trip?.filled_out_5kg ?? trip?.invoice_issued_5kg ?? 0)}</td>
            <td>${escapeHtml(trip?.pos_terminal_id || 'POS-01')}<br/><strong>${escapeHtml(expectedVal)}</strong></td>
          </tr>
        </tbody>
      </table>
      <div style="border:1px solid #000;padding:7px 9px;font-size:10.5px;margin-bottom:10px;">
        <strong>Return &amp; Reconciliation:</strong>
        Driver Loaded Ack: <strong>${escapeHtml(String(trip?.driver_loaded_confirmed ?? 'Pending'))}</strong> |
        Delivered: <strong>${escapeHtml(String(trip?.delivered_count ?? 'Pending'))}</strong> |
        Driver Undelivered: <strong>${escapeHtml(String(trip?.undelivered_count ?? 'Pending'))}</strong> |
        Godown Inward Physical Verify: <strong>${escapeHtml(String(trip?.godown_undelivered_filled_returned ?? 'Pending'))}</strong>
      </div>
      <div class="sig-grid" style="grid-template-columns:repeat(3,1fr);margin-top:12px;">
        <div class="sig-box" style="min-height:74px;"><div><strong>${escapeHtml(fmt.signatory_1_label || 'Godown Keeper')}</strong><br/>${escapeHtml(trip?.godown_out_name || '')}</div><div class="sig-line">Sign &amp; Time</div></div>
        <div class="sig-box" style="min-height:74px;"><div><strong>${escapeHtml(fmt.signatory_2_label || 'Supervisor / Manager')}</strong></div><div class="sig-line">Approval Sign</div></div>
        <div class="sig-box" style="min-height:74px;"><div><strong>${escapeHtml(fmt.signatory_3_label || 'Assigned Driver')}</strong><br/>${escapeHtml(trip?.driver_name || '')}</div><div class="sig-line">Driver Receipt Sign</div></div>
      </div>
      ${fmt.footer_note ? `<div style="margin-top:8px;font-size:10px;border-top:1px dashed #666;padding-top:5px;">${escapeHtml(fmt.footer_note)}</div>` : ''}
    </div>
  `;
}

export function openDailyRegistersPackModal(config, data = {}, printFormats = null, user = null) {
  const { trips = [], stockEntries = [], dss = null, eodSignoff = null, mismatches = [] } = data;
  const today = getIstToday();
  const fmt = { ...DEFAULT_AGENCY_PRINT_FORMATS.DAILY_CLOSING_REGISTERS, ...(printFormats?.DAILY_CLOSING_REGISTERS || {}) };
  const sumEntry = (arr, field) => arr.reduce((a, s) => a + Number(s?.[field] || 0), 0);
  const openRecs = stockEntries.filter((s) => s.entry_type === 'OPENING_STOCK' || s.entry_type === 'OPENING');
  const plantRecs = stockEntries.filter((s) => s.entry_type === 'PLANT_RECEIPT');

  const open14 = sumEntry(openRecs, 'filled_14kg');
  const open19 = sumEntry(openRecs, 'filled_19kg');
  const open5 = sumEntry(openRecs, 'filled_5kg');
  const plant14 = sumEntry(plantRecs, 'filled_14kg');
  const plant19 = sumEntry(plantRecs, 'filled_19kg');
  const plant5 = sumEntry(plantRecs, 'filled_5kg');
  const out14 = trips.reduce((a, t) => a + Number(t.filled_out_14kg || 0), 0);
  const out19 = trips.reduce((a, t) => a + Number(t.filled_out_19kg || 0), 0);
  const out5 = trips.reduce((a, t) => a + Number(t.filled_out_5kg || 0), 0);
  const retFilled = trips.reduce((a, t) => a + Number(t.godown_undelivered_filled_returned ?? t.undelivered_count ?? 0), 0);
  const empRet = trips.reduce((a, t) => a + Number(t.godown_empty_returned ?? t.driver_empty_returned ?? 0), 0);
  const delivTotal = trips.reduce((a, t) => a + Number(t.delivered_count || 0), 0);

  const close14 = Math.max(0, open14 + plant14 - out14 + retFilled);
  const close19 = Math.max(0, open19 + plant19 - out19);
  const close5 = Math.max(0, open5 + plant5 - out5);
  const closeTotal = close14 + close19 + close5;
  const netDigitalTotal = trips.reduce(
    (a, tr) => a + Number(tr.iocl_upi_inr || 0) + Number(tr.pos_machine_inr || 0) + Number(tr.prepaid_online_inr || 0),
    0
  );

  const html = `
    <div class="print-sheet">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
        <div style="display:flex;align-items:center;gap:10px;">
          ${vitaranPrintEmblemSvg(40)}
          <div>
            <h2 style="margin:0;font-size:14.5px;">${escapeHtml(config?.agencyName || 'Vitaran LPG Agency')} — DAILY OPERATIONS &amp; CLOSING REGISTER</h2>
            <div style="font-size:10.5px;">Consolidated Daily Cylinder Stock, Vehicle Delivery &amp; Cashless Sales Statement</div>
          </div>
        </div>
        <div style="text-align:right;font-size:10.5px;">
          <strong>Date:</strong> ${formatIstDate(today)}<br/>
          <strong>Print Time (IST):</strong> ${formatIstDateTime(new Date().toISOString())}<br/>
          <strong>Status:</strong> ${eodSignoff?.is_locked ? 'EOD Authenticated' : 'Provisional'}
        </div>
      </div>

      <h4 style="margin:6px 0 4px;font-size:11.5px;">1. DAILY CYLINDER STOCK SUMMARY (FILLED &amp; EMPTIES)</h4>
      <table class="print-table" style="margin-bottom:10px;">
        <thead>
          <tr><th>Cylinder Size</th><th>Opening</th><th>Plant Receipt</th><th>Issued Out</th><th>Returned Filled</th><th>Closing Filled</th><th>Empties Returned</th></tr>
        </thead>
        <tbody>
          <tr><td><strong>14.2 kg Domestic</strong></td><td>${open14}</td><td>${plant14}</td><td>${out14}</td><td>${retFilled}</td><td><strong>${close14}</strong></td><td rowspan="3" style="text-align:center;vertical-align:middle;"><strong>${empRet}</strong></td></tr>
          <tr><td><strong>19 kg Commercial</strong></td><td>${open19}</td><td>${plant19}</td><td>${out19}</td><td>0</td><td><strong>${close19}</strong></td></tr>
          <tr><td><strong>5 kg Mini</strong></td><td>${open5}</td><td>${plant5}</td><td>${out5}</td><td>0</td><td><strong>${close5}</strong></td></tr>
          <tr><th>Total</th><th>${open14 + open19 + open5}</th><th>${plant14 + plant19 + plant5}</th><th>${out14 + out19 + out5}</th><th>${retFilled}</th><th>${closeTotal}</th><th>${empRet}</th></tr>
        </tbody>
      </table>

      <h4 style="margin:8px 0 4px;font-size:11.5px;">2. VEHICLE &amp; DRIVER DELIVERY REGISTER</h4>
      <table class="print-table" style="margin-bottom:10px;">
        <thead><tr><th>Vehicle &amp; Driver</th><th>Out (14.2 / 19 / 5 kg)</th><th>Delivered / Returned</th><th>Godown Return Verified</th><th>Digital Collections (₹)</th></tr></thead>
        <tbody>
          ${
            trips.length
              ? trips.map((tr) => `<tr>
                  <td><strong>${escapeHtml(tr.vehicle_reg_no)}</strong> — ${escapeHtml(tr.driver_name || '—')}</td>
                  <td>${tr.filled_out_14kg || 0} / ${tr.filled_out_19kg || 0} / ${tr.filled_out_5kg || 0}</td>
                  <td>${tr.delivered_count ?? '—'} Deliv / ${tr.undelivered_count ?? '—'} Ret</td>
                  <td>${tr.godown_in_at ? `${tr.godown_undelivered_filled_returned ?? 0} Filled · Verified` : 'Pending Inward'}</td>
                  <td>${formatInr(Number(tr.iocl_upi_inr || 0) + Number(tr.pos_machine_inr || 0) + Number(tr.prepaid_online_inr || 0))}</td>
                </tr>`).join('')
              : `<tr><td colspan="5">No delivery trips logged for ${formatIstDate(today)}.</td></tr>`
          }
        </tbody>
      </table>

      <h4 style="margin:8px 0 4px;font-size:11.5px;">3. DAILY SALES &amp; CLOSING SUMMARY</h4>
      <table class="print-table" style="margin-bottom:10px;">
        <tbody>
          <tr>
            <th>Total Delivered</th><td><strong>${delivTotal} cylinders</strong></td>
            <th>Gross Digital Sales</th><td><strong>${formatInr(dss?.gross_sales_inr || netDigitalTotal)}</strong> (₹0 Cash)</td>
          </tr>
          <tr>
            <th>Discrepancies Logged</th><td>${mismatches.length}</td>
            <th>Daily Authentication</th><td>${escapeHtml(eodSignoff?.authenticated_name || 'Pending Manager EOD Lock')}</td>
          </tr>
        </tbody>
      </table>

      <div class="sig-grid" style="grid-template-columns:repeat(4,1fr);margin-top:12px;">
        <div class="sig-box" style="min-height:72px;"><div><strong>${escapeHtml(fmt.signatory_1_label)}</strong></div><div class="sig-line">Sign &amp; Date</div></div>
        <div class="sig-box" style="min-height:72px;"><div><strong>${escapeHtml(fmt.signatory_2_label)}</strong></div><div class="sig-line">Sign &amp; Date</div></div>
        <div class="sig-box" style="min-height:72px;"><div><strong>${escapeHtml(fmt.signatory_3_label)}</strong></div><div class="sig-line">Manager Sign &amp; Seal</div></div>
        <div class="sig-box" style="min-height:72px;"><div><strong>${escapeHtml(fmt.signatory_4_label || 'Agency Head')}</strong></div><div class="sig-line">Agency Head Sign &amp; Seal</div></div>
      </div>
    </div>
  `;

  openModal(
    `Daily Operations & Closing Register — ${formatIstDate(today)}`,
    `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
        <span class="badge badge-navy">Daily Closing Summary • Stock, Deliveries &amp; Digital Sales</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${canCustomizePrintFormats(user) ? `<button type="button" class="btn btn-sm btn-outline" id="btn-pack-share-fmt">${icon('printer', 14)} <span>Share / Fresh Format</span></button>` : ''}
          ${
            canSendToSupervisorPrint(user || getActiveShellUser())
              ? `<button type="button" class="btn btn-sm btn-primary" id="btn-pack-print-now">${icon('printer', 14)} <span>${escapeHtml(printBtnLabel(user || getActiveShellUser(), 'Print Daily Register (A4)', 'Send Daily Register to Supervisor Print'))}</span></button>`
              : `<span class="badge badge-slate">Print: Operational Staff Only</span>`
          }
        </div>
      </div>
      <div style="max-height:72vh;overflow:auto;background:#fff;border:1px solid var(--slate-300);border-radius:8px;padding:8px;">${html}</div>
    `,
    (mBody) => {
      const act = user || getActiveShellUser();
      mBody.querySelector('#btn-pack-print-now')?.addEventListener('click', () =>
        triggerPrint(false, html, act, {
          doc_key: `DAILY_REGISTERS_PACK:${today}`,
          doc_type: 'DAILY_CLOSING_REGISTERS',
          doc_title: `Daily Operations & Closing Register (${today})`,
          doc_date: today,
          folder_ref: 'Daily Closing Register',
          skipPreviewModal: true,
        })
      );
      mBody.querySelector('#btn-pack-share-fmt')?.addEventListener('click', () => {
        openAgencyPrintFormatStudioModal(config, printFormats, user, null, 'DAILY_CLOSING_REGISTERS');
      });
    }
  );
}

export function openAgencyPrintFormatStudioModal(
  config,
  printFormats,
  user,
  onSaved,
  initialKey = 'SANCTION_UPTO_5000'
) {
  const formats = {
    ...JSON.parse(JSON.stringify(DEFAULT_AGENCY_PRINT_FORMATS)),
    ...(printFormats || {}),
  };
  let selectedKey = formats[initialKey] ? initialKey : 'SANCTION_UPTO_5000';
  let draftMap = JSON.parse(JSON.stringify(formats));
  let extractMsg = '';

  const FORMAT_OPTIONS = [
    ['SANCTION_UPTO_5000', '1. Expenditure Sanction Order (≤ ₹5,000 Agency Head Power)'],
    ['RECOMMEND_ABOVE_5000', '2. Expenditure Recommendation Proforma (> ₹5,000 Higher Auth)'],
    ['DSS_2PAGE', '3. 2-Page Daily Sales Summary (DSS)'],
    ['IOCL_RECEIPT_CHECK', '4. IOCL Plant Stock Receipt Sequential Check Report'],
    ['MONTHLY_ATTENDANCE', '5. Monthly Staff Attendance Register (P / L / A)'],
    ['DRIVER_GATE_PASS', '6. Driver Loading Sheet & Gate Pass'],
    ['DAILY_CLOSING_REGISTERS', '7. Consolidated Daily Closing Registers & 9-Folder Pack'],
    ['CUSTOM_AGENCY_FORM', '8. Other / Custom Station Format'],
  ];

  const isFormatApprover = canApprovePrintFormats(user);
  const canPrintBlank = canSendToSupervisorPrint(user);
  const formatApproverRoleLabel = (r) => (r === 'SHIFT_SUPERVISOR' ? 'Supervisor' : r === 'OPS_MANAGER' ? 'Manager' : ROLE_META[r]?.short || r || '');

  openModal(
    'Print Format Studio (Share / Fresh Template • Supervisor / Manager Approval)',
    '<div id="apf-studio-wrap"></div>',
    (mBody, close) => {
      const wrap = mBody.querySelector('#apf-studio-wrap');

      const renderStudio = () => {
        const storedRec = formats[selectedKey] || DEFAULT_AGENCY_PRINT_FORMATS[selectedKey];
        const draftSource =
          draftMap[selectedKey]?.draft_payload && typeof draftMap[selectedKey].draft_payload === 'object'
            ? { ...draftMap[selectedKey], ...draftMap[selectedKey].draft_payload }
            : draftMap[selectedKey] || DEFAULT_AGENCY_PRINT_FORMATS[selectedKey];
        const cur = draftSource;
        const safeSample = cur.sample_photo_data_url ? sanitizeImageSrc(cur.sample_photo_data_url) : null;
        const apvStatus = storedRec.approval_status || 'APPROVED';
        const tplVer = Number(storedRec.template_version ?? 1);
        const hist = Array.isArray(storedRec.approval_history) ? storedRec.approval_history : [];
        const hasPendingDraft = apvStatus === 'PENDING_MANAGER_APPROVAL';
        const expiresAtLabel = storedRec.expires_at ? formatIstDateTime(storedRec.expires_at) : null;
        wrap.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
            <div style="font-size:12px;color:var(--slate-600);">
              Active User: <strong>${escapeHtml(user.full_name)}</strong> (${escapeHtml(ROLE_META[user.role]?.label || user.role)})
              ${
                storedRec.approved_by_name
                  ? `<br/>Last Approved By: <strong>${escapeHtml(storedRec.approved_by_name)}</strong> (${escapeHtml(formatApproverRoleLabel(storedRec.approved_by_role))})${storedRec.approved_at ? ` • <strong>${escapeHtml(formatIstDateTime(storedRec.approved_at))}</strong>` : ''}`
                  : ''
              }
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <span class="badge badge-navy">Live Version: v${tplVer}</span>
              <span class="badge ${apvStatus === 'APPROVED' ? 'badge-green' : apvStatus === 'PENDING_MANAGER_APPROVAL' ? 'badge-amber' : apvStatus === 'EXPIRED' || apvStatus === 'RETURNED' || apvStatus === 'REJECTED' ? 'badge-red' : 'badge-slate'}">${escapeHtml(apvStatus)}</span>
            </div>
          </div>

          <div class="alert-banner INFO" style="font-size:11.5px;padding:7px 10px;margin-bottom:10px;">
            <div><strong>Format Approval Policy (Supervisor / Manager • 2-Day Expiry):</strong> All format requests MUST be approved by <strong>Supervisor</strong> or <strong>Manager</strong> and remain visible to <strong>Agency Head &amp; Manager</strong> (who approved &amp; when). Unapproved requests expire automatically after <strong>2 days</strong>.</div>
          </div>

          ${
            apvStatus === 'EXPIRED'
              ? `<div class="alert-banner CRITICAL" style="font-size:12px;margin-bottom:10px;">
                  <div><strong>Request Expired (2-Day Timeout):</strong> The previous format change request expired after 2 days without Supervisor / Manager approval. Submit a fresh request below if still required.</div>
                </div>`
              : ''
          }

          ${
            hasPendingDraft
              ? `<div class="alert-banner WARNING" style="font-size:12px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                  <div>
                    <strong>Pending Format Request:</strong> By ${escapeHtml(storedRec.submitted_by_name || 'Staff')} (${escapeHtml(ROLE_META[storedRec.submitted_by_role]?.short || storedRec.submitted_by_role || 'Staff')})
                    ${expiresAtLabel ? ` • <strong>Expires: ${escapeHtml(expiresAtLabel)} (2-day limit)</strong>` : ''}
                    ${storedRec.approval_remarks ? `<br/>Note: "${escapeHtml(storedRec.approval_remarks)}"` : ''}
                  </div>
                  ${
                    isFormatApprover
                      ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                          <input class="input" id="apf-mgr-review-rem" style="min-height:32px;min-width:150px;" placeholder="Approval / return remarks" />
                          <button type="button" class="btn btn-sm btn-success" id="apf-btn-mgr-approve">Approve &amp; Activate (v${tplVer + 1})</button>
                          <button type="button" class="btn btn-sm btn-outline" id="apf-btn-mgr-return">Return Draft</button>
                          <button type="button" class="btn btn-sm btn-danger" id="apf-btn-mgr-reject">Reject</button>
                        </div>`
                      : `<span class="badge badge-amber">Awaiting Supervisor / Manager Approval</span>`
                  }
                </div>`
              : ''
          }

          <div class="form-row">
            <label class="form-label">Select Form / Template to Customize</label>
            <select class="input" id="apf-select-key">
              ${FORMAT_OPTIONS.map(([k, lbl]) => `<option value="${escapeHtml(k)}" ${k === selectedKey ? 'selected' : ''}>${escapeHtml(lbl)}</option>`).join('')}
            </select>
          </div>

          <div class="card" style="background:var(--slate-100);padding:12px;margin-bottom:10px;">
            <strong style="font-size:12.5px;">Photo of Sample Form → AI Blank Draft &amp; Share Format JSON</strong>
            <div style="font-size:11.5px;color:var(--slate-600);margin:4px 0 8px;">Snap a physical form photo (AI drafts structured fields only; never self-approves), share/copy JSON between Supervisor/Accounts/Manager, or import a shared format.</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <label class="btn btn-sm btn-outline" for="apf-photo-file" style="cursor:pointer;">
                ${icon('camera', 14)} <span>${safeSample ? 'Replace Sample Photo' : 'Upload / Snap Sample Photo'}</span>
              </label>
              <input id="apf-photo-file" type="file" accept="image/*" style="display:none;" />
              <button type="button" class="btn btn-sm btn-navy" id="apf-btn-ai-extract" ${safeSample ? '' : 'disabled'}>
                ${icon('zap', 14)} <span>Generate Blank Draft from Photo (AI)</span>
              </button>
              ${
                canPrintBlank
                  ? `<button type="button" class="btn btn-sm btn-outline" id="apf-btn-print-blank">
                      ${icon('printer', 14)} <span>Print Blank A4 Form</span>
                    </button>`
                  : ''
              }
              <button type="button" class="btn btn-sm btn-outline" id="apf-btn-copy-json">
                ${icon('receipt', 14)} <span>Copy / Share Format JSON</span>
              </button>
              <button type="button" class="btn btn-sm btn-outline" id="apf-btn-import-json-toggle">
                <span>Import Shared JSON</span>
              </button>
            </div>
            <div id="apf-import-json-wrap" style="display:none;margin-top:8px;">
              <textarea class="input" id="apf-import-json-txt" style="min-height:70px;font-size:11.5px;" placeholder="Paste shared VITARAN format JSON here..."></textarea>
              <button type="button" class="btn btn-sm btn-primary" id="apf-btn-import-apply" style="margin-top:6px;">Apply Imported Format Draft</button>
            </div>
            ${safeSample ? `<div style="margin-top:8px;"><img src="${escapeHtml(safeSample)}" class="photo-thumb" alt="Sample Form Preview" /></div>` : ''}
            ${extractMsg ? `<div class="alert-banner INFO" style="margin-top:8px;padding:7px 10px;font-size:11.5px;"><div>${escapeHtml(extractMsg)}</div></div>` : ''}
          </div>

          <form id="apf-edit-form">
            <div class="grid-2">
              <div class="form-row"><label class="form-label">Format Title *</label><input class="input" name="format_title" value="${escapeHtml(cur.format_title || '')}" required /></div>
              <div class="form-row"><label class="form-label">Form / Ref Code *</label><input class="input" name="form_code" value="${escapeHtml(cur.form_code || '')}" required /></div>
              <div class="form-row"><label class="form-label">Header Line 1 *</label><input class="input" name="header_line_1" value="${escapeHtml(cur.header_line_1 || '')}" required /></div>
              <div class="form-row"><label class="form-label">Header Line 2</label><input class="input" name="header_line_2" value="${escapeHtml(cur.header_line_2 || '')}" /></div>
            </div>
            <div class="grid-2">
              <div class="form-row"><label class="form-label">Subject Line Prefix</label><input class="input" name="subject_prefix" value="${escapeHtml(cur.subject_prefix || '')}" /></div>
              <div class="form-row"><label class="form-label">Table Columns (comma-separated, max 12)</label><input class="input" name="table_columns_csv" value="${escapeHtml((cur.table_columns || []).join(', '))}" /></div>
            </div>
            <div class="form-row">
              <label class="form-label">Authority / Preamble Clause</label>
              <input class="input" name="authority_clause" value="${escapeHtml(cur.authority_clause || '')}" />
            </div>
            <div class="form-row">
              <label class="form-label">Body Clauses / Blank Template Format Notes (Tokens: {{AMOUNT}}, {{CATEGORY}}, {{DESCRIPTION}}, {{VOUCHER}}, {{DATE}}, {{FUNDING_SOURCE}}, {{SANCTION_NO}})</label>
              <textarea class="input" name="body_notes_format" style="min-height:95px;font-size:12px;">${escapeHtml(cur.body_notes_format || '')}</textarea>
            </div>
            <div class="grid-2">
              <div class="form-row"><label class="form-label">Signatory Box 1</label><input class="input" name="signatory_1_label" value="${escapeHtml(cur.signatory_1_label || '')}" required /></div>
              <div class="form-row"><label class="form-label">Signatory Box 2</label><input class="input" name="signatory_2_label" value="${escapeHtml(cur.signatory_2_label || '')}" required /></div>
              <div class="form-row"><label class="form-label">Signatory Box 3</label><input class="input" name="signatory_3_label" value="${escapeHtml(cur.signatory_3_label || '')}" required /></div>
              <div class="form-row"><label class="form-label">Signatory Box 4 (Higher Auth for >₹5k)</label><input class="input" name="signatory_4_label" value="${escapeHtml(cur.signatory_4_label || '')}" /></div>
            </div>
            <div class="form-row">
              <label class="form-label">Footer Filing Instruction</label>
              <input class="input" name="footer_note" value="${escapeHtml(cur.footer_note || '')}" />
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;margin-top:8px;">
              ${isFormatApprover ? `<button type="button" class="btn btn-sm btn-outline" id="apf-btn-reset">Reset to Default</button>` : `<span class="badge badge-slate">Requires Supervisor / Manager Approval (Expires in 2 Days)</span>`}
              <button type="submit" class="btn btn-primary">${icon('check', 15)} <span>${isFormatApprover ? `Save &amp; Approve Template (v${tplVer + 1})` : 'Submit Format Request (2-Day Expiry — Supervisor/Manager Approval)'}</span></button>
            </div>
          </form>

          ${
            hist.length
              ? `<div style="margin-top:10px;font-size:11px;color:var(--slate-600);border-top:1px solid var(--slate-200);padding-top:6px;">
                  <strong>Version &amp; Approval History:</strong>
                  ${hist.slice(-5).reverse().map((h) => `v${Number(h.version || 1)} ${escapeHtml(h.action || '')} by ${escapeHtml(h.by_name || '')} (${escapeHtml(formatApproverRoleLabel(h.by_role))}) at ${formatIstDateTime(h.at)}`).join(' • ')}
                </div>`
              : ''
          }
        `;

        const readFormIntoDraft = () => {
          const formEl = wrap.querySelector('#apf-edit-form');
          if (!formEl) return draftMap[selectedKey];
          const fd = new FormData(formEl);
          const cols = String(fd.get('table_columns_csv') || '')
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean)
            .slice(0, 12);
          draftMap[selectedKey] = {
            ...draftMap[selectedKey],
            format_title: String(fd.get('format_title') || '').trim(),
            form_code: String(fd.get('form_code') || '').trim(),
            header_line_1: String(fd.get('header_line_1') || '').trim(),
            header_line_2: String(fd.get('header_line_2') || '').trim(),
            subject_prefix: String(fd.get('subject_prefix') || '').trim(),
            authority_clause: String(fd.get('authority_clause') || '').trim(),
            table_columns: cols.length ? cols : draftMap[selectedKey].table_columns,
            body_notes_format: String(fd.get('body_notes_format') || '').trim(),
            signatory_1_label: String(fd.get('signatory_1_label') || '').trim(),
            signatory_2_label: String(fd.get('signatory_2_label') || '').trim(),
            signatory_3_label: String(fd.get('signatory_3_label') || '').trim(),
            signatory_4_label: String(fd.get('signatory_4_label') || '').trim(),
            footer_note: String(fd.get('footer_note') || '').trim(),
          };
          return draftMap[selectedKey];
        };

        wrap.querySelector('#apf-select-key')?.addEventListener('change', (e) => {
          readFormIntoDraft();
          selectedKey = e.target.value;
          extractMsg = '';
          renderStudio();
        });

        wrap.querySelector('#apf-btn-copy-json')?.addEventListener('click', async () => {
          const curDraft = readFormIntoDraft();
          const { sample_photo_data_url: _omit, ...shareable } = curDraft;
          const jsonStr = JSON.stringify(shareable, null, 2);
          try {
            await navigator.clipboard?.writeText(jsonStr);
            showToast('Template JSON copied to clipboard for sharing!');
          } catch {
            extractMsg = 'Clipboard unavailable; select and copy from console/export.';
            renderStudio();
          }
        });

        wrap.querySelector('#apf-btn-import-json-toggle')?.addEventListener('click', () => {
          const box = wrap.querySelector('#apf-import-json-wrap');
          if (box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
        });

        wrap.querySelector('#apf-btn-import-apply')?.addEventListener('click', () => {
          const raw = wrap.querySelector('#apf-import-json-txt')?.value || '';
          try {
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid JSON object.');
            const safeKeys = [
              'format_title', 'form_code', 'header_line_1', 'header_line_2',
              'subject_prefix', 'authority_clause', 'table_columns', 'body_notes_format',
              'signatory_1_label', 'signatory_2_label', 'signatory_3_label', 'signatory_4_label', 'footer_note',
            ];
            const cleanPatch = {};
            safeKeys.forEach((k) => {
              if (k === 'table_columns' && Array.isArray(parsed[k])) {
                cleanPatch[k] = parsed[k].map((c) => String(c || '').replace(/[<>]/g, '').trim().slice(0, 60)).filter(Boolean).slice(0, 12);
              } else if (typeof parsed[k] === 'string') {
                cleanPatch[k] = parsed[k].replace(/[<>]/g, '').trim().slice(0, 2500);
              }
            });
            draftMap[selectedKey] = {
              ...draftMap[selectedKey],
              ...cleanPatch,
              format_key: selectedKey,
              extraction_source: 'IMPORTED_JSON_DRAFT',
            };
            extractMsg = 'Shared JSON loaded as DRAFT — review and save/submit for Manager approval.';
            showToast('Shared template JSON applied as Draft!');
            renderStudio();
          } catch (err) {
            showToast(`Import failed: ${err.message}`, 'err');
          }
        });

        wrap.querySelector('#apf-photo-file')?.addEventListener('change', async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          readFormIntoDraft();
          try {
            const compressed = await compressCameraImage(file, 'AGENCY PRINT FORMAT');
            draftMap[selectedKey].sample_photo_data_url = compressed.dataUrl;
            extractMsg = `Sample photo loaded (${compressed.sizeKb} KB). Click "Generate Blank Draft from Photo (AI)" to populate draft fields.`;
            renderStudio();
          } catch (err) {
            showToast(err.message, 'err');
          }
        });

        wrap.querySelector('#apf-btn-ai-extract')?.addEventListener('click', async () => {
          const curDraft = readFormIntoDraft();
          if (!curDraft.sample_photo_data_url) {
            showToast('Upload a sample photo first.', 'err');
            return;
          }
          const btn = wrap.querySelector('#apf-btn-ai-extract');
          if (btn) btn.disabled = true;
          try {
            const res = await api.extractPrintFormatFromPhoto(selectedKey, curDraft.sample_photo_data_url);
            if (res?.template) {
              draftMap[selectedKey] = {
                ...draftMap[selectedKey],
                ...res.template,
                format_key: selectedKey,
                sample_photo_data_url: curDraft.sample_photo_data_url,
                extraction_source: res.source || 'AI_DRAFT',
              };
            }
            extractMsg = `${res?.message || 'AI blank draft extracted.'} (Remains DRAFT until Manager approves.)`;
            showToast('AI blank draft ready — Manager approval required to activate!', 'info');
            renderStudio();
          } catch (err) {
            showToast(err.message, 'err');
          } finally {
            if (btn) btn.disabled = false;
          }
        });

        const handleMgrReview = async (act) => {
          const rem = wrap.querySelector('#apf-mgr-review-rem')?.value || '';
          try {
            const updated = await api.reviewAgencyPrintFormat(selectedKey, { action: act, remarks: rem });
            formats[selectedKey] = updated;
            draftMap[selectedKey] = JSON.parse(JSON.stringify(updated));
            showToast(act === 'APPROVE' ? `Template approved & activated (v${updated.template_version})!` : `Template draft marked ${act}.`);
            if (typeof onSaved === 'function') onSaved(updated);
            renderStudio();
          } catch (err) {
            showToast(err.message, 'err');
          }
        };
        wrap.querySelector('#apf-btn-mgr-approve')?.addEventListener('click', () => handleMgrReview('APPROVE'));
        wrap.querySelector('#apf-btn-mgr-return')?.addEventListener('click', () => handleMgrReview('RETURN'));
        wrap.querySelector('#apf-btn-mgr-reject')?.addEventListener('click', () => handleMgrReview('REJECT'));

        wrap.querySelector('#apf-btn-print-blank')?.addEventListener('click', () => {
          const curDraft = readFormIntoDraft();
          const html = buildBlankFormatPrintHtml(config, curDraft);
          triggerPrint(false, html, user, {
            doc_key: `BLANK_FORMAT:${selectedKey}:${getIstToday()}`,
            doc_type: 'PRINT_FORMAT_TEMPLATE',
            doc_title: `Blank Format — ${curDraft.format_title || selectedKey}`,
            doc_date: getIstToday(),
            folder_ref: 'Agency Standard Forms Folder',
            skipPreviewModal: true,
          });
        });

        wrap.querySelector('#apf-btn-reset')?.addEventListener('click', async () => {
          try {
            const resetRec = await api.saveAgencyPrintFormat(selectedKey, {}, true);
            formats[selectedKey] = resetRec;
            draftMap[selectedKey] = JSON.parse(JSON.stringify(resetRec));
            extractMsg = 'Format restored to approved default.';
            showToast('Print format restored to default.');
            renderStudio();
            if (typeof onSaved === 'function') onSaved(resetRec);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });

        wrap.querySelector('#apf-edit-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const curDraft = readFormIntoDraft();
          try {
            const saved = await api.saveAgencyPrintFormat(selectedKey, curDraft, false);
            formats[selectedKey] = saved;
            draftMap[selectedKey] = JSON.parse(JSON.stringify(saved));
            showToast(isFormatApprover ? `Approved & activated "${saved.format_title}" (v${saved.template_version})!` : 'Format request submitted (Supervisor / Manager approval within 2 days)!');
            if (typeof onSaved === 'function') onSaved(saved);
            close();
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      };

      renderStudio();
    }
  );
}

export function renderPrintFormatApprovalAuditCard(
  printFormats = {},
  {
    canReview = false,
    title = 'Print Formats — Supervisor / Manager Approvals & 2-Day Request Status',
  } = {}
) {
  const merged = {
    ...DEFAULT_AGENCY_PRINT_FORMATS,
    ...(printFormats || {}),
  };
  const roleLabel = (r) => (r === 'SHIFT_SUPERVISOR' ? 'Supervisor' : r === 'OPS_MANAGER' ? 'Manager' : ROLE_META[r]?.short || r || '—');
  const rows = Object.keys(DEFAULT_AGENCY_PRINT_FORMATS).map((k) => {
    const rec = merged[k] || DEFAULT_AGENCY_PRINT_FORMATS[k];
    const st = rec.approval_status || 'APPROVED';
    const hrsLeft =
      st === 'PENDING_MANAGER_APPROVAL' && rec.expires_at
        ? Math.max(0, Math.round((Date.parse(rec.expires_at) - Date.now()) / 3600000))
        : null;
    const statusBadge =
      st === 'APPROVED'
        ? 'badge-green'
        : st === 'PENDING_MANAGER_APPROVAL'
        ? 'badge-amber'
        : st === 'EXPIRED' || st === 'RETURNED' || st === 'REJECTED'
        ? 'badge-red'
        : 'badge-slate';
    return `
      <tr>
        <td><strong>${escapeHtml(rec.format_title || k)}</strong><br/><span style="font-size:11px;color:var(--slate-600);">${escapeHtml(rec.form_code || k)}</span></td>
        <td><span class="badge ${statusBadge}">${escapeHtml(st === 'PENDING_MANAGER_APPROVAL' && hrsLeft !== null ? `PENDING (${hrsLeft}h left)` : st)}</span><br/><span style="font-size:11px;">v${Number(rec.template_version ?? 1)}</span></td>
        <td>${rec.approved_by_name ? `<strong>${escapeHtml(rec.approved_by_name)}</strong><br/><span class="badge badge-navy">${escapeHtml(roleLabel(rec.approved_by_role))}</span>` : '<span style="font-size:11px;color:var(--slate-600);">Default / Pending</span>'}</td>
        <td>${rec.approved_at ? escapeHtml(formatIstDateTime(rec.approved_at)) : '—'}</td>
        <td>${
          st === 'PENDING_MANAGER_APPROVAL'
            ? `Req by <strong>${escapeHtml(rec.submitted_by_name || 'Staff')}</strong><br/><span style="font-size:11px;color:var(--amber-700);">Expires: ${escapeHtml(formatIstDateTime(rec.expires_at || rec.submitted_at))}</span>`
            : st === 'EXPIRED'
            ? `<span style="font-size:11px;color:var(--red-700);">Expired (unapproved for &gt; 2 days)</span>`
            : rec.approval_remarks
            ? `<span style="font-size:11px;color:var(--slate-600);">${escapeHtml(rec.approval_remarks)}</span>`
            : '—'
        }</td>
        <td><button type="button" class="btn btn-sm btn-outline" data-open-fmt-key="${escapeHtml(k)}">${canReview && st === 'PENDING_MANAGER_APPROVAL' ? 'Review / Approve' : 'View Format'}</button></td>
      </tr>
    `;
  });
  return `
    <div class="card no-print" id="print-format-approval-audit-card" style="margin-top:14px;">
      <div class="card-header">
        <div>
          <h3 class="card-title">${icon('shield', 18)} <span>${escapeHtml(title)}</span></h3>
          <p class="card-subtitle">Formats must be approved by <strong>Supervisor</strong> or <strong>Manager</strong> and remain visible to Agency Head &amp; Manager (approver + IST timestamp). Unapproved requests expire in 2 days.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Format &amp; Code</th><th>Status &amp; Ver</th><th>Approved By</th><th>Approved When (IST)</th><th>Pending / Expiry (2d Limit)</th><th>Action</th></tr></thead>
          <tbody>${rows.join('')}</tbody>
        </table>
      </div>
    </div>
  `;
}
