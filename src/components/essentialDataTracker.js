// ============================================================================
// 7-DAY ESSENTIAL DATA COMPLETION TRACKER & MULTI-TIER ESCALATION UI
// Supervisor monitors daily -> Day 5 Report to Manager (+ Reminder to all+Sup)
// -> Day 7 Report to Agency Head -> Agency Head returns 3d to Manager -> Manager 2d to Sup/Staff
// ============================================================================
import { api } from '../lib/api.js';
import { escapeHtml, formatIstDate } from '../lib/crypto.js';
import { icon } from './icons.js';
import { showToast } from './layout.js';

const STATUS_BADGE = {
  IN_PROGRESS: { text: 'Day 1–7 Monitoring', cls: 'badge-slate' },
  DAY5_REPORTED_MANAGER: { text: 'Day 5 → Reported to Mgr', cls: 'badge-amber' },
  DAY7_REPORTED_HEAD: { text: 'Day 7 → Escalated to Agency Head', cls: 'badge-red' },
  HEAD_RETURNED_3D: { text: 'Agency Head Returned (3d Deadline)', cls: 'badge-red' },
  MANAGER_DIRECTED_SUP_2D: { text: 'Mgr → Sup + Staff (2d Final)', cls: 'badge-red' },
  COMPLETED: { text: 'Completed ✓', cls: 'badge-green' },
};

export function renderSelfEssentialDataBannerHtml({ state, user, viewRole, actionLabel = 'Complete Now →', actionId = 'btn-ed-self-go' } = {}) {
  const row = (state?.rows || []).find((r) => r.user_id === user?.user_id && !r.isComplete);
  if (!row) return '';
  const isUrgent = ['DAY7_REPORTED_HEAD', 'HEAD_RETURNED_3D', 'MANAGER_DIRECTED_SUP_2D'].includes(row.status) || row.dayNumber >= 5;
  const deadlineNote =
    row.status === 'MANAGER_DIRECTED_SUP_2D'
      ? `Manager + Supervisor Final 2-Day Deadline (${formatIstDate(row.mgr_sup_due_date)})`
      : Number(row.day5_manager_reminder_count || 0) > 0
      ? `Manager Reminder Sent (${row.day5_manager_reminder_count}×) · Due Day 7 (${formatIstDate(row.due_date)})`
      : `Day ${row.dayNumber} of 7 · ${row.daysRemaining}d remaining (Due ${formatIstDate(row.due_date)})`;

  return `
    <div class="alert-banner ${isUrgent ? 'CRITICAL' : 'WARNING'} no-print" id="self-essential-data-banner" role="alert" style="margin-bottom:14px;">
      <div class="alert-banner-main">
        ${icon(isUrgent ? 'alert' : 'bell', 18)}
        <div>
          <strong>ESSENTIAL DATA DUE (${escapeHtml(row.role_short || viewRole)}):</strong>
          Pending: <strong>${row.missingLabels.map((m) => escapeHtml(m)).join(', ')}</strong>.
          <div style="font-size:12px;margin-top:2px;">${escapeHtml(deadlineNote)}</div>
        </div>
      </div>
      <button type="button" class="btn btn-sm ${isUrgent ? 'btn-danger' : 'btn-primary'}" id="${escapeHtml(actionId)}" style="min-height:42px;">
        ${escapeHtml(actionLabel)}
      </button>
    </div>
  `;
}

export function renderEssentialDataTrackerCardHtml({ state, viewRole } = {}) {
  if (!state) return '';
  const rows = state.rows || [];
  const incomplete = rows.filter((r) => !r.isComplete);
  const completedCount = rows.length - incomplete.length;
  const isSup = viewRole === 'SHIFT_SUPERVISOR';
  const isMgr = viewRole === 'OPS_MANAGER';
  const isAgencyHead = ['AGENCY_HEAD', 'SUPERADMIN'].includes(viewRole);
  if (!isSup && !isMgr && !isAgencyHead) return '';

  return `
    <div class="card" id="essential-data-tracker-card" style="margin-top:16px;">
      <div class="card-header" style="flex-wrap:wrap;gap:10px;">
        <div>
          <h3 class="card-title">${icon('clipboard', 17)} <span>7-Day Essential Role Data &amp; Escalation Monitor</span></h3>
          <p class="card-subtitle">Driver (Regn &amp; PUC), Godown Stock/Safety, Accounts PAD/Format, Billing Pockets/Baseline. Daily Supervisor follow-up → Day 5 Mgr → Day 7 Agency Head (3d return) → Sup (2d finish).</p>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <span class="badge ${incomplete.length ? 'badge-amber' : 'badge-green'}">${incomplete.length} Pending · ${completedCount}/${rows.length} Done</span>
          ${state.day5Count ? `<span class="badge badge-amber">${state.day5Count} Day 5+</span>` : ''}
          ${state.day7Count ? `<span class="badge badge-red">${state.day7Count} Day 7+</span>` : ''}
        </div>
      </div>

      ${
        rows.length === 0
          ? `<div class="calm-muted" style="padding:10px 0;">No active operational role accounts to track yet.</div>`
          : `<div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Staff &amp; Role</th>
                    <th>Day (7-Day Window)</th>
                    <th>Missing Essential Items</th>
                    <th>Escalation Stage &amp; Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows
                    .map((r) => {
                      const tid = escapeHtml(r.tracker_id);
                      const stMeta = STATUS_BADGE[r.status] || STATUS_BADGE.IN_PROGRESS;
                      const actions = [];
                      if (!r.isComplete) {
                        if ((isSup || isMgr) && r.status === 'IN_PROGRESS') {
                          actions.push(`<button type="button" class="btn btn-sm btn-outline" data-edt-act="REPORT_DAY5_MANAGER" data-edt-id="${tid}">Report Day 5 → Mgr</button>`);
                        }
                        if (isMgr && ['IN_PROGRESS', 'DAY5_REPORTED_MANAGER'].includes(r.status)) {
                          actions.push(`<button type="button" class="btn btn-sm btn-primary" data-edt-act="MANAGER_SEND_REMINDER" data-edt-id="${tid}">Send Reminder → All + Sup</button>`);
                        }
                        if ((isSup || isMgr) && !['DAY7_REPORTED_HEAD', 'HEAD_RETURNED_3D', 'MANAGER_DIRECTED_SUP_2D'].includes(r.status)) {
                          actions.push(`<button type="button" class="btn btn-sm btn-danger" data-edt-act="REPORT_DAY7_HEAD" data-edt-id="${tid}">Report Day 7 → Agency Head</button>`);
                        }
                        if (isAgencyHead && !['HEAD_RETURNED_3D', 'MANAGER_DIRECTED_SUP_2D'].includes(r.status)) {
                          actions.push(`<button type="button" class="btn btn-sm btn-danger" data-edt-act="HEAD_RETURN_3D" data-edt-id="${tid}">Return to Mgr (3d Deadline)</button>`);
                        }
                        if (isMgr && ['HEAD_RETURNED_3D', 'DAY7_REPORTED_HEAD', 'DAY5_REPORTED_MANAGER'].includes(r.status)) {
                          actions.push(`<button type="button" class="btn btn-sm btn-navy" data-edt-act="MANAGER_SEND_SUP_2D" data-edt-id="${tid}">Send to All + Sup (2d Complete)</button>`);
                        }
                      }
                      const metaParts = [];
                      if (r.day5_manager_reminder_count > 0) metaParts.push(`Mgr Reminders: ${r.day5_manager_reminder_count}×`);
                      if (r.head_return_due_date) metaParts.push(`Agency Head 3d Due: ${formatIstDate(r.head_return_due_date)}`);
                      if (r.mgr_sup_due_date) metaParts.push(`Sup 2d Due: ${formatIstDate(r.mgr_sup_due_date)}`);
                      return `<tr>
                        <td>
                          <strong>${escapeHtml(r.full_name)}</strong>
                          <div class="calm-muted">${escapeHtml(r.role_short)} · ${escapeHtml(r.mobile_no)}</div>
                        </td>
                        <td>
                          <strong>Day ${r.dayNumber} / 7</strong>
                          <div class="calm-muted">Due ${formatIstDate(r.due_date)}</div>
                        </td>
                        <td>
                          ${
                            r.isComplete
                              ? `<span class="badge badge-green">All Essential Data Filled ✓</span>`
                              : r.missingLabels.map((m) => `<span class="badge badge-amber" style="margin:2px 4px 2px 0;">${escapeHtml(m)}</span>`).join('')
                          }
                        </td>
                        <td>
                          <div style="margin-bottom:6px;">
                            <span class="badge ${stMeta.cls}">${escapeHtml(stMeta.text)}</span>
                            ${metaParts.length ? `<div class="calm-muted" style="margin-top:2px;">${escapeHtml(metaParts.join(' · '))}</div>` : ''}
                          </div>
                          ${
                            actions.length
                              ? `<div style="display:flex;gap:6px;flex-wrap:wrap;">${actions.join('')}</div>`
                              : ''
                          }
                        </td>
                      </tr>`;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    </div>
  `;
}

export function bindEssentialDataTrackerCard(container, { onRefresh } = {}) {
  if (!container) return;
  container.querySelectorAll('[data-edt-act]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const act = btn.getAttribute('data-edt-act');
      const id = btn.getAttribute('data-edt-id');
      btn.disabled = true;
      try {
        await api.actionEssentialDataTracker(id, { action: act });
        const msgMap = {
          REPORT_DAY5_MANAGER: 'Day 5 status reported to Manager ✓',
          MANAGER_SEND_REMINDER: 'Compliance reminder sent to concerned staff + Supervisor ✓',
          REPORT_DAY7_HEAD: 'Day 7 non-completion reported to Agency Head ✓',
          HEAD_RETURN_3D: 'Returned to Manager for completion within 3 days ✓',
          MANAGER_SEND_SUP_2D: 'Directed Supervisor + concerned staff to complete in 2 days ✓',
        };
        showToast(msgMap[act] || 'Escalation updated ✓');
        if (onRefresh) await onRefresh();
      } catch (err) {
        btn.disabled = false;
        showToast(err.message, 'err');
      }
    });
  });
}
