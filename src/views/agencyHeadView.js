// ============================================================================
// TIER 2 — Agency Head (/head) · OPTION A ARCHITECTURE
// 1. Command Digest (Default Read-Only Operational Brief + Manager Reports)
// 2. Historical Stats (Attendance Fluctuation, East/West Load, Monthly Sales)
// 3. Agency Head Decisions (Isolated Tab for Mandatory Agency Head Sign-Offs + Agency Head Admin Tools:
//    Agency Head-Only RSP Pricing & Logo, Onboard Staff/Board Chair/Executive Director, Format Studio, Audit CSV)
// Stripped from /head: TodayScoresheet, ActiveUsersBoard, and IOCL Demand modal.
// ============================================================================
import { api } from '../lib/api.js';
import {
  DEFAULT_HEAD_CAPABILITIES,
  EXPENSE_CATEGORIES,
  HEAD_SANCTION_LIMIT_INR,
  ROLE_META,
  formatExpenseFundingLabel,
  getActiveViewRole,
} from '../data/areas.js';
import {
  downloadCsv,
  escapeHtml,
  formatInr,
  formatIstDate,
  formatIstDateTime,
  getIstDateOffset,
  getIstMonthRange,
  getIstToday,
  getManagerReportAlertStatus,
} from '../lib/crypto.js';
import { icon } from '../components/icons.js';
import { openModal, showToast } from '../components/layout.js';
import {
  bindAttentionStrip,
  renderActionCard,
  renderAttentionStrip,
  renderPageHeader,
  renderSubSegmentBar,
  resolveFocusState,
  setTopbarTitle,
} from '../components/flowKit.js';
import {
  bindExecHeadStatsEvents,
  computeStockSnapshot,
  isTripClosed,
  isTripInFlight,
  renderExecHeadStatsHtml,
  resolveOverdueComplianceDocs,
} from '../components/execStatsCharts.js';
import {
  bindAttendanceDonutBoard,
  bindVehicleFleetVisual,
  renderAttendanceDonutBoardHtml,
  renderVehicleFleetVisualHtml,
} from '../components/visualKit.js';
import { bindResetRequestsCard, openStaffOnboardingModal, renderResetRequestsCardHtml } from '../components/staffOnboarding.js';
import { bindEssentialDataTrackerCard, renderEssentialDataTrackerCardHtml } from '../components/essentialDataTracker.js';
import { openAgencyConfigEditorModal } from '../components/templateEditor.js';
import { openAgencyPrintFormatStudioModal, openAreasEditorModal, openExpenseSanctionPreviewModal, openViewManagerReportModal } from '../components/reportModal.js';
import { openOicReportReminderModal } from '../components/reportBuzzFlow.js';

const STORAGE_TAB_KEY = 'vitaran_head_tab';
const STORAGE_DSUB_KEY = 'vitaran_head_dsub';
const STORAGE_MONTH_KEY = 'vitaran_head_month';
const STORAGE_ZONE_KEY = 'vitaran_head_zone';

const VALID_TABS = ['digest', 'stats', 'decisions'];
const LEGACY_TAB_MAP = {
  today: 'digest',
  analytics: 'stats',
  monthend: 'decisions',
  team: 'decisions',
  pack: 'decisions',
};

const VALID_DSUBS = ['expenses', 'directives', 'monthend', 'governance'];
const LEGACY_MSUB_MAP = {
  expenses: 'expenses',
  eod_stock: 'monthend',
  attendance: 'monthend',
  compliance: 'governance',
};

function safeSessionGet(key, fallback = '') {
  try {
    return sessionStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function safeSessionSet(key, val) {
  try {
    sessionStorage.setItem(key, String(val));
  } catch {
    // ignore storage errors
  }
}

export async function renderAgencyHeadView(root, user, onNavigate) {
  const today = getIstToday();
  const todayMonth = today.slice(0, 7);
  const viewRole = getActiveViewRole(user);
  const isExecViewer = ['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(viewRole);

  // Resolve top-level tab gracefully (including legacy deep-links)
  const resolved = resolveFocusState(STORAGE_TAB_KEY, VALID_TABS, LEGACY_TAB_MAP);
  let activeTab = resolved.activeTab || 'digest';

  // Resolve Decisions sub-tab gracefully (consuming legacy vitaran_head_msub if set by alert deep-link)
  const legacyMsub = safeSessionGet('vitaran_head_msub', '');
  if (legacyMsub) {
    try {
      sessionStorage.removeItem('vitaran_head_msub');
    } catch {
      // ignore storage errors
    }
  }
  const rawDsub =
    legacyMsub && LEGACY_MSUB_MAP[legacyMsub]
      ? LEGACY_MSUB_MAP[legacyMsub]
      : safeSessionGet(STORAGE_DSUB_KEY, 'expenses');
  let decisionsSub = VALID_DSUBS.includes(rawDsub) ? rawDsub : 'expenses';

  let activeMonth = safeSessionGet(STORAGE_MONTH_KEY, todayMonth);
  if (!/^\d{4}-\d{2}$/.test(activeMonth) || activeMonth > todayMonth) activeMonth = todayMonth;

  let activeZone = safeSessionGet(STORAGE_ZONE_KEY, 'ALL').toUpperCase();
  if (!['ALL', 'EAST', 'WEST'].includes(activeZone)) activeZone = 'ALL';

  const range = getIstMonthRange(activeMonth) || getIstMonthRange(todayMonth);

  const [
    staff,
    vehicles,
    tripsMonth,
    tripsAllRecent,
    eodList,
    dssToday,
    dssListMonth,
    config,
    complianceSuite,
    directives,
    stockEntries,
    managerReports,
    attendanceData,
    attendanceTodayData,
    monthlyAttSignoffs,
    ioclAuditSchedules,
    cashAdvanceState,
    criticalMismatches,
    pendingResetReqs,
    surpriseChecksState,
    empTrainings,
    itSecurityLogs,
    reportSnoozes,
    padState,
    essentialState,
  ] = await Promise.all([
    api.listStaff().catch(() => []),
    api.listVehicles().catch(() => []),
    api.listTrips({ fromDate: range?.startDate, toDate: range?.endDate }).catch(() => []),
    api.listTrips({ fromDate: today, toDate: today }).catch(() => []),
    api.listEodSignoffs().catch(() => []),
    api.getDss(today).catch(() => null),
    api.listMonthlyDss(activeMonth).catch(() => []),
    api.getConfig(user).catch(() => ({})),
    api.listComplianceSuite().catch(() => ({ docs: [] })),
    api.listDirectives().catch(() => []),
    api.listStockEntries('ALL').catch(() => []),
    api.listManagerReports().catch(() => []),
    api.listAttendance(activeMonth, today).catch(() => ({ monthKey: activeMonth, records: [], monthlySummary: [] })),
    activeMonth === todayMonth ? Promise.resolve(null) : api.listAttendance(todayMonth, today).catch(() => ({ monthKey: todayMonth, records: [], monthlySummary: [] })),
    api.listMonthlyAttendanceSignoffs().catch(() => []),
    api.listIoclAuditSchedules().catch(() => []),
    api.listCashAdvanceState(user).catch(() => ({ expenses: [], requisitions: [] })),
    api.listCriticalMismatches().catch(() => []),
    api.listPendingResetRequests().catch(() => []),
    api.listSurpriseChecks().catch(() => ({ today, candidates: { MANAGER: [], SUPERVISOR: [] }, records: [] })),
    api.listEmployeeTrainingRecords().catch(() => []),
    api.listItSecurityLogs().catch(() => []),
    api.listReportSnoozes().catch(() => []),
    api.getPadState().catch(() => ({ initiated: false, currentBalanceInr: 0, isLow: false })),
    api.listEssentialDataStatus().catch(() => null),
  ]);

  // Shared Operational Computations
  const activeStaff = (staff || []).filter((s) => s.is_active !== false);
  const staffById = new Map((staff || []).map((s) => [s.user_id, s]));
  const opsSubordinates = activeStaff.filter((s) => !['AGENCY_HEAD', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(s.role));

  const effectiveTodayAttendance = attendanceTodayData || attendanceData;
  const attTodayRecs = (effectiveTodayAttendance?.records || []).filter((r) => String(r.attendance_date || '').slice(0, 10) === today);
  const presentCnt = attTodayRecs.filter((r) => r.status === 'PRESENT').length;
  const lateCnt = attTodayRecs.filter((r) => r.status === 'PRESENT_LATE' || r.status === 'LATE').length;
  const absentRecs = attTodayRecs.filter((r) => r.status === 'ABSENT');
  const absentNames = absentRecs
    .map((r) => staffById.get(r.user_id)?.full_name || r.full_name || r.staff_name || 'Staff')
    .filter(Boolean);

  const tripsToday = (tripsAllRecent || []).length
    ? tripsAllRecent.filter((t) => String(t.trip_date || '').slice(0, 10) === today)
    : (tripsMonth || []).filter((t) => String(t.trip_date || '').slice(0, 10) === today);
  const vehiclesOutCnt = tripsToday.filter(isTripInFlight).length;
  const vehiclesClosedCnt = tripsToday.filter(isTripClosed).length;
  const del14Today = tripsToday.reduce((s, t) => s + Number(t.filled_out_14kg ?? t.invoice_issued_14kg ?? 0), 0);
  const del19Today = tripsToday.reduce((s, t) => s + Number(t.filled_out_19kg ?? t.invoice_issued_19kg ?? 0), 0);
  const del5Today = tripsToday.reduce((s, t) => s + Number(t.filled_out_5kg ?? t.invoice_issued_5kg ?? 0), 0);
  const delTotalToday = tripsToday.reduce((s, t) => s + Number(t.delivered_count ?? (Number(t.filled_out_14kg || 0) + Number(t.filled_out_19kg || 0) + Number(t.filled_out_5kg || 0))), 0);

  const eodToday = (eodList || []).find((e) => e.stock_date === today) || null;
  const stockSnap = computeStockSnapshot(stockEntries, tripsToday, eodToday, today, config);
  const stock14 = stockSnap.full14;
  const stock19 = stockSnap.full19;
  const stock5 = stockSnap.full5;
  const isLowStock = stockSnap.isLow;
  const lowStockThreshold = Number(config?.minStock14kg ?? config?.lowStockThreshold ?? 20);

  const tripUpiToday = tripsToday.reduce((s, t) => s + Number(t.iocl_upi_inr || 0), 0);
  const tripPosToday = tripsToday.reduce((s, t) => s + Number(t.pos_machine_inr || 0), 0);
  const tripPrepaidToday = tripsToday.reduce((s, t) => s + Number(t.prepaid_online_inr || 0), 0);
  const liveSalesToday = Math.max(Number(dssToday?.gross_sales_inr || 0), tripUpiToday + tripPosToday + tripPrepaidToday);

  const todayMgrReps = (managerReports || []).filter((r) => String(r.report_date || '').slice(0, 10) === today);
  const repStatus = getManagerReportAlertStatus(todayMgrReps);
  const unackedReports = (managerReports || []).filter((r) => !r.head_acknowledged_at);

  // Pending counts across ONLY the 5 mandatory Agency Head sign-off pillars
  const expensesAll = cashAdvanceState?.expenses || [];
  const pendingOicExpenses = expensesAll.filter((e) => e.status === 'PENDING_HEAD');
  const pendingPolicyReqs = (directives || []).filter((d) => d.status === 'POLICY_CHANGE_REQUESTED');
  const pendingSnoozes = (reportSnoozes || []).filter((s) => s.status === 'PENDING_HEAD');
  const allSurpriseRecords = surpriseChecksState?.records || [];
  const mgrSurpriseToday = allSurpriseRecords.find((r) => r.check_date === today && r.target_domain === 'MANAGER') || null;
  const supSurpriseToday = allSurpriseRecords.find((r) => r.check_date === today && r.target_domain === 'SUPERVISOR') || null;
  const unackedSurprise = allSurpriseRecords.filter((r) => r.status === 'SUBMITTED_EOD' && !r.head_reviewed_at);

  const curMonthSignoff = (monthlyAttSignoffs || []).find((s) => s.month_key === attendanceData?.monthKey) || null;
  const lateFlagged = (attendanceData?.monthlySummary || []).filter((r) => r.flagged3Lates);
  const pendingEodMonth = (eodList || []).filter(
    (e) => String(e.stock_date || '').startsWith(today.slice(0, 7)) && Boolean(e.is_locked && e.authenticated_at) && !e.head_countersigned_at
  );

  const pendingNewStaff = activeStaff.filter((s) => s.head_approval_status === 'PENDING_HEAD_2D');
  const unackedTrainings = (empTrainings || []).filter((r) => !r.head_acknowledged_at);
  const unackedItSec = (itSecurityLogs || []).filter((l) => !l.head_reviewed_at);

  const expCount = pendingOicExpenses.length;
  const dirCount = pendingPolicyReqs.length + pendingSnoozes.length + unackedSurprise.length + (!mgrSurpriseToday ? 1 : 0) + (!supSurpriseToday ? 1 : 0);
  const monthCount = pendingEodMonth.length + lateFlagged.filter((r) => !r.head_override_status).length + (curMonthSignoff ? 0 : 1);
  const govCount =
    (!isExecViewer ? (pendingResetReqs || []).length : 0) +
    pendingNewStaff.length +
    unackedTrainings.length +
    unackedItSec.length +
    Number(essentialState?.day7Count || 0);
  const totalDecisionsCount = expCount + pendingPolicyReqs.length + pendingSnoozes.length + unackedSurprise.length + pendingEodMonth.length + pendingNewStaff.length + (!isExecViewer ? (pendingResetReqs || []).length : 0);

  const openMismatches = (criticalMismatches || []).filter((m) => m.status !== 'RESOLVED' && !m.resolved_at);
  const overdueCompliance = resolveOverdueComplianceDocs(complianceSuite);

  const openDirectiveModal = () => {
    openModal(
      'Issue Formal Directive to Manager / Team',
      `
        <form id="head-directive-form">
          <div class="form-row">
            <label class="form-label">Directive Title</label>
            <input class="input" name="title" placeholder="e.g., Audit Delivery Fleet Extinguishers" required maxlength="140" />
          </div>
          <div class="form-row">
            <label class="form-label">Context / Instructions</label>
            <textarea class="input" name="discussion_notes" rows="3" placeholder="Action details for Manager / Supervisors..." required maxlength="500"></textarea>
          </div>
          <div class="grid-2">
            <div class="form-row">
              <label class="form-label">Classification</label>
              <select class="input" name="directive_type" id="head-dir-type">
                <option value="TASK">TASK (Convert to Delegatable Daily Work)</option>
                <option value="POLICY_ONLY">POLICY_ONLY (Standing Rule / No Task)</option>
              </select>
            </div>
            <div class="form-row" id="head-dir-due-wrap">
              <label class="form-label">Target Completion Date</label>
              <input class="input" type="date" name="due_date" value="${getIstDateOffset(3)}" min="${today}" />
            </div>
          </div>
          <div class="form-row" id="head-dir-suggest-wrap">
            <label class="form-label" for="head-suggested-assignee">Suggested Delegate (Optional — Manager Assigns)</label>
            <select class="input" name="suggested_assignee_user_id" id="head-suggested-assignee">
              <option value="">— No Suggestion (Manager Decides) —</option>
              ${opsSubordinates
                .map((s) => `<option value="${escapeHtml(s.user_id)}">${escapeHtml(s.full_name)} (${escapeHtml(ROLE_META[s.role]?.short || s.role)})</option>`)
                .join('')}
            </select>
          </div>
          <button type="submit" class="btn btn-primary btn-block">Log Direction &amp; Send to Manager</button>
        </form>
      `,
      (mBody, close) => {
        const typeSel = mBody.querySelector('#head-dir-type');
        const dueWrap = mBody.querySelector('#head-dir-due-wrap');
        const sugWrap = mBody.querySelector('#head-dir-suggest-wrap');
        typeSel?.addEventListener('change', () => {
          if (dueWrap) dueWrap.style.display = typeSel.value === 'TASK' ? 'block' : 'none';
          if (sugWrap) sugWrap.style.display = typeSel.value === 'TASK' ? 'block' : 'none';
        });
        mBody.querySelector('#head-directive-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            await api.createDirective({
              title: fd.get('title'),
              discussion_notes: fd.get('discussion_notes'),
              directive_type: fd.get('directive_type'),
              due_date: fd.get('due_date'),
              suggested_assignee_user_id: fd.get('suggested_assignee_user_id') || null,
            });
            showToast('Directive logged & routed to Manager ✓');
            close();
            await renderAgencyHeadView(root, user, onNavigate);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      }
    );
  };

  const openOicExpenseReviewModal = (ex) => {
    const amt = Number(ex.amount_inr || 0);
    const over5k = amt > HEAD_SANCTION_LIMIT_INR;
    openModal(
      `${over5k ? 'Recommend Expense (> ₹5,000)' : 'Sanction Expense (≤ ₹5,000)'}`,
      `
        <div class="calm-section-div" style="margin-top:0;padding-top:0;border-top:none;">
          <div class="calm-between" style="margin-bottom:10px;">
            <div>
              <strong style="font-size:16px;">${formatInr(amt)}</strong> — ${escapeHtml(EXPENSE_CATEGORIES[ex.category] || ex.category)}
              <div class="calm-muted">${formatIstDate(ex.expense_date)} ${ex.bill_voucher_no ? `• Ref: ${escapeHtml(ex.bill_voucher_no)}` : ''}</div>
            </div>
            <span class="badge ${over5k ? 'badge-red' : 'badge-navy'}">${over5k ? '&gt; ₹5,000 Recommend' : '≤ ₹5,000 Agency Head Power'}</span>
          </div>
          <p style="font-size:13px;margin:0 0 10px;">${escapeHtml(ex.description || '')}</p>
          <div class="info-strip" style="margin-bottom:12px;">
            <span>Funding: <strong>${escapeHtml(formatExpenseFundingLabel(ex))}</strong></span>
            <span>Init: ${escapeHtml(ex.logged_by_name || 'Staff')} · Accts: ${escapeHtml(ex.accounts_verified_name || 'Pending')} · Mgr: ${escapeHtml(ex.manager_forwarded_name || 'Pending')}</span>
          </div>
          <div class="form-row">
            <label class="form-label" for="head-modal-exp-rem">${over5k ? 'Recommendation Remarks' : 'Sanction Remarks'}</label>
            <input class="input" id="head-modal-exp-rem" placeholder="${over5k ? 'Remarks for Higher Authority' : 'Sanction remarks (optional)'}" />
          </div>
          <div class="calm-row" style="justify-content:flex-end;">
            <button type="button" class="btn btn-sm btn-danger" id="head-modal-exp-rej">Decline</button>
            <button type="button" class="btn btn-sm ${over5k ? 'btn-primary' : 'btn-success'}" id="head-modal-exp-ok">
              ${over5k ? 'Recommend (&gt; ₹5,000) →' : 'Sanction (≤ ₹5,000)'}
            </button>
          </div>
        </div>
      `,
      (mBody, close) => {
        const runDecision = async (act) => {
          const rem = mBody.querySelector('#head-modal-exp-rem')?.value || '';
          try {
            const updated = await api.actionExpenseByOic(ex.expense_id, { action: act, remarks: rem });
            close();
            showToast(
              act === 'SANCTION'
                ? 'Expense SANCTIONED (≤ ₹5,000) — Printable A4 Voucher ready ✓'
                : act === 'RECOMMEND'
                ? 'Expense RECOMMENDED (> ₹5,000) — Printable Proforma ready ✓'
                : 'Expense declined.'
            );
            await renderAgencyHeadView(root, user, onNavigate);
            if (['SANCTIONED_HEAD', 'RECOMMENDED_BY_HEAD'].includes(updated?.status)) {
              openExpenseSanctionPreviewModal(config, updated, cashAdvanceState?.printFormats);
            }
          } catch (err) {
            showToast(err.message, 'err');
          }
        };
        mBody.querySelector('#head-modal-exp-ok')?.addEventListener('click', () => runDecision(over5k ? 'RECOMMEND' : 'SANCTION'));
        mBody.querySelector('#head-modal-exp-rej')?.addEventListener('click', () => runDecision('REJECT'));
      }
    );
  };

  const renderDomainSurpriseCard = (domKey, titleText, candidates, assignedRec) => `
    <div class="v-panel" style="padding:12px;">
      <div class="calm-between" style="margin-bottom:8px;">
        <strong style="font-size:13px;">${escapeHtml(titleText)}</strong>
        <span class="badge ${assignedRec?.status === 'REVIEWED_HEAD' ? 'badge-green' : assignedRec ? 'badge-navy' : 'badge-amber'}">
          ${escapeHtml(assignedRec ? assignedRec.status : 'AWAITING Agency Head PICK')}
        </span>
      </div>
      ${
        assignedRec
          ? `<div style="font-size:12.5px;display:flex;flex-direction:column;gap:6px;">
              <div><strong>Selected:</strong> ${escapeHtml(assignedRec.selected_check_title)}</div>
              ${assignedRec.head_note ? `<div class="calm-muted">Agency Head Note: ${escapeHtml(assignedRec.head_note)}</div>` : ''}
              ${
                assignedRec.findings_remarks
                  ? `<div style="padding:6px 8px;border-radius:6px;background:var(--v-bg-subtle);"><strong>EOD Findings (${escapeHtml(assignedRec.outcome || 'LOGGED')}):</strong> ${escapeHtml(assignedRec.findings_remarks)}</div>`
                  : `<div class="calm-muted">Awaiting EOD submission from ${domKey === 'MANAGER' ? 'Manager' : 'Supervisor'}.</div>`
              }
              ${
                assignedRec.status === 'SUBMITTED_EOD' && !assignedRec.head_reviewed_at && !isExecViewer
                  ? `<button type="button" class="btn btn-sm btn-primary" data-head-ack-surprise="${escapeHtml(assignedRec.check_id)}">Acknowledge Surprise Check EOD ✓</button>`
                  : ''
              }
            </div>`
          : !isExecViewer
          ? `<form class="head-surprise-approve-form" data-dom="${escapeHtml(domKey)}" style="display:flex;flex-direction:column;gap:6px;">
              ${(candidates || [])
                .map(
                  (cand, idx) => `
                  <label style="display:flex;align-items:flex-start;gap:8px;padding:6px 8px;border:1px solid var(--v-border);border-radius:6px;cursor:pointer;font-size:12px;">
                    <input type="radio" name="check_code" value="${escapeHtml(cand.code)}" ${idx === 0 ? 'checked' : ''} style="margin-top:2px;" />
                    <span>
                      <strong>${idx + 1}. ${escapeHtml(cand.title)}</strong>
                      <div class="calm-muted">${escapeHtml(cand.category || '')} · ${escapeHtml(cand.instructions || '')}</div>
                    </span>
                  </label>`
                )
                .join('')}
              <input class="input" name="head_note" placeholder="Optional instruction for today..." style="min-height:38px;font-size:12.5px;" />
              <button type="submit" class="btn btn-sm btn-primary">Approve Selected Check</button>
            </form>`
          : `<div class="calm-muted">Read-only view.</div>`
      }
    </div>
  `;

  const renderCommandDigestTab = () => {
    const exceptionItems = [];
    if (openMismatches.length) {
      exceptionItems.push({ id: 'exc-mm', severity: 'critical', label: `${openMismatches.length} Critical Corroboration Mismatch(es)`, meta: 'Action in Manager 4-Way Audit' });
    }
    if (isLowStock || padState?.isLow) {
      exceptionItems.push({
        id: 'exc-stk',
        severity: 'warn',
        label: `${isLowStock ? 'Low Physical Godown Stock' : ''}${isLowStock && padState?.isLow ? ' & ' : ''}${padState?.isLow ? 'IOCL PAD Below ₹3L' : ''}`,
        meta: `14.2kg: ${stock14 ?? '—'} · PAD: ${formatInr(padState?.currentBalanceInr || 0)}`,
      });
    }
    if (overdueCompliance.length) {
      exceptionItems.push({ id: 'exc-comp', severity: 'warn', label: `${overdueCompliance.length} Overdue Compliance Item(s)`, meta: 'Statutory / Safety follow-up' });
    }
    if (totalDecisionsCount > 0) {
      exceptionItems.push({
        id: 'exc-dec',
        severity: 'warn',
        label: `${totalDecisionsCount} Pending Agency Head Sign-Off Decision(s)`,
        meta: 'Open Agency Head Decisions tab',
        cta: 'Open Decisions →',
      });
    }

    return `
      <!-- Visual Attendance Donut + Dept Mini-Charts + Clickable 3W/2W Live Fleet -->
      ${renderAttendanceDonutBoardHtml({ staff, attendanceState: effectiveTodayAttendance, today })}
      ${renderVehicleFleetVisualHtml({
        vehicles,
        tripsToday,
        mode: 'head',
        stock14,
        stock5,
        lowThresh: lowStockThreshold,
      })}

      <div class="head-digest-grid" id="head-command-digest-grid">
        <div class="v-panel" style="padding:12px 14px;">
          <div class="calm-between" style="margin-bottom:6px;">
            <strong style="font-size:13.5px;">${icon('warehouse', 15)} Stock &amp; PAD</strong>
            <span class="badge ${isLowStock || padState?.isLow ? 'badge-red' : 'badge-green'}">${isLowStock ? 'STOCK LOW' : 'STOCK OK'}</span>
          </div>
          <div style="font-size:13px;font-weight:700;margin-bottom:3px;">
            14.2kg: <span class="mono">${stock14 ?? '—'}</span> · 5kg: <span class="mono">${stock5 ?? '—'}</span>
          </div>
          <div class="calm-muted">PAD: <strong class="mono">${padState?.initiated ? formatInr(padState.currentBalanceInr) : 'Not Set'}</strong> ${padState?.isLow ? '(Low <₹3L)' : ''}</div>
        </div>

        <div class="v-panel" style="padding:12px 14px;">
          <div class="calm-between" style="margin-bottom:6px;">
            <strong style="font-size:13.5px;">${icon('calculator', 15)} Cashless Sales</strong>
            <span class="badge badge-green">₹0 Cash</span>
          </div>
          <div style="font-size:18px;font-weight:800;margin-bottom:3px;" class="mono">${formatInr(liveSalesToday)}</div>
          <div class="calm-muted">
            UPI <span class="mono">${formatInr(dssToday ? dssToday.iocl_upi_total_inr : tripUpiToday)}</span> ·
            POS <span class="mono">${formatInr(dssToday ? dssToday.pos_total_inr : tripPosToday)}</span>
          </div>
        </div>
      </div>

      ${
        exceptionItems.length
          ? `<div style="margin-bottom:14px;">${renderAttentionStrip({
              id: 'head-exception-strip',
              title: 'Command Exceptions & Pending Reviews',
              items: exceptionItems,
            })}</div>`
          : `<div class="v-panel" style="padding:10px 14px;margin-bottom:14px;border-left:4px solid #16a34a;">
              <strong>All Clear:</strong> Zero critical corroboration mismatches, overdue audits, or low stock/PAD flags.
            </div>`
      }

      <!-- Read-Only Manager AM/PM Report Briefs (with Delegation status + Quick View / Ack) -->
      <div class="v-panel" id="head-digest-reports-card" style="padding:14px;">
        <div class="calm-between" style="margin-bottom:10px;">
          <div>
            <h3 class="card-title" style="font-size:14px;">${icon('mail', 16)} <span>Manager AM / PM Report Briefs</span></h3>
            <p class="card-subtitle">Daily 10:30 AM &amp; 17:30 PM reports (including delegated sub-tasks approved by Manager).</p>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <span class="badge ${repStatus.morningSubmitted ? 'badge-green' : repStatus.morningOverdue ? 'badge-red' : 'badge-amber'}">AM 10:30: ${repStatus.morningSubmitted ? 'Filed' : repStatus.morningOverdue ? 'Overdue' : 'Pending'}</span>
            ${
              !isExecViewer && !repStatus.morningSubmitted
                ? `<button type="button" class="btn btn-sm ${repStatus.morningOverdue ? 'btn-danger' : 'btn-outline'}" id="btn-head-buzz-morning">${icon('bell', 13)} <span>Remind AM Report</span></button>`
                : ''
            }
            <span class="badge ${repStatus.eveningSubmitted ? 'badge-green' : repStatus.eveningOverdue ? 'badge-red' : 'badge-amber'}">PM 17:30: ${repStatus.eveningSubmitted ? 'Filed' : repStatus.eveningOverdue ? 'Overdue' : 'Pending'}</span>
            ${
              !isExecViewer && !repStatus.eveningSubmitted
                ? `<button type="button" class="btn btn-sm ${repStatus.eveningOverdue ? 'btn-danger' : 'btn-outline'}" id="btn-head-buzz-evening">${icon('bell', 13)} <span>Remind PM Report</span></button>`
                : ''
            }
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:8px;">
          ${
            (managerReports || []).length
              ? (managerReports || [])
                  .slice(0, 6)
                  .map((rep) => {
                    const isAcked = Boolean(rep.head_acknowledged_at);
                    const viaTag = rep.completed_via === 'DELEGATION' ? ' · Done via Delegation' : '';
                    return renderActionCard({
                      title: `${formatIstDate(rep.report_date)} · ${rep.report_type || 'REPORT'} — ${rep.title || 'Manager Report'}`,
                      subtitle: (rep.summary_notes || '').slice(0, 140),
                      meta: `${isAcked ? `Acknowledged (${formatIstDateTime(rep.head_acknowledged_at)})` : 'Awaiting Agency Head Acknowledgement'}${viaTag}`,
                      tone: isAcked ? 'neutral' : 'warn',
                      actionHtml: `
                        <button type="button" class="btn btn-sm btn-outline" data-head-view-rep="${escapeHtml(rep.report_id)}">View Brief</button>
                        ${
                          !isAcked && !isExecViewer
                            ? `<button type="button" class="btn btn-sm btn-primary" data-head-ack-rep="${escapeHtml(rep.report_id)}">Acknowledge</button>`
                            : ''
                        }
                      `,
                    });
                  })
                  .join('')
              : `<div class="calm-muted">No Manager reports submitted yet today.</div>`
          }
        </div>
      </div>
    `;
  };

  const renderDecisionsTab = () => {
    const decSubBar = renderSubSegmentBar({
      dataAttr: 'data-head-dsub',
      activeKey: decisionsSub,
      items: [
        { key: 'expenses', label: '1. Expense Sanctions', badgeText: expCount || '', badgeClass: expCount ? 'badge-amber' : 'badge-slate' },
        { key: 'directives', label: '2. Directives & Checks', badgeText: dirCount || '', badgeClass: dirCount ? 'badge-amber' : 'badge-slate' },
        { key: 'monthend', label: '3. Month-End Sign-Offs', badgeText: monthCount || '', badgeClass: monthCount ? 'badge-amber' : 'badge-slate' },
        { key: 'governance', label: '4. Returns, Staff & Resets', badgeText: govCount || '', badgeClass: govCount ? 'badge-red' : 'badge-slate' },
      ],
    });

    let inner = '';

    if (decisionsSub === 'expenses') {
      inner = `
        <div class="v-panel" id="head-expense-sanctions-card" style="padding:14px;margin-bottom:12px;">
          <div class="calm-between" style="margin-bottom:10px;">
            <div>
              <h3 class="card-title" style="font-size:14px;">${icon('calculator', 16)} <span>Expense Sanctions (≤₹5,000 Sanction · &gt;₹5,000 Recommend)</span></h3>
              <p class="card-subtitle">Approve petty/agency expenses verified by Accounts &amp; forwarded by Manager.</p>
            </div>
            <span class="badge ${pendingOicExpenses.length ? 'badge-amber' : 'badge-green'}">${pendingOicExpenses.length} Pending</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${
              pendingOicExpenses.length
                ? pendingOicExpenses
                    .map((ex) => {
                      const over5k = Number(ex.amount_inr || 0) > HEAD_SANCTION_LIMIT_INR;
                      return renderActionCard({
                        title: `${formatInr(ex.amount_inr)} — ${EXPENSE_CATEGORIES[ex.category] || ex.category}`,
                        subtitle: ex.description || '',
                        meta: `${formatIstDate(ex.expense_date)} · ${formatExpenseFundingLabel(ex)} · Mgr: ${ex.manager_forwarded_name || 'Forwarded'}`,
                        tone: over5k ? 'critical' : 'warn',
                        badgeHtml: `<span class="badge ${over5k ? 'badge-red' : 'badge-navy'}">${over5k ? '>₹5k Recommend' : '≤₹5k Sanction'}</span>`,
                        actionHtml: !isExecViewer
                          ? `<button type="button" class="btn btn-sm btn-primary" data-head-review-exp="${escapeHtml(ex.expense_id)}">Review &amp; Decide</button>`
                          : '<span class="badge badge-slate">Read-Only</span>',
                      });
                    })
                    .join('')
                : `<div class="calm-muted">No pending expense sanctions from Manager right now.</div>`
            }
          </div>
        </div>

        <div class="v-panel" style="padding:14px;">
          <h4 style="margin:0 0 8px;font-size:13.5px;">Recent Decided Vouchers</h4>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${
              expensesAll.filter((e) => e.status !== 'PENDING_HEAD').length
                ? expensesAll
                    .filter((e) => e.status !== 'PENDING_HEAD')
                    .slice(0, 6)
                    .map((ex) =>
                      renderActionCard({
                        title: `${formatInr(ex.amount_inr)} — ${EXPENSE_CATEGORIES[ex.category] || ex.category}`,
                        meta: `${formatIstDate(ex.expense_date)} · ${ex.status}`,
                        badgeHtml: `<span class="badge ${['SANCTIONED_HEAD', 'RECOMMENDED_BY_HEAD'].includes(ex.status) ? 'badge-green' : 'badge-slate'}">${escapeHtml(ex.status)}</span>`,
                        actionHtml: ['SANCTIONED_HEAD', 'RECOMMENDED_BY_HEAD'].includes(ex.status)
                          ? `<button type="button" class="btn btn-sm btn-outline" data-head-view-voucher="${escapeHtml(ex.expense_id)}">Print Voucher</button>`
                          : '',
                      })
                    )
                    .join('')
                : `<div class="calm-muted">No decided expense vouchers yet.</div>`
            }
          </div>
        </div>
      `;
    } else if (decisionsSub === 'directives') {
      inner = `
        <div class="v-panel" style="padding:14px;margin-bottom:12px;">
          <div class="calm-between" style="margin-bottom:10px;">
            <div>
              <h3 class="card-title" style="font-size:14px;">${icon('fileText', 16)} <span>Issue Directive to Manager &amp; Resolve Policy Requests</span></h3>
              <p class="card-subtitle">Direct tasks to Manager (who delegates daily) and review policy reclassification requests.</p>
            </div>
            ${!isExecViewer ? `<button type="button" class="btn btn-sm btn-primary" id="btn-head-new-directive">+ Issue Directive</button>` : ''}
          </div>
          ${
            pendingPolicyReqs.length
              ? `<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:10px;">
                  ${pendingPolicyReqs
                    .map((d) =>
                      renderActionCard({
                        title: `Policy Reclassify Request: ${d.title}`,
                        meta: `Manager Reason: ${d.policy_change_reason || '—'}`,
                        tone: 'warn',
                        actionHtml: !isExecViewer
                          ? `<button type="button" class="btn btn-sm btn-primary" data-pol-approve="${escapeHtml(d.directive_id)}">Approve Policy Only</button>
                             <button type="button" class="btn btn-sm btn-outline" data-pol-keep="${escapeHtml(d.directive_id)}">Keep as Task</button>`
                          : '',
                      })
                    )
                    .join('')}
                </div>`
              : ''
          }
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${
              (directives || []).length
                ? (directives || [])
                    .slice(0, 6)
                    .map((d) =>
                      renderActionCard({
                        title: d.title,
                        subtitle: d.discussion_notes || '',
                        meta: `Type: ${d.directive_type}${d.manager_completion_remarks ? ` · EOD: ${d.manager_completion_remarks}` : ''}`,
                        badgeHtml: `<span class="badge ${['REPORTED_TO_HEAD', 'POLICY_ACTIVE'].includes(d.status) ? 'badge-green' : 'badge-slate'}">${escapeHtml(d.status)}</span>`,
                      })
                    )
                    .join('')
                : `<div class="calm-muted">No directives issued yet.</div>`
            }
          </div>
        </div>

        <div class="v-panel" id="head-surprise-checks-card" style="padding:14px;margin-bottom:12px;">
          <div class="calm-between" style="margin-bottom:10px;">
            <div>
              <h3 class="card-title" style="font-size:14px;">${icon('shield', 16)} <span>Daily IOCL Surprise Check Pick (${formatIstDate(today)})</span></h3>
              <p class="card-subtitle">Pick 1 surprise check per domain and acknowledge submitted EOD findings.</p>
            </div>
          </div>
          <div class="head-digest-grid" style="margin-bottom:0;">
            ${renderDomainSurpriseCard('MANAGER', 'Manager Domain', surpriseChecksState?.candidates?.MANAGER || [], mgrSurpriseToday)}
            ${renderDomainSurpriseCard('SUPERVISOR', 'Supervisor Domain', surpriseChecksState?.candidates?.SUPERVISOR || [], supSurpriseToday)}
          </div>
        </div>

        ${
          pendingSnoozes.length
            ? `<div class="v-panel" id="head-report-snooze-card" style="padding:14px;">
                <h3 class="card-title" style="font-size:14px;margin-bottom:8px;">${icon('clock', 16)} <span>Report Snooze / Exemption Requests (${pendingSnoozes.length})</span></h3>
                <div style="display:flex;flex-direction:column;gap:8px;">
                  ${pendingSnoozes
                    .map((s) => {
                      const sid = escapeHtml(s.snooze_id);
                      return `<div style="border:1px solid var(--v-border);border-radius:8px;padding:10px;">
                        <div class="calm-between" style="margin-bottom:4px;">
                          <strong>${escapeHtml(s.report_type)} · ${formatIstDate(s.target_date)}</strong>
                          <span class="badge badge-amber">${escapeHtml(s.requested_by_name || 'Manager')}</span>
                        </div>
                        <div style="font-size:12.5px;margin-bottom:8px;">${escapeHtml(s.reason || '')}</div>
                        ${
                          !isExecViewer
                            ? `<div style="display:flex;gap:6px;flex-wrap:wrap;">
                                <input class="input" id="head-snooze-rem-${sid}" value="Approved exemption per agency status; verified in gate log." style="flex:1;min-width:180px;min-height:38px;" />
                                <button type="button" class="btn btn-sm btn-primary" data-head-snooze-id="${sid}" data-dec="APPROVE">Approve</button>
                                <button type="button" class="btn btn-sm btn-outline" data-head-snooze-id="${sid}" data-dec="DECLINE">Decline</button>
                              </div>`
                            : ''
                        }
                      </div>`;
                    })
                    .join('')}
                </div>
              </div>`
            : ''
        }
      `;
    } else if (decisionsSub === 'monthend') {
      inner = `
        <div class="v-panel" id="head-attendance-card" style="padding:14px;margin-bottom:12px;">
          <div class="calm-between" style="margin-bottom:10px;">
            <div>
              <h3 class="card-title" style="font-size:14px;">${icon('checkSquare', 16)} <span>Month-End Attendance Muster Countersign (${escapeHtml(attendanceData?.monthKey || activeMonth)})</span></h3>
              <p class="card-subtitle">Consolidated muster verification and ≥3-late penalty override sign-off.</p>
            </div>
            ${
              curMonthSignoff
                ? `<span class="badge badge-green">Countersigned ${formatIstDate(curMonthSignoff.countersigned_at)}</span>`
                : !isExecViewer
                ? `<button type="button" class="btn btn-sm btn-primary" id="btn-head-countersign-att">Countersign Month Attendance ✓</button>`
                : `<span class="badge badge-amber">Pending Agency Head</span>`
            }
          </div>
          ${
            lateFlagged.length
              ? `<div style="display:flex;flex-direction:column;gap:8px;">
                  ${lateFlagged
                    .map((r) =>
                      renderActionCard({
                        title: `${r.full_name} (${ROLE_META[r.role]?.short || r.role}) — ${r.lateCount} Lates`,
                        meta: r.head_override_status ? `Decision: ${r.head_override_status}` : 'Awaiting 3-late penalty waiver or retain decision',
                        tone: r.head_override_status ? 'neutral' : 'warn',
                        actionHtml:
                          !r.head_override_status && !isExecViewer
                            ? `<button type="button" class="btn btn-sm btn-primary" data-head-late-override="${escapeHtml(r.user_id)}" data-dec="APPROVE">Override (Full Att)</button>
                               <button type="button" class="btn btn-sm btn-outline" data-head-late-override="${escapeHtml(r.user_id)}" data-dec="REJECT">Retain Penalty</button>`
                            : `<span class="badge badge-slate">${escapeHtml(r.head_override_status || 'Flagged')}</span>`,
                      })
                    )
                    .join('')}
                </div>`
              : `<div class="calm-muted">Zero staff flagged with ≥3 lates in ${escapeHtml(attendanceData?.monthKey || activeMonth)}.</div>`
          }
        </div>

        <div class="v-panel" id="head-eod-countersign-card" style="padding:14px;">
          <div class="calm-between" style="margin-bottom:10px;">
            <div>
              <h3 class="card-title" style="font-size:14px;">${icon('warehouse', 16)} <span>Month-End EOD Stock Certificate Countersigns</span></h3>
              <p class="card-subtitle">Consolidated sign-off of Manager-locked daily physical stock certificates.</p>
            </div>
            ${
              pendingEodMonth.length && !isExecViewer
                ? `<button type="button" class="btn btn-sm btn-primary" id="btn-head-eom-batch-sign">Batch Countersign (${pendingEodMonth.length})</button>`
                : `<span class="badge badge-green">${pendingEodMonth.length ? `${pendingEodMonth.length} Pending` : 'All Signed'}</span>`
            }
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${
              (eodList || []).length
                ? (eodList || [])
                    .slice(0, 10)
                    .map((e) => {
                      const canSignRow = Boolean(e.is_locked && e.authenticated_at) && !e.head_countersigned_at;
                      return renderActionCard({
                        title: `${formatIstDate(e.stock_date)} — Net Closing: ${e.net_closing_stock ?? '—'} cyl · Physical: ${e.physical_counted_total ?? '—'} cyl`,
                        subtitle: `Open: ${e.opening_filled_total ?? '—'} + Plant: ${e.plant_receipts_total ?? '—'} − Deliv: ${e.net_delivered_total ?? '—'}`,
                        meta: e.head_countersigned_at
                          ? `Countersigned by Agency Head (${formatIstDate(e.head_countersigned_at)})`
                          : e.is_locked && e.authenticated_at
                          ? `Authenticated by ${e.authenticated_by_name || 'Manager'} · Ready for Agency Head`
                          : 'Awaiting Manager Lock',
                        badgeHtml: `<span class="badge ${e.head_countersigned_at ? 'badge-green' : canSignRow ? 'badge-amber' : 'badge-slate'}">${e.head_countersigned_at ? 'SIGNED' : canSignRow ? 'READY' : 'OPEN'}</span>`,
                        actionHtml:
                          canSignRow && !isExecViewer
                            ? `<button type="button" class="btn btn-sm btn-primary" data-head-sign="${escapeHtml(e.stock_date)}">Countersign ✓</button>`
                            : '',
                      });
                    })
                    .join('')
                : `<div class="calm-muted">No EOD stock certificates recorded yet.</div>`
            }
          </div>
        </div>
      `;
    } else {
      inner = `
        <div id="head-essential-data-section" style="margin-bottom:12px;">
          ${essentialState ? renderEssentialDataTrackerCardHtml({ state: essentialState, viewRole }) : ''}
        </div>

        ${
          !isExecViewer
            ? `<div style="margin-bottom:12px;">${renderResetRequestsCardHtml(pendingResetReqs || [])}</div>`
            : ''
        }

        ${
          pendingNewStaff.length
            ? `<div class="v-panel" style="padding:14px;margin-bottom:12px;">
                <h3 class="card-title" style="font-size:14px;margin-bottom:8px;">${icon('users', 16)} <span>New Staff 2-Day Agency Head Approval (${pendingNewStaff.length})</span></h3>
                <div style="display:flex;flex-direction:column;gap:8px;">
                  ${pendingNewStaff
                    .map((st) =>
                      renderActionCard({
                        title: `${st.full_name} — ${ROLE_META[st.role]?.label || st.role}`,
                        meta: `Provisioned pending Agency Head 48-hour vetting`,
                        tone: 'warn',
                        actionHtml: !isExecViewer
                          ? `<button type="button" class="btn btn-sm btn-primary" data-head-staff-approve="${escapeHtml(st.user_id)}" data-dec="APPROVE">Approve Staff ✓</button>
                             <button type="button" class="btn btn-sm btn-danger" data-head-staff-approve="${escapeHtml(st.user_id)}" data-dec="REJECT">Reject</button>`
                          : '',
                      })
                    )
                    .join('')}
                </div>
              </div>`
            : ''
        }

        ${
          unackedTrainings.length || unackedItSec.length
            ? `<div class="v-panel" style="padding:14px;">
                <h3 class="card-title" style="font-size:14px;margin-bottom:8px;">${icon('book', 16)} <span>Training &amp; IT Security Agency Head Acknowledgements</span></h3>
                <div style="display:flex;flex-direction:column;gap:8px;">
                  ${unackedTrainings
                    .map((tr) =>
                      renderActionCard({
                        title: `Training: ${tr.training_topic} (${formatIstDate(tr.training_date)})`,
                        subtitle: `${tr.attendee_count || (tr.attendee_names || []).length} staff · Trainer: ${tr.trainer_name || 'Manager'}`,
                        tone: 'warn',
                        actionHtml: !isExecViewer
                          ? `<button type="button" class="btn btn-sm btn-primary" data-head-ack-training="${escapeHtml(tr.record_id)}">Acknowledge</button>`
                          : '',
                      })
                    )
                    .join('')}
                  ${unackedItSec
                    .map((l) =>
                      renderActionCard({
                        title: `IT Security: ${l.workstation_name} — ${l.profile_or_account}`,
                        subtitle: l.summary || '',
                        tone: 'warn',
                        actionHtml: !isExecViewer
                          ? `<button type="button" class="btn btn-sm btn-primary" data-head-ack-itsec="${escapeHtml(l.log_id)}">Acknowledge ✓</button>`
                          : '',
                      })
                    )
                    .join('')}
                </div>
              </div>`
            : ''
        }
        ${
          !isExecViewer
            ? (() => {
                const caps = { ...DEFAULT_HEAD_CAPABILITIES, ...(config?.headCapabilities || {}) };
                const execLeadership = activeStaff.filter((s) => ['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(s.role));
                return `<div class="v-panel" id="head-admin-tools-card" style="padding:14px;margin-top:12px;">
                  <div class="calm-between" style="margin-bottom:8px;">
                    <div>
                      <h3 class="card-title" style="font-size:14px;">${icon('settings', 16)} <span>Agency Head Agency Administration</span></h3>
                      <p class="card-subtitle">Indane RSP Pricing (Agency Head Only), Delivery Areas (Agency Head &amp; Manager), Board Chair/Executive Director &amp; Staff Onboarding, Print Formats &amp; Raw Audit Export. Agency Name/Icon &amp; Agency Head/Manager onboarding remain Platform Admin-only.</p>
                    </div>
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
                    <button type="button" class="btn btn-sm btn-primary" id="btn-head-cfg-rsp">${icon('settings', 14)} <span>Cylinder RSP &amp; Anti-Fraud Config</span></button>
                    ${
                      caps.cap_delivery_areas !== false
                        ? `<button type="button" class="btn btn-sm btn-outline" id="btn-head-delivery-areas">${icon('globe', 14)} <span>Delivery Areas (East / West)</span></button>`
                        : ''
                    }
                    ${
                      caps.cap_staff_lifecycle_admin !== false
                        ? `<button type="button" class="btn btn-sm btn-outline" id="btn-head-onboard-staff">${icon('users', 14)} <span>Onboard Staff / Board Chair / Executive Director</span></button>`
                        : ''
                    }
                    <button type="button" class="btn btn-sm btn-outline" id="btn-head-print-studio">${icon('printer', 14)} <span>Print Format Studio</span></button>
                    ${
                      caps.cap_raw_audit_export !== false
                        ? `<button type="button" class="btn btn-sm btn-outline" id="btn-head-export-audit">${icon('fileText', 14)} <span>Export Audit CSV</span></button>`
                        : ''
                    }
                  </div>
                  ${
                    caps.cap_staff_lifecycle_admin !== false && execLeadership.length
                      ? `<div style="border-top:1px solid var(--v-border);padding-top:10px;display:flex;flex-direction:column;gap:6px;">
                          <div style="font-size:12px;font-weight:700;color:var(--v-ink-secondary);">Executive Oversight Accounts (Agency Head Editable)</div>
                          ${execLeadership
                            .map((ex) =>
                              renderActionCard({
                                title: `${ex.full_name} — ${ROLE_META[ex.role]?.label || ex.role}`,
                                meta: ex.designation || 'Boardroom Read-Only Visibility',
                                actionHtml: `<button type="button" class="btn btn-sm btn-outline" data-head-edit-exec="${escapeHtml(ex.user_id)}">Edit ${escapeHtml(ROLE_META[ex.role]?.short || ex.role)}</button>`,
                              })
                            )
                            .join('')}
                        </div>`
                      : ''
                  }
                  ${
                    caps.cap_staff_lifecycle_admin !== false && activeStaff.some((s) => s.role_rank === 3)
                      ? `<details id="head-edit-staff-directory" style="border-top:1px solid var(--v-border);padding-top:10px;margin-top:8px;">
                          <summary style="cursor:pointer;font-size:12.5px;font-weight:700;color:var(--v-ink-secondary);">Operational Staff Directory — Edit Name / Details (${activeStaff.filter((s) => s.role_rank === 3).length}) ▾</summary>
                          <div style="display:flex;flex-direction:column;gap:6px;margin-top:8px;">
                            ${activeStaff
                              .filter((s) => s.role_rank === 3)
                              .map((st) =>
                                renderActionCard({
                                  title: `${st.full_name} — ${ROLE_META[st.pay_role || st.role]?.short || st.role}`,
                                  meta: `${st.mobile_no}${st.designation ? ` · ${st.designation}` : ''}`,
                                  actionHtml: `<button type="button" class="btn btn-sm btn-outline" data-head-edit-staff="${escapeHtml(st.user_id)}">Edit Name / Profile</button>`,
                                })
                              )
                              .join('')}
                          </div>
                        </details>`
                      : ''
                  }
                </div>`;
              })()
            : ''
        }
      `;
    }

    return `${decSubBar}${inner}`;
  };

  const renderPage = () => {
    const headerHtml = renderPageHeader({
      id: 'head-header',
      bayTag: 'TIER 2 · COMMAND BRIEF & DECISIONS',
      title: 'Agency Head Command',
      subtitle: 'Read-first operational digest, historical load charts & isolated mandatory sign-offs.',
      badges: [
        { text: totalDecisionsCount ? `${totalDecisionsCount} Pending Decisions` : 'All Signed Off', cls: totalDecisionsCount ? 'badge-amber' : 'badge-green' },
        { text: formatIstDate(today), cls: 'badge-slate' },
      ],
    });

    const mainTabBar = renderSubSegmentBar({
      dataAttr: 'data-head-tab',
      activeKey: activeTab,
      items: [
        { key: 'digest', label: 'Command Digest' },
        { key: 'stats', label: 'Historical Stats' },
        { key: 'decisions', label: 'Agency Head Decisions', badgeText: totalDecisionsCount || '', badgeClass: totalDecisionsCount ? 'badge-amber' : 'badge-green' },
      ],
    });

    let bodyHtml = '';
    if (activeTab === 'digest') {
      bodyHtml = renderCommandDigestTab();
    } else if (activeTab === 'stats') {
      bodyHtml = `<div id="head-stats-host">${renderExecHeadStatsHtml({
        attendanceState: attendanceData,
        trips: tripsMonth,
        dssList: dssListMonth,
        config,
        monthKey: activeMonth,
        activeZone,
      })}</div>`;
    } else {
      bodyHtml = renderDecisionsTab();
    }

    root.innerHTML = `${headerHtml}${mainTabBar}<div id="head-tab-body">${bodyHtml}</div>`;
    const oicTitleMap = {
      digest: 'Agency Head · Command Digest',
      stats: 'Agency Head · Historical Stats',
      decisions:
        decisionsSub === 'directives'
          ? 'Agency Head · Directives & Checks'
          : decisionsSub === 'monthend'
          ? 'Agency Head · Month-End Countersigns'
          : decisionsSub === 'governance'
          ? 'Agency Head · Governance & Admin'
          : 'Agency Head · Expense Sanctions',
    };
    setTopbarTitle(oicTitleMap[activeTab] || 'Agency Head');
    bindPageEvents();
  };

  const bindPageEvents = () => {
    root.querySelectorAll('[data-head-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-head-tab') || 'digest';
        safeSessionSet(STORAGE_TAB_KEY, activeTab);
        renderPage();
      });
    });

    root.querySelectorAll('[data-head-dsub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        decisionsSub = btn.getAttribute('data-head-dsub') || 'expenses';
        safeSessionSet(STORAGE_DSUB_KEY, decisionsSub);
        renderPage();
      });
    });

    if (activeTab === 'digest') {
      bindAttendanceDonutBoard(root);
      bindVehicleFleetVisual(root);
      bindAttentionStrip(root, {
        'exc-dec': () => {
          activeTab = 'decisions';
          safeSessionSet(STORAGE_TAB_KEY, 'decisions');
          renderPage();
        },
      });

      root.querySelector('#btn-head-buzz-morning')?.addEventListener('click', () => {
        openOicReportReminderModal({
          reportType: 'MORNING',
          staff: activeStaff,
          config,
          onSent: () => renderAgencyHeadView(root, user, onNavigate),
        });
      });

      root.querySelector('#btn-head-buzz-evening')?.addEventListener('click', () => {
        openOicReportReminderModal({
          reportType: 'EVENING',
          staff: activeStaff,
          config,
          onSent: () => renderAgencyHeadView(root, user, onNavigate),
        });
      });

      root.querySelectorAll('[data-head-view-rep]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const rep = (managerReports || []).find((r) => r.report_id === btn.getAttribute('data-head-view-rep'));
          if (rep) {
            openViewManagerReportModal({
              report: rep,
              config,
              canAcknowledge: !isExecViewer,
              onAcknowledged: () => renderAgencyHeadView(root, user, onNavigate),
            });
          }
        });
      });

      root.querySelectorAll('[data-head-ack-rep]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await api.acknowledgeManagerReport(btn.getAttribute('data-head-ack-rep'), 'Reviewed and approved by Agency Head.');
            showToast('Manager report acknowledged by Agency Head ✓');
            await renderAgencyHeadView(root, user, onNavigate);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });
    } else if (activeTab === 'stats') {
      const statsHost = root.querySelector('#head-stats-host');
      if (statsHost) {
        bindExecHeadStatsEvents(statsHost, {
          onZoneChange: (nextZone) => {
            activeZone = ['ALL', 'EAST', 'WEST'].includes(String(nextZone || '').toUpperCase()) ? String(nextZone).toUpperCase() : 'ALL';
            safeSessionSet(STORAGE_ZONE_KEY, activeZone);
            renderPage();
          },
          onMonthChange: async (nextMonth) => {
            safeSessionSet(STORAGE_MONTH_KEY, nextMonth);
            await renderAgencyHeadView(root, user, onNavigate);
          },
        });
      }
    } else {
      root.querySelectorAll('[data-head-review-exp]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ex = pendingOicExpenses.find((e) => e.expense_id === btn.getAttribute('data-head-review-exp'));
          if (ex) openOicExpenseReviewModal(ex);
        });
      });

      root.querySelectorAll('[data-head-view-voucher]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ex = expensesAll.find((e) => e.expense_id === btn.getAttribute('data-head-view-voucher'));
          if (ex) openExpenseSanctionPreviewModal(config, ex, cashAdvanceState?.printFormats);
        });
      });

      root.querySelector('#btn-head-new-directive')?.addEventListener('click', openDirectiveModal);

      root.querySelectorAll('[data-pol-approve]').forEach((b) => {
        b.addEventListener('click', async () => {
          try {
            await api.resolveDirectivePolicyChange(b.getAttribute('data-pol-approve'), true);
            showToast('Directive reclassified as Policy Only ✓');
            await renderAgencyHeadView(root, user, onNavigate);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      root.querySelectorAll('[data-pol-keep]').forEach((b) => {
        b.addEventListener('click', async () => {
          try {
            await api.resolveDirectivePolicyChange(b.getAttribute('data-pol-keep'), false);
            showToast('Directive kept as active Task.');
            await renderAgencyHeadView(root, user, onNavigate);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      root.querySelectorAll('.head-surprise-approve-form').forEach((frm) => {
        frm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const dom = frm.getAttribute('data-dom');
          const fd = new FormData(e.target);
          try {
            await api.approveDailySurpriseCheck({
              check_date: today,
              target_domain: dom,
              check_code: fd.get('check_code'),
              head_note: fd.get('head_note') || '',
            });
            showToast(`Daily IOCL surprise check approved for ${dom} ✓`);
            await renderAgencyHeadView(root, user, onNavigate);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      root.querySelectorAll('[data-head-ack-surprise]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await api.acknowledgeSurpriseCheckOic(btn.getAttribute('data-head-ack-surprise'));
            showToast('Surprise check EOD acknowledged ✓');
            await renderAgencyHeadView(root, user, onNavigate);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      root.querySelectorAll('[data-head-snooze-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const sid = btn.getAttribute('data-head-snooze-id');
          const dec = btn.getAttribute('data-dec') || 'APPROVE';
          const rem = root.querySelector(`#head-snooze-rem-${sid}`)?.value || (dec === 'APPROVE' ? 'Approved.' : 'Declined.');
          try {
            await api.resolveReportSnoozeOic(sid, dec, rem);
            showToast(dec === 'APPROVE' ? 'Report exemption approved ✓' : 'Report snooze declined.');
            await renderAgencyHeadView(root, user, onNavigate);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      root.querySelector('#btn-head-countersign-att')?.addEventListener('click', async () => {
        try {
          await api.countersignMonthlyAttendanceByOic(attendanceData.monthKey, 'Verified & countersigned by Agency Head.');
          showToast('Monthly Attendance Sheet countersigned by Agency Head ✓');
          await renderAgencyHeadView(root, user, onNavigate);
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      root.querySelectorAll('[data-head-late-override]').forEach((b) => {
        b.addEventListener('click', async () => {
          const uid = b.getAttribute('data-head-late-override');
          const dec = b.getAttribute('data-dec') || 'APPROVE';
          try {
            await api.resolveFullAttendanceOverrideOic(attendanceData.monthKey, uid, dec);
            showToast(dec === 'APPROVE' ? 'Full Attendance approved by Agency Head ✓' : '3-late penalty retained.');
            await renderAgencyHeadView(root, user, onNavigate);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      root.querySelectorAll('[data-head-sign]').forEach((b) => {
        b.addEventListener('click', async () => {
          try {
            await api.countersignEodByOic(b.getAttribute('data-head-sign'));
            showToast('EOD Stock Certificate countersigned by Agency Head ✓');
            await renderAgencyHeadView(root, user, onNavigate);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      root.querySelector('#btn-head-eom-batch-sign')?.addEventListener('click', async () => {
        const monthPrefix = today.slice(0, 7);
        const pendingMonth = (eodList || []).filter(
          (e) => String(e.stock_date || '').startsWith(monthPrefix) && Boolean(e.is_locked && e.authenticated_at) && !e.head_countersigned_at
        );
        if (!pendingMonth.length) {
          showToast('All locked EOD Certificates for this month are already countersigned ✓', 'info');
          return;
        }
        try {
          for (const rec of pendingMonth) {
            await api.countersignEodByOic(rec.stock_date);
          }
          showToast(`Countersigned ${pendingMonth.length} EOD Stock Certificate(s) ✓`);
          await renderAgencyHeadView(root, user, onNavigate);
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      root.querySelectorAll('[data-head-staff-approve]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const uid = btn.getAttribute('data-head-staff-approve');
          const dec = btn.getAttribute('data-dec') || 'APPROVE';
          try {
            await api.resolveNewStaffOicApproval(uid, dec);
            showToast(dec === 'APPROVE' ? 'New employee approved by Agency Head ✓' : 'Employee rejected.');
            await renderAgencyHeadView(root, user, onNavigate);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      root.querySelectorAll('[data-head-ack-training]').forEach((b) => {
        b.addEventListener('click', async () => {
          try {
            await api.acknowledgeEmployeeTrainingOic(b.getAttribute('data-head-ack-training'));
            showToast('Employee training acknowledged by Agency Head ✓');
            await renderAgencyHeadView(root, user, onNavigate);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      root.querySelectorAll('[data-head-ack-itsec]').forEach((b) => {
        b.addEventListener('click', async () => {
          try {
            await api.acknowledgeItSecurityOic(b.getAttribute('data-head-ack-itsec'), 'Reviewed & approved least-privilege IOCL/PC compliance.');
            showToast('IT Security record acknowledged by Agency Head ✓');
            await renderAgencyHeadView(root, user, onNavigate);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      if (essentialState) {
        bindEssentialDataTrackerCard(root, { onRefresh: () => renderAgencyHeadView(root, user, onNavigate) });
      }
      if (!isExecViewer) {
        bindResetRequestsCard(root, () => renderAgencyHeadView(root, user, onNavigate));
      }

      root.querySelector('#btn-head-cfg-rsp')?.addEventListener('click', () => {
        openAgencyConfigEditorModal(config, () => renderAgencyHeadView(root, user, onNavigate));
      });

      root.querySelector('#btn-head-delivery-areas')?.addEventListener('click', () => {
        openAreasEditorModal(config, () => renderAgencyHeadView(root, user, onNavigate), user);
      });

      root.querySelector('#btn-head-onboard-staff')?.addEventListener('click', async () => {
        try {
          const vehicles = await api.listVehicles();
          openStaffOnboardingModal(user, vehicles || [], null, () => renderAgencyHeadView(root, user, onNavigate));
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      root.querySelectorAll('[data-head-edit-exec], [data-head-edit-staff]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const uid = btn.getAttribute('data-head-edit-exec') || btn.getAttribute('data-head-edit-staff');
          const target = activeStaff.find((s) => s.user_id === uid);
          if (!target) return;
          try {
            const vehicles = await api.listVehicles();
            openStaffOnboardingModal(user, vehicles || [], target, () => renderAgencyHeadView(root, user, onNavigate));
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      root.querySelector('#btn-head-print-studio')?.addEventListener('click', () => {
        openAgencyPrintFormatStudioModal(config, cashAdvanceState?.printFormats, user, () => renderAgencyHeadView(root, user, onNavigate), 'SANCTION_UPTO_5000');
      });

      root.querySelector('#btn-head-export-audit')?.addEventListener('click', async () => {
        try {
          const logs = await api.listAuditLogs();
          downloadCsv(`vitaran-audit-${today}.csv`, logs || [], user);
          showToast(`Exported ${(logs || []).length} audit log row(s) ✓`);
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    }
  };

  renderPage();
}
