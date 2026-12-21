// ============================================================================
// /flow-3d — Role-Scoped Embedded 3D Play View (Executive Read-Only + Ops Scoped)
// ============================================================================
import '../prototype/flow3d.css';
import { mountFlow3dTwin } from '../prototype/flow3dPrototype.js';
import {
  getRoleFlowScope,
  getRoleFillRequirements,
  PERSONNEL_ROSTER,
  TIMELINE_PHASES,
} from '../prototype/flow3dData.js';
import { evaluateDepartmentCoverage, getActiveViewRole } from '../data/areas.js';
import { setTopbarTitle } from '../components/flowKit.js';
import { hasPracticeFlowForRole, startFlowPracticeWalkthrough } from '../components/guidedTour.js';
import { getIstToday, getManagerReportAlertStatus } from '../lib/crypto.js';
import { api } from '../lib/api.js';

function mapDbPinRow(row) {
  if (!row || typeof row !== 'object') return null;
  return {
    id: row.id,
    stationId: row.station_id || row.stationId || 'head_command',
    phaseId: row.phase_id || row.phaseId || 'opening',
    category: row.category || 'Workflow / Speed',
    role: row.submitted_by_role || row.role || 'Staff',
    submittedByUserId: row.submitted_by || row.submitted_by_user_id || row.submittedByUserId || null,
    submittedByRole: row.submitted_by_role || row.role || null,
    title: row.title || '',
    details: row.details || '',
    formatRef: row.format_ref || row.formatRef || '',
    cpoVerdict: row.cpo_verdict || null,
    cpoTriage: row.cpo_triage_json || null,
    clearanceStatus: row.clearance_status || 'QUEUED',
    clearedAt: row.cleared_at || null,
    createdAt: row.created_at || new Date().toISOString(),
  };
}

function getCurrentIstMinuteClamped() {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const hh = Number(parts.find((p) => p.type === 'hour')?.value || 10);
    const mm = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    return Math.max(480, Math.min(1110, hh * 60 + mm));
  } catch {
    return 630;
  }
}

export async function renderFlow3dView(root, user, onNavigate) {
  const viewRole = getActiveViewRole(user);
  const scope = getRoleFlowScope(viewRole);
  const isExec = Boolean(scope?.isExecutiveOverview);
  setTopbarTitle(isExec ? '3D Play View · Executive Read-Only' : '3D Play View');

  if (typeof window !== 'undefined' && typeof window._vitaranFlow3dDestroy === 'function') {
    try {
      window._vitaranFlow3dDestroy();
    } catch {
      // ignore prior cleanup errors
    }
    window._vitaranFlow3dDestroy = null;
  }

  const today = getIstToday();
  const [
    rawPins,
    managerReports,
    todayTrips,
    eodSignoff,
    attState,
    staffList,
    handoverCases,
    agencyCfg,
    stockEntries,
    godownChecklists,
    dssToday,
    padState,
    creditSales,
  ] = await Promise.all([
    isExec ? Promise.resolve([]) : api.listCpoChangeRequests().catch(() => []),
    api.listManagerReports?.(today).catch(() => []) ?? Promise.resolve([]),
    api.listTrips?.({ fromDate: today, toDate: today }).catch(() => []) ?? Promise.resolve([]),
    api.getEodSignoff?.(today).catch(() => null) ?? Promise.resolve(null),
    api.listAttendance?.(today.slice(0, 7), today).catch(() => null) ?? Promise.resolve(null),
    api.listStaff?.().catch(() => []) ?? Promise.resolve([]),
    api.listHandoverCases?.().catch(() => []) ?? Promise.resolve([]),
    api.getConfig?.().catch(() => null) ?? Promise.resolve(null),
    api.listStockEntries?.(today).catch(() => []) ?? Promise.resolve([]),
    api.listGodownChecklists?.().catch(() => []) ?? Promise.resolve([]),
    api.getDss?.(today).catch(() => null) ?? Promise.resolve(null),
    api.getPadState?.().catch(() => null) ?? Promise.resolve(null),
    api.listCreditSales?.().catch(() => []) ?? Promise.resolve([]),
  ]);

  const mappedPins = isExec
    ? []
    : (Array.isArray(rawPins) ? rawPins : []).map(mapDbPinRow).filter(Boolean);

  const currentMinuteIst = getCurrentIstMinuteClamped();
  let livePhase = TIMELINE_PHASES[0];
  for (const ph of TIMELINE_PHASES) {
    if (currentMinuteIst >= ph.minuteOfDay) livePhase = ph;
  }

  const repStatus = getManagerReportAlertStatus(Array.isArray(managerReports) ? managerReports : [], today);
  const tripsList = Array.isArray(todayTrips) ? todayTrips : [];
  const inFlightTrips = tripsList.filter((t) => (t.driver_started_at || t.godown_out_at) && !t.driver_submitted_at);
  const returnedUnbilled = tripsList.filter((t) => t.driver_submitted_at && !t.billing_in_at);
  const tripsClosed = tripsList.filter((t) => Boolean(t.forwarded_to_head || t.driver_submitted_at)).length;
  const attRows = Array.isArray(attState?.monthlySummary) ? attState.monthlySummary : [];
  const attMarked = attRows.filter((r) => Boolean(r.statusOnDate)).length;
  const attAbsentCount = attRows.filter((r) => r.statusOnDate === 'ABSENT').length;
  const attPresentCount = attRows.filter((r) => r.statusOnDate && r.statusOnDate !== 'ABSENT').length;
  const eodLocked = Boolean(eodSignoff?.is_locked);
  const reportsArr = Array.isArray(managerReports) ? managerReports : [];
  const unackedReports = reportsArr.filter((r) => r.report_date === today && !r.head_acknowledged_at);

  const activeStaff = (Array.isArray(staffList) ? staffList : []).filter(
    (s) => s && s.is_active !== false && s.active !== false
  );
  const attByUserId = new Map(attRows.map((r) => [String(r.user_id || ''), r]));
  const handoversArr = Array.isArray(handoverCases) ? handoverCases : [];
  const coverageEval = evaluateDepartmentCoverage({
    staff: activeStaff,
    attendanceSummary: attRows,
    handoverCases: handoversArr,
    today,
    viewerRole: viewRole,
  });

  const roleToSlotId = new Map();
  for (const slot of PERSONNEL_ROSTER) {
    for (const rk of slot.roleKeys || []) {
      roleToSlotId.set(rk, slot.id);
    }
  }

  const livePersonnel = PERSONNEL_ROSTER.map((slot) => {
    const slotRoles = Array.isArray(slot.roleKeys) ? slot.roleKeys : [];
    const matchedStaff =
      activeStaff.find((s) => slotRoles.includes(String(s.role || ''))) ||
      activeStaff.find((s) =>
        Array.isArray(s.additional_roles) && s.additional_roles.some((ar) => slotRoles.includes(String(ar)))
      ) ||
      null;

    const canRevealName = Boolean(
      matchedStaff &&
        (scope.canSeeOtherStaffPii ||
          String(matchedStaff.user_id || '') === String(user?.user_id || '') ||
          (Array.isArray(scope.editableStations) && scope.editableStations.includes(slot.stationId)))
    );

    const displayName = canRevealName
      ? matchedStaff.full_name || slot.roleLabel
      : !matchedStaff && scope.canSeeOtherStaffPii
      ? `${slot.roleLabel} (Unassigned)`
      : slot.roleLabel;

    const attEntry = matchedStaff ? attByUserId.get(String(matchedStaff.user_id || '')) : null;
    const isAbsentLive = Boolean(attEntry && attEntry.statusOnDate === 'ABSENT');

    let coverSlotId = slot.secondaryCoverById;
    if (isAbsentLive) {
      const overrideCover = activeStaff.find(
        (s) =>
          s.daily_role_override_date === today &&
          slotRoles.includes(String(s.daily_role_override_role || '')) &&
          String(s.user_id || '') !== String(matchedStaff?.user_id || '')
      );
      if (overrideCover) {
        coverSlotId = roleToSlotId.get(String(overrideCover.role || '')) || slot.secondaryCoverById;
      }
    }

    return {
      ...slot,
      name: displayName,
      liveAbsent: isAbsentLive,
      secondaryCoverById: coverSlotId,
      matchedUserId: matchedStaff?.user_id || null,
    };
  });

  const stockRows = Array.isArray(stockEntries) ? stockEntries : [];
  const checklistArr = Array.isArray(godownChecklists) ? godownChecklists : [];
  const todayChecklist = checklistArr.find((c) => String(c.check_date || '').slice(0, 10) === today) || null;
  const creditArr = Array.isArray(creditSales) ? creditSales : [];
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const overdueCreditCount = creditArr.filter((c) => {
    if (c.settled_at || c.status === 'CLEARED') return false;
    const saleMs = Date.parse(`${String(c.sale_date || '').slice(0, 10)}T00:00:00Z`);
    return Number.isFinite(saleMs) && Number.isFinite(todayMs) && (todayMs - saleMs) / 86400000 > 5;
  }).length;

  const open14 = stockRows.reduce((a, r) => a + Number(r.filled_14kg || 0), 0);
  const open19 = stockRows.reduce((a, r) => a + Number(r.filled_19kg || 0), 0);
  const open5 = stockRows.reduce((a, r) => a + Number(r.filled_5kg || 0), 0);

  const liveFieldValues = {
    sales_date: today,
    stock_date: today,
    cash_collected_inr: '₹0.00 (100% Cashless)',
    ...(attRows.length > 0 && (scope.canSeeOtherStaffPii || isExec)
      ? { strength_summary: `${attPresentCount}/${attRows.length} Present (${attAbsentCount} Absent)` }
      : {}),
    ...(coverageEval?.departments?.length > 0
      ? {
          zero_vacancy_token: `${coverageEval.coveredCount}/${coverageEval.totalCount} Covered (${
            coverageEval.allCovered ? 'CLEARED' : 'VACANT'
          })`,
        }
      : {}),
    ...(padState?.initiated
      ? {
          pad_balance_inr: `₹${Number(padState.currentBalanceInr || 0).toLocaleString('en-IN')}${
            padState.isLow ? ' (LOW < ₹3L)' : ''
          }`,
          pad_closing_inr: `₹${Number(padState.currentBalanceInr || 0).toLocaleString('en-IN')}`,
        }
      : {}),
    ...(dssToday
      ? {
          cashless_sales_inr: `₹${Number(dssToday.gross_sales_inr || 0).toLocaleString('en-IN')} (₹0 Cash)`,
          gross_sales_inr: `₹${Number(dssToday.gross_sales_inr || 0).toLocaleString('en-IN')}`,
          iocl_upi_inr: `₹${Number(dssToday.iocl_upi_inr || 0).toLocaleString('en-IN')}`,
          pos_machine_inr: `₹${Number(dssToday.pos_machine_inr || 0).toLocaleString('en-IN')}`,
          prepaid_online_inr: `₹${Number(dssToday.prepaid_online_inr || 0).toLocaleString('en-IN')}`,
        }
      : {}),
    ...(agencyCfg?.rspRates?.kg14 != null
      ? { rsp_14kg_inr: `₹${Number(agencyCfg.rspRates.kg14).toFixed(2)}` }
      : {}),
    ...(stockRows.length > 0
      ? {
          opening_14kg: String(open14),
          opening_19kg: String(open19),
          opening_5kg: String(open5),
        }
      : {}),
    ...(todayChecklist?.godown_ic_at ? { godown_ic_at: String(todayChecklist.godown_ic_at) } : {}),
    ...(todayChecklist?.sup_verified_at ? { sup_verified_at: String(todayChecklist.sup_verified_at) } : {}),
    ...(eodSignoff
      ? {
          physical_counted_total: `${Number(eodSignoff.physical_counted_total || 0)} Cylinders`,
          lock_status: eodLocked ? 'LOCKED & SEALED' : 'OPEN',
        }
      : {}),
    ...(tripsList.length > 0
      ? {
          trips_corroborated: `${tripsClosed}/${tripsList.length} Closed`,
          delivered_count: `${tripsClosed}/${tripsList.length} Trip(s) Logged`,
        }
      : {}),
    lgs_overdue_accounts: `${overdueCreditCount} account(s) > 5d`,
  };

  const roleFillGuide = getRoleFillRequirements(viewRole);
  const liveFillStatus = {};
  for (const task of roleFillGuide.tasks || []) {
    switch (task.id) {
      case 'bill_memo_out':
        liveFillStatus[task.id] = tripsList.some((t) => t.billing_out_at) ? 'DONE' : 'DUE';
        break;
      case 'bill_gate_in':
        liveFillStatus[task.id] =
          tripsList.length > 0 && returnedUnbilled.length === 0 && tripsList.some((t) => t.billing_in_at)
            ? 'DONE'
            : returnedUnbilled.length > 0
            ? 'DUE'
            : 'PENDING';
        break;
      case 'acct_pad_check':
        liveFillStatus[task.id] = padState?.initiated ? 'DONE' : 'DUE';
        break;
      case 'acct_cashless_dss':
      case 'acct_dss_lock':
        liveFillStatus[task.id] = dssToday ? 'DONE' : currentMinuteIst >= 960 ? 'DUE' : 'PENDING';
        break;
      case 'gdn_opening_safety':
        liveFillStatus[task.id] = todayChecklist && stockRows.length > 0 ? 'DONE' : 'DUE';
        break;
      case 'gdn_bay_out_in':
        liveFillStatus[task.id] = tripsList.some((t) => t.godown_out_at) ? 'DONE' : 'PENDING';
        break;
      case 'gdn_blind_eod':
        liveFillStatus[task.id] = eodLocked ? 'DONE' : currentMinuteIst >= 1050 ? 'DUE' : 'PENDING';
        break;
      case 'drv_pretrip':
      case 'drv_deliveries':
      case 'mech_morning':
        liveFillStatus[task.id] = tripsList.some((t) => t.driver_started_at) ? 'DONE' : 'PENDING';
        break;
      case 'drv_close_logbook':
      case 'mech_defects':
        liveFillStatus[task.id] =
          tripsList.length > 0 && inFlightTrips.length === 0 && tripsList.some((t) => t.driver_submitted_at)
            ? 'DONE'
            : inFlightTrips.length > 0
            ? 'DUE'
            : 'PENDING';
        break;
      case 'sup_attendance_tasking':
        liveFillStatus[task.id] = attMarked > 0 ? 'DONE' : 'DUE';
        break;
      case 'sup_vacancy_check':
      case 'mgr_vacancy_gate':
        liveFillStatus[task.id] = coverageEval.allCovered ? 'DONE' : 'DUE';
        break;
      case 'sup_eod_archive':
        liveFillStatus[task.id] = eodLocked && repStatus.eveningSubmitted ? 'DONE' : 'PENDING';
        break;
      case 'mgr_am_report':
        liveFillStatus[task.id] = repStatus.morningSubmitted ? 'DONE' : 'DUE';
        break;
      case 'mgr_pm_report':
        liveFillStatus[task.id] = repStatus.eveningSubmitted ? 'DONE' : currentMinuteIst >= 960 ? 'DUE' : 'PENDING';
        break;
      case 'mgr_eod_auth':
        liveFillStatus[task.id] = Boolean(eodSignoff?.authenticated_at || eodLocked) ? 'DONE' : 'PENDING';
        break;
      case 'head_am_ack':
        liveFillStatus[task.id] =
          repStatus.morningSubmitted && !unackedReports.some((r) => r.report_type === 'MORNING')
            ? 'DONE'
            : repStatus.morningSubmitted
            ? 'DUE'
            : 'PENDING';
        break;
      case 'head_pm_ack':
        liveFillStatus[task.id] =
          repStatus.eveningSubmitted && !unackedReports.some((r) => r.report_type === 'EVENING')
            ? 'DONE'
            : repStatus.eveningSubmitted
            ? 'DUE'
            : 'PENDING';
        break;
      case 'head_rsp_sanction':
        liveFillStatus[task.id] = agencyCfg?.rspRates?.kg14 != null ? 'DONE' : 'PENDING';
        break;
      case 'head_eod_clear':
      case 'sa_cpo_clear':
        liveFillStatus[task.id] =
          mappedPins.length === 0 || mappedPins.every((p) => p.clearanceStatus === 'APPROVED_GO_AHEAD')
            ? 'DONE'
            : 'DUE';
        break;
      case 'sa_agency_cfg':
        liveFillStatus[task.id] = agencyCfg?.agency_name ? 'DONE' : 'PENDING';
        break;
      default:
        liveFillStatus[task.id] = 'PENDING';
        break;
    }
  }

  const activeSet = new Set();
  const activeArcSet = new Set();
  const spotlightNotes = {};

  const tripsAwaitingBayOut = tripsList.filter((t) => t.billing_out_at && !t.godown_out_at);
  const tripsAwaitingBayIn = tripsList.filter((t) => t.driver_submitted_at && !t.godown_in_at);

  const morningAckPending = unackedReports.some((r) => r.report_type === 'MORNING');
  const eveningAckPending = unackedReports.some((r) => r.report_type === 'EVENING');
  const dssUnverified = Boolean(dssToday && !dssToday.manager_countersigned_at);
  const eodPendingAuth = Boolean(eodSignoff && !eodSignoff.authenticated_at && !eodLocked);
  const hasPadOrCreditAlert = Boolean(!eodLocked && (padState?.isLow || overdueCreditCount > 0));
  const hasQueuedCpoPins = mappedPins.some((p) => p.clearanceStatus === 'QUEUED');
  const hasTriagedUnclearedPins = mappedPins.some(
    (p) => Boolean(p.cpoVerdict) && p.clearanceStatus !== 'APPROVED_GO_AHEAD'
  );

  // Strict LIVE Flow Arcs (only real live operational activity — zero time-of-day guesswork)
  if ((todayChecklist && !todayChecklist.mgr_authenticated_at) || (stockRows.length > 0 && !repStatus.morningSubmitted && !eodLocked)) {
    activeArcSet.add('arc_opening_stock_safety');
  }
  if (morningAckPending || (!repStatus.morningSubmitted && !eodLocked && coverageEval.allCovered && attMarked > 0)) {
    activeArcSet.add('arc_am_report_to_head');
  }
  if (repStatus.morningOverdue || repStatus.eveningOverdue) {
    activeArcSet.add('arc_head_reminder_buzz');
  }
  if (tripsAwaitingBayOut.length > 0) {
    activeArcSet.add('arc_billing_to_godown_memo');
  }
  if (inFlightTrips.length > 0) {
    activeArcSet.add('arc_godown_to_fleet_load');
  }
  if (returnedUnbilled.length > 0) {
    activeArcSet.add('arc_fleet_to_billing_cashless');
  }
  if (tripsAwaitingBayIn.length > 0) {
    activeArcSet.add('arc_fleet_to_godown_bay_in');
  }
  if (dssUnverified || hasPadOrCreditAlert) {
    activeArcSet.add('arc_billing_dss_to_manager');
  }
  if (eodPendingAuth) {
    activeArcSet.add('arc_godown_eod_lock_to_mgr');
  }
  if (eveningAckPending) {
    activeArcSet.add('arc_mgr_pm_to_head');
  }
  if (hasQueuedCpoPins) {
    activeArcSet.add('arc_campus_pins_to_cpo');
  }
  if (hasTriagedUnclearedPins) {
    activeArcSet.add('arc_cpo_digest_to_head');
  }

  // Strict LIVE Station Spotlights (real state only)
  if (eodLocked) {
    activeSet.add('godown_bay');
    spotlightNotes.godown_bay = 'LIVE: Blind EOD Physical Stock Locked & Sealed';
  }
  if (inFlightTrips.length > 0) {
    activeSet.add('fleet_east_west');
    activeSet.add('godown_bay');
    spotlightNotes.fleet_east_west = `LIVE: ${inFlightTrips.length} delivery trip(s) active in field`;
    spotlightNotes.godown_bay = `LIVE: ${inFlightTrips.length} trip(s) dispatched from Bay`;
  }
  if (tripsAwaitingBayOut.length > 0) {
    activeSet.add('billing_accounts');
    activeSet.add('godown_bay');
    spotlightNotes.billing_accounts = `LIVE: ${tripsAwaitingBayOut.length} trip(s) billed awaiting Bay Out`;
    if (!spotlightNotes.godown_bay) {
      spotlightNotes.godown_bay = `LIVE: ${tripsAwaitingBayOut.length} outbound memo(s) awaiting loading`;
    }
  }
  if (returnedUnbilled.length > 0 || dssUnverified || hasPadOrCreditAlert) {
    activeSet.add('billing_accounts');
    spotlightNotes.billing_accounts = returnedUnbilled.length
      ? `LIVE: ${returnedUnbilled.length} returned trip(s) awaiting Billing/DSS`
      : dssUnverified
      ? 'LIVE: 2-Page Cashless DSS awaiting Manager Countersign'
      : 'LIVE: PAD Floor (<₹3L) or LGS >5d Credit Alert active';
  }
  if (tripsAwaitingBayIn.length > 0 || (todayChecklist && !todayChecklist.mgr_authenticated_at) || eodPendingAuth) {
    activeSet.add('godown_bay');
    if (!spotlightNotes.godown_bay) {
      spotlightNotes.godown_bay = eodPendingAuth
        ? 'LIVE: Blind EOD Stock Count awaiting Manager Auth'
        : tripsAwaitingBayIn.length
        ? `LIVE: ${tripsAwaitingBayIn.length} returned trip(s) awaiting Bay In`
        : 'LIVE: Daily Godown Safety Checklist awaiting verification';
    }
  }
  if (repStatus.morningOverdue || repStatus.eveningOverdue || (attMarked > 0 && !repStatus.morningSubmitted && !eodLocked)) {
    activeSet.add('manager_supervisor');
    spotlightNotes.manager_supervisor = repStatus.morningOverdue
      ? 'LIVE: AM 10:30 Morning Report OVERDUE'
      : repStatus.eveningOverdue
      ? 'LIVE: PM 17:30 Evening Report OVERDUE'
      : 'LIVE: Preparing AM 10:30 Morning Report';
  }
  if (unackedReports.length > 0 || repStatus.morningOverdue || repStatus.eveningOverdue) {
    activeSet.add('head_command');
    spotlightNotes.head_command = unackedReports.length
      ? `LIVE: ${unackedReports.length} submitted report(s) awaiting Agency Head Ack`
      : 'LIVE: Report overdue — Agency Head Reminder Buzz active';
  }
  if (hasQueuedCpoPins || hasTriagedUnclearedPins) {
    activeSet.add('cpo_hub');
    spotlightNotes.cpo_hub = 'LIVE: Improvement pins awaiting EOD Triage / Clearance';
  }

  const activityParts = [];
  if (inFlightTrips.length > 0) activityParts.push(`${inFlightTrips.length} Trip${inFlightTrips.length === 1 ? '' : 's'} In Field`);
  else if (tripsList.length > 0) activityParts.push(`${tripsClosed}/${tripsList.length} Trips Settled`);
  if (repStatus.morningOverdue) activityParts.push('AM 10:30 Overdue');
  else if (!repStatus.morningSubmitted) activityParts.push('AM 10:30 Pending');
  else if (!repStatus.eveningSubmitted) activityParts.push('PM 17:30 Pending');
  else activityParts.push('AM & PM Filed');
  activityParts.push(`${activeArcSet.size} Active Flow${activeArcSet.size === 1 ? '' : 's'}`);
  activityParts.push(eodLocked ? 'Godown Sealed' : 'Godown Open');
  const activityHeadline = activityParts.join(' • ');

  const liveItems = [
    {
      label: 'AM 10:30 Report',
      value: repStatus.morningSubmitted ? 'Filed' : repStatus.morningOverdue ? 'Overdue' : 'Pending',
      tone: repStatus.morningSubmitted ? 'ok' : repStatus.morningOverdue ? 'warn' : 'muted',
    },
    {
      label: 'PM 17:30 Report',
      value: repStatus.eveningSubmitted ? 'Filed' : repStatus.eveningOverdue ? 'Overdue' : 'Pending',
      tone: repStatus.eveningSubmitted ? 'ok' : repStatus.eveningOverdue ? 'warn' : 'muted',
    },
    ...(tripsList.length > 0
      ? [{
          label: 'Fleet Trips',
          value: inFlightTrips.length > 0 ? `${inFlightTrips.length} Out (${tripsClosed}/${tripsList.length} Closed)` : `${tripsClosed}/${tripsList.length} Closed`,
          tone: inFlightTrips.length > 0 ? 'warn' : tripsClosed === tripsList.length ? 'ok' : 'info',
        }]
      : []),
    ...(attRows.length > 0 && (scope.canSeeOtherStaffPii || isExec)
      ? [{
          label: 'Attendance',
          value: `${attMarked}/${attRows.length} Marked`,
          tone: attMarked === attRows.length ? 'ok' : 'warn',
        }]
      : []),
    {
      label: 'Active Flows',
      value: String(activeArcSet.size),
      tone: activeArcSet.size > 0 ? 'info' : 'muted',
    },
    {
      label: 'EOD Godown Lock',
      value: eodLocked ? 'Sealed' : 'Open',
      tone: eodLocked ? 'ok' : 'muted',
    },
  ];

  const livePulse = {
    currentMinuteIst,
    livePhaseId: livePhase.id,
    stageLabel: `${livePhase.timeLabel} — ${livePhase.shortTitle}`,
    activityHeadline,
    activeStations: Array.from(activeSet),
    activeArcIds: Array.from(activeArcSet),
    spotlightNotes,
    inFlightTripsCount: inFlightTrips.length,
    shuttersClosedLive: eodLocked,
    items: liveItems,
  };

  const host = document.createElement('div');
  host.id = 'flow3d-mount-host';
  root.replaceChildren(host);

  const handle = await mountFlow3dTwin(host, {
    embedded: true,
    user,
    viewRole,
    scope,
    pins: mappedPins,
    personnel: livePersonnel,
    liveFieldValues,
    liveFillStatus,
    livePulse,
    onSubmitPin: isExec
      ? null
      : async (pin) => {
          const created = await api.submitCpoChangeRequest({
            station_id: pin.stationId,
            phase_id: pin.phaseId,
            category: pin.category,
            title: pin.title,
            details: pin.details,
            format_ref: pin.formatRef,
            format_diff_json: pin.formatDiffJson || {},
          });
          return mapDbPinRow(created) || pin;
        },
    onUpdatePin: isExec
      ? null
      : async (pinId, patch) => {
          return api.updateCpoChangeRequest(pinId, patch);
        },
    onStartPractice: hasPracticeFlowForRole(viewRole)
      ? (task) => startFlowPracticeWalkthrough(user, onNavigate, { taskId: task?.id || null })
      : null,
    onNavigate,
  });

  if (typeof window !== 'undefined') {
    window._vitaranFlow3dDestroy = handle?.destroy || null;
  }

  return handle;
}
