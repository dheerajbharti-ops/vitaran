// ============================================================================
// TIER 3 — EXECUTIVE (BOARD_CHAIR) & HIGH EXECUTIVE (Executive Director) VIEW
// Pure Read-Only Boardroom Scorecard + Historical Stats + Optional 30-Min
// Delayed Read-Only Manager Dashboard Snapshot (ZERO PII / ZERO Write Actions).
// ============================================================================
import { api } from '../lib/api.js';
import {
  escapeHtml,
  formatInr,
  formatIstDate,
  formatIstDateTime,
  getIstDateOffset,
  getIstMonthRange,
  getIstToday,
  getManagerReportAlertStatus,
} from '../lib/crypto.js';
import { getActiveViewRole } from '../data/areas.js';
import { setTopbarTitle } from '../components/flowKit.js';
import { icon } from '../components/icons.js';
import {
  bindExecRadialAttendance,
  renderExecRadialAttendanceHtml,
  renderVehicleFleetVisualHtml,
} from '../components/visualKit.js';
import {
  bindExecHeadStatsEvents,
  computeMonthlySalesSummary,
  computeStockSnapshot,
  isTripClosed,
  isTripInFlight,
  renderExecHeadStatsHtml,
  resolveNextIoclAudit,
  resolveOverdueComplianceDocs,
} from '../components/execStatsCharts.js';

const THIRTY_MIN_MS = 30 * 60 * 1000;

const STORAGE_MODE_KEY = 'vitaran_exec_mode';
const STORAGE_MONTH_KEY = 'vitaran_exec_month';
const STORAGE_ZONE_KEY = 'vitaran_exec_zone';

function safeSessionGet(key, fallback) {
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

function pickRecordTimestampMs(row) {
  if (!row || typeof row !== 'object') return null;
  const candidates = [
    row.updated_at,
    row.verified_at,
    row.godown_ic_at,
    row.sup_verified_at,
    row.mgr_authenticated_at,
    row.head_action_at,
    row.rejected_at,
    row.driver_started_at,
    row.head_reviewed_at,
    row.head_decided_at,
    row.head_countersigned_at,
    row.head_acknowledged_at,
    row.authenticated_at,
    row.corroborated_at,
    row.billing_in_at,
    row.godown_in_at,
    row.driver_submitted_at,
    row.godown_out_at,
    row.billing_out_at,
    row.manager_forwarded_at,
    row.accounts_verified_at,
    row.completed_at,
    row.submitted_at,
    row.marked_at,
    row.countersigned_at,
    row.closed_at,
    row.created_at,
  ];
  let latest = null;
  for (const c of candidates) {
    if (!c) continue;
    const ms = Date.parse(String(c));
    if (Number.isFinite(ms) && (latest === null || ms > latest)) {
      latest = ms;
    }
  }
  return latest;
}

/**
 * Filters records through a strict cutoff timestamp (default 30 minutes prior)
 * so Executive's "View Manager Dashboard" view never exposes live in-flight edits.
 */
export function buildDelayedSnapshotData(rawData = {}, cutoffMs = Date.now() - THIRTY_MIN_MS) {
  let withheldCount = 0;

  const filterList = (list = []) => {
    const kept = [];
    for (const item of Array.isArray(list) ? list : []) {
      const ts = pickRecordTimestampMs(item);
      if (ts !== null && ts > cutoffMs) {
        withheldCount += 1;
      } else {
        kept.push(item);
      }
    }
    return kept;
  };

  const rawAtt = rawData.attendanceState || {};
  const attRecords = filterList(rawAtt.records);
  const trips = filterList(rawData.trips);
  const stockEntries = filterList(rawData.stockEntries);
  const expenses = filterList(rawData.cashAdvance?.expenses);
  const requisitions = filterList(rawData.cashAdvance?.requisitions);
  const reportsToday = filterList(rawData.managerReportsToday);
  const godownChecklists = filterList(rawData.godownChecklists);
  const tasks = filterList(rawData.tasks);

  let dss = rawData.dss || null;
  if (dss) {
    const dssTs = pickRecordTimestampMs(dss);
    if (dssTs !== null && dssTs > cutoffMs) {
      withheldCount += 1;
      dss = null;
    }
  }

  let eodSignoff = rawData.eodSignoff || null;
  if (eodSignoff) {
    const eodTs = pickRecordTimestampMs(eodSignoff);
    if (eodTs !== null && eodTs > cutoffMs) {
      withheldCount += 1;
      eodSignoff = null;
    }
  }

  return {
    cutoffMs,
    cutoffIstLabel: formatIstDateTime(new Date(cutoffMs)),
    withheldCount,
    attendanceState: {
      ...rawAtt,
      records: attRecords,
    },
    trips,
    stockEntries,
    expenses,
    requisitions,
    reportsToday,
    godownChecklists,
    tasks,
    dss,
    eodSignoff,
  };
}

function buildDelayedManagerSnapshotHtml(snapshot, today, activeStaffCount, config = {}) {
  const snapTripsToday = snapshot.trips.filter((t) => String(t.trip_date || '').slice(0, 10) === today);
  const closedTrips = snapTripsToday.filter(isTripClosed).length;
  const openTrips = snapTripsToday.filter(isTripInFlight).length;
  const del14 = snapTripsToday.reduce((s, t) => s + Number(t.filled_out_14kg ?? t.invoice_issued_14kg ?? 0), 0);
  const del19 = snapTripsToday.reduce((s, t) => s + Number(t.filled_out_19kg ?? t.invoice_issued_19kg ?? 0), 0);
  const del5 = snapTripsToday.reduce((s, t) => s + Number(t.filled_out_5kg ?? t.invoice_issued_5kg ?? 0), 0);
  const totalSnapDeliv = snapTripsToday.reduce((s, t) => s + Number(t.delivered_count ?? (Number(t.filled_out_14kg || 0) + Number(t.filled_out_19kg || 0) + Number(t.filled_out_5kg || 0))), 0);

  const attToday = snapshot.attendanceState.records.filter((r) => String(r.attendance_date || '').slice(0, 10) === today);
  const pCount = attToday.filter((r) => r.status === 'PRESENT').length;
  const lCount = attToday.filter((r) => r.status === 'PRESENT_LATE' || r.status === 'LATE').length;
  const aCount = attToday.filter((r) => r.status === 'ABSENT').length;

  const todayTasks = snapshot.tasks.filter((t) => String(t.due_date || t.created_at || '').slice(0, 10) === today);
  const tasksDone = todayTasks.filter((t) => ['MANAGER_OK_FOR_EOD', 'REPORTED_TO_HEAD'].includes(t.status)).length;

  const snapStock = computeStockSnapshot(snapshot.stockEntries, snapTripsToday, snapshot.eodSignoff, today, config);
  const full14 = snapStock.full14;
  const full19 = snapStock.full19;
  const full5 = snapStock.full5;

  const eodLocked = Boolean(snapshot.eodSignoff?.is_locked && snapshot.eodSignoff?.authenticated_at);
  const low14 = snapStock.isLow;
  const pendingExpCount = snapshot.expenses.filter((e) => !['SANCTIONED_HEAD', 'RECOMMENDED_BY_HEAD', 'REJECTED'].includes(e.status)).length;
  const morningRep = snapshot.reportsToday.find((r) => r.report_type === 'MORNING');
  const eveningRep = snapshot.reportsToday.find((r) => r.report_type === 'EVENING');
  const godownToday = snapshot.godownChecklists.find((g) => String(g.check_date || g.created_at || '').slice(0, 10) === today);
  const snapLiveSales = Math.max(
    Number(snapshot.dss?.gross_sales_inr || 0),
    snapTripsToday.reduce((s, t) => s + Number(t.iocl_upi_inr || 0) + Number(t.pos_machine_inr || 0) + Number(t.prepaid_online_inr || 0), 0)
  );

  const fmtReportStatus = (rep, label) => {
    if (!rep) return `<span class="badge badge-amber">${label}: Not logged before cutoff</span>`;
    const via = rep.completed_via === 'DELEGATION' ? ' (Done via Delegation)' : '';
    return `<span class="badge badge-green">${label}: Submitted${escapeHtml(via)}</span>`;
  };

  return `
    <div class="exec-delayed-banner" id="exec-delayed-snapshot-banner" role="status">
      <div style="display:flex;align-items:center;gap:10px;min-width:0;">
        ${icon('clock', 18)}
        <div style="min-width:0;">
          <strong style="font-size:13.5px;">DELAYED OPERATIONAL SNAPSHOT (READ-ONLY · NOT LIVE)</strong>
          <div style="font-size:12px;color:var(--v-ink-secondary);">
            Snapshot cutoff: <strong class="mono">${escapeHtml(snapshot.cutoffIstLabel)}</strong> (~30 min lag) ·
            ${snapshot.withheldCount} live update(s) within last 30 mins withheld · Zero write controls or staff phone numbers exposed.
          </div>
        </div>
      </div>
      <span class="badge badge-amber">30-Min Delayed State</span>
    </div>

    <div class="head-digest-grid" id="exec-delayed-snapshot-grid">
      <div class="v-panel" style="padding:14px;">
        <h3 class="card-title" style="font-size:14px;margin-bottom:6px;">${icon('truck', 15)} <span>Fleet &amp; Trip Tallies (As of Cutoff)</span></h3>
        <div class="calm-metric-row">
          <div class="calm-metric-item"><span class="calm-metric-label">Total Trips</span><strong class="calm-metric-value mono">${snapTripsToday.length}</strong></div>
          <div class="calm-metric-item"><span class="calm-metric-label">In-Flight</span><strong class="calm-metric-value mono">${openTrips}</strong></div>
          <div class="calm-metric-item"><span class="calm-metric-label">Closed</span><strong class="calm-metric-value mono">${closedTrips}</strong></div>
          <div class="calm-metric-item"><span class="calm-metric-label">Delivered</span><strong class="calm-metric-value mono">${totalSnapDeliv} cyl</strong></div>
        </div>
        <div class="calm-muted" style="margin-top:8px;">Split: <span class="mono">${del14}</span> (14.2 kg) · <span class="mono">${del19}</span> (19 kg) · <span class="mono">${del5}</span> (5 kg)</div>
      </div>

      <div class="v-panel" style="padding:14px;">
        <h3 class="card-title" style="font-size:14px;margin-bottom:6px;">${icon('warehouse', 15)} <span>Stock, DSS &amp; Expense Posture</span></h3>
        <div class="calm-metric-row">
          <div class="calm-metric-item"><span class="calm-metric-label">14.2 kg Full</span><strong class="calm-metric-value mono">${full14 ?? '—'}</strong></div>
          <div class="calm-metric-item"><span class="calm-metric-label">19 / 5 kg Full</span><strong class="calm-metric-value mono">${full19 ?? '—'} / ${full5 ?? '—'}</strong></div>
          <div class="calm-metric-item"><span class="calm-metric-label">DSS Cashless</span><strong class="calm-metric-value mono">${snapLiveSales > 0 || snapshot.dss ? formatInr(snapLiveSales) : 'Pending'}</strong></div>
          <div class="calm-metric-item"><span class="calm-metric-label">Open Expenses</span><strong class="calm-metric-value mono">${pendingExpCount}</strong></div>
        </div>
        <div class="calm-muted" style="margin-top:8px;">
          Godown Stock Posture: <span class="badge ${low14 ? 'badge-red' : 'badge-green'}">${low14 ? 'LOW 14.2kg' : 'OK'}</span>
          · Manager EOD Lock: <span class="badge ${eodLocked ? 'badge-green' : 'badge-amber'}">${eodLocked ? 'Locked' : 'Open'}</span>
        </div>
      </div>

      <div class="v-panel" style="padding:14px;">
        <h3 class="card-title" style="font-size:14px;margin-bottom:6px;">${icon('users', 15)} <span>Muster &amp; Delegation Brief</span></h3>
        <div class="calm-metric-row">
          <div class="calm-metric-item"><span class="calm-metric-label">Active Roster</span><strong class="calm-metric-value mono">${activeStaffCount}</strong></div>
          <div class="calm-metric-item"><span class="calm-metric-label">Present</span><strong class="calm-metric-value mono">${pCount}</strong></div>
          <div class="calm-metric-item"><span class="calm-metric-label">Late</span><strong class="calm-metric-value mono">${lCount}</strong></div>
          <div class="calm-metric-item"><span class="calm-metric-label">Absent</span><strong class="calm-metric-value mono">${aCount}</strong></div>
        </div>
        <div class="calm-muted" style="margin-top:8px;">Daily Delegated Tasks (Cutoff): <strong class="mono">${tasksDone}/${todayTasks.length}</strong> completed.</div>
      </div>

      <div class="v-panel" style="padding:14px;">
        <h3 class="card-title" style="font-size:14px;margin-bottom:6px;">${icon('fileText', 15)} <span>Manager AM/PM Reports &amp; Godown Safety</span></h3>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">
          ${fmtReportStatus(morningRep, 'AM 10:30')}
          ${fmtReportStatus(eveningRep, 'PM 17:30')}
        </div>
        <div class="calm-muted">
          Godown Safety Check: <span class="badge ${godownToday ? 'badge-green' : 'badge-amber'}">${godownToday ? 'Logged' : 'Awaiting before cutoff'}</span>
        </div>
      </div>
    </div>
  `;
}

export async function renderExecutiveView(root, user, onNavigate) {
  const viewRole = getActiveViewRole(user);
  const isChairman = viewRole === 'BOARD_CHAIR';
  const today = getIstToday();
  const todayMonth = today.slice(0, 7);

  let currentMode = safeSessionGet(STORAGE_MODE_KEY, 'boardroom');
  if (!['boardroom', 'delayed_manager'].includes(currentMode)) currentMode = 'boardroom';

  let activeMonth = safeSessionGet(STORAGE_MONTH_KEY, todayMonth);
  if (!/^\d{4}-\d{2}$/.test(activeMonth) || activeMonth > todayMonth) activeMonth = todayMonth;

  let activeZone = safeSessionGet(STORAGE_ZONE_KEY, 'ALL').toUpperCase();
  if (!['ALL', 'EAST', 'WEST'].includes(activeZone)) activeZone = 'ALL';

  let execHistoryOpen = false;
  const range = getIstMonthRange(activeMonth) || getIstMonthRange(todayMonth);
  const todayMonthRange = getIstMonthRange(todayMonth);

  const [
    config,
    staffList,
    vehicles,
    attendanceState,
    attendanceTodayState,
    tripsMonth,
    tripsTodayMonthDirect,
    dssListMonth,
    dssListTodayMonthDirect,
    dssToday,
    eodSignoff,
    stockEntries,
    padState,
    cashAdvance,
    managerReportsToday,
    complianceSuite,
    criticalMismatches,
    directives,
    tasks,
    godownChecklists,
    ioclAudits,
  ] = await Promise.all([
    api.getConfig(user).catch(() => ({})),
    api.listStaff().catch(() => []),
    api.listVehicles().catch(() => []),
    api.listAttendance(activeMonth, today).catch(() => ({ records: [], monthlySummary: [] })),
    activeMonth === todayMonth ? Promise.resolve(null) : api.listAttendance(todayMonth, today).catch(() => ({ records: [], monthlySummary: [] })),
    api.listTrips({ fromDate: range?.startDate, toDate: range?.endDate }).catch(() => []),
    activeMonth === todayMonth ? Promise.resolve(null) : api.listTrips({ fromDate: todayMonthRange?.startDate, toDate: todayMonthRange?.endDate }).catch(() => []),
    api.listMonthlyDss(activeMonth).catch(() => []),
    activeMonth === todayMonth ? Promise.resolve(null) : api.listMonthlyDss(todayMonth).catch(() => []),
    api.getDss(today).catch(() => null),
    api.listEodSignoffs().then((rows) => (rows || []).find((r) => String(r.stock_date || '').slice(0, 10) === today) || null).catch(() => null),
    api.listStockEntries('ALL').catch(() => []),
    api.getPadState().catch(() => ({ initiated: false, currentBalanceInr: 0, isLow: false })),
    api.listCashAdvanceState(user).catch(() => ({ expenses: [], requisitions: [] })),
    api.listManagerReports(today).catch(() => []),
    api.listComplianceSuite().catch(() => ({ docs: [] })),
    api.listCriticalMismatches().catch(() => []),
    api.listDirectives().catch(() => []),
    api.listTasks().catch(() => []),
    api.listGodownChecklists().catch(() => []),
    api.listIoclAuditSchedules().catch(() => []),
  ]);

  const effectiveTodayAttendance = attendanceTodayState || attendanceState;
  const effectiveTodayMonthTrips = tripsTodayMonthDirect || tripsMonth || [];

  // Aggregate metrics (ZERO PII / phone numbers)
  const activeStaff = (staffList || []).filter((s) => s.active !== false && s.is_active !== false);
  const yestIso = getIstDateOffset(-1);
  const yestTrips = (effectiveTodayMonthTrips || []).filter((t) => String(t.trip_date || '').slice(0, 10) === yestIso);
  const yestDss = (dssListTodayMonthDirect || dssListMonth || []).find((d) => String(d.sales_date || d.dss_date || '').slice(0, 10) === yestIso);
  const yestSalesInr = Math.max(
    Number(yestDss?.gross_sales_inr || 0),
    yestTrips.reduce((s, t) => s + Number(t.iocl_upi_inr || 0) + Number(t.pos_machine_inr || 0) + Number(t.prepaid_online_inr || 0), 0),
    yestTrips.reduce((s, t) => s + Number(t.expected_invoice_value_inr || 0), 0)
  );
  const yestSold14 = yestTrips.reduce((s, t) => s + Number(t.delivered_count || 0), 0);
  const execContacts = activeStaff
    .filter((s) => ['AGENCY_HEAD', 'OPS_MANAGER'].includes(s.role))
    .map((s) => ({
      roleLabel: s.role === 'AGENCY_HEAD' ? 'Contact Agency Head' : 'Contact Manager',
      name: s.full_name || s.role,
      mobile: s.mobile_no || '',
    }));
  const attRecordsToday = (effectiveTodayAttendance?.records || []).filter((r) => String(r.attendance_date || '').slice(0, 10) === today);
  const presentToday = attRecordsToday.filter((r) => r.status === 'PRESENT').length;
  const lateToday = attRecordsToday.filter((r) => r.status === 'PRESENT_LATE' || r.status === 'LATE').length;
  const absentToday = attRecordsToday.filter((r) => r.status === 'ABSENT').length;
  const denomStaff = Math.max(activeStaff.length, attRecordsToday.length, 1);
  const attPct = attRecordsToday.length ? Math.round(((presentToday + lateToday) / denomStaff) * 100) : 0;
  const attRag = !attRecordsToday.length ? 'rag-amber' : attPct >= 85 ? 'rag-green' : attPct >= 65 ? 'rag-amber' : 'rag-red';

  const tripsToday = effectiveTodayMonthTrips.filter((t) => String(t.trip_date || '').slice(0, 10) === today);
  const loadedToday = tripsToday.reduce(
    (s, t) => s + Number(t.filled_out_14kg ?? t.invoice_issued_14kg ?? 0) + Number(t.filled_out_19kg ?? t.invoice_issued_19kg ?? 0) + Number(t.filled_out_5kg ?? t.invoice_issued_5kg ?? 0),
    0
  );
  const deliveredToday = tripsToday.reduce((s, t) => {
    if (t.delivered_count !== null && t.delivered_count !== undefined) return s + Number(t.delivered_count);
    if (!isTripClosed(t)) return s;
    return s + Number(t.filled_out_14kg ?? t.invoice_issued_14kg ?? 0) + Number(t.filled_out_19kg ?? t.invoice_issued_19kg ?? 0) + Number(t.filled_out_5kg ?? t.invoice_issued_5kg ?? 0);
  }, 0);
  const deliveryPct = loadedToday > 0 ? Math.min(100, Math.round((deliveredToday / loadedToday) * 100)) : tripsToday.length ? 100 : 0;
  const delRag = tripsToday.length === 0 ? 'rag-navy' : deliveryPct >= 85 ? 'rag-green' : deliveryPct >= 50 ? 'rag-amber' : 'rag-red';

  const tripCashlessToday = tripsToday.reduce(
    (s, t) => s + Number(t.iocl_upi_inr || 0) + Number(t.pos_machine_inr || 0) + Number(t.prepaid_online_inr || 0),
    0
  );
  const todaySalesInr = Math.max(Number(dssToday?.gross_sales_inr || 0), tripCashlessToday);
  const mtdStats = computeMonthlySalesSummary({
    dssList: dssListTodayMonthDirect || dssListMonth,
    trips: effectiveTodayMonthTrips,
    config,
    monthKey: todayMonth,
  });
  const salesRag = todaySalesInr > 0 || mtdStats.totalGross > 0 ? 'rag-green' : 'rag-amber';

  const todayStockSnap = computeStockSnapshot(stockEntries, tripsToday, eodSignoff, today, config);
  const stockLow = todayStockSnap.isLow;
  const padLow = Boolean(padState?.isLow);
  const stockPadRag = stockLow || padLow ? 'rag-red' : padState?.initiated ? 'rag-green' : 'rag-amber';

  const reportAlert = getManagerReportAlertStatus(managerReportsToday || []);
  const morningRep = (managerReportsToday || []).find((r) => r.report_type === 'MORNING');
  const eveningRep = (managerReportsToday || []).find((r) => r.report_type === 'EVENING');
  const amDone = Boolean(morningRep);
  const pmDone = Boolean(eveningRep);
  const slaRag = reportAlert?.morningOverdue || reportAlert?.eveningOverdue ? 'rag-red' : amDone && pmDone ? 'rag-green' : 'rag-amber';
  const slaLabel = `${amDone ? (morningRep.completed_via === 'DELEGATION' ? 'AM Delegated' : 'AM Filed') : 'AM Open'} · ${pmDone ? (eveningRep.completed_via === 'DELEGATION' ? 'PM Delegated' : 'PM Filed') : 'PM Open'}`;

  const openMismatches = (criticalMismatches || []).filter((m) => m.status !== 'RESOLVED' && !m.resolved_at).length;
  const overdueCompliance = resolveOverdueComplianceDocs(complianceSuite).length;
  const openDirectives = (directives || []).filter((d) => ['OPEN', 'IN_PROGRESS', 'READY_FOR_EOD'].includes(d.status)).length;
  const escTotal = openMismatches + overdueCompliance;
  const escRag = escTotal > 0 ? 'rag-red' : openDirectives > 0 ? 'rag-amber' : 'rag-green';

  const redCards = [attRag, delRag, salesRag, stockPadRag, slaRag, escRag].filter((r) => r === 'rag-red').length;
  const amberCards = [attRag, delRag, salesRag, stockPadRag, slaRag, escRag].filter((r) => r === 'rag-amber').length;
  const overallPosture =
    redCards > 0
      ? { badge: 'badge-red', label: 'ATTENTION REQUIRED', note: `${redCards} area(s) flagged red.` }
      : amberCards > 0
      ? { badge: 'badge-amber', label: 'WATCHLIST ACTIVE', note: `${amberCards} indicator(s) awaiting today’s closure.` }
      : { badge: 'badge-green', label: 'ALL SYSTEMS GREEN', note: 'Attendance, stock, cashless settlement & compliance nominal.' };

  // Board Chair-specific governance summary (read-only)
  const over5kRec = (cashAdvance?.expenses || []).filter((e) => e.status === 'RECOMMENDED_BY_HEAD');
  const over5kInr = over5kRec.reduce((s, e) => s + Number(e.amount_inr || 0), 0);
  const dueIoclAudit = resolveNextIoclAudit(ioclAudits);

  const headerRoleTitle = isChairman ? 'Board Chair · Governance Oversight' : 'Executive Director · Executive Boardroom';

  const rawSnapshotSource = {
    attendanceState: effectiveTodayAttendance,
    trips: tripsToday,
    stockEntries,
    cashAdvance,
    managerReportsToday,
    godownChecklists,
    tasks,
    dss: dssToday,
    eodSignoff,
  };

  const renderPageHtml = () => {
    const delayedSection =
      currentMode === 'delayed_manager'
        ? buildDelayedManagerSnapshotHtml(buildDelayedSnapshotData(rawSnapshotSource, Date.now() - THIRTY_MIN_MS), today, activeStaff.length, config)
        : '';

    const boardroomSection =
      currentMode === 'boardroom'
        ? `
          <div class="v-panel" id="exec-rag-banner" style="padding:10px 14px;margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="badge ${overallPosture.badge}">${overallPosture.label}</span>
              <span style="font-size:12.5px;font-weight:600;">${escapeHtml(overallPosture.note)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="badge badge-slate">View Only</span>
              <button type="button" class="btn btn-sm btn-outline" id="btn-exec-toggle-history">${execHistoryOpen ? 'Hide Historical Data ▲' : 'Historical Data ▼'}</button>
            </div>
          </div>

          ${renderExecRadialAttendanceHtml({
            staff: activeStaff,
            attendanceState: effectiveTodayAttendance,
            today,
            yestSalesInr,
            yestSold14,
            contacts: execContacts,
            historyOpen: execHistoryOpen,
          })}

          ${renderVehicleFleetVisualHtml({
            vehicles,
            tripsToday,
            mode: 'executive',
            stock14: todayStockSnap.full14,
            stock5: todayStockSnap.full5 ?? 0,
            lowThresh: Number(config?.minStock14kg ?? 20),
          })}

          ${
            isChairman
              ? `<div class="v-panel" id="exec-chairman-gov-strip" style="padding:12px 14px;margin-bottom:14px;border-left:4px solid #831843;">
                  <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:6px;">
                    <strong style="font-size:13px;">${icon('shield', 14)} Board Chair Governance</strong>
                    <span class="badge badge-navy">Read-Only</span>
                  </div>
                  <div class="calm-metric-row">
                    <div class="calm-metric-item"><span class="calm-metric-label">&gt;₹5k Sanctions</span><strong class="calm-metric-value mono">${over5kRec.length} (${formatInr(over5kInr)})</strong></div>
                    <div class="calm-metric-item"><span class="calm-metric-label">PAD Threshold (&lt;₹3L)</span><strong class="calm-metric-value">${padLow ? 'LOW (<₹3L)' : 'OK'}</strong></div>
                    <div class="calm-metric-item"><span class="calm-metric-label">Next IOCL Audit</span><strong class="calm-metric-value">${escapeHtml(dueIoclAudit ? formatIstDate(dueIoclAudit.next_due_date || dueIoclAudit.scheduled_date || dueIoclAudit.due_date || today) : 'On Track')}</strong></div>
                  </div>
                </div>`
              : ''
          }

          <div id="exec-stats-host" ${execHistoryOpen ? '' : 'hidden'}>
            ${renderExecHeadStatsHtml({
              attendanceState,
              trips: tripsMonth,
              dssList: dssListMonth,
              config,
              monthKey: activeMonth,
              activeZone,
            })}
          </div>
        `
        : '';

    return `
      <div class="exec-board-header" id="exec-board-header">
        <div style="min-width:0;">
          <h2 style="margin:0;font-size:17px;font-weight:800;">${escapeHtml(headerRoleTitle)}</h2>
          <div class="calm-muted">${escapeHtml(formatIstDate(today))} · Read-Only</div>
        </div>
        <button
          type="button"
          class="btn btn-sm ${currentMode === 'delayed_manager' ? 'btn-primary' : 'btn-outline'}"
          id="btn-exec-toggle-mode"
          data-next-mode="${currentMode === 'boardroom' ? 'delayed_manager' : 'boardroom'}"
        >
          ${icon(currentMode === 'boardroom' ? 'eye' : 'dashboard', 15)}
          <span>${currentMode === 'boardroom' ? 'Manager Snapshot' : 'Executive View'}</span>
        </button>
      </div>
      ${boardroomSection}
      ${delayedSection}
    `;
  };

  root.innerHTML = renderPageHtml();
  setTopbarTitle(
    currentMode === 'delayed_manager'
      ? `${isChairman ? 'Board Chair' : 'Executive Director'} · Manager Snapshot`
      : headerRoleTitle
  );

  const syncHistoryUi = () => {
    const statsHost = root.querySelector('#exec-stats-host');
    if (statsHost) statsHost.hidden = !execHistoryOpen;
    const histBtn = root.querySelector('#btn-exec-toggle-history');
    if (histBtn) histBtn.textContent = execHistoryOpen ? 'Hide Historical Data ▲' : 'Historical Data ▼';
    root.querySelectorAll('[data-exec-toggle-history]').forEach((el) => {
      el.classList.toggle('is-open', execHistoryOpen);
      const hint = el.querySelector('.vk-exec-tap-hint');
      if (hint) hint.textContent = execHistoryOpen ? 'Hide History ▲' : 'History ▼';
      const act = el.querySelector('.vk-tile-action');
      if (act) act.textContent = execHistoryOpen ? 'Hide Chart ▲' : 'View Historical ▼';
    });
  };

  const toggleHistory = () => {
    execHistoryOpen = !execHistoryOpen;
    syncHistoryUi();
  };

  bindExecRadialAttendance(root, { onToggleHistory: toggleHistory });
  root.querySelector('#btn-exec-toggle-history')?.addEventListener('click', toggleHistory);

  const bindStatsHost = () => {
    const statsHost = root.querySelector('#exec-stats-host');
    if (!statsHost) return;
    bindExecHeadStatsEvents(statsHost, {
      onZoneChange: (nextZone) => {
        activeZone = ['ALL', 'EAST', 'WEST'].includes(String(nextZone || '').toUpperCase()) ? String(nextZone).toUpperCase() : 'ALL';
        safeSessionSet(STORAGE_ZONE_KEY, activeZone);
        statsHost.innerHTML = renderExecHeadStatsHtml({
          attendanceState,
          trips: tripsMonth,
          dssList: dssListMonth,
          config,
          monthKey: activeMonth,
          activeZone,
        });
        bindStatsHost();
      },
      onMonthChange: async (nextMonth) => {
        safeSessionSet(STORAGE_MONTH_KEY, nextMonth);
        await renderExecutiveView(root, user, onNavigate);
      },
    });
  };

  bindStatsHost();

  root.querySelector('#btn-exec-toggle-mode')?.addEventListener('click', async (e) => {
    const nextMode = e.currentTarget?.getAttribute('data-next-mode') || 'boardroom';
    safeSessionSet(STORAGE_MODE_KEY, nextMode);
    await renderExecutiveView(root, user, onNavigate);
  });
}
