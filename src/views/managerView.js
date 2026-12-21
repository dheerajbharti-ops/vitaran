// ============================================================================
// /manager — SIMPLIFIED MANAGER/Manager WORKSPACE (4 CALM TABS)
// Tab 1: End-of-Day Documents Stack -> Agency Head (+ Print Complete Stack)
// Tab 2: EOD Physical Stock & 2-Page DSS Sign-Off
// Tab 3: Delegate Tasks (Max 2/Day, Max 5-Day Due) & Manage/Archive Employees
// Tab 4: Statutory Folder, Fire Points & Audits, Clinics, 1906 & HSSC Certs
// ============================================================================
import { api } from '../lib/api.js';
import { buildTrainingRecordPrintHtml } from '../components/trainingRecordPrint.js';
import { bindMailFolderPuSignoffCard, renderMailFolderPuSignoffCardHtml } from '../components/supervisorAfternoonDesk.js';
import {
  EMPLOYEE_TRAINING_PRESETS,
  EMPLOYEE_TRAINING_TYPES,
  EXPENSE_CATEGORIES,
  EXPENSE_FUNDING_SOURCES,
  HSSC_ROLE_REQUIREMENTS,
  IOCL_RECEIPT_MANAGER_CHECKS,
  LOW_STOCK_REORDER_THRESHOLD,
  HEAD_SANCTION_LIMIT_INR,
  ROLE_META,
  canApprovePrintFormats,
  canPrintOrDownload,
  canSendToSupervisorPrint,
  evaluateDepartmentCoverage,
  formatExpenseFundingLabel,
  getActiveViewRole,
  requiresSecurityPass,
} from '../data/areas.js';
import { daysUntil, escapeHtml, formatInr, formatIstDate, formatIstDateTime, getIstDateOffset, getIstToday, getManagerReportAlertStatus, sanitizeImageSrc, sanitizeSafeUrl, validateDocUpload } from '../lib/crypto.js';
import { evaluateCashAdvanceCorroboration, evaluateTripCorroboration } from '../lib/corroboration.js';
import { compressCameraImage, compressUploadIfImage } from '../lib/imageCompress.js';
import { t } from '../lib/i18n.js';
import { openModal, printBtnLabel, showToast, triggerPrint } from '../components/layout.js';
import { openIoclDemandModal } from '../components/ioclDemandModal.js';
import { icon, vitaranPrintEmblemSvg } from '../components/icons.js';
import {
  bindAttentionStrip,
  bindFocusHub,
  bindWorkbench,
  renderActionCard,
  renderAppointmentLifeBar,
  renderAttentionStrip,
  renderDisclosure,
  renderDrilldownBar,
  renderMetricRow,
  renderPageHeader,
  renderRoleFocusHub,
  renderSubSegmentBar,
  renderSummaryBar,
  renderWorkbench,
  resolveFocusState,
} from '../components/flowKit.js';
import { renderActiveUsersBoard } from '../components/activeUsersBoard.js';
import { bindResetRequestsCard, openResetPinModal, openStaffOnboardingModal, renderResetRequestsCardHtml } from '../components/staffOnboarding.js';
import { getUncertifiedRplStaff, openRplEmailWizardModal } from '../components/rplEmailWizard.js';
import { renderManagerTaskFlow } from '../components/taskFlowVisualizer.js';
import {
  bindAttendanceDonutBoard,
  bindVehicleFleetVisual,
  renderAttendanceDonutBoardHtml,
  renderVehicleFleetVisualHtml,
} from '../components/visualKit.js';
import { confirmDestructiveAction } from '../components/confirmDestructive.js';
import { renderRoleHistoryExplorer } from '../components/roleHistoryExplorer.js';
import {
  bindEodArchiveMonitorCard,
  buildEodDocumentsStackPrintHtml as buildSharedEodDocumentsStackPrintHtml,
  openEodStackPreviewAndArchiveModal,
  renderEodArchiveMonitorCardHtml,
} from '../components/eodStackArchive.js';
import {
  bindFirstRunVettingQueueCard,
  renderFirstRunVettingQueueCardHtml,
} from '../components/firstRunOnboarding.js';
import { bindEssentialDataTrackerCard, renderEssentialDataTrackerCardHtml } from '../components/essentialDataTracker.js';
import { bindDepartmentCoverageCard, renderDepartmentCoverageCardHtml } from '../components/deptCoverageCard.js';
import { bindVisualReportFlowCard, renderVisualReportFlowCardHtml } from '../components/reportBuzzFlow.js';
import {
  buildIoclStockReceiptReportHtml,
  buildMonthlyAttendancePrintHtml,
  canCustomizePrintFormats,
  formatStudioBtnHtml,
  openAccountsFormatPreviewModal,
  openAgencyPrintFormatStudioModal,
  openDailyRegistersPackModal,
  openExpenseSanctionPreviewModal,
  openManagerReportModal,
  openViewManagerReportModal,
  openAreasEditorModal,
  renderPrintFormatApprovalAuditCard,
} from '../components/reportModal.js';

export async function renderManagerView(root, user, onNavigate) {
  const today = getIstToday();
  const maxDueDate = getIstDateOffset(5);

  const [
    staff,
    vehicles,
    trips,
    repairs,
    stockEntries,
    eodSignoff,
    dss,
    config,
    templates,
    checklists,
    complianceSuite,
    tasks,
    directives,
    outcampusRec,
    officeFilings,
    auditLogs,
    allStockEntries,
    managerReports,
    ncoOfficeAuth,
    criticalMismatches,
    initialAttendanceState,
    monthlySignoffs,
    ioclAuditSchedules,
    cashAdvanceState,
    printQueue,
    pendingResetReqs,
    surpriseChecksState,
    empTrainings,
    itSecurityLogs,
    reportSnoozes,
    ioclDemands,
    eodArchiveStatus,
    firstRunQueue,
    padState,
    creditSalesList,
    essentialState,
    afternoonState,
    handoverCases,
    mgrAlerts,
  ] = await Promise.all([
    api.listStaff(),
    api.listVehicles(),
    api.listTrips(),
    api.listRepairs(),
    api.listStockEntries(today),
    api.getEodSignoff(today),
    api.getDss(today),
    api.getConfig(),
    api.getTemplates(),
    api.listGodownChecklists(),
    api.listComplianceSuite(),
    api.listTasks(),
    api.listDirectives(),
    api.getOutcampusPending(today),
    api.listOfficeDocFilings(),
    api.listAuditLogs(),
    api.listStockEntries('ALL'),
    api.listManagerReports(),
    api.getNcoOfficeAuth(today),
    api.listCriticalMismatches(),
    api.listAttendance(today.slice(0, 7), today),
    api.listMonthlyAttendanceSignoffs(),
    api.listIoclAuditSchedules(),
    api.listCashAdvanceState(),
    api.listPrintFilingQueue(user),
    api.listPendingResetRequests().catch(() => []),
    api.listSurpriseChecks().catch(() => ({ today, candidates: { MANAGER: [] }, records: [] })),
    api.listEmployeeTrainingRecords().catch(() => []),
    api.listItSecurityLogs().catch(() => []),
    api.listReportSnoozes().catch(() => []),
    api.listIoclDemands().catch(() => []),
    api.listEodArchiveStatus(user).catch(() => null),
    api.listFirstRunApprovals().catch(() => null),
    api.getPadState().catch(() => null),
    api.listCreditSales().catch(() => []),
    api.listEssentialDataStatus().catch(() => null),
    api.getSupervisorAfternoonState(today).catch(() => null),
    api.listHandoverCases().catch(() => []),
    api.listAlerts().catch(() => []),
  ]);

  const viewRole = getActiveViewRole(user);
  const todayTrips = trips.filter((t) => t.trip_date === today);
  const defaultSession = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })) >= 13 ? 'POST_LUNCH' : 'MORNING';
  let activeMgrSession = sessionStorage.getItem('vitaran_mgr_session') || defaultSession;
  if (!['MORNING', 'POST_LUNCH'].includes(activeMgrSession)) activeMgrSession = defaultSession;
  const initialMgrFocus = resolveFocusState('vitaran_mgr_tab', ['stack', 'eod_dss', 'team', 'godown', 'compliance']);
  let viewMode = initialMgrFocus.mode; // 'hub' | 'drill'
  let activeTab = initialMgrFocus.activeTab || 'stack';
  let activeComplianceSub = sessionStorage.getItem('vitaran_mgr_csub') || 'audits';
  if (activeComplianceSub === 'godownchk') activeComplianceSub = 'audits';
  const defaultStackSub = todayTrips.some((t) => !t.forwarded_to_head) ? 'trips' : 'stack_summary';
  let activeStackSub = sessionStorage.getItem('vitaran_mgr_ssub') || defaultStackSub;
  if (!['trips', 'outcampus', 'stack_summary', 'reports'].includes(activeStackSub)) activeStackSub = defaultStackSub;
  let activeEodSub = sessionStorage.getItem('vitaran_mgr_esub') || 'stock';
  if (!['stock', 'dss', 'receipts', 'cash_advance'].includes(activeEodSub)) activeEodSub = 'stock';
  let activeTeamSub = sessionStorage.getItem('vitaran_mgr_tsub') || 'attendance';
  if (!['attendance', 'tasks', 'staff'].includes(activeTeamSub)) activeTeamSub = 'attendance';
  let activeTripWbId = '';
  let activeReceiptWbId = '';
  let clinicPhotos = [];
  let prefillDirectiveId = '';
  let prefillTaskTitle = '';
  let prefillAssigneeId = '';
  let attendanceDate = today;
  let attendanceState = initialAttendanceState;
  const corrobDoneCount = todayTrips.filter((t) => t.forwarded_to_head).length;
  const rplUncertified = getUncertifiedRplStaff(staff);
  const todayChecklists = checklists.filter((c) => c.check_date === today);
  const pendingChecklists = checklists.filter((c) => !c.mgr_authenticated_at);
  const todayAssignedTasksCount = tasks.filter((t) => t.created_date === today && t.created_by === user.user_id).length;

  const opening14 = stockEntries.filter((s) => s.entry_type === 'OPENING_STOCK').reduce((a, s) => a + s.filled_14kg, 0);
  const opening19 = stockEntries.filter((s) => s.entry_type === 'OPENING_STOCK').reduce((a, s) => a + s.filled_19kg, 0);
  const opening5 = stockEntries.filter((s) => s.entry_type === 'OPENING_STOCK').reduce((a, s) => a + s.filled_5kg, 0);
  const openingTotal = opening14 + opening19 + opening5;

  const plant14 = stockEntries.filter((s) => s.entry_type === 'PLANT_RECEIPT').reduce((a, s) => a + s.filled_14kg, 0);
  const plant19 = stockEntries.filter((s) => s.entry_type === 'PLANT_RECEIPT').reduce((a, s) => a + s.filled_19kg, 0);
  const plant5 = stockEntries.filter((s) => s.entry_type === 'PLANT_RECEIPT').reduce((a, s) => a + s.filled_5kg, 0);
  const plantTotal = plant14 + plant19 + plant5;

  const netDeliveredTotal = todayTrips.reduce((a, t) => {
    if (t.delivered_count !== null && t.delivered_count !== undefined) return a + Number(t.delivered_count);
    const outT = Number(t.filled_out_14kg || 0) + Number(t.filled_out_19kg || 0) + Number(t.filled_out_5kg || 0);
    return a + Math.max(0, outT - Number(t.godown_undelivered_filled_returned || 0));
  }, 0);
  const netClosingStock = openingTotal + plantTotal - netDeliveredTotal;
  const tripSalesInr = todayTrips.reduce(
    (s, tr) => s + Number(tr.iocl_upi_inr || 0) + Number(tr.pos_machine_inr || 0) + Number(tr.prepaid_online_inr || 0),
    0
  );
  const liveSalesInr = Math.max(Number(dss?.gross_sales_inr || 0), tripSalesInr);

  const todayReports = managerReports.filter((r) => r.report_date === today);
  const repStatus = getManagerReportAlertStatus(todayReports);

  const buildMorningMetrics = () => [
    { label: 'Active Godown Incharge', value: `${config.godownInchargeName || 'Unassigned'} (${ROLE_META[config.godownInchargeRole]?.short || 'Godown'})` },
    { label: 'Opening Physical Stock', value: `${opening14} × 14.2kg | ${opening19} × 19kg | ${opening5} × 5kg (Total ${openingTotal})` },
    { label: 'Morning Invoices Issued / Fleet', value: `${todayTrips.length} trips dispatched across ${vehicles.length} vehicles` },
    { label: 'Morning Godown Safety Checks', value: `${todayChecklists.length} logged (${todayChecklists.filter((c) => c.mgr_authenticated_at).length} locked by Manager)` },
    { label: 'Active Subordinate Staff & Drivers', value: `${staff.filter((s) => s.is_active && s.role_rank === 3).length} active on duty` },
  ];

  const buildEveningMetrics = () => [
    { label: 'Trips Dispatched & Corroborated', value: `${corrobDoneCount} / ${todayTrips.length} verified • Net Delivered: ${netDeliveredTotal} cylinders` },
    { label: 'EOD Physical Stock Certificate', value: eodSignoff ? `Locked (Closing ${eodSignoff.net_closing_stock} | Physical ${eodSignoff.physical_counted_total})` : `Not locked yet (System Closing: ${netClosingStock})` },
    { label: '2-Page Cashless DSS', value: dss ? `${formatInr(dss.gross_sales_inr)} digital (${dss.is_locked ? 'Countersigned & Locked' : dss.accounts_verified_at ? 'Accounts Verified' : 'Stage 1'})` : 'Pending' },
    { label: 'Godown Safety Checklists', value: `${todayChecklists.filter((c) => c.mgr_authenticated_at).length} / ${todayChecklists.length} locked directly by Manager` },
    { label: 'Out-of-Campus Pending Ageing', value: outcampusRec ? `0–6d: ${outcampusRec.band_0_6_count} | 7–9d: ${outcampusRec.band_7_9_count} | >9d: ${outcampusRec.band_gt_9_count}` : 'Evening bands pending' },
    { label: 'Directives & Delegated Tasks', value: `${directives.filter((d) => d.status === 'REPORTED_TO_HEAD').length} Directives & ${tasks.filter((tItem) => tItem.status === 'REPORTED_TO_HEAD').length} Sub-Tasks reported` },
  ];

  const buildEodDocumentsStackPrintHtml = () =>
    buildSharedEodDocumentsStackPrintHtml(
      {
        date: today,
        config,
        trips: todayTrips,
        stockEntries,
        dss,
        eodSignoff,
        checklists,
        surpriseChecks: surpriseChecksState?.records || [],
        directives,
        tasks,
        outcampusRec,
      },
      eodArchiveStatus?.todayRecord || null,
      user
    );

  const launchIoclDemandModal = (s14, s19, s5, tot, emp) => {
    openIoclDemandModal({
      config,
      user,
      currentStock: { s14, s19, s5, total: tot },
      emptyRetToday: emp,
      today,
      existingDemands: ioclDemands || [],
      onCreated: () => onNavigate('/manager'),
    });
  };

  const openReportComposer = (type) => {
    const todayMorningReport = (managerReports || []).find((r) => r.report_date === today && r.report_type === 'MORNING') || null;
    openManagerReportModal({
      reportType: type,
      today,
      user,
      config,
      staff,
      vehicles,
      todayTrips,
      stockEntries,
      creditSalesList,
      padState,
      todayMorningReport,
      attendanceSummary: initialAttendanceState?.monthlySummary || [],
      directives,
      tasks,
      officeFilings,
      ncoOfficeAuth,
      criticalMismatches,
      eodSignoff,
      dss,
      outcampusRec,
      todayChecklists,
      surpriseChecks: surpriseChecksState?.records || [],
      employeeTrainings: empTrainings || [],
      itSecurityLogs: itSecurityLogs || [],
      openingTotal,
      plantTotal,
      netDeliveredTotal,
      netClosingStock,
      handoverCases,
      metrics: type === 'MORNING' ? buildMorningMetrics() : type === 'EVENING' ? buildEveningMetrics() : [],
      onSubmitted: () => onNavigate('/manager'),
      onAreasUpdated: () => onNavigate('/manager'),
      onJumpGate: (dest) => {
        const [tab, sub] = String(dest || '').split(':');
        if (tab) {
          activeTab = tab;
          sessionStorage.setItem('vitaran_mgr_tab', tab);
        }
        if (tab === 'team' && sub) {
          activeTeamSub = sub;
          sessionStorage.setItem('vitaran_mgr_tsub', sub);
        } else if (tab === 'stack' && sub) {
          activeStackSub = sub;
          sessionStorage.setItem('vitaran_mgr_ssub', sub);
        }
        render();
        root.querySelector('#mgr-tab-body')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
    });
  };

  let mgrFlowDismissed = false;
  const activeBuzzAlert = (mgrAlerts || []).find((a) => a.alert_type === 'HEAD_REPORT_REMINDER_BUZZ') || null;
  const flowBannerHint = sessionStorage.getItem('vitaran_report_flow_banner') || '';
  const hasExplicitFlowPrompt = !mgrFlowDismissed && (Boolean(activeBuzzAlert) || ['morning', 'evening'].includes(flowBannerHint));
  const istHourNow = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }));
  const resolvedMgrFlowType =
    activeBuzzAlert?.doc_type === 'EVENING_REPORT' || flowBannerHint === 'evening'
      ? 'EVENING'
      : activeBuzzAlert || flowBannerHint === 'morning'
      ? 'MORNING'
      : istHourNow >= 12
      ? 'EVENING'
      : 'MORNING';

  const buildMgrFlowHtml = () => {
    const deptEval = evaluateDepartmentCoverage({
      staff,
      attendanceSummary: attendanceState?.monthlySummary || [],
      handoverCases,
      today,
    });
    const reportSubmitted = (managerReports || []).some(
      (r) => r.report_date === today && r.report_type === resolvedMgrFlowType
    );
    return renderVisualReportFlowCardHtml({
      reportType: resolvedMgrFlowType,
      viewerRole: 'OPS_MANAGER',
      buzzAlert: activeBuzzAlert,
      attendanceState,
      deptEval,
      vehicles,
      tripsToday: todayTrips,
      stockAvail14: netClosingStock,
      reportSubmitted,
      id: 'vitaran-visual-report-flow',
    });
  };

  const bindMgrFlowEvents = (container) => {
    bindVisualReportFlowCard(container, {
      onJumpAttendance: () => {
        viewMode = 'drill';
        activeTab = 'team';
        activeTeamSub = 'attendance';
        sessionStorage.setItem('vitaran_mgr_tab', 'team');
        sessionStorage.setItem('vitaran_mgr_tsub', 'attendance');
        render();
        root.querySelector('#mgr-attendance-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
      onJumpCoverage: () => {
        viewMode = 'drill';
        activeTab = 'team';
        activeTeamSub = 'attendance';
        sessionStorage.setItem('vitaran_mgr_tab', 'team');
        sessionStorage.setItem('vitaran_mgr_tsub', 'attendance');
        render();
        root.querySelector('#mgr-dept-coverage-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
      onJumpOps: () => {
        viewMode = 'drill';
        activeTab = 'eod_dss';
        activeEodSub = 'stock';
        sessionStorage.setItem('vitaran_mgr_tab', 'eod_dss');
        sessionStorage.setItem('vitaran_mgr_esub', 'stock');
        render();
      },
      onOpenReport: () => openReportComposer(resolvedMgrFlowType),
      onDismiss: () => {
        mgrFlowDismissed = true;
        sessionStorage.removeItem('vitaran_report_flow_banner');
        render();
      },
    });
  };

  const render = () => {
    const allExpensesList = cashAdvanceState?.expenses || [];
    const returnedExpCount = allExpensesList.filter((e) => e.status === 'ACCOUNTS_VERIFIED').length;
    const pendingReceiptsCount = (allStockEntries || []).filter((s) => s.entry_type === 'PLANT_RECEIPT' && !s.manager_checks_completed_at).length;
    const overdueAuditsCount = (ioclAuditSchedules || []).filter((a) => {
      const rem = daysUntil(a.next_due_date);
      return rem !== null && rem < 0;
    }).length;
    const awaitingMgrOkCount = tasks.filter((tItem) => tItem.status === 'AWAITING_MANAGER_OK').length;

    const retTotalToday = todayTrips.reduce((a, t) => a + Number(t.godown_undelivered_filled_returned || 0), 0);
    const emptyRetToday = todayTrips.reduce((a, t) => a + Number(t.godown_empty_returned ?? t.driver_empty_returned ?? 0), 0);
    const avail14 = Math.max(0, opening14 + plant14 - todayTrips.reduce((a, t) => a + Number(t.filled_out_14kg || 0), 0) + retTotalToday);
    const avail19 = Math.max(0, opening19 + plant19 - todayTrips.reduce((a, t) => a + Number(t.filled_out_19kg || 0), 0));
    const avail5 = Math.max(0, opening5 + plant5 - todayTrips.reduce((a, t) => a + Number(t.filled_out_5kg || 0), 0));

    const attSummaryNow = attendanceState?.monthlySummary || [];
    const presentTodayCount = attSummaryNow.filter((r) => r.statusOnDate === 'PRESENT').length;
    const lateTodayCount = attSummaryNow.filter((r) => r.statusOnDate === 'PRESENT_LATE').length;
    const absentTodayCount = attSummaryNow.filter((r) => r.statusOnDate === 'ABSENT').length;
    const unmarkedAttNow = attSummaryNow.filter((r) => !r.statusOnDate).length;

    const pendingGatePassCount = todayTrips.filter((tr) => tr.godown_out_at && tr.driver_started_at && !tr.gate_out_authorized_at).length;
    const lowStockThreshold = Number(config?.lowStockThreshold || LOW_STOCK_REORDER_THRESHOLD);
    const hasAnyStockSeeded = (allStockEntries || []).length > 0;
    const isLowStock = hasAnyStockSeeded && netClosingStock < lowStockThreshold;
    const todayIoclDemand = (ioclDemands || []).find((d) => d.demand_date === today) || null;
    const pendingSupAttCount = Number(attendanceState?.pendingManagerApprovalCount || 0);
    const morningAttOk = (presentTodayCount > 0 || lateTodayCount > 0) && pendingSupAttCount === 0;
    const morningGpOk = todayTrips.some((tr) => Boolean(tr.gate_out_authorized_at));

    const mgrAttentionItems = [];
    if (padState?.isLow) {
      mgrAttentionItems.push({
        id: 'mgr-f-pad-low',
        severity: 'critical',
        label: `CRITICAL LOW IOCL PAD BALANCE: ${formatInr(padState.currentBalanceInr)} (< ₹3,00,000 minimum)`,
        meta: 'Agency Head, Manager & Accounts alerted — coordinate immediate PAD refill.',
        cta: 'Open PAD Ledger →',
      });
    }
    const pendingLgsCredits = (creditSalesList || []).filter((c) => c.status === 'CREDIT_PENDING');
    if (pendingLgsCredits.length > 0) {
      const lgsTotal = pendingLgsCredits.reduce((s, c) => s + Number(c.amount_inr || 0), 0);
      mgrAttentionItems.push({
        id: 'mgr-f-lgs-credit',
        severity: 'warn',
        label: `${pendingLgsCredits.length} LGS Credit Payment(s) Pending (${formatInr(lgsTotal)}) — Daily Follow-Up`,
        meta: 'Follow up daily with LGS & Supervisor until credited in bank.',
        cta: 'Open Credits →',
      });
    }
    if (essentialState && (essentialState.oicReturnedCount > 0 || essentialState.day5Count > 0 || essentialState.day7Count > 0)) {
      mgrAttentionItems.push({
        id: 'mgr-f-essential-data',
        severity: essentialState.oicReturnedCount > 0 || essentialState.day7Count > 0 ? 'critical' : 'warn',
        label: essentialState.oicReturnedCount > 0
          ? `Agency Head RETURNED (3d Deadline): ${essentialState.oicReturnedCount} role essential data item(s) — direct Supervisor (2d)`
          : `${essentialState.day5Count || essentialState.pendingCount} Day 5/7 Essential Data compliance item(s)`,
        meta: 'Send reminder to concerned staff + Supervisor or direct 2-day Supervisor completion.',
        cta: 'Review 7d Tracker →',
      });
    }
    if (pendingSupAttCount > 0) {
      mgrAttentionItems.push({
        id: 'mgr-f-att-approve',
        severity: 'critical',
        label: `${pendingSupAttCount} Supervisor-marked attendance record(s) awaiting Manager Approval`,
        meta: 'Approve & log before sending Morning Report to Agency Head.',
        cta: 'Approve Attendance',
      });
    }
    if (firstRunQueue?.totalPendingCount > 0) {
      mgrAttentionItems.push({
        id: 'mgr-f-first-run',
        severity: 'warn',
        label: `${firstRunQueue.totalPendingCount} first-run onboarding submission(s) awaiting Vet / Manager Auth`,
        meta: 'Vehicles & docs, Godown Opening Stock, or Accounts Expense Format.',
        cta: 'Review Onboarding',
      });
    }
    if (isLowStock) {
      mgrAttentionItems.push({
        id: 'mgr-f-lowstock',
        severity: 'critical',
        label: `CRITICAL LOW STOCK: ${netClosingStock} cylinders (< ${lowStockThreshold} minimum)`,
        meta: todayIoclDemand
          ? `Today's indent ${todayIoclDemand.indent_ref} (${todayIoclDemand.total_qty} cyl) raised — send another demand if needed`
          : 'Stock below 200 cylinders — raise urgent refill truckload demand to IOCL now',
        cta: 'Process New Demand to IOCL',
      });
    }
    if (pendingResetReqs.length > 0) {
      mgrAttentionItems.push({
        id: 'mgr-f-resets',
        severity: 'warn',
        label: `${pendingResetReqs.length} staff password reset request(s) waiting`,
        meta: pendingResetReqs.map((r) => r.target_name).slice(0, 3).join(', '),
        cta: 'Review Reset',
      });
    }
    if (pendingGatePassCount > 0) {
      mgrAttentionItems.push({
        id: 'mgr-f-gatepass',
        severity: 'warn',
        label: `${pendingGatePassCount} delivery vehicle(s) waiting for Gate Pass & Odometer check`,
        meta: 'Verify driver odometer photo and release vehicle.',
        cta: 'Verify Gate Pass',
      });
    }
    if (!repStatus.morningSubmitted) {
      mgrAttentionItems.push({
        id: 'mgr-f-repmorn',
        severity: repStatus.morningOverdue ? 'critical' : 'warn',
        label: repStatus.morningOverdue
          ? 'OVERDUE: Morning Report to Agency Head (Due 10:30 AM IST)'
          : 'Morning Report to Agency Head (Alert by 10:30 AM IST)',
        meta: `Prerequisites — 1. Attendance P: ${morningAttOk ? 'OK' : 'Pending'} · 2. Gate Pass: ${morningGpOk ? 'OK' : 'Pending'} · 3. Task Progress OK`,
        cta: 'Send Morning Report',
      });
    }
    if (printQueue?.overdueGt2dCount > 0) {
      mgrAttentionItems.push({
        id: 'mgr-f-print2d',
        severity: 'critical',
        label: `${printQueue.overdueGt2dCount} document(s) overdue > 2 days in Supervisor Print Queue`,
        meta: 'Verify physical printing and filing in registers.',
        cta: 'Open Print Queue',
      });
    } else if (repStatus.eveningOverdue) {
      mgrAttentionItems.push({
        id: 'mgr-f-repeve',
        severity: 'critical',
        label: 'Evening (17:30 HR) Report due to Agency Head',
        meta: 'Submit agency readiness & closing summary.',
        cta: 'Submit Report',
      });
    }
    if (eodArchiveStatus?.weeklyHddOverdue) {
      mgrAttentionItems.push({
        id: 'mgr-f-eod-hdd',
        severity: 'critical',
        label: `WEEKLY EXTERNAL HDD BACKUP OVERDUE (${eodArchiveStatus.lastHddSync ? `${eodArchiveStatus.daysSinceLastHddSync}d ago` : 'Not logged yet'})`,
        meta: 'Ensure Supervisor copies EOD Document Stack to External HDD & confirms.',
        cta: 'Check Archive',
      });
    } else if (eodArchiveStatus?.pendingManagerReviewCount > 0) {
      mgrAttentionItems.push({
        id: 'mgr-f-eod-review',
        severity: 'warn',
        label: `${eodArchiveStatus.pendingManagerReviewCount} EOD Stack PC Save confirmation(s) awaiting Manager verification`,
        meta: 'Verify daily PC folder save, email dispatch & External HDD log.',
        cta: 'Verify Archive',
      });
    } else if (eodArchiveStatus && !eodArchiveStatus.todayPcSaved && (eodSignoff?.is_locked || repStatus.eveningSubmitted)) {
      mgrAttentionItems.push({
        id: 'mgr-f-eod-today',
        severity: 'warn',
        label: "Today's EOD Stack not yet confirmed saved on PC by Supervisor",
        meta: 'Monitor Supervisor preview, email dispatch & PC save.',
        cta: 'Monitor EOD Archive',
      });
    }
    if (returnedExpCount > 0) {
      mgrAttentionItems.push({
        id: 'mgr-f-expfwd',
        severity: 'warn',
        label: `${returnedExpCount} expense bill(s) verified by Accounts awaiting Forward to Agency Head`,
        meta: 'Review Accounts remarks and forward for sanction.',
        cta: 'Review Expenses',
      });
    } else if (!eodSignoff?.is_locked || (dss?.accounts_verified_at && !dss?.is_locked)) {
      mgrAttentionItems.push({
        id: 'mgr-f-eod',
        severity: 'warn',
        label: !eodSignoff?.is_locked
          ? `Day closing physical stock count open (${netClosingStock} cylinders)`
          : 'Daily Sales verified by Accounts — ready for Manager sign-off',
        meta: 'Complete daily Manager authentication.',
        cta: !eodSignoff?.is_locked ? 'Lock Stock' : 'Sign Daily Sales',
      });
    }
    if (todayTrips.some((tr) => !tr.forwarded_to_head)) {
      const remTrips = todayTrips.length - corrobDoneCount;
      mgrAttentionItems.push({
        id: 'mgr-f-trips',
        severity: 'info',
        label: `${remTrips} trip(s) waiting for final daily tally & Agency Head forward`,
        meta: 'Billing + Godown + Driver + Payment cross-check.',
        cta: 'Tally Trips',
      });
    }
    if (pendingReceiptsCount > 0 || awaitingMgrOkCount > 0 || overdueAuditsCount > 0) {
      mgrAttentionItems.push({
        id: 'mgr-f-ops',
        severity: overdueAuditsCount > 0 ? 'critical' : 'info',
        label: pendingReceiptsCount
          ? `${pendingReceiptsCount} Plant Truck stock receipt(s) waiting Manager check`
          : awaitingMgrOkCount
          ? `${awaitingMgrOkCount} staff task(s) waiting Manager Final OK`
          : `${overdueAuditsCount} IOCL Safety Audit(s) overdue`,
        meta: 'Open directly to review and confirm.',
        cta: 'Open',
      });
    }

    const istHr = Number(String(repStatus?.nowIst || '09:00').slice(0, 2));
    const headerRepType = !repStatus.morningSubmitted && istHr < 12 ? 'MORNING' : !repStatus.eveningSubmitted ? 'EVENING' : 'ADDITIONAL';
    const headerRepLabel =
      headerRepType === 'MORNING'
        ? 'Submit Morning Report'
        : headerRepType === 'EVENING'
        ? 'Submit Evening Report'
        : 'Add Operational Report';

    const MGR_HEAD_TITLES = {
      stack: "Today's Work & Trips",
      eod_dss: 'Stock & Daily Sales (DSS)',
      team: 'Staff & Attendance',
      godown: 'Godown Checks',
      compliance: 'Compliance & Audits',
    };

    const jumpMgr = (tab, subKey, subVal, anchor) => {
      viewMode = 'drill';
      activeTab = tab;
      sessionStorage.setItem('vitaran_mgr_tab', tab);
      if (subKey === 'ssub' && subVal) { activeStackSub = subVal; sessionStorage.setItem('vitaran_mgr_ssub', subVal); }
      if (subKey === 'esub' && subVal) { activeEodSub = subVal; sessionStorage.setItem('vitaran_mgr_esub', subVal); }
      if (subKey === 'tsub' && subVal) { activeTeamSub = subVal; sessionStorage.setItem('vitaran_mgr_tsub', subVal); }
      if (subKey === 'csub' && subVal) { activeComplianceSub = subVal; sessionStorage.setItem('vitaran_mgr_csub', subVal); }
      render();
      if (anchor) {
        setTimeout(() => {
          const el = document.getElementById(anchor);
          if (el) {
            const det = el.closest('details');
            if (det) det.open = true;
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }, 40);
      }
    };

    const mgrNowHandlers = {
      'mgr-f-pad-low': () => { sessionStorage.setItem('vitaran_acct_tab', 'pad'); onNavigate('/accounts'); },
      'mgr-f-lgs-credit': () => { sessionStorage.setItem('vitaran_acct_tab', 'credits'); onNavigate('/accounts'); },
      'mgr-f-essential-data': () => jumpMgr('stack', 'ssub', 'stack_summary', 'essential-data-tracker-card'),
      'mgr-f-att-approve': () => jumpMgr('team', 'tsub', 'attendance', 'mgr-attendance-card'),
      'mgr-f-first-run': () => jumpMgr('stack', 'ssub', 'stack_summary', 'first-run-vetting-card'),
      'mgr-f-lowstock': () => launchIoclDemandModal(avail14, avail19, avail5, netClosingStock, emptyRetToday),
      'mgr-f-resets': () => jumpMgr('team', 'tsub', 'staff'),
      'mgr-f-gatepass': () => jumpMgr('stack', 'ssub', 'trips', 'mgr-gatepass-card'),
      'mgr-f-print2d': () => { sessionStorage.setItem('vitaran_forms_focus', 'print-queue'); onNavigate('/forms'); },
      'mgr-f-eod-hdd': () => jumpMgr('stack', 'ssub', 'stack_summary', 'eod-archive-monitor-card'),
      'mgr-f-eod-review': () => jumpMgr('stack', 'ssub', 'stack_summary', 'eod-archive-monitor-card'),
      'mgr-f-eod-today': () => jumpMgr('stack', 'ssub', 'stack_summary', 'eod-archive-monitor-card'),
      'mgr-f-repmorn': () => openReportComposer('MORNING'),
      'mgr-f-repeve': () => openReportComposer('EVENING'),
      'mgr-f-expfwd': () => jumpMgr('eod_dss', 'esub', 'cash_advance'),
      'mgr-f-eod': () => jumpMgr('eod_dss', 'esub', !eodSignoff?.is_locked ? 'stock' : 'dss'),
      'mgr-f-trips': () => jumpMgr('stack', 'ssub', 'trips'),
      'mgr-f-ops': () => {
        if (pendingReceiptsCount > 0) jumpMgr('eod_dss', 'esub', 'receipts');
        else if (awaitingMgrOkCount > 0) jumpMgr('team', 'tsub', 'tasks');
        else jumpMgr('compliance', 'csub', 'audits');
      },
    };

    const mgrHeads = [
      {
        key: 'stack',
        title: "Today's Work & Trips",
        ico: 'truck',
        badgeText: `${corrobDoneCount}/${todayTrips.length} Trips`,
        badgeClass: pendingGatePassCount ? 'badge-amber' : 'badge-slate',
        meta: 'Reports, 4-way trip tally & 6-doc EOD stack',
      },
      {
        key: 'eod_dss',
        title: 'Stock & Daily Sales',
        ico: 'calculator',
        badgeText: isLowStock ? `LOW: ${netClosingStock} cyl` : formatInr(liveSalesInr),
        badgeClass: isLowStock ? 'badge-red' : 'badge-slate',
        meta: `Stock: ${netClosingStock} cyl · 2-page DSS, receipts & expenses`,
      },
      {
        key: 'team',
        title: 'Staff & Attendance',
        ico: 'users',
        badgeText: unmarkedAttNow ? `${unmarkedAttNow} Unmarked` : `${presentTodayCount}P · ${lateTodayCount}L`,
        badgeClass: unmarkedAttNow || absentTodayCount ? 'badge-amber' : 'badge-slate',
        meta: 'Daily muster, task delegation & onboarding',
      },
      {
        key: 'godown',
        title: 'Godown Checks',
        ico: 'warehouse',
        badgeText: pendingChecklists.length ? `${pendingChecklists.length} Open` : 'Checked',
        badgeClass: pendingChecklists.length ? 'badge-amber' : 'badge-green',
        meta: 'Authenticate daily/weekly godown safety checklists',
      },
      {
        key: 'compliance',
        title: 'Compliance & Audits',
        ico: 'shield',
        badgeText: overdueAuditsCount ? `${overdueAuditsCount} Overdue` : 'On Track',
        badgeClass: overdueAuditsCount ? 'badge-red' : 'badge-slate',
        meta: 'IOCL audits, statutory renewals & training',
      },
    ];

    if (viewMode === 'hub') {
      const mgrVisualHubHtml = `
        ${hasExplicitFlowPrompt ? buildMgrFlowHtml() : ''}
        ${renderAttendanceDonutBoardHtml({ staff, attendanceState: initialAttendanceState, today, compact: true })}
        ${renderVehicleFleetVisualHtml({ vehicles, tripsToday: todayTrips, mode: 'head' })}
      `;
      root.innerHTML = renderRoleFocusHub({
        id: 'mgr-focus-hub',
        roleTitle: 'Manager Desk',
        meta: `${formatIstDate(today)} · ${netClosingStock} cyl · ${formatInr(liveSalesInr)} sales`,
        scoresheetHtml: mgrVisualHubHtml,
        doNowTitle: 'Needs Action Now',
        doNowItems: mgrAttentionItems,
        emptyText: 'All Manager daily checks and reports are on track.',
        heads: mgrHeads,
        quickActionsHtml: `<button type="button" class="btn btn-sm btn-primary" data-mgr-quick-rep="${headerRepType}">${icon('fileText', 14)} <span>${headerRepLabel}</span></button>`,
      });

      bindAttendanceDonutBoard(root);
      bindVehicleFleetVisual(root);
      bindMgrFlowEvents(root);
      bindFocusHub(root, {
        onNowClick: (id) => {
          const fn = mgrNowHandlers[id];
          if (typeof fn === 'function') fn();
        },
        onHeadClick: (headKey) => jumpMgr(headKey),
      });
      root.querySelectorAll('[data-mgr-quick-rep]').forEach((btn) => {
        btn.addEventListener('click', () => openReportComposer(btn.getAttribute('data-mgr-quick-rep')));
      });
      return;
    }

    root.innerHTML = `
      ${renderDrilldownBar({
        backLabel: 'All Manager Areas',
        activeTitle: MGR_HEAD_TITLES[activeTab] || 'Manager Desk',
        actionsHtml:
          activeTab === 'stack'
            ? `<button type="button" class="btn btn-sm btn-primary" data-mgr-quick-rep="${headerRepType}">${icon('fileText', 14)} <span>${headerRepLabel}</span></button>
               <button type="button" class="btn btn-sm btn-outline" id="btn-mgr-header-reg-pack">${icon('printer', 14)} <span>Print Register</span></button>`
            : '',
      })}
      <div id="mgr-tab-body"></div>
    `;

    bindFocusHub(root, {
      onBack: () => {
        viewMode = 'hub';
        sessionStorage.removeItem('vitaran_mgr_tab');
        render();
      },
    });

    root.querySelector('#btn-mgr-header-reg-pack')?.addEventListener('click', () => {
      openDailyRegistersPackModal(
        config,
        { trips, stockEntries: allStockEntries, dss, eodSignoff, mismatches: criticalMismatches },
        cashAdvanceState?.printFormats,
        user
      );
    });

    root.querySelectorAll('[data-mgr-quick-rep]').forEach((btn) => {
      btn.addEventListener('click', () => openReportComposer(btn.getAttribute('data-mgr-quick-rep')));
    });

    renderTabBody();
  };

  const renderTabBody = () => {
    const body = root.querySelector('#mgr-tab-body');

    // TAB 1: DAILY REPORTS + FOCUSED ACTION DESK (CALM SUB-SEGMENTS)
    if (activeTab === 'stack') {
      const gdnMandateOn = config?.photoMandates?.mandate_godown_register_photo === true;
      const drvMandateOn = config?.photoMandates?.mandate_driver_logbook_photo === true;
      const secPassEmployees = staff.filter((s) => s.is_active && requiresSecurityPass(s.role));
      const secPassAlerts = secPassEmployees.filter((s) => {
        const rem = daysUntil(s.security_pass_valid_till);
        return rem === null || rem <= 30;
      });
      const pendingTrips = todayTrips.filter((tItem) => !tItem.forwarded_to_head);
      const completedTrips = todayTrips.filter((tItem) => tItem.forwarded_to_head);

      const renderTripCorrobCard = (t) => {
        const ev = evaluateTripCorroboration(t);
        const badgeCls =
          t.corroboration_status === 'AUTHENTICATED'
            ? 'badge-green'
            : t.corroboration_status === 'AUTHENTICATED_WITH_VARIANCE'
            ? 'badge-amber'
            : ev.computedStatus === 'MATCHED'
            ? 'badge-green'
            : ev.computedStatus === 'DISCREPANCY'
            ? 'badge-red'
            : 'badge-slate';
        return `
          <div class="calm-section-div" style="margin-top:0;padding-top:0;border-top:none;">
            <div class="calm-between" style="margin-bottom:10px;">
              <div>
                <strong style="font-size:15px;">${escapeHtml(t.vehicle_reg_no)}</strong> — Driver: <strong>${escapeHtml(t.driver_name)}</strong>
                <div class="calm-muted">Godown Out: ${escapeHtml(t.godown_out_name || '—')} • Gate In: ${escapeHtml(t.godown_in_name || '—')} • Billing: ${escapeHtml(t.billing_in_name || '—')}</div>
              </div>
              <span class="badge ${badgeCls}">${escapeHtml(t.forwarded_to_head ? `${t.corroboration_status} • SENT TO Agency Head` : ev.computedStatus)}</span>
            </div>
            <div class="table-wrap">
              <table class="table">
                <thead><tr><th>Checkpoint</th><th>Billing Clerk</th><th>Godown Keeper</th><th>Driver</th><th>Match</th></tr></thead>
                <tbody>
                  <tr>
                    <td><strong>Morning Out / Loaded</strong></td>
                    <td>${ev.billingIssuedTotal} Invoices</td>
                    <td>${ev.godownFilledOut} Filled</td>
                    <td>${ev.driverLoaded ?? 'Pending'} Confirmed</td>
                    <td>${ev.godownFilledOut === ev.driverLoaded && (ev.billingIssuedTotal === 0 || ev.billingIssuedTotal === ev.godownFilledOut) ? '<span class="badge badge-green">MATCHED</span>' : '<span class="badge badge-red">CHECK</span>'}</td>
                  </tr>
                  <tr>
                    <td><strong>Evening Returns</strong></td>
                    <td>${t.billing_returned_invoices ?? 'Pending'} Ret. Inv</td>
                    <td>${ev.godownEmpties ?? '—'} Empty + ${ev.godownUndelivered ?? '—'} Undel.</td>
                    <td>${ev.driverEmpties ?? '—'} Empty + ${ev.driverUndelivered ?? '—'} Undel.</td>
                    <td>${ev.variances.length === 0 && ev.waitingFor.length === 0 ? '<span class="badge badge-green">MATCHED</span>' : '<span class="badge badge-red">VARIANCE</span>'}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            ${
              ev.variances.length
                ? `<div class="alert-banner CRITICAL" style="margin-top:10px;">
                    <div><strong>EXACT VARIANCES:</strong><br/>${ev.variances.map((v) => `• ${escapeHtml(v)}`).join('<br/>')}</div>
                  </div>`
                : ''
            }
            ${
              t.start_odo_photo_data_url || t.eod_odo_photo_data_url
                ? `<div class="calm-row" style="margin-top:8px;">
                    ${t.start_odo_photo_data_url && sanitizeImageSrc(t.start_odo_photo_data_url) ? `<img src="${escapeHtml(sanitizeImageSrc(t.start_odo_photo_data_url))}" class="photo-thumb" style="max-height:56px;" alt="Start Odo" />` : ''}
                    ${t.eod_odo_photo_data_url && sanitizeImageSrc(t.eod_odo_photo_data_url) ? `<img src="${escapeHtml(sanitizeImageSrc(t.eod_odo_photo_data_url))}" class="photo-thumb" style="max-height:56px;" alt="End Odo" />` : ''}
                    <span class="badge ${t.start_odo_verified_at ? 'badge-green' : 'badge-amber'}">Start Odo: ${t.start_odo_verified_at ? `Verified (${escapeHtml(t.start_odo_verified_name || '')})` : 'Unverified'}</span>
                    <span class="badge ${t.end_odo_verified_at ? 'badge-green' : 'badge-amber'}">End Odo: ${t.end_odo_verified_at ? `Verified (${escapeHtml(t.end_odo_verified_name || '')})` : 'Unverified'}</span>
                  </div>`
                : ''
            }
            ${
              t.forwarded_to_head
                ? `<div style="margin-top:10px;font-size:13px;color:var(--green-700);">✓ Authenticated &amp; Forwarded to Agency Head by <strong>${escapeHtml(t.corroborated_name)}</strong> at ${formatIstDateTime(t.corroborated_at)}</div>`
                : `<div class="calm-row" style="margin-top:12px;">
                    <input class="input" style="flex:1;min-width:220px;" id="note-${escapeHtml(t.trip_id)}" placeholder="${
                      ev.computedStatus === 'DISCREPANCY'
                        ? 'MANDATORY discrepancy resolution note (>=10 chars)...'
                        : 'Optional Manager remarks...'
                    }" value="${escapeHtml(t.discrepancy_notes || '')}" />
                    <button type="button" class="btn btn-primary" data-auth-trip="${escapeHtml(t.trip_id)}" ${ev.waitingFor.length ? 'disabled' : ''}>
                      Authenticate &amp; Forward to Agency Head
                    </button>
                  </div>`
            }
          </div>
        `;
      };

      const activeTripObj = pendingTrips.find((x) => x.trip_id === activeTripWbId) || pendingTrips[0] || null;
      if (activeTripObj) activeTripWbId = activeTripObj.trip_id;

      const attRowsToday = attendanceState?.monthlySummary || [];
      const absentTodayCount = attRowsToday.filter((r) => r.statusOnDate === 'ABSENT').length;
      const mgrPendingStartAuth = todayTrips.filter((tr) => tr.godown_out_at && tr.driver_started_at && !tr.gate_out_authorized_at);
      const mgrPendingEndOdo = todayTrips.filter((tr) => tr.driver_submitted_at && !tr.end_odo_verified_at);
      const mgrSurpriseToday = (surpriseChecksState?.records || []).find((r) => r.check_date === today && r.target_domain === 'MANAGER') || null;
      const mgrSurpriseHist = (surpriseChecksState?.records || []).filter((r) => r.target_domain === 'MANAGER');
      const supSurpriseToday = (surpriseChecksState?.records || []).find((r) => r.check_date === today && r.target_domain === 'SUPERVISOR') || null;
      const matchedPendingTrips = pendingTrips.filter((tr) => evaluateTripCorroboration(tr).computedStatus === 'MATCHED');

      body.innerHTML = `
        ${renderResetRequestsCardHtml(pendingResetReqs)}
        ${renderMailFolderPuSignoffCardHtml({ afternoonState, roleStage: 'MANAGER', today })}

        ${
          mgrPendingStartAuth.length || mgrPendingEndOdo.length
            ? `<div class="v-panel no-print" id="mgr-gatepass-card">
                <div class="v-between" style="margin-bottom:10px;">
                  <div>
                    <h3 class="card-title">${icon('shield', 17)} <span>Gate Pass &amp; Odometer Photo Verification</span></h3>
                    <p class="card-subtitle">Driver locations and live Odometer photos waiting for release or close approval.</p>
                  </div>
                  <span class="badge badge-amber">${mgrPendingStartAuth.length + mgrPendingEndOdo.length} Waiting</span>
                </div>
                <div class="v-stack">
                  ${mgrPendingStartAuth
                    .map(
                      (tr) => `
                    <div class="calm-action-card gate-zone-out">
                      <div class="calm-action-card-main">
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                          <span class="gate-pill-out">${icon('godownOut', 14)} <span>GATE OUT</span></span>
                          <strong>${escapeHtml(tr.vehicle_reg_no)} — ${escapeHtml(tr.driver_name)} (Morning Gate Pass)</strong>
                        </div>
                        <div class="calm-muted">Start Odo: <strong class="mono">${tr.start_odometer_km} km</strong> · Loaded: <strong class="mono">${tr.driver_loaded_confirmed}</strong> · Locations: <strong>${escapeHtml((tr.area_codes || []).map((c) => `Area ${c}`).join(', ') || '—')}</strong></div>
                        ${tr.start_odo_photo_data_url && sanitizeImageSrc(tr.start_odo_photo_data_url) ? `<img src="${escapeHtml(sanitizeImageSrc(tr.start_odo_photo_data_url))}" class="photo-thumb" style="max-height:64px;margin-top:6px;" alt="Start Odometer" />` : ''}
                      </div>
                      <div class="calm-action-card-cta">
                        <button type="button" class="btn btn-gate-out" data-mgr-auth-gate="${escapeHtml(tr.trip_id)}" data-stage="START">${icon('zap', 15)} <span>1-Click Issue Gate Pass</span></button>
                        <div class="calm-muted" style="font-size:10.5px;margin-top:3px;text-align:right;">Auto-ticks Docs, Chain &amp; Fit ✓</div>
                      </div>
                    </div>`
                    )
                    .join('')}
                  ${mgrPendingEndOdo
                    .map(
                      (tr) => `
                    <div class="calm-action-card gate-zone-in">
                      <div class="calm-action-card-main">
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                          <span class="gate-pill-in">${icon('godownIn', 14)} <span>GATE IN · RETURN</span></span>
                          <strong>${escapeHtml(tr.vehicle_reg_no)} — ${escapeHtml(tr.driver_name)} (Return Odometer)</strong>
                        </div>
                        <div class="calm-muted">End Odo: <strong class="mono">${tr.end_odometer_km} km</strong> · Delivered: ${tr.delivered_count} / Empties: ${tr.driver_empty_returned}</div>
                        ${tr.eod_odo_photo_data_url && sanitizeImageSrc(tr.eod_odo_photo_data_url) ? `<img src="${escapeHtml(sanitizeImageSrc(tr.eod_odo_photo_data_url))}" class="photo-thumb" style="max-height:64px;margin-top:6px;" alt="End Odometer" />` : ''}
                      </div>
                      <div class="calm-action-card-cta">
                        <button type="button" class="btn btn-gate-in" data-mgr-auth-gate="${escapeHtml(tr.trip_id)}" data-stage="END">${icon('godownIn', 15)} <span>Verify Return Odo</span></button>
                      </div>
                    </div>`
                    )
                    .join('')}
                </div>
              </div>`
            : ''
        }

        ${renderSubSegmentBar({
          activeKey: activeStackSub,
          dataAttr: 'data-ssub',
          items: [
            { key: 'trips', label: '1. Trip Tally', badgeText: pendingTrips.length ? `${pendingTrips.length} Pending` : `${todayTrips.length} Done`, badgeClass: pendingTrips.length ? 'badge-amber' : 'badge-green' },
            { key: 'outcampus', label: '2. Outside Refills', badgeText: outcampusRec ? (outcampusRec.band_gt_9_count > 0 ? `>9d: ${outcampusRec.band_gt_9_count}` : 'Done') : 'Due', badgeClass: outcampusRec?.band_gt_9_count > 0 ? 'badge-red' : outcampusRec ? 'badge-green' : 'badge-amber' },
            { key: 'stack_summary', label: '3. Closing Stack', badgeText: `${corrobDoneCount}/${todayTrips.length}` },
            {
              key: 'reports',
              label: '4. Reports & Checks',
              badgeText: !repStatus.morningSubmitted || !repStatus.eveningSubmitted ? 'Due' : 'Sent',
              badgeClass: repStatus.morningOverdue || repStatus.eveningOverdue ? 'badge-red' : !repStatus.morningSubmitted || !repStatus.eveningSubmitted ? 'badge-amber' : 'badge-green',
            },
          ],
        })}

        ${
          activeStackSub === 'trips'
            ? `${
                !todayTrips.length
                  ? `<div class="v-panel no-print"><p class="calm-muted" style="margin:0;">No delivery trips recorded today yet.</p></div>`
                  : `${
                      matchedPendingTrips.length > 1
                        ? `<div class="info-strip no-print">
                            <span><strong>${matchedPendingTrips.length} trip(s) fully matched</strong> across Billing, Godown, Driver &amp; Cashless payment.</span>
                            <button type="button" class="btn btn-sm btn-primary" id="btn-mgr-approve-all-matched">Approve All ${matchedPendingTrips.length} Matched Trips</button>
                          </div>`
                        : ''
                    }
                    ${
                      pendingTrips.length
                        ? renderWorkbench({
                            id: 'mgr-trip-wb',
                            title: 'Trip Tally (Bill vs Godown vs Driver vs Payment)',
                            stepLabel: `${corrobDoneCount} / ${todayTrips.length} Sent`,
                            items: pendingTrips.map((tr) => {
                              const ev = evaluateTripCorroboration(tr);
                              return {
                                id: tr.trip_id,
                                label: tr.vehicle_reg_no,
                                meta: ev.computedStatus === 'DISCREPANCY' ? 'Variance' : ev.waitingFor.length ? 'Waiting' : 'Matched',
                                tone: ev.computedStatus === 'DISCREPANCY' ? 'danger' : ev.waitingFor.length ? 'warn' : 'ok',
                              };
                            }),
                            activeId: activeTripWbId,
                            bodyHtml: activeTripObj ? renderTripCorrobCard(activeTripObj) : '',
                          })
                        : `<div class="info-strip" style="margin-bottom:16px;"><span>All ${todayTrips.length} trip(s) today verified and sent to Agency Head.</span><button type="button" class="btn btn-sm btn-outline" data-ssub-jump="stack_summary">Open Daily Closing Stack</button></div>`
                    }
                    ${
                      completedTrips.length
                        ? renderDisclosure({
                            id: 'mgr-completed-trips-details',
                            summary: 'Verified & Forwarded Trips',
                            count: completedTrips.length,
                            badgeClass: 'badge-green',
                            bodyHtml: completedTrips.map(renderTripCorrobCard).join('<hr class="calm-section-div" />'),
                          })
                        : ''
                    }`
              }`
            : ''
        }

        ${
          activeStackSub === 'reports'
            ? `${!mgrFlowDismissed ? buildMgrFlowHtml() : ''}
              ${renderDisclosure({
                id: 'mgr-life-bar-disclosure',
                summary: `Daily Appointment Strength (${attRowsToday.length - attRowsToday.filter((r) => !r.statusOnDate).length}/${attRowsToday.length} Marked · Manage in Staff & Attendance)`,
                count: `${absentTodayCount} Absent`,
                badgeClass: absentTodayCount > 0 ? 'badge-red' : 'badge-green',
                open: false,
                bodyHtml: renderAppointmentLifeBar({
                  attendanceSummary: attRowsToday,
                  staff,
                  title: 'Appointment Strength Overview',
                }),
              })}

              ${renderDisclosure({
                id: 'mgr-surprise-check-card',
                summary: `Daily IOCL Surprise Check (Manager Domain)${mgrSurpriseToday ? ` — ${mgrSurpriseToday.selected_check_title}` : ' — Waiting Agency Head Selection'}`,
                count: mgrSurpriseToday?.status || 'Waiting Agency Head',
                badgeClass: mgrSurpriseToday?.status === 'REVIEWED_HEAD' ? 'badge-green' : mgrSurpriseToday ? 'badge-amber' : 'badge-slate',
                open: mgrSurpriseToday?.status === 'ASSIGNED',
                bodyHtml: `${
                  !mgrSurpriseToday
                    ? `<p class="calm-muted" style="margin:0;">Waiting for Agency Head to pick 1 of today's 3 IOCL checks.</p>`
                    : mgrSurpriseToday.status === 'ASSIGNED'
                    ? `<form id="mgr-surprise-eod-form">
                        <input type="hidden" name="check_id" value="${escapeHtml(mgrSurpriseToday.check_id)}" />
                        <div class="info-strip" style="margin-bottom:10px;">
                          <div>
                            <strong>${escapeHtml(mgrSurpriseToday.selected_check_title)}</strong>
                            <div class="calm-muted">${escapeHtml(mgrSurpriseToday.selected_instructions)}${mgrSurpriseToday.head_note ? ` · Agency Head Note: "${escapeHtml(mgrSurpriseToday.head_note)}"` : ''}</div>
                          </div>
                          <span class="badge badge-navy">${escapeHtml(mgrSurpriseToday.selected_check_category)}</span>
                        </div>
                        <div class="grid-3">
                          <div class="form-row">
                            <label class="form-label">${escapeHtml(mgrSurpriseToday.selected_metric_label || 'Items Checked')} *</label>
                            <input class="input" type="number" min="1" name="items_checked_count" value="10" required />
                          </div>
                          <div class="form-row">
                            <label class="form-label">Leaks / Defects Found</label>
                            <input class="input" type="number" min="0" name="defects_found_count" value="0" required />
                          </div>
                          <div class="form-row">
                            <label class="form-label">Outcome *</label>
                            <select class="input" name="outcome">
                              <option value="PASS">PASS (Compliant)</option>
                              <option value="DEFECT_FOUND">DEFECT_FOUND (Action Taken)</option>
                            </select>
                          </div>
                        </div>
                        <div class="form-row">
                          <label class="form-label">Inspection Findings &amp; Action *</label>
                          <input class="input" name="findings_remarks" required minlength="5" placeholder="e.g. Verified 10 Suraksha tubes / showroom valve seals clean" />
                        </div>
                        <button type="submit" class="btn btn-primary">${icon('check', 15)} <span>Submit Surprise Check to Agency Head</span></button>
                      </form>`
                    : `<div class="info-strip">
                        <div>
                          <strong>${escapeHtml(mgrSurpriseToday.selected_check_title)}</strong>
                          <div class="calm-muted">${escapeHtml(mgrSurpriseToday.selected_metric_label)}: <strong>${mgrSurpriseToday.items_checked_count}</strong> · Defects: <strong>${mgrSurpriseToday.defects_found_count}</strong> · <strong>${escapeHtml(mgrSurpriseToday.outcome)}</strong> — ${escapeHtml(mgrSurpriseToday.findings_remarks)}</div>
                        </div>
                        <span class="badge badge-green">${escapeHtml(mgrSurpriseToday.status === 'REVIEWED_HEAD' ? `Reviewed (${mgrSurpriseToday.head_reviewed_name})` : 'Sent to Agency Head')}</span>
                      </div>`
                }
                ${mgrSurpriseHist.length ? `<div class="table-wrap" style="margin-top:10px;"><table class="table"><thead><tr><th>Date</th><th>Check</th><th>Checked / Defects</th><th>Outcome</th><th>Status</th></tr></thead><tbody>${mgrSurpriseHist.map((r) => `<tr><td>${formatIstDate(r.check_date)}</td><td><strong>${escapeHtml(r.selected_check_title)}</strong></td><td class="mono">${r.items_checked_count ?? '—'} / ${r.defects_found_count ?? '—'}</td><td>${escapeHtml(r.outcome || 'PENDING')}</td><td><span class="badge ${r.status === 'REVIEWED_HEAD' ? 'badge-green' : 'badge-amber'}">${escapeHtml(r.status)}</span></td></tr>`).join('')}</tbody></table></div>` : ''}`,
              })}

              ${renderDisclosure({
                id: 'mgr-sup-it-auth-card',
                summary: `Supervisor Daily IT / CCTV / Surprise Task${supSurpriseToday ? ` — ${supSurpriseToday.selected_check_title}` : ' — Waiting Agency Head'}`,
                count: supSurpriseToday?.manager_authenticated_at ? 'Authenticated' : supSurpriseToday?.status || 'Pending Agency Head',
                badgeClass: supSurpriseToday?.manager_authenticated_at || supSurpriseToday?.status === 'REVIEWED_HEAD' ? 'badge-green' : supSurpriseToday?.status === 'SUBMITTED_EOD' ? 'badge-navy' : 'badge-amber',
                open: supSurpriseToday?.status === 'SUBMITTED_EOD',
                bodyHtml: !supSurpriseToday
                  ? `<p class="calm-muted" style="margin:0;">Agency Head selects 1 daily random check (including IT Security &amp; CCTV Upkeep) directly for Supervisor.</p>`
                  : `<div class="info-strip" style="margin-bottom:0;">
                      <div>
                        <strong>${escapeHtml(supSurpriseToday.selected_check_title)}</strong>
                        <div class="calm-muted">
                          ${
                            supSurpriseToday.submitted_at
                              ? `Supervisor EOD (${escapeHtml(supSurpriseToday.submitted_by_name)}): ${escapeHtml(supSurpriseToday.outcome)} · ${escapeHtml(supSurpriseToday.selected_metric_label)}: ${supSurpriseToday.items_checked_count} · Defects: ${supSurpriseToday.defects_found_count} — "${escapeHtml(supSurpriseToday.findings_remarks || '')}"`
                              : `Assigned by Agency Head (${formatIstDateTime(supSurpriseToday.approved_at)}) — awaiting Supervisor EOD completion`
                          }
                        </div>
                      </div>
                      ${
                        supSurpriseToday.status === 'SUBMITTED_EOD'
                          ? `<button type="button" class="btn btn-sm btn-primary" id="btn-mgr-auth-sup-surprise" data-sup-check-id="${escapeHtml(supSurpriseToday.check_id)}">Authenticate &amp; Append to EOD Report</button>`
                          : supSurpriseToday.manager_authenticated_at
                          ? `<span class="badge badge-green">Authenticated (${escapeHtml(supSurpriseToday.manager_authenticated_name)}) · Appended to EOD</span>`
                          : `<span class="badge badge-slate">${escapeHtml(supSurpriseToday.status)}</span>`
                      }
                    </div>`,
              })}

              <div class="v-panel no-print" id="mgr-formal-reports-card">
                <div class="v-between" style="margin-bottom:10px;">
                  <div>
                    <h3 class="card-title">${icon('mail', 17)} <span>Daily Reports to Agency Head</span></h3>
                    <p class="card-subtitle">Morning Readiness (10:30 AM) &amp; Evening Operations (17:30 HR) · Sup Check: ${supSurpriseToday ? supSurpriseToday.status : 'Waiting Agency Head'}</p>
                  </div>
                  <div class="v-row">
                    <span class="badge ${repStatus.morningSubmitted ? 'badge-green' : repStatus.morningOverdue ? 'badge-red' : 'badge-amber'}">
                      Morning: ${repStatus.morningSubmitted ? 'Sent' : repStatus.morningOverdue ? 'Overdue' : 'Due 10:30'}
                    </span>
                    <span class="badge ${repStatus.eveningSubmitted ? 'badge-green' : repStatus.eveningOverdue ? 'badge-red' : 'badge-amber'}">
                      Evening: ${repStatus.eveningSubmitted ? 'Sent' : repStatus.eveningOverdue ? 'Overdue' : 'Due 17:30'}
                    </span>
                  </div>
                </div>

                <div class="v-row" style="margin-bottom:10px;">
                  <button type="button" class="btn btn-sm ${repStatus.morningSubmitted ? 'btn-outline' : 'btn-primary'}" id="btn-mgr-rep-morning">
                    ${icon('clock', 14)} <span>Morning Report (10:30)</span>
                  </button>
                  <button type="button" class="btn btn-sm ${repStatus.eveningOverdue || (repStatus.morningSubmitted && !repStatus.eveningSubmitted) ? 'btn-primary' : 'btn-outline'}" id="btn-mgr-rep-evening">
                    ${icon('fileText', 14)} <span>Evening Report (17:30)</span>
                  </button>
                  <button type="button" class="btn btn-sm btn-outline" id="btn-mgr-rep-additional">
                    ${icon('camera', 14)} <span>Additional Report</span>
                  </button>
                  <button type="button" class="btn btn-sm btn-outline" id="btn-mgr-snooze-report">
                    ${icon('clock', 14)} <span>Snooze / Not Required → Agency Head</span>
                  </button>
                </div>

                ${
                  (reportSnoozes || []).length
                    ? renderDisclosure({
                        id: 'mgr-report-snoozes-disclosure',
                        summary: `Report Exemptions / Snoozes (${reportSnoozes.length})`,
                        open: (reportSnoozes || []).some((s) => s.status === 'PENDING_HEAD'),
                        bodyHtml: `<div class="table-wrap"><table class="table">
                          <thead><tr><th>Date &amp; Report</th><th>Justification</th><th>Agency Head Status &amp; Remark</th></tr></thead>
                          <tbody>
                            ${reportSnoozes
                              .slice(0, 8)
                              .map(
                                (s) => `<tr>
                                  <td><strong>${formatIstDate(s.target_date)}</strong> · <span class="badge badge-navy">${escapeHtml(s.report_type)}</span></td>
                                  <td>${escapeHtml(s.reason)}</td>
                                  <td>
                                    <span class="badge ${s.status === 'APPROVED_BY_HEAD' ? 'badge-green' : s.status === 'DECLINED_BY_HEAD' ? 'badge-red' : 'badge-amber'}">${escapeHtml(s.status)}</span>
                                    ${s.head_remarks ? `<div class="calm-muted">${escapeHtml(s.head_remarks)}</div>` : ''}
                                  </td>
                                </tr>`
                              )
                              .join('')}
                          </tbody>
                        </table></div>`,
                      })
                    : ''
                }

                ${
                  managerReports.length
                    ? renderDisclosure({
                        id: 'mgr-reports-history-details',
                        summary: `Submitted Reports History (${managerReports.length})`,
                        bodyHtml: `<div class="table-wrap"><table class="table">
                          <thead><tr><th>Date &amp; Type</th><th>Title</th><th>Agency Head Status</th><th>Action</th></tr></thead>
                          <tbody>
                            ${managerReports
                              .slice(0, 8)
                              .map(
                                (rep) => `<tr>
                                  <td><strong>${formatIstDate(rep.report_date)}</strong> <span class="badge badge-navy">${escapeHtml(rep.report_type)}</span></td>
                                  <td><strong>${escapeHtml(rep.title)}</strong></td>
                                  <td><span class="badge ${rep.head_acknowledged_at ? 'badge-green' : 'badge-amber'}">${rep.head_acknowledged_at ? 'Acknowledged' : 'Sent'}</span></td>
                                  <td><button type="button" class="btn btn-sm btn-outline" data-view-mgr-rep="${escapeHtml(rep.report_id)}">Preview / Print</button></td>
                                </tr>`
                              )
                              .join('')}
                          </tbody>
                        </table></div>`,
                      })
                    : ''
                }
              </div>`
            : ''
        }

        ${
          activeStackSub === 'outcampus'
            ? `<div class="card" id="outcampus-pending-card">
                <div class="card-header">
                  <div>
                    <h3 class="card-title">${icon('clock', 17)} <span>${escapeHtml(t('outcampus_h'))}</span></h3>
                    <p class="card-subtitle">${escapeHtml(t('outcampus_sub'))}</p>
                  </div>
                  <span class="badge ${outcampusRec ? 'badge-green' : 'badge-amber'}">${outcampusRec ? 'UPDATED TODAY ✓' : 'EVENING UPDATE DUE'}</span>
                </div>
                <form id="outcampus-pending-form">
                  <div class="grid-3">
                    <div class="form-row">
                      <label class="form-label">0–6 Days Pending (Nos.)</label>
                      <div class="num-stepper">
                        <button type="button" class="step-btn" data-ocstep="#oc-b06" data-delta="-1">${icon('minus', 16)}</button>
                        <input class="input" type="number" min="0" name="band_0_6_count" id="oc-b06" value="${outcampusRec?.band_0_6_count ?? 0}" required />
                        <button type="button" class="step-btn" data-ocstep="#oc-b06" data-delta="1">${icon('plus', 16)}</button>
                      </div>
                    </div>
                    <div class="form-row">
                      <label class="form-label">7–9 Days Pending (Nos.) *</label>
                      <div class="num-stepper">
                        <button type="button" class="step-btn" data-ocstep="#oc-b79" data-delta="-1">${icon('minus', 16)}</button>
                        <input class="input" type="number" min="0" name="band_7_9_count" id="oc-b79" value="${outcampusRec?.band_7_9_count ?? 0}" required />
                        <button type="button" class="step-btn" data-ocstep="#oc-b79" data-delta="1">${icon('plus', 16)}</button>
                      </div>
                    </div>
                    <div class="form-row">
                      <label class="form-label" style="color:var(--red-700);">&gt; 9 Days Pending (Nos.) *</label>
                      <div class="num-stepper">
                        <button type="button" class="step-btn" data-ocstep="#oc-b9p" data-delta="-1">${icon('minus', 16)}</button>
                        <input class="input" type="number" min="0" name="band_gt_9_count" id="oc-b9p" value="${outcampusRec?.band_gt_9_count ?? 0}" required />
                        <button type="button" class="step-btn" data-ocstep="#oc-b9p" data-delta="1">${icon('plus', 16)}</button>
                      </div>
                    </div>
                  </div>
                  <div class="grid-2">
                    <div class="form-row" id="oc-r79-wrap">
                      <label class="form-label">Exact Reason for 7–9 Days Band <span id="oc-r79-req"></span></label>
                      <input class="input" name="reason_7_9" id="oc-r79-in" value="${escapeHtml(outcampusRec?.reason_7_9 || '')}" placeholder="Mandatory exact reason whenever 7–9d > 0" />
                      <div class="quick-chips">
                        <button type="button" class="chip-btn" data-occhip="#oc-r79-in" data-val="Consumer outstation on TD; confirmed delivery tomorrow">Consumer TD / Outstation</button>
                        <button type="button" class="chip-btn" data-occhip="#oc-r79-in" data-val="Gate pass / security escort clearance awaited">Gate Pass Pending</button>
                      </div>
                    </div>
                    <div class="form-row" id="oc-r9p-wrap">
                      <label class="form-label" style="color:var(--red-700);">Exact Reason for &gt; 9 Days Band <span id="oc-r9p-req"></span></label>
                      <input class="input" name="reason_gt_9" id="oc-r9p-in" value="${escapeHtml(outcampusRec?.reason_gt_9 || '')}" placeholder="Mandatory exact reason whenever >9d > 0" />
                      <div class="quick-chips">
                        <button type="button" class="chip-btn" data-occhip="#oc-r9p-in" data-val="Quarter locked / consumer away; phone follow-up logged">Locked Quarter (Verified)</button>
                        <button type="button" class="chip-btn" data-occhip="#oc-r9p-in" data-val="Consumer e-KYC / address mismatch escalated to Billing">Address/KYC Escalated</button>
                      </div>
                    </div>
                  </div>
                  <button type="submit" class="btn btn-navy btn-block">${icon('check', 16)} <span>${escapeHtml(t('outcampus_save'))}</span></button>
                </form>
              </div>`
            : ''
        }

        ${
          activeStackSub === 'stack_summary'
            ? `<div class="card">
                <div class="card-header">
                  <div>
                    <h3 class="card-title">End-of-Day Documents Stack (6 Docs) — ${formatIstDate(today)}</h3>
                    <p class="card-subtitle">Readiness summary across all 6 daily accountability records.</p>
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                    <button type="button" class="btn btn-sm btn-navy" id="btn-mgr-reg-pack">${icon('folderCheck', 14)} <span>Daily Operations Register</span></button>
                    <button type="button" class="btn btn-sm btn-outline" id="btn-preview-email-eod-stack">${icon('mail', 14)} <span>Preview &amp; Email Stack</span></button>
                    ${canCustomizePrintFormats(user) ? formatStudioBtnHtml('btn-mgr-stack-format-studio', 'DAILY_CLOSING_REGISTERS', 'Share / Fresh Format') : ''}
                    ${
                      canSendToSupervisorPrint(user)
                        ? `<button type="button" class="btn btn-sm btn-primary" id="btn-print-eod-stack">
                            ${icon('printer', 15)}
                            <span>${escapeHtml(printBtnLabel(user, 'Print 6-Doc EOD Stack (A4)', 'Send EOD Stack to Print Queue'))}</span>
                          </button>`
                        : `<span class="badge badge-slate">Print: Operational Staff Only</span>`
                    }
                  </div>
                </div>
                <div class="table-wrap">
                  <table class="table">
                    <thead><tr><th>EOD Document</th><th>Readiness</th><th>Key Figure</th><th>Action</th></tr></thead>
                    <tbody>
                      <tr>
                        <td><strong>Doc 1: 4-Way Corroborated Trips</strong></td>
                        <td><span class="badge ${corrobDoneCount === todayTrips.length ? 'badge-green' : 'badge-amber'}">${corrobDoneCount} / ${todayTrips.length} Sent</span></td>
                        <td>Net Delivered: <strong>${netDeliveredTotal}</strong> cyl</td>
                        <td><button type="button" class="btn btn-sm btn-outline" data-ssub-jump="trips">Verify Trips</button></td>
                      </tr>
                      <tr>
                        <td><strong>Doc 2: EOD Physical Stock Certificate</strong></td>
                        <td><span class="badge ${eodSignoff?.is_locked ? 'badge-green' : 'badge-red'}">${eodSignoff?.is_locked ? 'LOCKED ✓' : 'PENDING'}</span></td>
                        <td>Closing: <strong>${netClosingStock}</strong> ${eodSignoff ? `| Phys: ${eodSignoff.physical_counted_total}` : ''}</td>
                        <td><button type="button" class="btn btn-sm btn-outline" data-go-tab="eod_dss" data-go-esub="stock">${eodSignoff ? 'View / Print' : 'Lock Stock'}</button></td>
                      </tr>
                      <tr>
                        <td><strong>Doc 3: 2-Page Daily Sales Summary (DSS)</strong></td>
                        <td><span class="badge ${dss?.is_locked ? 'badge-green' : dss?.accounts_verified_at ? 'badge-navy' : 'badge-amber'}">${dss?.is_locked ? 'LOCKED ✓' : dss?.accounts_verified_at ? 'READY' : 'WAIT ACCTS'}</span></td>
                        <td>${dss ? formatInr(dss.gross_sales_inr) : 'Not prepared yet'}</td>
                        <td><button type="button" class="btn btn-sm btn-outline" data-go-tab="eod_dss" data-go-esub="dss">${dss?.is_locked ? 'View / Print 2P' : 'Countersign'}</button></td>
                      </tr>
                      <tr>
                        <td><strong>Doc 4: Staggered Godown Safety Checklists</strong></td>
                        <td><span class="badge ${pendingChecklists.length ? 'badge-amber' : 'badge-green'}">${todayChecklists.length} Today • ${pendingChecklists.length} Pending</span></td>
                        <td>Godown IC → Manager Direct</td>
                        <td><button type="button" class="btn btn-sm btn-outline" data-go-tab="compliance">Check &amp; Lock</button></td>
                      </tr>
                      <tr>
                        <td><strong>Doc 5: Directives &amp; Tasks EOD Report</strong></td>
                        <td><span class="badge ${tasks.some((tItem) => tItem.status === 'MANAGER_OK_FOR_EOD') || directives.some((d) => d.status === 'READY_FOR_EOD') ? 'badge-navy' : 'badge-green'}">${tasks.filter((tItem) => tItem.status === 'MANAGER_OK_FOR_EOD').length} Ready</span></td>
                        <td>Supervisor Auth + Manager OK</td>
                        <td><button type="button" class="btn btn-sm btn-primary" id="btn-consolidate-eod-tasks">Send EOD Report</button></td>
                      </tr>
                      <tr>
                        <td><strong>Doc 6: Evening Out-of-Campus Pending</strong></td>
                        <td><span class="badge ${outcampusRec ? (outcampusRec.band_gt_9_count > 0 ? 'badge-red' : 'badge-green') : 'badge-amber'}">${outcampusRec ? `0–6d:${outcampusRec.band_0_6_count} | 7–9d:${outcampusRec.band_7_9_count} | >9d:${outcampusRec.band_gt_9_count}` : 'DUE'}</span></td>
                        <td>${outcampusRec ? `By ${escapeHtml(outcampusRec.updated_by_name)}` : 'Enter bands'}</td>
                        <td><button type="button" class="btn btn-sm btn-outline" data-ssub-jump="outcampus">Update Bands</button></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
              ${renderDisclosure({
                id: 'mgr-stack-trackers-disclosure',
                summary: 'EOD Archive, First-Run Vetting & Essential Data Trackers',
                open: false,
                bodyHtml: `
                  ${renderEssentialDataTrackerCardHtml({ state: essentialState, viewRole })}
                  ${renderFirstRunVettingQueueCardHtml({ queue: firstRunQueue, viewRole })}
                  ${renderEodArchiveMonitorCardHtml({ status: eodArchiveStatus, user, viewRole, mode: 'manager' })}
                `,
              })}
              <details class="vitaran-details no-print" id="mgr-setup-admin-drawer">
                <summary>Agency Setup &amp; Security Passes — Photo Mandates (${(gdnMandateOn ? 1 : 0) + (drvMandateOn ? 1 : 0)}/2 ON) • Security Passes (${secPassAlerts.length} Due)</summary>
                <div class="vitaran-details-body">
                  ${
                    viewRole !== 'SUPERADMIN' && config?.headCapabilities?.cap_delivery_areas !== false
                      ? `<div class="info-strip">
                          <span>Configure Zone East / West Delivery Pockets</span>
                          <button type="button" class="btn btn-sm btn-outline" id="btn-mgr-manage-areas">${icon('settings', 14)} <span>Manage Delivery Areas</span></button>
                        </div>`
                      : ''
                  }
                  <div class="grid-2">
                    <div class="card" style="margin-bottom:0;" id="mgr-photo-mandates-card">
                      <div class="card-header" style="margin-bottom:8px;">
                        <div>
                          <h3 class="card-title">${icon('camera', 16)} <span>Daily Register &amp; Logbook Photo Mandates</span></h3>
                          <p class="card-subtitle">When ON, staff must attach register/logbook page photos before submitting.</p>
                        </div>
                      </div>
                      <div style="display:flex;flex-direction:column;gap:8px;">
                        <div class="info-strip" style="margin-bottom:0;">
                          <div><strong style="font-size:13px;">Godown Daily Register Photo</strong><div style="font-size:12px;color:var(--slate-500);">/godown Stock &amp; SQC</div></div>
                          <button type="button" class="btn btn-sm ${gdnMandateOn ? 'btn-primary' : 'btn-outline'}" id="btn-toggle-mandate-gdn">${gdnMandateOn ? 'Mandate ON ✓' : 'Mandate OFF'}</button>
                        </div>
                        <div class="info-strip" style="margin-bottom:0;">
                          <div><strong style="font-size:13px;">Driver Trip Logbook Photo</strong><div style="font-size:12px;color:var(--slate-500);">/driver Close Trip</div></div>
                          <button type="button" class="btn btn-sm ${drvMandateOn ? 'btn-primary' : 'btn-outline'}" id="btn-toggle-mandate-drv">${drvMandateOn ? 'Mandate ON ✓' : 'Mandate OFF'}</button>
                        </div>
                      </div>
                    </div>

                    <div class="card" style="margin-bottom:0;" id="mgr-sec-pass-card">
                      <div class="card-header" style="margin-bottom:8px;">
                        <div>
                          <h3 class="card-title">${icon('shield', 16)} <span>Employee Security Pass Compliance</span></h3>
                          <p class="card-subtitle">Civilian agency employees only.</p>
                        </div>
                        <span class="badge ${secPassAlerts.length ? 'badge-amber' : 'badge-green'}">
                          ${secPassAlerts.length ? `${secPassAlerts.length} Due` : `All ${secPassEmployees.length} Valid ✓`}
                        </span>
                      </div>
                      <div style="display:flex;flex-direction:column;gap:6px;max-height:170px;overflow-y:auto;">
                        ${secPassEmployees
                          .map((s) => {
                            const rem = s.security_pass_valid_till ? daysUntil(s.security_pass_valid_till) : null;
                            const cls = rem === null ? 'badge-amber' : rem < 0 ? 'badge-red' : rem <= 15 ? 'badge-amber' : 'badge-green';
                            const txt = rem === null ? 'No Pass Date' : rem < 0 ? 'Expired' : rem <= 15 ? `Exp ${rem}d` : `Valid ${formatIstDate(s.security_pass_valid_till)}`;
                            return `
                              <div class="info-strip" style="margin-bottom:0;padding:6px 10px;">
                                <div><strong>${escapeHtml(s.full_name)}</strong> (${escapeHtml(ROLE_META[s.role]?.short || s.role)})<div style="font-size:11px;color:var(--slate-500);">${escapeHtml(s.security_pass_no || '—')}</div></div>
                                <span class="badge ${cls}">${escapeHtml(txt)}</span>
                              </div>
                            `;
                          })
                          .join('')}
                      </div>
                    </div>
                  </div>
                </div>
              </details>`
            : ''
        }
      `;

      bindMgrFlowEvents(body);

      body.querySelectorAll('[data-ssub]').forEach((b) => {
        b.addEventListener('click', () => {
          activeStackSub = b.getAttribute('data-ssub');
          sessionStorage.setItem('vitaran_mgr_ssub', activeStackSub);
          renderTabBody();
        });
      });

      bindWorkbench(body, 'mgr-trip-wb', (nextId) => {
        activeTripWbId = nextId;
        renderTabBody();
      });

      body.querySelector('#btn-mgr-approve-all-matched')?.addEventListener('click', async () => {
        try {
          for (const tr of matchedPendingTrips) {
            await api.authenticateAndForwardTrip(tr.trip_id, 'Batch verified matched trip by Manager.');
          }
          showToast(`Approved & forwarded ${matchedPendingTrips.length} matched trip(s) to Agency Head`);
          onNavigate('/manager');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      body.querySelectorAll('[data-qatt-mark]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const status = btn.getAttribute('data-qatt-mark');
          const uid = btn.getAttribute('data-uid');
          try {
            const res = await api.markStaffAttendance({ attendance_date: today, user_id: uid, status });
            attendanceState = await api.listAttendance(today.slice(0, 7), today);
            if (res.flaggedToOic) showToast(`3+ Lates in Month (${res.monthlyLateCount}/3) — Flagged automatically to Agency Head!`, 'err');
            else showToast(`Marked ${status === 'PRESENT' ? 'P' : status === 'PRESENT_LATE' ? 'P(late)' : 'A'} ✓`);
            renderTabBody();
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      body.querySelectorAll('[data-daily-role-sel]').forEach((sel) => {
        sel.addEventListener('change', async () => {
          const uid = sel.getAttribute('data-daily-role-sel');
          const newRole = sel.value;
          try {
            await api.assignDailyRoleOverride(uid, newRole);
            attendanceState = await api.listAttendance(today.slice(0, 7), today);
            showToast(`Updated Today's Role → ${ROLE_META[newRole]?.short || newRole} (Pay Appointment unchanged) ✓`);
            renderTabBody();
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      body.querySelectorAll('[data-mgr-auth-gate]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const tripId = btn.getAttribute('data-mgr-auth-gate');
          const stage = btn.getAttribute('data-stage') || 'START';
          try {
            await api.authorizeGateOutAndVerifyOdo(tripId, { stage, checks: stage === 'START' ? { manager_direct: true } : null });
            showToast(stage === 'START' ? 'Gate Pass issued directly by Manager (Docs, Chain & Fit auto-approved) ✓' : 'End Odometer photo verified by Manager ✓');
            onNavigate('/manager');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      body.querySelector('#mgr-surprise-eod-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api.submitSurpriseCheckEod(fd.get('check_id'), {
            items_checked_count: fd.get('items_checked_count'),
            defects_found_count: fd.get('defects_found_count'),
            outcome: fd.get('outcome'),
            findings_remarks: fd.get('findings_remarks'),
          });
          showToast('Manager EOD Surprise Check submitted to Agency Head ✓');
          onNavigate('/manager');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      body.querySelector('#btn-mgr-auth-sup-surprise')?.addEventListener('click', async (e) => {
        const cid = e.currentTarget.getAttribute('data-sup-check-id');
        try {
          await api.authenticateSurpriseCheckManager(cid, 'Verified Supervisor EOD IT/CCTV/Surprise check and appended to EOD Report.');
          showToast('Supervisor task authenticated & appended to EOD Report ✓');
          onNavigate('/manager');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      body.querySelectorAll('[data-ssub-jump]').forEach((b) => {
        b.addEventListener('click', () => {
          activeStackSub = b.getAttribute('data-ssub-jump');
          sessionStorage.setItem('vitaran_mgr_ssub', activeStackSub);
          renderTabBody();
        });
      });

      body.querySelector('#btn-toggle-mandate-gdn')?.addEventListener('click', async () => {
        try {
          const cur = config?.photoMandates?.mandate_godown_register_photo === true;
          await api.updatePhotoMandates({ mandate_godown_register_photo: !cur });
          showToast(`Godown Daily Register Photo Mandate turned ${!cur ? 'ON' : 'OFF'}.`);
          onNavigate('/manager');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      body.querySelector('#btn-toggle-mandate-drv')?.addEventListener('click', async () => {
        try {
          const cur = config?.photoMandates?.mandate_driver_logbook_photo === true;
          await api.updatePhotoMandates({ mandate_driver_logbook_photo: !cur });
          showToast(`Driver Trip Logbook Photo Mandate turned ${!cur ? 'ON' : 'OFF'}.`);
          onNavigate('/manager');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      body.querySelector('#btn-mgr-rep-morning')?.addEventListener('click', () => openReportComposer('MORNING'));
      body.querySelector('#btn-mgr-rep-evening')?.addEventListener('click', () => openReportComposer('EVENING'));
      body.querySelector('#btn-mgr-rep-additional')?.addEventListener('click', () => openReportComposer('ADDITIONAL'));
      body.querySelector('#btn-mgr-snooze-report')?.addEventListener('click', () => {
        openModal(
          'Request Report Snooze / Not Required (Agency Head Approval)',
          `<form id="mgr-snooze-report-form">
            <div class="grid-2">
              <div class="form-row">
                <label class="form-label">Report Type *</label>
                <select class="input" name="report_type" required>
                  <option value="MORNING">Morning Report (10:30 AM)</option>
                  <option value="EVENING">Evening Report (17:30 HR)</option>
                  <option value="DSS">Daily Sales Statement (DSS)</option>
                  <option value="ATTENDANCE">Daily Attendance Roster</option>
                  <option value="OTHER">Other Scheduled Report</option>
                </select>
              </div>
              <div class="form-row">
                <label class="form-label">Applicable Date *</label>
                <input class="input" type="date" name="target_date" value="${today}" required />
              </div>
            </div>
            <div class="form-row">
              <label class="form-label">Manager Justification for Snooze / Nil-Report Exemption *</label>
              <textarea class="input" name="reason" required minlength="8" placeholder="e.g. Gazetted holiday / Plant shutdown / Zero delivery operations today — carried forward cleanly."></textarea>
            </div>
            <button type="submit" class="btn btn-primary btn-block">Submit Justification for Agency Head Approval →</button>
          </form>`,
          (mBody, close) => {
            mBody.querySelector('#mgr-snooze-report-form').addEventListener('submit', async (ev) => {
              ev.preventDefault();
              const fd = new FormData(ev.target);
              try {
                await api.requestReportSnooze({
                  report_type: fd.get('report_type'),
                  target_date: fd.get('target_date'),
                  reason: fd.get('reason'),
                });
                showToast('Report snooze justification forwarded to Agency Head ✓');
                close();
                onNavigate('/manager');
              } catch (err) {
                showToast(err.message, 'err');
              }
            });
          }
        );
      });
      body.querySelector('#btn-mgr-manage-areas')?.addEventListener('click', () => {
        openAreasEditorModal(config, () => onNavigate('/manager'), user);
      });

      body.querySelectorAll('[data-view-mgr-rep]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const rep = managerReports.find((r) => r.report_id === btn.getAttribute('data-view-mgr-rep'));
          if (rep) openViewManagerReportModal({ report: rep, config, canAcknowledge: ['AGENCY_HEAD', 'SUPERADMIN'].includes(viewRole), onAcknowledged: () => onNavigate('/manager') });
        });
      });

      const autoOpenRep = sessionStorage.getItem('vitaran_mgr_auto_report');
      if (autoOpenRep && ['MORNING', 'EVENING', 'ADDITIONAL'].includes(autoOpenRep)) {
        sessionStorage.removeItem('vitaran_mgr_auto_report');
        openReportComposer(autoOpenRep);
      }

      body.querySelectorAll('[data-ocstep]').forEach((b) => {
        b.addEventListener('click', () => {
          const el = body.querySelector(b.getAttribute('data-ocstep'));
          if (!el) return;
          el.value = Math.max(0, Number(el.value || 0) + Number(b.getAttribute('data-delta')));
          el.dispatchEvent(new Event('input', { bubbles: true }));
        });
      });
      body.querySelectorAll('[data-occhip]').forEach((b) => {
        b.addEventListener('click', () => {
          const el = body.querySelector(b.getAttribute('data-occhip'));
          if (el) el.value = b.getAttribute('data-val');
        });
      });

      const syncOutcampusReq = () => {
        const b79 = Number(body.querySelector('#oc-b79')?.value || 0);
        const b9p = Number(body.querySelector('#oc-b9p')?.value || 0);
        const r79In = body.querySelector('#oc-r79-in');
        const r9pIn = body.querySelector('#oc-r9p-in');
        const l79 = body.querySelector('#oc-r79-req');
        const l9p = body.querySelector('#oc-r9p-req');
        if (r79In) r79In.required = b79 > 0;
        if (r9pIn) r9pIn.required = b9p > 0;
        if (l79) l79.textContent = b79 > 0 ? '(REQUIRED *)' : '(Optional)';
        if (l9p) l9p.textContent = b9p > 0 ? '(REQUIRED *)' : '(Optional)';
      };
      ['#oc-b79', '#oc-b9p'].forEach((id) => body.querySelector(id)?.addEventListener('input', syncOutcampusReq));
      syncOutcampusReq();

      body.querySelector('#outcampus-pending-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api.saveOutcampusPending({
            report_date: today,
            band_0_6_count: Number(fd.get('band_0_6_count')),
            band_7_9_count: Number(fd.get('band_7_9_count')),
            band_gt_9_count: Number(fd.get('band_gt_9_count')),
            reason_7_9: fd.get('reason_7_9'),
            reason_gt_9: fd.get('reason_gt_9'),
          });
          showToast('Out-of-Campus Pending ageing bands saved → visible on Agency Head EOD Stack!');
          onNavigate('/manager');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      body.querySelector('#btn-mgr-open-backlog')?.addEventListener('click', () => onNavigate('/forms'));
      body.querySelector('#btn-mgr-open-print-queue-2d')?.addEventListener('click', () => {
        sessionStorage.setItem('vitaran_forms_focus', 'print-queue');
        onNavigate('/forms');
      });
      body.querySelector('#btn-print-eod-stack')?.addEventListener('click', () => {
        triggerPrint(false, buildEodDocumentsStackPrintHtml(), user, {
          doc_key: `EOD_STACK:${today}`,
          doc_type: 'EOD_STACK',
          doc_title: `Complete 6-Doc EOD Stack (${today})`,
          doc_date: today,
          folder_ref: 'Folder 8 — Closing Stock & EOD Stack',
        });
      });
      body.querySelector('#btn-preview-email-eod-stack')?.addEventListener('click', () => {
        openEodStackPreviewAndArchiveModal({
          date: today,
          user,
          viewRole,
          bundle: {
            date: today,
            config,
            trips: todayTrips,
            stockEntries,
            dss,
            eodSignoff,
            checklists,
            surpriseChecks: surpriseChecksState?.records || [],
            directives,
            tasks,
            outcampusRec,
          },
          archiveStatus: eodArchiveStatus,
          onSaved: () => onNavigate('/manager'),
        });
      });
      if (eodArchiveStatus) {
        bindEodArchiveMonitorCard(body, {
          status: eodArchiveStatus,
          user,
          viewRole,
          onRefresh: () => onNavigate('/manager'),
        });
      }
      bindFirstRunVettingQueueCard(body, {
        onRefresh: () => onNavigate('/manager'),
      });
      if (essentialState) {
        bindEssentialDataTrackerCard(body, {
          onRefresh: () => onNavigate('/manager'),
        });
      }
      body.querySelector('#btn-mgr-reg-pack')?.addEventListener('click', () => {
        openDailyRegistersPackModal(
          config,
          { trips, stockEntries: allStockEntries, dss, eodSignoff, mismatches: criticalMismatches },
          cashAdvanceState?.printFormats,
          user
        );
      });
      body.querySelector('#btn-mgr-stack-format-studio')?.addEventListener('click', () => {
        openAgencyPrintFormatStudioModal(config, cashAdvanceState?.printFormats, user, () => onNavigate('/manager'), 'DAILY_CLOSING_REGISTERS');
      });

      body.querySelector('#btn-consolidate-eod-tasks')?.addEventListener('click', async () => {
        try {
          await api.consolidateEodDirectivesReport();
          showToast('Consolidated EOD Directives & Tasks Report sent to Agency Head!');
          onNavigate('/manager');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      body.querySelectorAll('[data-go-tab]').forEach((b) => {
        b.addEventListener('click', () => {
          activeTab = b.getAttribute('data-go-tab');
          sessionStorage.setItem('vitaran_mgr_tab', activeTab);
          const esub = b.getAttribute('data-go-esub');
          if (esub) {
            activeEodSub = esub;
            sessionStorage.setItem('vitaran_mgr_esub', activeEodSub);
          }
          if (activeTab === 'compliance') {
            activeTab = 'godown';
            sessionStorage.setItem('vitaran_mgr_tab', 'godown');
          }
          renderTabBody();
          root.querySelectorAll('[data-mtab]').forEach((tItem) => tItem.classList.toggle('active', tItem.getAttribute('data-mtab') === activeTab));
        });
      });

      body.querySelectorAll('[data-auth-trip]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const tripId = btn.getAttribute('data-auth-trip');
          const note = body.querySelector(`#note-${tripId}`)?.value || '';
          try {
            await api.authenticateAndForwardTrip(tripId, note);
            showToast('Trip corroborated & forwarded to Agency Head!');
            onNavigate('/manager');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });
    }

    // TAB 2: EOD PHYSICAL STOCK & 2-PAGE DSS SIGN-OFF
    else if (activeTab === 'eod_dss') {
      const renderStockCertHtml = (rec) => `
        <div class="print-sheet" id="eod-stock-pdf">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
            <div style="display:flex;align-items:center;gap:8px;">
              ${vitaranPrintEmblemSvg(36)}
              <div>
                <h2 style="margin:0;font-size:16px;">${escapeHtml(config.agencyName)} — EOD PHYSICAL STOCK CERTIFICATE</h2>
                <div style="font-size:11px;">${escapeHtml(config.distributorType)} • SAP: ${escapeHtml(config.sapCode)} • OISD-STD-144</div>
              </div>
            </div>
            <div style="text-align:right;font-size:11px;">
              <strong>Date:</strong> ${formatIstDate(rec.stock_date)}<br/>
              <strong>Status:</strong> ${rec.is_locked ? 'LOCKED & AUTHENTICATED' : 'PREVIEW'}
            </div>
          </div>
          <table class="print-table">
            <thead><tr><th>Particulars</th><th>14.2 kg Dom</th><th>19 kg Comm</th><th>5 kg FTL</th><th>Total Filled</th></tr></thead>
            <tbody>
              <tr><td>1. Opening Physical Stock</td><td>${opening14}</td><td>${opening19}</td><td>${opening5}</td><td><strong>${rec.opening_filled_total}</strong></td></tr>
              <tr><td>2. (+) IOCL Plant Receipts</td><td>${plant14}</td><td>${plant19}</td><td>${plant5}</td><td><strong>+${rec.plant_receipts_total}</strong></td></tr>
              <tr><td>3. (−) Net Delivered to Consumers</td><td colspan="3"></td><td><strong>−${rec.net_delivered_total}</strong></td></tr>
              <tr><td><strong>4. System Net Closing Stock (1 + 2 − 3)</strong></td><td colspan="3"></td><td><strong>${rec.net_closing_stock}</strong></td></tr>
              <tr><td><strong>5. Manager Blind Physical Count</strong></td><td colspan="3">Variance: ${rec.physical_variance >= 0 ? '+' : ''}${rec.physical_variance}</td><td><strong>${rec.physical_counted_total}</strong></td></tr>
            </tbody>
          </table>
          <div style="border:1px solid #000;padding:7px;margin-top:8px;font-size:10px;">
            <strong>PHYSICAL VERIFICATION:</strong> ☑ Verified by <strong>${escapeHtml(rec.authenticated_name)}</strong> (${escapeHtml(rec.authenticated_mobile)}) at ${formatIstDateTime(rec.authenticated_at)}<br/>
            <strong>SHA-256 Verification Hash:</strong> <span style="font-family:monospace;">${escapeHtml(rec.verification_hash)}</span>
          </div>
          <div class="sig-grid">
            <div class="sig-box"><div><strong>Godown Keeper</strong><br/>${escapeHtml(stockEntries[0]?.entered_by_name || 'Godown Keeper')}</div><div class="sig-line">Signature & Date</div></div>
            <div class="sig-box"><div><strong>Manager (Daily Auth)</strong><br/>${escapeHtml(rec.authenticated_name)}</div><div class="sig-line">Daily Auth &amp; Stamp</div></div>
            <div class="sig-box"><div><strong>Agency Head (Month-End)</strong><br/>${rec.head_countersigned_name ? escapeHtml(rec.head_countersigned_name) : 'End-of-Month Review'}</div><div class="sig-line">Month-End Countersign</div></div>
          </div>
        </div>
      `;

      const dssFmt = cashAdvanceState?.printFormats?.DSS_2PAGE;
      const renderTwoPageDssHtml = (rec) => `
        <div class="print-sheet">
          <div style="display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
            <div style="display:flex;align-items:center;gap:8px;">
              ${vitaranPrintEmblemSvg(34)}
              <div>
                <h2 style="margin:0;font-size:16px;">${escapeHtml(dssFmt?.header_line_1 || `${config.agencyName} — DAILY SALES SUMMARY (PAGE 1 OF 2)`)}</h2>
                <div style="font-size:11px;">${escapeHtml(dssFmt?.header_line_2 || '')} | DSS Ref: ${escapeHtml(rec.dss_ref_no)} • Sales Date: ${formatIstDate(rec.sales_date)}</div>
              </div>
            </div>
            <div style="text-align:right;font-size:11px;"><strong>Form:</strong> ${escapeHtml(dssFmt?.form_code || 'VITARAN/FIN/DSS-2P')}<br/><strong>SAP Code:</strong> ${escapeHtml(config.sapCode)}</div>
          </div>
          <table class="print-table">
            <thead><tr><th>Product Category</th><th>Sold Qty</th><th>RSP (₹)</th><th>Amount (₹)</th></tr></thead>
            <tbody>
              <tr><td>14.2 kg Domestic Refill</td><td>${rec.sold_14kg}</td><td>₹${config.rspRates.kg14}</td><td>${formatInr(rec.sold_14kg * config.rspRates.kg14)}</td></tr>
              <tr><td>19 kg Commercial Refill</td><td>${rec.sold_19kg}</td><td>₹${config.rspRates.kg19}</td><td>${formatInr(rec.sold_19kg * config.rspRates.kg19)}</td></tr>
              <tr><td>5 kg FTL Refill</td><td>${rec.sold_5kg}</td><td>₹${config.rspRates.kg5}</td><td>${formatInr(rec.sold_5kg * config.rspRates.kg5)}</td></tr>
              <tr><td>Pressure Regulators (PR)</td><td>${rec.pr_issued}</td><td>₹${config.rspRates.pr}</td><td>${formatInr(rec.pr_issued * config.rspRates.pr)}</td></tr>
              <tr><td>Suraksha LPG Hoses</td><td>${rec.suraksha_hose_issued}</td><td>₹${config.rspRates.hose}</td><td>${formatInr(rec.suraksha_hose_issued * config.rspRates.hose)}</td></tr>
              <tr><th colspan="3" style="text-align:right;">GROSS DAILY SALES VALUE</th><th>${formatInr(rec.gross_sales_inr)}</th></tr>
            </tbody>
          </table>

          <div class="page-break"></div>

          <div style="display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
            <div>
              <h2 style="margin:0;font-size:16px;">${escapeHtml(config.agencyName)} — SETTLEMENT & SIGNATURES (PAGE 2 OF 2)</h2>
              <div style="font-size:11px;">DSS Ref: ${escapeHtml(rec.dss_ref_no)} | Date: ${formatIstDate(rec.sales_date)}</div>
            </div>
            <div style="text-align:right;font-size:11px;"><strong>Status:</strong> ${rec.is_locked ? 'COUNTERSIGNED & LOCKED' : 'PENDING'}</div>
          </div>
          <table class="print-table">
            <thead><tr><th>Payment Mode</th><th>Amount (₹)</th><th>Reference</th></tr></thead>
            <tbody>
              <tr><td>Digital UPI Payment</td><td>${formatInr(rec.iocl_upi_total_inr)}</td><td>Verified via Bank / Portal Statement</td></tr>
              <tr><td>POS Terminal Summary</td><td>${formatInr(rec.pos_total_inr)}</td><td>Batch Verified</td></tr>
              <tr><td>Prepaid / SDMS Online (Zero Cash)</td><td>${formatInr(Number(rec.prepaid_total_inr || 0))}</td><td>Portal Ref: ${escapeHtml(rec.portal_settlement_ref || 'Pending')}</td></tr>
              <tr><th>Net Collection Variance</th><th colspan="2">${formatInr(rec.net_variance_inr)}</th></tr>
            </tbody>
          </table>
          ${dssFmt?.body_notes_format ? `<div style="border:1px solid #000;padding:7px;margin-top:8px;font-size:10.5px;">${escapeHtml(dssFmt.body_notes_format).replaceAll('\n', '<br/>')}</div>` : ''}
          <div style="border:1px solid #000;padding:8px;margin-top:10px;font-size:11px;">
            <strong>Immutable 3-Stage Digital Authentication:</strong><br/>
            1. Billing Clerk: ${escapeHtml(rec.billing_prepared_name || '—')} @ ${formatIstDateTime(rec.billing_prepared_at)}<br/>
            2. Accounts: ${escapeHtml(rec.accounts_verified_name || '—')} @ ${formatIstDateTime(rec.accounts_verified_at)}<br/>
            3. Manager: ${escapeHtml(rec.manager_countersigned_name || 'Pending')} @ ${formatIstDateTime(rec.manager_countersigned_at)}<br/>
            SHA-256 Hash: <span style="font-family:monospace;">${escapeHtml(rec.verification_hash || 'Pending')}</span>
          </div>
          <div class="sig-grid">
            <div class="sig-box"><div><strong>${escapeHtml(dssFmt?.signatory_1_label || 'Billing Clerk')}</strong><br/>${escapeHtml(rec.billing_prepared_name || '—')}</div><div class="sig-line">Wet Signature & Date</div></div>
            <div class="sig-box"><div><strong>${escapeHtml(dssFmt?.signatory_2_label || 'Accounts')}</strong><br/>${escapeHtml(rec.accounts_verified_name || '—')}</div><div class="sig-line">Wet Signature & Date</div></div>
            <div class="sig-box"><div><strong>${escapeHtml(dssFmt?.signatory_3_label || 'Manager')}</strong><br/>${escapeHtml(rec.manager_countersigned_name || user.full_name)}</div><div class="sig-line">Countersigned as Correct</div></div>
          </div>
        </div>
      `;

      const plantReceiptsAll = [...(allStockEntries || [])]
        .filter((s) => s.entry_type === 'PLANT_RECEIPT')
        .sort((a, b) => String(b.created_at || b.entry_date).localeCompare(String(a.created_at || a.entry_date)));
      const pendingReceipts = plantReceiptsAll.filter((s) => !s.manager_checks_completed_at);
      const verifiedReceipts = plantReceiptsAll.filter((s) => Boolean(s.manager_checks_completed_at));

      const activeDrawal = cashAdvanceState?.activeDrawal || null;
      const allExpenses = cashAdvanceState?.expenses || [];
      const returnedFromAccts = allExpenses.filter((e) => e.status === 'ACCOUNTS_VERIFIED');
      const allReqs = cashAdvanceState?.requisitions || [];
      const corrob = evaluateCashAdvanceCorroboration(
        activeDrawal,
        allExpenses,
        cashAdvanceState?.stockEntries || allStockEntries || []
      );
      const pendingReq = activeDrawal
        ? allReqs.find((r) => r.previous_drawal_id === activeDrawal.drawal_id && r.status === 'PENDING_ACCOUNTS')
        : null;
      const pendingTplCount = Object.values(cashAdvanceState?.printFormats || {}).filter((f) => f.approval_status === 'PENDING_MANAGER_APPROVAL').length;

      const renderReceiptCard = (s) => {
        const gdnDone = Boolean(s.godown_checks_completed_at);
        const mgrDone = Boolean(s.manager_checks_completed_at);
        const eid = escapeHtml(s.entry_id);
        return `
          <div>
            <div class="calm-between" style="margin-bottom:12px;">
              <div>
                <strong style="font-size:15px;">${escapeHtml(s.plant_truck_no || 'Plant Truck')} — ${escapeHtml(s.challan_no || s.entry_id)}</strong>
                <div class="calm-muted">
                  Date: ${formatIstDate(s.entry_date)} • Filled: <strong>${s.filled_14kg}×14.2kg, ${s.filled_19kg}×19kg, ${s.filled_5kg}×5kg</strong> • SQC Weighed: ${s.sqc_cylinders_weighed} (UW:${s.sqc_underweight_count}, L:${s.sqc_leak_defective_count})
                </div>
              </div>
              <div class="calm-row">
                <span class="badge ${gdnDone ? 'badge-green' : 'badge-amber'}">1. GK: ${gdnDone ? `Done ✓` : 'Pending'}</span>
                <span class="badge ${mgrDone ? 'badge-green' : 'badge-navy'}">2. Manager: ${mgrDone ? `Verified ✓` : 'Pending'}</span>
                ${
                  Number(s.labour_charges_inr || 0) > 0
                    ? `<span class="badge badge-slate">Labour ${formatInr(s.labour_charges_inr)} (${s.labour_paid_from_advance ? '₹5k Adv' : 'Direct'})</span>`
                    : ''
                }
              </div>
            </div>

            ${
              !gdnDone
                ? `<div class="alert-banner WARNING" style="margin-bottom:12px;">
                    <div>Waiting for Godown Keeper Stage 1 unloading &amp; weight check before Manager audit.</div>
                  </div>`
                : !mgrDone
                ? `<div class="calm-section-div" data-seq-box="${eid}">
                    <div class="calm-between" style="margin-bottom:10px;">
                      <div class="calm-section-label" style="margin:0;">Stage 2: Sequential IOCL Receipt Audit</div>
                      <button type="button" class="btn btn-sm btn-outline mgr-seq-all-btn" data-seq-all="${eid}">Confirm All 5 Checks OK</button>
                    </div>
                    ${IOCL_RECEIPT_MANAGER_CHECKS.map(
                      (c, idx) => `
                      <label style="display:flex;align-items:flex-start;gap:8px;font-size:13px;margin-bottom:8px;cursor:pointer;">
                        <input type="checkbox" class="mgr-seq-chk" data-seq-entry="${eid}" data-seq-idx="${idx}" value="${escapeHtml(c.key)}" ${idx > 0 ? 'disabled' : ''} />
                        <span>
                          <strong>Step ${c.step}: ${escapeHtml(c.title)}</strong><br/>
                          <span class="calm-muted">${escapeHtml(c.desc)}</span>
                        </span>
                      </label>
                    `
                    ).join('')}
                    <div class="grid-2" style="margin-top:12px;">
                      <div class="form-row">
                        <label class="form-label">Unloading Labour Charges (₹) *</label>
                        <input class="input" type="number" min="0" step="1" id="mgr-rec-lab-amt-${eid}" value="${Number(s.labour_charges_inr || 0)}" />
                      </div>
                      <div class="form-row">
                        <label class="form-label">Funding Source</label>
                        <select class="input" id="mgr-rec-lab-adv-${eid}">
                          <option value="true" ${s.labour_paid_from_advance !== false ? 'selected' : ''}>Against ₹5,000 Cash Advance</option>
                          <option value="false" ${s.labour_paid_from_advance === false ? 'selected' : ''}>Direct Agency Payment</option>
                        </select>
                      </div>
                      <div class="form-row">
                        <label class="form-label">Labour Remarks *</label>
                        <input class="input" id="mgr-rec-lab-rem-${eid}" value="${escapeHtml(s.labour_remarks || '')}" placeholder="e.g. 4 loaders unloading" />
                      </div>
                      <div class="form-row">
                        <label class="form-label">Manager Inspection Remarks</label>
                        <input class="input" id="mgr-rec-mgr-rem-${eid}" placeholder="Verified OK" />
                      </div>
                    </div>
                    <button type="button" class="btn btn-primary btn-block" id="btn-mgr-seq-submit-${eid}" data-mgr-confirm-receipt="${eid}" disabled>
                      ${icon('check', 15)} <span>Confirm All 5 Checks &amp; Generate Receipt Report</span>
                    </button>
                  </div>`
                : `<div style="font-size:13px;margin-bottom:10px;color:var(--green-700);">
                    ✓ Sequential 5-step IOCL verification signed by <strong>${escapeHtml(s.manager_checks_completed_name)}</strong> at ${formatIstDateTime(s.manager_checks_completed_at)}.
                  </div>`
            }

            <div class="calm-section-div calm-between">
              <div class="calm-row" style="flex:1;min-width:220px;">
                <div>
                  <label class="form-label" style="font-size:12px;">Labour Exp ₹</label>
                  <input class="input" type="number" min="0" step="1" style="width:105px;" id="mgr-quick-lab-amt-${eid}" value="${Number(s.labour_charges_inr || 0)}" />
                </div>
                <div>
                  <label class="form-label" style="font-size:12px;">Source</label>
                  <select class="input" id="mgr-quick-lab-adv-${eid}">
                    <option value="true" ${s.labour_paid_from_advance !== false ? 'selected' : ''}>₹5k Advance</option>
                    <option value="false" ${s.labour_paid_from_advance === false ? 'selected' : ''}>Direct Paid</option>
                  </select>
                </div>
                <div style="flex:1;min-width:130px;">
                  <label class="form-label" style="font-size:12px;">Remarks</label>
                  <input class="input" id="mgr-quick-lab-rem-${eid}" value="${escapeHtml(s.labour_remarks || '')}" placeholder="Notes" />
                </div>
                <button type="button" class="btn btn-sm btn-outline" data-mgr-save-labour="${eid}">Save Labour ₹</button>
              </div>
              <div class="calm-row">
                ${canCustomizePrintFormats(user) ? `<button type="button" class="btn btn-sm btn-outline" data-mgr-rcpt-format="${eid}">${icon('printer', 13)} <span>Format</span></button>` : ''}
                <button type="button" class="btn btn-sm btn-outline" data-mgr-print-receipt="${eid}">
                  ${icon('printer', 14)} <span>${escapeHtml(printBtnLabel(user, 'Print Receipt (A4)', 'Send Receipt to Print'))}</span>
                </button>
              </div>
            </div>
          </div>
        `;
      };

      const activeReceiptObj = pendingReceipts.find((x) => x.entry_id === activeReceiptWbId) || pendingReceipts[0] || null;
      if (activeReceiptObj) activeReceiptWbId = activeReceiptObj.entry_id;

      body.innerHTML = `
        ${renderSubSegmentBar({
          activeKey: activeEodSub,
          dataAttr: 'data-esub',
          items: [
            { key: 'stock', label: '1. EOD Stock', badgeText: eodSignoff?.is_locked ? 'Locked ✓' : 'Open', badgeClass: eodSignoff?.is_locked ? 'badge-green' : 'badge-amber' },
            { key: 'dss', label: '2. 2-Page DSS', badgeText: dss?.is_locked ? 'Locked ✓' : dss?.accounts_verified_at ? 'Ready' : 'Wait Accts', badgeClass: dss?.is_locked ? 'badge-green' : dss?.accounts_verified_at ? 'badge-navy' : 'badge-slate' },
            { key: 'receipts', label: '3. Plant Receipts', badgeText: pendingReceipts.length ? `${pendingReceipts.length} Due` : `${plantReceiptsAll.length}`, badgeClass: pendingReceipts.length ? 'badge-amber' : 'badge-slate' },
            { key: 'cash_advance', label: '4. Cash Advance & Expenses', badgeText: returnedFromAccts.length ? `${returnedFromAccts.length} Forward` : undefined, badgeClass: 'badge-amber' },
          ],
        })}

        ${
          activeEodSub === 'stock'
            ? `<div class="card no-print">
                <div class="card-header">
                  <div>
                    <h3 class="card-title">End-of-Day Physical Stock Authentication</h3>
                    <p class="card-subtitle">Net Closing = Opening (${openingTotal}) + Plant (${plantTotal}) − Delivered (${netDeliveredTotal}) = ${netClosingStock}</p>
                  </div>
                  ${eodSignoff?.is_locked ? `<span class="badge badge-green">LOCKED ✓</span>` : `<span class="badge badge-amber">OPEN</span>`}
                </div>
                ${
                  eodSignoff
                    ? `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">
                        ${canSendToSupervisorPrint(user) ? `<button type="button" class="btn btn-navy" id="btn-print-eod">🖨 ${escapeHtml(printBtnLabel(user, 'Print EOD Stock Certificate (A4 PDF)', 'Send EOD Stock Cert to Supervisor Print'))}</button>` : ''}
                        ${canCustomizePrintFormats(user) ? formatStudioBtnHtml('btn-mgr-eod-cert-format', 'CUSTOM_AGENCY_FORM', 'Share / Fresh Format') : ''}
                      </div>
                      <details class="vitaran-details no-print" id="mgr-eod-cert-preview-details" style="margin-bottom:0;">
                        <summary>Preview Printable A4 Stock Certificate (${formatIstDate(eodSignoff.stock_date)})</summary>
                        <div class="vitaran-details-body">${renderStockCertHtml(eodSignoff)}</div>
                      </details>`
                    : `<form id="eod-lock-form">
                        <div class="grid-2">
                          <div class="form-row">
                            <label class="form-label">Blind Physical Godown Count *</label>
                            <input class="input" type="number" min="0" name="physical_counted_total" id="eod-phys-input" required placeholder="Enter physically counted filled cylinders" />
                          </div>
                          <div class="kpi-box" id="eod-var-preview"><div class="kpi-label">Physical vs System Variance</div><div class="kpi-val">Enter count…</div></div>
                        </div>
                        <label style="display:flex;align-items:flex-start;gap:10px;background:var(--amber-100);padding:12px;border-radius:10px;margin-bottom:12px;font-weight:700;font-size:13px;cursor:pointer;">
                          <input type="checkbox" id="eod-phys-oath" />
                          <span>☑ Yes, I have physically verified the godown stock and authenticate this Net Stock Position as accurate against physical stock.</span>
                        </label>
                        <button type="submit" class="btn btn-primary btn-block" id="btn-lock-eod" disabled>Lock &amp; Generate Stock PDF</button>
                      </form>`
                }
              </div>`
            : ''
        }

        ${
          activeEodSub === 'dss'
            ? `<div class="card no-print">
                <div class="card-header">
                  <div>
                    <h3 class="card-title">2-Page Daily Sales Summary (DSS) — Manager Countersignature</h3>
                    <p class="card-subtitle">Billing prepares (Stage 1) → Accounts verifies (Stage 2) → Manager countersigns daily.</p>
                  </div>
                </div>
                ${
                  !dss
                    ? '<p style="margin:0;">Billing Clerk has not prepared today’s DSS yet.</p>'
                    : !dss.accounts_verified_at
                    ? `<div class="info-strip" style="margin-bottom:10px;">
                        <span><strong>Waiting for Accounts verification</strong> · Live Trip Digital Collections Today: <strong class="mono">${formatInr(liveSalesInr)}</strong></span>
                        <span class="badge badge-amber">Stage 2 Pending Accounts</span>
                      </div>`
                    : !dss.is_locked
                    ? `<div class="grid-4" style="margin-bottom:12px;">
                        <div class="kpi-box"><div class="kpi-label">Gross Sales</div><div class="kpi-val">${formatInr(dss.gross_sales_inr)}</div></div>
                        <div class="kpi-box"><div class="kpi-label">Digital UPI + POS</div><div class="kpi-val">${formatInr(Number(dss.iocl_upi_total_inr) + Number(dss.pos_total_inr))}</div></div>
                        <div class="kpi-box"><div class="kpi-label">Prepaid Online</div><div class="kpi-val">${formatInr(Number(dss.prepaid_total_inr || 0))}</div></div>
                        <div class="kpi-box"><div class="kpi-label">Net Variance</div><div class="kpi-val" style="color:${Math.abs(Number(dss.net_variance_inr)) <= 1 ? 'var(--green-700)' : 'var(--red-700)'};">${formatInr(dss.net_variance_inr)}</div></div>
                      </div>
                      <button type="button" class="btn btn-primary" id="btn-mgr-countersign-dss">${icon('check', 16)} <span>Digitally Countersign DSS as Correct &amp; Lock</span></button>`
                    : `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">
                        ${canSendToSupervisorPrint(user) ? `<button type="button" class="btn btn-navy" id="btn-print-dss-2p">${icon('printer', 16)} <span>${escapeHtml(printBtnLabel(user, 'Print / Save 2-Page DSS PDF', 'Send 2-Page DSS to Supervisor to Print'))}</span></button>` : ''}
                        ${canCustomizePrintFormats(user) ? formatStudioBtnHtml('btn-mgr-dss-format-studio', 'DSS_2PAGE', 'Share / Fresh Format') : ''}
                      </div>`
                }
                ${
                  dss
                    ? `<details class="vitaran-details no-print" id="mgr-dss-preview-details" style="margin-top:10px;margin-bottom:0;">
                        <summary>Preview 2-Page A4 DSS Sheet (${escapeHtml(dss.dss_ref_no)})</summary>
                        <div class="vitaran-details-body">${renderTwoPageDssHtml(dss)}</div>
                      </details>`
                    : ''
                }
              </div>`
            : ''
        }

        ${
          activeEodSub === 'receipts'
            ? `<div id="mgr-receipt-verify-card">
                <div class="card no-print">
                  <div class="v-between">
                    <div>
                      <h3 class="card-title">${icon('truck', 17)} <span>IOCL Bottling Plant Demand &amp; Receipts</span></h3>
                      <p class="card-subtitle">Current Godown Stock: <strong>${netClosingStock} cylinders</strong> (Threshold: ${LOW_STOCK_REORDER_THRESHOLD} cyl). Raise an IOCL refill indent anytime.</p>
                    </div>
                    <button type="button" class="btn btn-sm ${netClosingStock < LOW_STOCK_REORDER_THRESHOLD ? 'btn-danger' : 'btn-primary'}" id="btn-mgr-raise-iocl-demand">
                      ${icon('plus', 14)} <span>Process New Demand to IOCL</span>
                    </button>
                  </div>
                  ${
                    (ioclDemands || []).length
                      ? `<div class="table-wrap" style="margin-top:10px;">
                          <table class="table">
                            <thead><tr><th>Indent Ref</th><th>Date &amp; Expected</th><th>Plant &amp; Mix (14.2 / 19 / 5)</th><th>Total Qty</th><th>Priority</th></tr></thead>
                            <tbody>
                              ${ioclDemands
                                .slice(0, 6)
                                .map(
                                  (dm) => `<tr>
                                    <td><strong>${escapeHtml(dm.indent_ref)}</strong></td>
                                    <td>${formatIstDate(dm.demand_date)} → ${formatIstDate(dm.expected_delivery_date)}</td>
                                    <td>${escapeHtml(dm.bottling_plant)}<div class="calm-muted">${dm.qty_14kg} / ${dm.qty_19kg} / ${dm.qty_5kg}</div></td>
                                    <td class="mono"><strong>${dm.total_qty} cyl</strong></td>
                                    <td><span class="badge ${dm.priority === 'URGENT_LOW_STOCK' ? 'badge-red' : 'badge-navy'}">${escapeHtml(dm.priority === 'URGENT_LOW_STOCK' ? 'Urgent (<200)' : 'Routine')}</span></td>
                                  </tr>`
                                )
                                .join('')}
                            </tbody>
                          </table>
                        </div>`
                      : ''
                  }
                </div>
                ${
                  !plantReceiptsAll.length
                    ? `<div class="card no-print"><p class="calm-muted" style="margin:0;">No Plant Truck Stock Receipts logged yet.</p></div>`
                    : `
                      ${
                        pendingReceipts.length
                          ? renderWorkbench({
                              id: 'mgr-receipt-wb',
                              title: 'IOCL Plant Stock Receipts — Stage 2 Audit',
                              stepLabel: `${pendingReceipts.length} Pending · ${verifiedReceipts.length} Verified`,
                              items: pendingReceipts.map((rc) => ({
                                id: rc.entry_id,
                                label: rc.plant_truck_no || rc.challan_no || rc.entry_id,
                                meta: rc.godown_checks_completed_at ? 'GK ✓' : 'Wait GK',
                                tone: rc.godown_checks_completed_at ? 'warn' : 'danger',
                              })),
                              activeId: activeReceiptWbId,
                              bodyHtml: activeReceiptObj ? renderReceiptCard(activeReceiptObj) : '',
                            })
                          : `<div class="info-strip no-print" style="margin-bottom:16px;"><span>✓ All ${plantReceiptsAll.length} plant receipt(s) sequential-verified.</span></div>`
                      }
                      ${
                        verifiedReceipts.length
                          ? renderDisclosure({
                              id: 'mgr-verified-receipts-details',
                              summary: 'Verified Plant Receipts',
                              count: verifiedReceipts.length,
                              badgeClass: 'badge-green',
                              bodyHtml: verifiedReceipts.map(renderReceiptCard).join('<hr class="calm-section-div" />'),
                            })
                          : ''
                      }
                    `
                }
              </div>`
            : ''
        }

        ${
          activeEodSub === 'cash_advance'
            ? `<div class="card no-print" id="mgr-cash-advance-card">
                <div class="card-header">
                  <div>
                    <h3 class="card-title">${icon('calculator', 17)} <span>₹5,000 Cash Advance &amp; 4-Stage Expense Chain</span></h3>
                    <p class="card-subtitle">Manager Initiates → Accounts Cross-Verifies → Manager Forwards → Agency Head Sanctions (≤ ₹5k) / Recommends (&gt; ₹5k).</p>
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                    ${pendingTplCount ? `<span class="badge badge-amber">${pendingTplCount} Format(s) Pending</span>` : ''}
                    <button type="button" class="btn btn-sm btn-outline" id="btn-mgr-format-studio">${icon('printer', 14)} <span>Format Studio</span></button>
                  </div>
                </div>

                ${
                  activeDrawal
                    ? renderMetricRow([
                        { label: 'Active Cheque', value: activeDrawal.cheque_no, note: activeDrawal.drawal_code },
                        { label: 'Advance Pool', value: formatInr(corrob.totalPoolInr) },
                        { label: 'Tagged Deductions', value: formatInr(corrob.totalTaggedSpentInr), note: `Lab ${formatInr(corrob.totalLabourInr)} · Exp ${formatInr(corrob.totalPettyInr)}` },
                        { label: 'App Balance', value: formatInr(corrob.corroboratedBalanceInr), tone: corrob.corroboratedBalanceInr <= 1500 ? 'warn' : 'ok' },
                      ])
                    : `<div class="info-strip" style="margin-bottom:12px;"><span>No ACTIVE ₹5,000 Cash Advance drawal on record (Accounts issues opening drawal).</span></div>`
                }

                ${
                  returnedFromAccts.length
                    ? `<div class="calm-section-div" style="margin-top:0;padding-top:0;border-top:none;margin-bottom:16px;">
                        <div class="calm-section-label">Stage 3 Queue: Returned by Accounts (${returnedFromAccts.length}) — Review &amp; Forward to Agency Head</div>
                        ${returnedFromAccts
                          .map((rx) => {
                            const rid = escapeHtml(rx.expense_id);
                            return renderActionCard({
                              title: `${formatInr(rx.amount_inr)} — ${rx.description}`,
                              subtitle: `Funding: ${formatExpenseFundingLabel(rx)}`,
                              meta: `Accts ✓ ${rx.accounts_verified_name || 'Accounts'}${rx.accounts_remarks ? `: "${rx.accounts_remarks}"` : ''}`,
                              tone: 'warn',
                              bodyHtml: `<input class="input" id="mgr-fwd-rem-${rid}" placeholder="Forward note for Agency Head" />`,
                              actionHtml: `${rx.accounts_approval_format_data_url || rx.accounts_approval_format_path ? `<button type="button" class="btn btn-sm btn-outline" data-mgr-view-acct-fmt="${rid}">${icon('eye', 13)} <span>Format</span></button>` : ''}<button type="button" class="btn btn-sm btn-primary" data-mgr-fwd-act="FORWARD" data-mgr-fwd-id="${rid}">${icon('check', 13)} <span>Forward to Agency Head</span></button><button type="button" class="btn btn-sm btn-danger" data-mgr-fwd-act="REJECT" data-mgr-fwd-id="${rid}">Reject</button>`,
                            });
                          })
                          .join('')}
                      </div>`
                    : ''
                }

                ${renderDisclosure({
                  id: 'mgr-new-exp-disclosure',
                  summary: '+ Initiate New Agency Expense (Stage 1: Manager → Accounts → Agency Head)',
                  open: false,
                  bodyHtml: `<form id="mgr-expense-init-form">
                    <div class="grid-4">
                      <div class="form-row"><label class="form-label">Date *</label><input class="input" type="date" name="expense_date" value="${today}" required /></div>
                      <div class="form-row">
                        <label class="form-label">Category *</label>
                        <select class="input" name="category">
                          ${Object.entries(EXPENSE_CATEGORIES).map(([k, lbl]) => `<option value="${escapeHtml(k)}">${escapeHtml(lbl)}</option>`).join('')}
                        </select>
                      </div>
                      <div class="form-row"><label class="form-label">Amount (₹) *</label><input class="input" type="number" step="0.01" min="1" name="amount_inr" id="mgr-exp-amt" required /></div>
                      <div class="form-row">
                        <label class="form-label">Expenditure From *</label>
                        <select class="input" name="funding_source_type" id="mgr-exp-funding">
                          <option value="CASH_ADVANCE_5000" ${activeDrawal ? 'selected' : 'disabled'}>Against ₹5,000 Cash Advance</option>
                          <option value="OTHER" ${activeDrawal ? '' : 'selected'}>Other</option>
                        </select>
                      </div>
                    </div>
                    <div class="form-row" id="mgr-exp-other-wrap" style="${activeDrawal ? 'display:none;' : ''}">
                      <label class="form-label">Specify Other Funding Source (Optional)</label>
                      <input class="input" name="other_funding_source" id="mgr-exp-other-src" maxlength="120" placeholder="Optional funding source..." />
                    </div>
                    <div id="mgr-exp-power-hint" class="calm-muted" style="margin-bottom:8px;">
                      Agency Head sanctions up to ₹5,000 directly; amounts &gt; ₹5,000 route for Agency Head Recommendation.
                    </div>
                    <div class="grid-3">
                      <div class="form-row"><label class="form-label">Bill / Voucher Ref</label><input class="input" name="bill_voucher_no" placeholder="VCH-1060" /></div>
                      <div class="form-row"><label class="form-label">Justification</label><input class="input" name="justification" placeholder="Operational need" /></div>
                      <div class="form-row"><label class="form-label">Expense Description *</label><input class="input" name="description" minlength="4" maxlength="300" placeholder="Particulars..." required /></div>
                    </div>
                    <button type="submit" class="btn btn-primary">${icon('check', 15)} <span>Initiate Expense → Accounts</span></button>
                  </form>`,
                })}

                <strong style="font-size:12.5px;display:block;margin-bottom:6px;">Initiated Expenses Ledger (${allExpenses.length})</strong>

                <div class="table-wrap" style="margin-bottom:12px;">
                  <table class="table">
                    <thead><tr><th>Date &amp; Particulars</th><th>Amount</th><th>Funding</th><th>Stage</th><th>Order / Format</th></tr></thead>
                    <tbody>
                      ${
                        allExpenses.length
                          ? allExpenses
                              .map((ex) => {
                                const isOver5k = Number(ex.amount_inr || 0) > HEAD_SANCTION_LIMIT_INR;
                                const canPrint = ['SANCTIONED_HEAD', 'RECOMMENDED_BY_HEAD'].includes(ex.status);
                                return `<tr>
                                  <td><strong>${formatIstDate(ex.expense_date)}</strong> • ${escapeHtml(EXPENSE_CATEGORIES[ex.category] || ex.category)}<div style="font-size:12px;">${escapeHtml(ex.description)}</div></td>
                                  <td><strong>${formatInr(ex.amount_inr)}</strong><div style="font-size:11px;color:var(--slate-500);">${isOver5k ? '&gt; ₹5k Recommend' : '≤ ₹5k Sanction'}</div></td>
                                  <td><span class="badge ${ex.paid_from_cash_advance ? 'badge-amber' : 'badge-navy'}">${escapeHtml(formatExpenseFundingLabel(ex))}</span></td>
                                  <td>
                                    <span class="badge ${ex.status === 'SANCTIONED_HEAD' ? 'badge-green' : ex.status === 'RECOMMENDED_BY_HEAD' || ex.status === 'ACCOUNTS_VERIFIED' ? 'badge-navy' : ex.status === 'REJECTED' ? 'badge-red' : 'badge-amber'}">${escapeHtml(ex.status === 'ACCOUNTS_VERIFIED' ? 'RETURNED TO MANAGER' : ex.status)}</span>
                                    ${ex.head_sanction_no ? `<div style="font-size:11px;">${escapeHtml(ex.head_sanction_no)}</div>` : ''}
                                  </td>
                                  <td>${
                                    canPrint && canSendToSupervisorPrint(user)
                                      ? `<button type="button" class="btn btn-sm btn-primary" data-mgr-print-exp="${escapeHtml(ex.expense_id)}">${icon('printer', 13)} <span>${escapeHtml(printBtnLabel(user, 'Print A4', 'Send Print'))}</span></button>`
                                      : `<span style="font-size:11px;color:var(--slate-500);">${canPrint ? 'Staff Print Only' : 'Pending Agency Head'}</span>`
                                  }${ex.accounts_approval_format_data_url || ex.accounts_approval_format_path ? ` <button type="button" class="btn btn-sm btn-outline" data-mgr-view-acct-fmt="${escapeHtml(ex.expense_id)}">Format</button>` : ''}</td>
                                </tr>`;
                              })
                              .join('')
                          : `<tr><td colspan="5" style="color:var(--slate-500);">No expenses initiated yet.</td></tr>`
                      }
                    </tbody>
                  </table>
                </div>

                <details class="vitaran-details" ${pendingReq || (activeDrawal && corrob.corroboratedBalanceInr <= 1500) ? 'open' : ''}>
                  <summary>Next Cheque Requisition • Balance ${formatInr(corrob.corroboratedBalanceInr)}</summary>
                  <div class="vitaran-details-body">
                    ${
                      !activeDrawal
                        ? `<p style="font-size:12px;color:var(--slate-600);margin:0;">No active drawal to replenish yet.</p>`
                        : pendingReq
                        ? `<div class="info-strip" style="margin-bottom:0;">
                            <span><strong>Pending Cheque Requisition:</strong> Requested ${formatInr(pendingReq.requested_amount_inr)} • Declared ${formatInr(pendingReq.manager_declared_balance_inr)} vs System ${formatInr(pendingReq.system_corroborated_balance_inr)}</span>
                            <span class="badge ${pendingReq.corroboration_status === 'MATCHED' ? 'badge-green' : 'badge-red'}">${escapeHtml(pendingReq.corroboration_status)}</span>
                          </div>`
                        : `<form id="mgr-next-cheque-form">
                            <div class="grid-2">
                              <div class="form-row"><label class="form-label">Next Cheque Amount (₹) *</label><input class="input" type="number" step="0.01" min="1" name="requested_amount_inr" value="5000" required /></div>
                              <div class="form-row"><label class="form-label">Balance of Previous Drawal (₹) *</label><input class="input" type="number" step="0.01" min="0" name="manager_declared_balance_inr" id="mgr-req-decl-bal" value="${corrob.corroboratedBalanceInr}" required /></div>
                            </div>
                            <div id="mgr-req-corrob-box" style="margin-bottom:8px;"></div>
                            <div class="form-row" id="mgr-req-var-wrap" style="display:none;">
                              <label class="form-label" style="color:var(--red-700);">Mandatory Variance Explanation (&ge; 8 chars) *</label>
                              <input class="input" name="variance_explanation" id="mgr-req-var-exp" placeholder="Explain difference vs app-corroborated balance..." />
                            </div>
                            <div class="form-row"><label class="form-label">Replenishment Purpose / Remarks *</label><input class="input" name="purpose_remarks" minlength="4" maxlength="300" value="Monthly godown petty & unloading labour imprest replenishment" required /></div>
                            <button type="submit" class="btn btn-navy btn-block">${icon('check', 15)} <span>Submit Next Cheque Requisition → Accounts</span></button>
                          </form>`
                    }
                  </div>
                </details>

                ${
                  corrob.items.length
                    ? `<details class="vitaran-details">
                        <summary>Active Advance Deduction Breakdown (${corrob.items.length} items)</summary>
                        <div class="vitaran-details-body">
                          <div class="table-wrap">
                            <table class="table">
                              <thead><tr><th>Date &amp; Type</th><th>Particulars</th><th>Paid By</th><th>Amount ₹</th></tr></thead>
                              <tbody>
                                ${corrob.items
                                  .map(
                                    (it) => `<tr>
                                      <td>${formatIstDate(it.date)} <span class="badge badge-slate">${it.sourceType === 'LABOUR' ? 'LABOUR' : 'EXPENSE'}</span></td>
                                      <td>${escapeHtml(it.description)}</td>
                                      <td>${escapeHtml(it.paid_by_name)}</td>
                                      <td><strong>${formatInr(it.amount_inr)}</strong></td>
                                    </tr>`
                                  )
                                  .join('')}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </details>`
                    : ''
                }

                <details class="vitaran-details" style="margin-bottom:0;" ${pendingTplCount > 0 ? 'open' : ''}>
                  <summary>Print Format Approval Audit (${pendingTplCount} Pending)</summary>
                  <div class="vitaran-details-body">
                    ${renderPrintFormatApprovalAuditCard(cashAdvanceState?.printFormats, { canReview: canApprovePrintFormats(user) })}
                  </div>
                </details>
              </div>`
            : ''
        }
      `;

      body.querySelectorAll('[data-esub]').forEach((b) => {
        b.addEventListener('click', () => {
          activeEodSub = b.getAttribute('data-esub');
          sessionStorage.setItem('vitaran_mgr_esub', activeEodSub);
          renderTabBody();
        });
      });

      body.querySelector('#btn-mgr-raise-iocl-demand')?.addEventListener('click', () => {
        const retSum = todayTrips.reduce((a, t) => a + Number(t.godown_undelivered_filled_returned || 0), 0);
        const empSum = todayTrips.reduce((a, t) => a + Number(t.godown_empty_returned ?? t.driver_empty_returned ?? 0), 0);
        const s14 = Math.max(0, opening14 + plant14 - todayTrips.reduce((a, t) => a + Number(t.filled_out_14kg || 0), 0) + retSum);
        const s19 = Math.max(0, opening19 + plant19 - todayTrips.reduce((a, t) => a + Number(t.filled_out_19kg || 0), 0));
        const s5 = Math.max(0, opening5 + plant5 - todayTrips.reduce((a, t) => a + Number(t.filled_out_5kg || 0), 0));
        launchIoclDemandModal(s14, s19, s5, netClosingStock, empSum);
      });

      bindWorkbench(body, 'mgr-receipt-wb', (nextId) => {
        activeReceiptWbId = nextId;
        renderTabBody();
      });

      if (eodSignoff) {
        body.querySelector('#btn-print-eod')?.addEventListener('click', () =>
          triggerPrint(false, renderStockCertHtml(eodSignoff), user, {
            doc_key: `EOD_STOCK:${eodSignoff.stock_date || today}`,
            doc_type: 'EOD_STOCK',
            doc_title: `EOD Physical Stock Certificate (${eodSignoff.stock_date || today})`,
            doc_date: eodSignoff.stock_date || today,
            folder_ref: 'Folder 8 — Closing Stock',
          })
        );
        body.querySelector('#btn-mgr-eod-cert-format')?.addEventListener('click', () => {
          openAgencyPrintFormatStudioModal(config, cashAdvanceState?.printFormats, user, () => onNavigate('/manager'), 'CUSTOM_AGENCY_FORM');
        });
      } else {
        const physIn = body.querySelector('#eod-phys-input');
        const oath = body.querySelector('#eod-phys-oath');
        const lockBtn = body.querySelector('#btn-lock-eod');
        const varPreview = body.querySelector('#eod-var-preview');
        const syncEodBtn = () => {
          if (lockBtn) lockBtn.disabled = !(oath?.checked && physIn?.value !== '');
          if (physIn?.value !== '' && varPreview) {
            const diff = Number(physIn.value) - netClosingStock;
            varPreview.innerHTML = `<div class="kpi-label">Physical vs System Variance</div><div class="kpi-val" style="color:${diff === 0 ? 'var(--green-700)' : 'var(--red-700)'};">${diff === 0 ? '0 (MATCH)' : `${diff > 0 ? '+' : ''}${diff} Cyl`}</div>`;
          }
        };
        physIn?.addEventListener('input', syncEodBtn);
        oath?.addEventListener('change', syncEodBtn);
        body.querySelector('#eod-lock-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const confirmed = await confirmDestructiveAction({
            title: 'Lock EOD Physical Stock Certificate?',
            warningText: `Once locked with Blind Count (${physIn.value} cyl vs System ${netClosingStock}), this daily stock certificate cannot be edited or deleted.`,
            confirmLabel: 'Lock & Record Certificate',
            actionCode: 'LOCK_EOD_STOCK',
            targetSummary: { stock_date: today, closing: netClosingStock, physical: Number(physIn.value) },
          });
          if (!confirmed) return;
          try {
            await api.lockEodStock({
              stock_date: today,
              opening_filled_total: openingTotal,
              plant_receipts_total: plantTotal,
              net_delivered_total: netDeliveredTotal,
              net_closing_stock: netClosingStock,
              physical_counted_total: Number(physIn.value),
              physical_verified_checked: oath.checked,
              breakdown_json: { opening14, opening19, opening5, plant14, plant19, plant5 },
            });
            showToast('EOD Stock Certificate locked with SHA-256 hash!');
            onNavigate('/manager');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      }

      body.querySelector('#btn-mgr-countersign-dss')?.addEventListener('click', async () => {
        const confirmed = await confirmDestructiveAction({
          title: 'Countersign & Permanently Lock 2-Page DSS?',
          warningText: `Locking DSS for ${today} freezes all billing/accounts tallies with SHA-256 verification and submits to Agency Head.`,
          confirmLabel: 'Countersign & Lock DSS',
          actionCode: 'LOCK_EOD_DSS',
          targetSummary: { sales_date: today, gross_sales_inr: dss?.gross_sales_inr },
        });
        if (!confirmed) return;
        try {
          await api.countersignDssByManager(today);
          showToast('2-Page DSS countersigned as correct & locked!');
          onNavigate('/manager');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
      body.querySelector('#btn-print-dss-2p')?.addEventListener('click', () =>
        triggerPrint(false, renderTwoPageDssHtml(dss), user, {
          doc_key: `DSS_2PAGE:${dss?.sales_date || today}`,
          doc_type: 'DSS_2PAGE',
          doc_title: `2-Page Daily Sales Summary (${dss?.dss_ref_no || dss?.sales_date || today})`,
          doc_date: dss?.sales_date || today,
          folder_ref: 'Folder 6 & 7 — DSS & Bank Recon',
        })
      );
      body.querySelector('#btn-mgr-dss-format-studio')?.addEventListener('click', () => {
        openAgencyPrintFormatStudioModal(config, cashAdvanceState?.printFormats, user, () => onNavigate('/manager'), 'DSS_2PAGE');
      });
      body.querySelectorAll('[data-mgr-rcpt-format]').forEach((btn) => {
        btn.addEventListener('click', () => {
          openAgencyPrintFormatStudioModal(config, cashAdvanceState?.printFormats, user, () => onNavigate('/manager'), 'IOCL_RECEIPT_CHECK');
        });
      });

      const openReceiptPreview = (rec) => {
        if (!rec) return;
        const html = buildIoclStockReceiptReportHtml(config, rec, cashAdvanceState?.printFormats);
        openModal(
          `IOCL Plant Stock Receipt Inspection Report — ${rec.challan_no || rec.plant_truck_no}`,
          `
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:8px;">
              ${canCustomizePrintFormats(user) ? formatStudioBtnHtml('btn-mgr-modal-rcpt-format', 'IOCL_RECEIPT_CHECK', 'Share / Fresh Format') : ''}
              ${
                canSendToSupervisorPrint(user)
                  ? `<button type="button" class="btn btn-sm btn-primary" id="btn-mgr-modal-print-receipt">${icon('printer', 14)} <span>${escapeHtml(printBtnLabel(user, 'Print / Save A4 Report', 'Send Report to Supervisor Print'))}</span></button>`
                  : `<span class="badge badge-slate">Print: Operational Staff Only</span>`
              }
            </div>
            <div style="max-height:72vh;overflow:auto;background:#fff;border:1px solid var(--slate-300);border-radius:8px;padding:8px;">
              ${html}
            </div>
          `,
          (mBody) => {
            mBody.querySelector('#btn-mgr-modal-print-receipt')?.addEventListener('click', () =>
              triggerPrint(false, html, user, {
                doc_key: `PLANT_RECEIPT:${rec.entry_id}`,
                doc_type: 'PLANT_RECEIPT',
                doc_title: `IOCL Plant Stock Receipt (${rec.challan_no || rec.plant_truck_no || rec.entry_date})`,
                doc_date: rec.entry_date || today,
                folder_ref: 'Folder 1 — Stock & Plant Receipt',
              })
            );
            mBody.querySelector('#btn-mgr-modal-rcpt-format')?.addEventListener('click', () => {
              openAgencyPrintFormatStudioModal(config, cashAdvanceState?.printFormats, user, () => onNavigate('/manager'), 'IOCL_RECEIPT_CHECK');
            });
          }
        );
      };

      body.querySelectorAll('.mgr-seq-all-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const eid = btn.getAttribute('data-seq-all');
          const chks = Array.from(body.querySelectorAll(`.mgr-seq-chk[data-seq-entry="${eid}"]`));
          chks.forEach((c) => {
            c.disabled = false;
            c.checked = true;
          });
          const submitBtn = body.querySelector(`#btn-mgr-seq-submit-${eid}`);
          if (submitBtn) submitBtn.disabled = false;
        });
      });

      body.querySelectorAll('.mgr-seq-chk').forEach((chk) => {
        chk.addEventListener('change', () => {
          const eid = chk.getAttribute('data-seq-entry');
          const chks = Array.from(body.querySelectorAll(`.mgr-seq-chk[data-seq-entry="${eid}"]`));
          const idx = Number(chk.getAttribute('data-seq-idx'));
          if (!chk.checked) {
            for (let j = idx + 1; j < chks.length; j += 1) {
              chks[j].checked = false;
              chks[j].disabled = true;
            }
          } else if (idx + 1 < chks.length) {
            chks[idx + 1].disabled = false;
          }
          const submitBtn = body.querySelector(`#btn-mgr-seq-submit-${eid}`);
          if (submitBtn) submitBtn.disabled = !chks.every((c) => c.checked);
        });
      });

      body.querySelectorAll('[data-mgr-confirm-receipt]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const eid = btn.getAttribute('data-mgr-confirm-receipt');
          const chks = Array.from(body.querySelectorAll(`.mgr-seq-chk[data-seq-entry="${eid}"]`));
          const checkedKeys = chks.filter((c) => c.checked).map((c) => c.value);
          const labAmt = body.querySelector(`#mgr-rec-lab-amt-${eid}`)?.value;
          const labRem = body.querySelector(`#mgr-rec-lab-rem-${eid}`)?.value || '';
          const labAdv = body.querySelector(`#mgr-rec-lab-adv-${eid}`)?.value === 'true';
          const mgrRem = body.querySelector(`#mgr-rec-mgr-rem-${eid}`)?.value || '';
          try {
            const updatedRec = await api.submitManagerReceiptChecks(eid, {
              checkedKeys,
              labourChargesInr: labAmt,
              labourRemarks: labRem,
              labourPaidFromAdvance: labAdv,
              managerRemarks: mgrRem,
            });
            showToast('All 5 IOCL sequential checks verified & labour expenditure synced to Accounts!');
            await Promise.resolve(onNavigate('/manager'));
            openReceiptPreview(updatedRec);
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      body.querySelectorAll('[data-mgr-save-labour]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const eid = btn.getAttribute('data-mgr-save-labour');
          const amt = body.querySelector(`#mgr-quick-lab-amt-${eid}`)?.value || 0;
          const rem = body.querySelector(`#mgr-quick-lab-rem-${eid}`)?.value || '';
          const adv = body.querySelector(`#mgr-quick-lab-adv-${eid}`)?.value === 'true';
          try {
            await api.updateStockReceiptLabour(eid, amt, rem, { labourPaidFromAdvance: adv });
            showToast('Unloading labour charges updated → visible on Accounts!');
            onNavigate('/manager');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      body.querySelectorAll('[data-mgr-print-receipt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const eid = btn.getAttribute('data-mgr-print-receipt');
          const rec = (allStockEntries || []).find((s) => s.entry_id === eid);
          openReceiptPreview(rec);
        });
      });

      body.querySelector('#btn-mgr-format-studio')?.addEventListener('click', () => {
        openAgencyPrintFormatStudioModal(config, cashAdvanceState?.printFormats, user, () => onNavigate('/manager'), 'SANCTION_UPTO_5000');
      });

      const expAmtIn = body.querySelector('#mgr-exp-amt');
      const expFundingSel = body.querySelector('#mgr-exp-funding');
      const expOtherWrap = body.querySelector('#mgr-exp-other-wrap');
      const expOtherSrc = body.querySelector('#mgr-exp-other-src');
      const expPowerHint = body.querySelector('#mgr-exp-power-hint');
      const syncExpOtherVisibility = () => {
        if (expOtherWrap && expFundingSel) {
          expOtherWrap.style.display = expFundingSel.value === 'OTHER' ? 'block' : 'none';
        }
      };
      expFundingSel?.addEventListener('change', syncExpOtherVisibility);
      syncExpOtherVisibility();
      expAmtIn?.addEventListener('input', () => {
        const v = Number(expAmtIn.value || 0);
        if (v > HEAD_SANCTION_LIMIT_INR) {
          if (expFundingSel) {
            expFundingSel.value = 'OTHER';
            syncExpOtherVisibility();
          }
          if (expPowerHint) {
            expPowerHint.innerHTML = `<span class="badge badge-amber">Amount &gt; ₹5,000: Exceeds Agency Head Power — Agency Head will RECOMMEND to Higher Authority (Cannot deduct from ₹5,000 Cash Advance)</span>`;
          }
        } else if (expPowerHint) {
          expPowerHint.textContent = 'Within ≤ ₹5,000 Agency Head Sanction power (Eligible for ₹5,000 Cash Advance or Other).';
        }
      });

      body.querySelector('#mgr-expense-init-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const fType = String(fd.get('funding_source_type') || 'CASH_ADVANCE_5000');
        try {
          await api.logAgencyExpense({
            expense_date: fd.get('expense_date'),
            category: fd.get('category'),
            amount_inr: Number(fd.get('amount_inr') || 0),
            funding_source_type: fType,
            other_funding_source: fType === 'OTHER' ? String(expOtherSrc?.value || fd.get('other_funding_source') || '') : '',
            paid_from_cash_advance: fType === 'CASH_ADVANCE_5000',
            bill_voucher_no: fd.get('bill_voucher_no') || '',
            justification: fd.get('justification') || '',
            description: fd.get('description') || '',
          });
          showToast('Expense initiated & routed to Accounts for cross-verification!');
          onNavigate('/manager');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      body.querySelectorAll('[data-mgr-fwd-act]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const eid = btn.getAttribute('data-mgr-fwd-id');
          const act = btn.getAttribute('data-mgr-fwd-act');
          const rem = body.querySelector(`#mgr-fwd-rem-${eid}`)?.value || '';
          try {
            await api.managerForwardExpenseToOic(eid, { action: act, remarks: rem });
            showToast(act === 'FORWARD' ? 'Expense reviewed & forwarded to Agency Head!' : 'Expense rejected.');
            onNavigate('/manager');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      const declBalIn = body.querySelector('#mgr-req-decl-bal');
      const corrobBox = body.querySelector('#mgr-req-corrob-box');
      const varWrap = body.querySelector('#mgr-req-var-wrap');
      const varExpIn = body.querySelector('#mgr-req-var-exp');
      const syncCorrobPreview = () => {
        if (!declBalIn || !corrobBox) return;
        const cState = evaluateCashAdvanceCorroboration(
          cashAdvanceState?.activeDrawal,
          cashAdvanceState?.expenses || [],
          cashAdvanceState?.stockEntries || allStockEntries || [],
          declBalIn.value
        );
        if (!cState.hasDrawal || cState.corroborationStatus === null) return;
        if (cState.corroborationStatus === 'MATCHED') {
          corrobBox.innerHTML = `<div class="alert-banner INFO" style="background:var(--green-100);color:var(--green-700);border-color:var(--green-600);padding:7px 10px;font-size:12px;"><div><strong>APP CORROBORATED MATCH ✓</strong> Declared ${formatInr(cState.declaredBalanceInr)} matches System ${formatInr(cState.corroboratedBalanceInr)}.</div></div>`;
          if (varWrap) varWrap.style.display = 'none';
          if (varExpIn) varExpIn.required = false;
        } else {
          corrobBox.innerHTML = `<div class="alert-banner CRITICAL" style="padding:7px 10px;font-size:12px;"><div><strong>CORROBORATION MISMATCH:</strong> Declared ${formatInr(cState.declaredBalanceInr)} vs App-Corroborated ${formatInr(cState.corroboratedBalanceInr)} (Variance ${cState.varianceInr >= 0 ? '+' : ''}${formatInr(cState.varianceInr)}). Variance explanation required!</div></div>`;
          if (varWrap) varWrap.style.display = 'block';
          if (varExpIn) varExpIn.required = true;
        }
      };
      if (declBalIn) {
        syncCorrobPreview();
        declBalIn.addEventListener('input', syncCorrobPreview);
      }

      body.querySelector('#mgr-next-cheque-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api.requestNextCashAdvanceCheque({
            requested_amount_inr: Number(fd.get('requested_amount_inr') || 0),
            manager_declared_balance_inr: Number(fd.get('manager_declared_balance_inr') || 0),
            purpose_remarks: fd.get('purpose_remarks') || '',
            variance_explanation: fd.get('variance_explanation') || '',
          });
          showToast('Next Cash Advance cheque requisition submitted to Accounts with corroboration!');
          onNavigate('/manager');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      body.querySelectorAll('[data-mgr-print-exp]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const eid = btn.getAttribute('data-mgr-print-exp');
          const ex = (cashAdvanceState?.expenses || []).find((x) => x.expense_id === eid);
          if (!ex) return;
          openExpenseSanctionPreviewModal(config, ex, cashAdvanceState?.printFormats);
        });
      });

      body.querySelectorAll('[data-mgr-view-acct-fmt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const eid = btn.getAttribute('data-mgr-view-acct-fmt');
          const ex = (cashAdvanceState?.expenses || []).find((x) => x.expense_id === eid);
          if (ex) openAccountsFormatPreviewModal(ex, user);
        });
      });

      body.querySelectorAll('[data-open-fmt-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const fmtKey = btn.getAttribute('data-open-fmt-key');
          openAgencyPrintFormatStudioModal(config, cashAdvanceState?.printFormats, user, () => onNavigate('/manager'), fmtKey);
        });
      });
    }

    // TAB 3: TEAM, ATTENDANCE & DIRECTIVES (3 CALM SUB-SEGMENTS)
    else if (activeTab === 'team') {
      const pendingSupAttCount = Number(attendanceState?.pendingManagerApprovalCount || 0);
      const subordinates = staff.filter((s) => s.is_active && s.role_rank === 3);
      const curMonthSignoff = (monthlySignoffs || []).find((m) => m.month_key === attendanceState?.monthKey) || null;
      const flagged3LatesCount = (attendanceState?.monthlySummary || []).filter((r) => r.flagged3Lates).length;
      const pendingTasksCount = tasks.filter((tItem) => ['AWAITING_MANAGER_OK', 'AWAITING_SUP_AUTH', 'PENDING'].includes(tItem.status)).length;

      body.innerHTML = `
        ${renderSubSegmentBar({
          activeKey: activeTeamSub,
          dataAttr: 'data-tsub',
          items: [
            { key: 'attendance', label: '1. Daily Attendance', badgeText: flagged3LatesCount ? `${flagged3LatesCount} Flagged` : 'Muster', badgeClass: flagged3LatesCount ? 'badge-red' : 'badge-slate' },
            { key: 'tasks', label: '2. Directives & Tasks', badgeText: pendingTasksCount || undefined, badgeClass: 'badge-amber' },
            { key: 'staff', label: '3. Staff, Godown IC & RPL', badgeText: rplUncertified.length ? `${rplUncertified.length} RPL` : `${staff.filter((s) => s.is_active).length}`, badgeClass: rplUncertified.length ? 'badge-amber' : 'badge-slate' },
          ],
        })}

        ${
          activeTeamSub === 'attendance'
            ? `<div class="card" id="mgr-attendance-card">
                <div class="card-header" style="flex-wrap:wrap;gap:10px;">
                  <div>
                    <h3 class="card-title">${icon('users', 17)} <span>Daily Employee Attendance (${escapeHtml(attendanceState?.monthKey || '')})</span></h3>
                    <p class="card-subtitle">3+ Lates in a month auto-flags Agency Head in red. Multi-role staff draw 1 Pay Role per day.</p>
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                    <input class="input" type="search" id="mgr-att-search" placeholder="Quick search staff..." style="max-width:170px;" />
                    <input class="input" type="date" id="mgr-att-date" value="${escapeHtml(attendanceDate)}" max="${today}" style="max-width:155px;" />
                    ${
                      pendingSupAttCount > 0
                        ? `<button type="button" class="btn btn-sm btn-primary" id="btn-mgr-approve-sup-att">${icon('check', 14)} <span>Approve All Sup (${pendingSupAttCount}) ✓</span></button>`
                        : ''
                    }
                    <button type="button" class="btn btn-sm btn-outline" id="btn-mgr-mark-all-present">Mark All Present</button>
                    <span class="badge ${flagged3LatesCount ? 'badge-red' : 'badge-green'}">${flagged3LatesCount ? `${flagged3LatesCount} Staff Flagged (3+ Lates)` : '0 3-Late Flags'}</span>
                  </div>
                </div>

                ${
                  pendingSupAttCount > 0
                    ? `<div class="inline-callout" style="margin-bottom:12px;border-color:var(--amber-400);background:rgba(245,158,11,0.08);">
                        <strong>Manager Approval Required Before Morning Report:</strong> ${pendingSupAttCount} attendance mark(s) were recorded by Supervisor (<code>SHIFT_SUPERVISOR</code>) on ${formatIstDate(attendanceDate)} and must be approved &amp; logged by Manager before dispatching the Morning Report to Agency Head.
                      </div>`
                    : ''
                }

                ${renderDepartmentCoverageCardHtml({
                  deptEval: evaluateDepartmentCoverage({
                    staff,
                    attendanceSummary: attendanceState?.monthlySummary || [],
                    handoverCases,
                    today: attendanceDate,
                  }),
                  staff,
                  attendanceSummary: attendanceState?.monthlySummary || [],
                  user,
                  mode: 'desk',
                  id: 'mgr-dept-coverage-card',
                })}

                <div class="table-wrap" style="margin-bottom:12px;">
                  <table class="table">
                    <thead>
                      <tr>
                        <th>Employee &amp; Pay Role</th>
                        <th>Mark on ${formatIstDate(attendanceDate)}</th>
                        <th>Month Tally (Lates / 3)</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${(attendanceState?.monthlySummary || [])
                        .map(
                          (r) => `
                        <tr data-att-row-search="${escapeHtml(`${r.full_name} ${r.pay_role_label || r.role_label} ${r.mobile_no}`.toLowerCase())}">
                          <td>
                            <strong>${escapeHtml(r.full_name)}</strong>
                            <div style="font-size:11px;color:var(--slate-500);">${escapeHtml(r.pay_role_label || r.role_label)}${r.isMultiRole ? ' · Multi-Role (1 Pay)' : ''} · ${escapeHtml(r.mobile_no)}</div>
                            ${
                              r.approvalStatusOnDate === 'PENDING_MANAGER_APPROVAL'
                                ? `<div style="margin-top:3px;"><span class="badge badge-amber">Supervisor Marked · Pending Mgr Approval</span></div>`
                                : r.approvalStatusOnDate === 'APPROVED' && r.markedByRoleOnDate === 'SHIFT_SUPERVISOR'
                                ? `<div style="margin-top:3px;"><span class="badge badge-green">Supervisor Marked · Approved by Mgr ✓</span></div>`
                                : ''
                            }
                          </td>
                          <td>
                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                              <div class="v-att-toggle" role="group" aria-label="Attendance for ${escapeHtml(r.full_name)}">
                                <button type="button" class="v-att-toggle-btn ${r.statusOnDate === 'PRESENT' ? 'is-present' : ''}" data-att-mark="PRESENT" data-uid="${escapeHtml(r.user_id)}">Present</button>
                                <button type="button" class="v-att-toggle-btn ${r.statusOnDate === 'PRESENT_LATE' ? 'is-late' : ''}" data-att-mark="PRESENT_LATE" data-uid="${escapeHtml(r.user_id)}">Late</button>
                                <button type="button" class="v-att-toggle-btn ${r.statusOnDate === 'ABSENT' ? 'is-absent' : ''}" data-att-mark="ABSENT" data-uid="${escapeHtml(r.user_id)}">Absent</button>
                              </div>
                              <select class="input" style="font-size:12.5px;max-width:155px;min-height:36px;" data-daily-role-sel="${escapeHtml(r.user_id)}" title="Role for Today (Single Pay Policy)">
                                ${['DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC', 'SHIFT_SUPERVISOR']
                                  .map((rc) => `<option value="${rc}" ${(r.daily_role_override_role || r.pay_role) === rc ? 'selected' : ''}>${escapeHtml(ROLE_META[rc]?.short || rc)}</option>`)
                                  .join('')}
                              </select>
                            </div>
                          </td>
                          <td>
                            <span class="badge ${r.flagged3Lates ? 'badge-red' : r.lateCount > 0 ? 'badge-amber' : 'badge-green'}">
                              P:${r.presentCount} · L:${r.lateCount}/3${r.flagged3Lates ? ' FLAGGED' : ''} · A:${r.absentCount}
                            </span>
                            ${
                              r.lateOverride?.status === 'APPROVED_BY_HEAD'
                                ? `<div style="margin-top:4px;"><span class="badge badge-green">Agency Head Full Attendance ✓ (${escapeHtml(r.lateOverride.rationale)})</span></div>`
                                : r.lateOverride?.status === 'RECOMMENDED_BY_MANAGER'
                                ? `<div style="margin-top:4px;"><span class="badge badge-amber">Mgr Rec Full Att: "${escapeHtml(r.lateOverride.rationale)}"</span></div>`
                                : r.lateCount >= 3
                                ? `<div style="margin-top:4px;"><button type="button" class="btn btn-sm btn-outline" data-rec-late-override="${escapeHtml(r.user_id)}">Recommend Full Attendance</button></div>`
                                : ''
                            }
                          </td>
                        </tr>
                      `
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>

                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                  <div style="font-size:12px;color:var(--slate-600);">
                    ${
                      curMonthSignoff
                        ? `Month Status: <strong>${escapeHtml(curMonthSignoff.status)}</strong> (${curMonthSignoff.head_countersigned_at ? 'Agency Head Countersigned ✓' : 'Pending Agency Head Sign'})`
                        : 'End-of-month sheet not authenticated yet.'
                    }
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    ${canCustomizePrintFormats(user) ? formatStudioBtnHtml('btn-mgr-att-format-studio', 'MONTHLY_ATTENDANCE', 'Share / Fresh Format') : ''}
                    ${canSendToSupervisorPrint(user) ? `<button type="button" class="btn btn-sm btn-outline" id="btn-mgr-print-att">${icon('printer', 14)} <span>${escapeHtml(printBtnLabel(user, 'Print Monthly Sheet', 'Send Sheet to Print Queue'))}</span></button>` : ''}
                    <button type="button" class="btn btn-sm btn-navy" id="btn-mgr-auth-att">${icon('check', 14)} <span>Authenticate Month → Agency Head</span></button>
                  </div>
                </div>
              </div>`
            : ''
        }

        ${
          activeTeamSub === 'tasks'
            ? `<div class="card">
                <div class="card-header">
                  <div>
                    <h3 class="card-title">Sub-Task &amp; 4-Step Authorization Queue</h3>
                    <p class="card-subtitle">Staff Done → Supervisor Auth → Manager Final OK → Agency Head EOD Report.</p>
                  </div>
                  <span class="badge ${todayAssignedTasksCount >= 2 ? 'badge-red' : 'badge-navy'}">Quota: ${todayAssignedTasksCount} / 2 Today</span>
                </div>

                <form id="assign-task-form" style="margin-bottom:14px;">
                  <input type="hidden" name="parent_directive_id" id="task-parent-dir" value="${escapeHtml(prefillDirectiveId)}" />
                  ${
                    prefillDirectiveId
                      ? `<div style="font-size:12px;color:var(--navy-800);margin-bottom:8px;">
                          <strong>Sub-tasking Agency Head Directive</strong> (origin hidden from staff)
                          <button type="button" class="btn btn-sm btn-outline" id="clear-parent-dir" style="min-height:26px;margin-left:8px;">Clear</button>
                        </div>`
                      : ''
                  }
                  <div class="grid-3">
                    <div class="form-row v-quick-search-dd">
                      <label class="form-label">Assign To *</label>
                      <input class="input" type="search" id="task-assignee-search" placeholder="Search staff by name or role..." ${todayAssignedTasksCount >= 2 ? 'disabled' : ''} />
                      <select class="input" name="assigned_to_user_id" id="task-assignee-sel" required ${todayAssignedTasksCount >= 2 ? 'disabled' : ''}>
                        ${subordinates
                          .map(
                            (s) =>
                              `<option value="${escapeHtml(s.user_id)}" ${s.user_id === prefillAssigneeId ? 'selected' : ''}>${escapeHtml(s.full_name)} (${escapeHtml(ROLE_META[s.role]?.short || s.role)})</option>`
                          )
                          .join('')}
                      </select>
                    </div>
                    <div class="form-row">
                      <label class="form-label">Task Description *</label>
                      <input class="input" name="title" id="task-title-in" value="${escapeHtml(prefillTaskTitle)}" required ${todayAssignedTasksCount >= 2 ? 'disabled' : ''} placeholder="e.g. Inspect delivery truck spark arrestor" />
                    </div>
                    <div class="form-row">
                      <label class="form-label">Due Date (Max 5d: ${formatIstDate(maxDueDate)}) *</label>
                      <input class="input" type="date" name="due_date" min="${today}" max="${maxDueDate}" value="${getIstDateOffset(2)}" required ${todayAssignedTasksCount >= 2 ? 'disabled' : ''} />
                    </div>
                  </div>
                  <button type="submit" class="btn btn-sm btn-primary" ${todayAssignedTasksCount >= 2 ? 'disabled' : ''}>
                    ${todayAssignedTasksCount >= 2 ? 'Daily Limit Reached (2 / 2)' : 'Assign Task to Staff'}
                  </button>
                </form>

                <div class="table-wrap">
                  <table class="table">
                    <thead><tr><th>Task &amp; Due</th><th>Assigned To</th><th>Supervisor Auth</th><th>Manager Final OK</th></tr></thead>
                    <tbody>
                      ${
                        tasks.length
                          ? tasks
                              .map(
                                (tItem) => `<tr>
                                <td>
                                  <strong>${escapeHtml(tItem.title)}</strong>
                                  <div style="font-size:11px;color:var(--slate-500);">Due ${formatIstDate(tItem.due_date)} ${tItem.parent_directive_id ? '· Directive' : ''} ${tItem.status === 'PENDING' && (tItem.snooze_count || 0) >= 3 ? '<span class="badge badge-red">3/3 SNOOZE LOCKED</span>' : (tItem.snooze_count || 0) > 0 ? `<span class="badge badge-amber">Snoozed ${tItem.snooze_count}/3</span>` : ''}</div>
                                </td>
                                <td>${escapeHtml(tItem.assigned_to_name)}</td>
                                <td>
                                  ${
                                    tItem.sup_auth_at
                                      ? `<span class="badge badge-green">${escapeHtml(tItem.sup_auth_name)}</span>`
                                      : tItem.status === 'AWAITING_SUP_AUTH'
                                      ? `<button type="button" class="btn btn-sm btn-outline" data-mgr-sup-auth="${escapeHtml(tItem.task_id)}">Authorize (Sup)</button>`
                                      : `<span class="badge badge-slate">Waiting Staff</span>`
                                  }
                                </td>
                                <td>
                                  ${
                                    ['MANAGER_OK_FOR_EOD', 'REPORTED_TO_HEAD'].includes(tItem.status)
                                      ? `<span class="badge badge-green">${escapeHtml(tItem.status)}</span>`
                                      : tItem.status === 'AWAITING_MANAGER_OK'
                                      ? `<div style="display:flex;flex-direction:column;gap:5px;">
                                          <div style="display:flex;gap:5px;flex-wrap:wrap;">
                                            <input class="input" style="min-height:34px;font-size:12px;min-width:190px;flex:1;" id="mgr-ok-rem-${escapeHtml(tItem.task_id)}" placeholder="Mandatory remarks (>=6 chars)..." />
                                            <button type="button" class="btn btn-sm btn-primary" data-mgr-final-ok="${escapeHtml(tItem.task_id)}">Final OK → EOD</button>
                                          </div>
                                          <div class="quick-chips">
                                            <button type="button" class="chip-btn" data-okchip="${escapeHtml(tItem.task_id)}" data-val="Physically verified complete; cleared for EOD report.">✓ Verified OK</button>
                                            <button type="button" class="chip-btn" data-okchip="${escapeHtml(tItem.task_id)}" data-val="Checked log/photo; ready for Agency Head EOD.">Photo Checked</button>
                                          </div>
                                        </div>`
                                      : `<span class="badge badge-slate">${escapeHtml(tItem.status)}</span>`
                                  }
                                </td>
                              </tr>`
                              )
                              .join('')
                          : `<tr><td colspan="4" style="color:var(--slate-500);">No tasks assigned yet.</td></tr>`
                      }
                    </tbody>
                  </table>
                </div>
              </div>

              <div class="card">
                <div class="card-header">
                  <div>
                    <h3 class="card-title">Agency Head Directives Log (${directives.length})</h3>
                    <p class="card-subtitle">Sub-task to staff, request Policy Only reclassification, or report EOD complete.</p>
                  </div>
                </div>
                ${
                  !directives.length
                    ? '<p style="color:var(--slate-500);margin:0;">No active Agency Head directives.</p>'
                    : directives
                        .map(
                          (d) => `
                        <div class="v-panel" style="background:var(--v-bg-subtle);padding:12px;margin-bottom:8px;border-left:4px solid ${
                          d.directive_type === 'POLICY_ONLY' ? 'var(--v-brand-navy)' : d.status === 'REPORTED_TO_HEAD' ? 'var(--v-ok)' : 'var(--v-accent-lpg)'
                        };">
                          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
                            <div style="flex:1;">
                              <strong>${escapeHtml(d.title)}</strong>
                              ${d.discussion_notes ? `<div style="font-size:12px;color:var(--slate-600);margin-top:2px;">${escapeHtml(d.discussion_notes)}</div>` : ''}
                              ${d.suggested_assignee_name ? `<div style="margin-top:4px;"><span class="badge badge-navy">Suggested: ${escapeHtml(d.suggested_assignee_name)}</span></div>` : ''}
                              <div style="font-size:11px;color:var(--slate-500);margin-top:3px;">
                                ${d.due_date ? `Due ${formatIstDate(d.due_date)} · ` : ''}${escapeHtml(d.created_by_name)}
                              </div>
                            </div>
                            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                              <span class="badge ${d.directive_type === 'POLICY_ONLY' ? 'badge-navy' : 'badge-amber'}">${escapeHtml(d.directive_type)}</span>
                              <span class="badge ${d.status === 'REPORTED_TO_HEAD' || d.status === 'POLICY_ACTIVE' ? 'badge-green' : 'badge-slate'}">${escapeHtml(d.status)}</span>
                            </div>
                          </div>
                          ${
                            d.directive_type === 'TASK' && !['REPORTED_TO_HEAD', 'READY_FOR_EOD'].includes(d.status)
                              ? `<div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:8px;">
                                  <button type="button" class="btn btn-sm btn-primary" data-subtask-dir="${escapeHtml(d.directive_id)}">Sub-Task to Staff${d.suggested_assignee_name ? ` (${escapeHtml(d.suggested_assignee_name.split(' ')[0])})` : ''}</button>
                                  ${!d.policy_change_requested ? `<button type="button" class="btn btn-sm btn-outline" data-req-policy="${escapeHtml(d.directive_id)}">Request Policy Only</button>` : ''}
                                  <button type="button" class="btn btn-sm btn-navy" data-dir-eod-done="${escapeHtml(d.directive_id)}">Report Complete (EOD)</button>
                                </div>`
                              : ''
                          }
                        </div>
                      `
                        )
                        .join('')
                }
              </div>

              <details class="vitaran-details">
                <summary>Visual Directive-to-Task Chain View</summary>
                <div class="vitaran-details-body" id="mgr-task-flow-mount"></div>
              </details>`
            : ''
        }

        ${
          activeTeamSub === 'staff'
            ? `${renderResetRequestsCardHtml(pendingResetReqs)}<div class="card">
                <div class="card-header">
                  <div>
                    <h3 class="card-title">Manage Employees — Onboard, Archive &amp; HSSC RPL</h3>
                    <p class="card-subtitle">Active Godown Incharge: <strong>${escapeHtml(config.godownInchargeName || 'Unassigned')}</strong></p>
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-sm btn-primary" id="mgr-todo-rpl-btn">${icon('mail', 14)} <span>RPL Draft (${rplUncertified.length})</span></button>
                    ${
                      ['SUPERADMIN', 'AGENCY_HEAD'].includes(viewRole) || config?.headCapabilities?.delegate_staff_onboarding_to_mgr_sup !== false
                        ? `<button type="button" class="btn btn-sm btn-navy" id="mgr-board-onboard">${icon('plus', 14)} <span>Onboard Employee</span></button>`
                        : `<span class="badge badge-slate">Onboarding by Agency Head</span>`
                    }
                  </div>
                </div>
                ${(() => {
                  const pendOicStaff = staff.filter((s) => s.is_active && s.head_approval_status === 'PENDING_HEAD_2D');
                  if (!pendOicStaff.length) return '';
                  return `<div class="info-strip" style="margin-bottom:10px;border-color:var(--amber-500);background:var(--amber-100);color:var(--ink-primary);">
                    <span><strong>Pending Agency Head Approval (2-Day SLA · Live Now):</strong> ${pendOicStaff.map((s) => {
                      const h = s.head_approval_due_at ? Math.round((Date.parse(s.head_approval_due_at) - Date.now()) / 3600000) : 48;
                      return `${escapeHtml(s.full_name)} (${escapeHtml(ROLE_META[s.role]?.short || s.role)}, ${h < 0 ? `OVERDUE >2D` : `${h}h left`})`;
                    }).join(' • ')}</span>
                    <span class="badge badge-amber">${pendOicStaff.length} Pending Agency Head</span>
                  </div>`;
                })()}
                <div id="mgr-active-board"></div>
              </div>

              <details class="vitaran-details">
                <summary>${escapeHtml(t('assign_gdn_h'))} • Current: ${escapeHtml(config.godownInchargeName || 'Unassigned')}</summary>
                <div class="vitaran-details-body">
                  <form id="assign-gdn-ic-form">
                    <div class="grid-3">
                      <div class="form-row">
                        <label class="form-label">Assign Godown Incharge To *</label>
                        <select class="input" name="target_user_id" required>
                          ${subordinates
                            .map(
                              (s) => `<option value="${escapeHtml(s.user_id)}" ${s.user_id === config.godownInchargeUserId ? 'selected' : ''}>${escapeHtml(s.full_name)} — ${escapeHtml(ROLE_META[s.role]?.label || s.role)}</option>`
                            )
                            .join('')}
                        </select>
                      </div>
                      <div class="form-row">
                        <label class="form-label">Assignment Note (Info to Agency Head)</label>
                        <input class="input" name="notes" placeholder="e.g. Officiating Godown Incharge" />
                      </div>
                      <div class="form-row" style="display:flex;align-items:flex-end;">
                        <button type="submit" class="btn btn-navy btn-block">${icon('bell', 15)} <span>${escapeHtml(t('assign_gdn_btn'))}</span></button>
                      </div>
                    </div>
                  </form>
                </div>
              </details>

              <details class="vitaran-details" style="margin-bottom:0;">
                <summary>Role History Explorer (Staff Transfers &amp; Duty Archive)</summary>
                <div class="vitaran-details-body" id="mgr-role-history-mount"></div>
              </details>`
            : ''
        }
      `;

      body.querySelectorAll('[data-tsub]').forEach((b) => {
        b.addEventListener('click', () => {
          activeTeamSub = b.getAttribute('data-tsub');
          sessionStorage.setItem('vitaran_mgr_tsub', activeTeamSub);
          renderTabBody();
        });
      });

      body.querySelector('#mgr-att-search')?.addEventListener('input', (e) => {
        const q = String(e.target.value || '').trim().toLowerCase();
        body.querySelectorAll('[data-att-row-search]').forEach((tr) => {
          const hay = tr.getAttribute('data-att-row-search') || '';
          tr.style.display = !q || hay.includes(q) ? '' : 'none';
        });
      });

      body.querySelector('#task-assignee-search')?.addEventListener('input', (e) => {
        const q = String(e.target.value || '').trim().toLowerCase();
        const sel = body.querySelector('#task-assignee-sel');
        if (!sel) return;
        let firstVisible = null;
        Array.from(sel.options).forEach((opt) => {
          const match = !q || opt.textContent.toLowerCase().includes(q);
          opt.hidden = !match;
          if (match && !firstVisible) firstVisible = opt;
        });
        if (firstVisible && sel.selectedOptions[0]?.hidden) {
          sel.value = firstVisible.value;
        }
      });

      if (activeTeamSub === 'tasks') {
        renderManagerTaskFlow(body.querySelector('#mgr-task-flow-mount'), directives, tasks);
      }
      body.querySelectorAll('[data-okchip]').forEach((b) => {
        b.addEventListener('click', () => {
          const inp = body.querySelector(`#mgr-ok-rem-${b.getAttribute('data-okchip')}`);
          if (inp) inp.value = b.getAttribute('data-val');
        });
      });

      body.querySelector('#assign-gdn-ic-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const uid = fd.get('target_user_id');
        const notes = fd.get('notes');
        const chosen = staff.find((s) => s.user_id === uid);
        const confirmed = await confirmDestructiveAction({
          title: `Assign Godown Incharge → ${chosen?.full_name || 'Staff'}?`,
          warningText: `This assigns "${chosen?.full_name}" (${ROLE_META[chosen?.role]?.short || ''}) as active Godown Incharge and sends an official INFO alert to Agency Head.`,
          confirmLabel: 'Confirm & Notify Agency Head',
          actionCode: 'ASSIGN_GODOWN_INCHARGE',
          targetSummary: { assigned_to: chosen?.full_name, role: chosen?.role, notes },
        });
        if (!confirmed) return;
        try {
          await api.assignGodownIncharge(uid, notes);
          showToast(`Godown Incharge assigned to ${chosen?.full_name}! Notification sent to Agency Head.`);
          onNavigate('/manager');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      body.querySelectorAll('[data-subtask-dir]').forEach((b) => {
        b.addEventListener('click', () => {
          const id = b.getAttribute('data-subtask-dir');
          const d = directives.find((x) => x.directive_id === id);
          prefillDirectiveId = id;
          prefillTaskTitle = d ? d.title.slice(0, 72) : '';
          prefillAssigneeId = d?.suggested_assignee_user_id || '';
          renderTabBody();
          body.querySelector('#task-title-in')?.focus();
        });
      });

      body.querySelector('#clear-parent-dir')?.addEventListener('click', () => {
        prefillDirectiveId = '';
        prefillTaskTitle = '';
        prefillAssigneeId = '';
        renderTabBody();
      });

      body.querySelector('#mgr-att-date')?.addEventListener('change', async (e) => {
        attendanceDate = e.target.value || today;
        attendanceState = await api.listAttendance(attendanceDate.slice(0, 7), attendanceDate);
        renderTabBody();
      });

      body.querySelector('#btn-mgr-mark-all-present')?.addEventListener('click', async () => {
        const unmarked = (attendanceState?.monthlySummary || []).filter((r) => !r.statusOnDate);
        if (!unmarked.length) {
          showToast('All staff members are already marked for this date.', 'info');
          return;
        }
        try {
          for (const r of unmarked) {
            await api.markStaffAttendance({
              attendance_date: attendanceDate,
              user_id: r.user_id,
              status: 'PRESENT',
            });
          }
          attendanceState = await api.listAttendance(attendanceDate.slice(0, 7), attendanceDate);
          showToast(`Marked ${unmarked.length} staff Present (P) for ${formatIstDate(attendanceDate)}`);
          render();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      body.querySelector('#btn-mgr-approve-sup-att')?.addEventListener('click', async () => {
        try {
          const res = await api.approveSupervisorAttendance({ attendance_date: attendanceDate });
          attendanceState = await api.listAttendance(attendanceDate.slice(0, 7), attendanceDate);
          showToast(`Approved & logged ${res.approved_count} Supervisor attendance mark(s) for ${formatIstDate(attendanceDate)} ✓`);
          render();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      body.querySelectorAll('[data-att-mark]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const status = btn.getAttribute('data-att-mark');
          const uid = btn.getAttribute('data-uid');
          try {
            const res = await api.markStaffAttendance({
              attendance_date: attendanceDate,
              user_id: uid,
              status,
            });
            if (res.flaggedToOic) {
              showToast(`3+ Lates in Month (${res.monthlyLateCount}/3) — Flagged automatically to Agency Head!`, 'err');
            } else {
              showToast(`Marked ${status === 'PRESENT' ? 'P' : status === 'PRESENT_LATE' ? 'P(late)' : 'A'} (${formatIstDate(attendanceDate)}).`);
            }
            attendanceState = await api.listAttendance(attendanceDate.slice(0, 7), attendanceDate);
            renderTabBody();
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      body.querySelectorAll('[data-daily-role-sel]').forEach((sel) => {
        sel.addEventListener('change', async () => {
          const uid = sel.getAttribute('data-daily-role-sel');
          const nextRole = sel.value;
          try {
            await api.assignDailyRoleOverride(uid, nextRole);
            attendanceState = await api.listAttendance(attendanceDate.slice(0, 7), attendanceDate);
            showToast(`Assigned Today's Role → ${ROLE_META[nextRole]?.short || nextRole}`);
            renderTabBody();
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      bindDepartmentCoverageCard(body, {
        user,
        vehicles,
        staff,
        onUpdated: () => onNavigate('/manager'),
      });

      body.querySelectorAll('[data-rec-late-override]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const uid = btn.getAttribute('data-rec-late-override');
          const emp = (attendanceState?.monthlySummary || []).find((x) => x.user_id === uid);
          openModal(
            `Recommend Full Attendance — ${emp?.full_name || 'Employee'} (${emp?.lateCount || 3} Lates)`,
            `<form id="rec-late-ov-form" style="display:flex;flex-direction:column;gap:10px;">
              <div class="calm-muted">Override 3-late penalty at month-end and recommend Full Attendance to Agency Head.</div>
              <div class="form-row" style="margin:0;">
                <label class="form-label">Short Rationale *</label>
                <input class="input" name="rationale" id="rec-late-rat-in" required minlength="5" placeholder="e.g. Multiple overtimes or covered extra delivery rounds" value="Multiple overtimes" />
                <div class="quick-chips">
                  <button type="button" class="chip-btn" data-rat-chip="Multiple overtimes">Multiple overtimes</button>
                  <button type="button" class="chip-btn" data-rat-chip="Covered extra delivery rounds">Extra delivery rounds</button>
                  <button type="button" class="chip-btn" data-rat-chip="Emergency 1906 / weekend duty">1906 / Weekend duty</button>
                </div>
              </div>
              <button type="submit" class="btn btn-primary btn-block">Submit Recommendation → Agency Head</button>
            </form>`,
            (mBody, close) => {
              mBody.querySelectorAll('[data-rat-chip]').forEach((cBtn) => {
                cBtn.addEventListener('click', () => {
                  const inp = mBody.querySelector('#rec-late-rat-in');
                  if (inp) inp.value = cBtn.getAttribute('data-rat-chip');
                });
              });
              mBody.querySelector('#rec-late-ov-form')?.addEventListener('submit', async (ev) => {
                ev.preventDefault();
                try {
                  const rationale = new FormData(ev.target).get('rationale');
                  await api.recommendFullAttendanceOverride(attendanceState.monthKey, uid, rationale);
                  close();
                  showToast('Full Attendance override recommended to Agency Head ✓');
                  attendanceState = await api.listAttendance(attendanceDate.slice(0, 7), attendanceDate);
                  renderTabBody();
                } catch (err) {
                  showToast(err.message, 'err');
                }
              });
            }
          );
        });
      });

      body.querySelector('#btn-mgr-print-att')?.addEventListener('click', () => {
        triggerPrint(
          true,
          buildMonthlyAttendancePrintHtml(config, attendanceState.monthKey, attendanceState.monthlySummary, curMonthSignoff, attendanceState.records),
          user,
          {
            doc_key: `MONTHLY_ATTENDANCE:${attendanceState.monthKey}`,
            doc_type: 'MONTHLY_ATTENDANCE',
            doc_title: `Monthly Attendance Register (${attendanceState.monthKey})`,
            doc_date: today,
            folder_ref: 'Personnel & Admin File',
          }
        );
      });
      body.querySelector('#btn-mgr-att-format-studio')?.addEventListener('click', () => {
        openAgencyPrintFormatStudioModal(config, cashAdvanceState?.printFormats, user, () => onNavigate('/manager'), 'MONTHLY_ATTENDANCE');
      });

      body.querySelector('#btn-mgr-auth-att')?.addEventListener('click', async () => {
        try {
          await api.authenticateMonthlyAttendanceByManager(attendanceState.monthKey, 'Monthly register verified by Manager.');
          showToast(`Month ${attendanceState.monthKey} Attendance Sheet authenticated & queued for Agency Head countersignature!`);
          onNavigate('/manager');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      body.querySelectorAll('[data-req-policy]').forEach((b) => {
        b.addEventListener('click', () => {
          const dirId = b.getAttribute('data-req-policy');
          openModal(
            'Request Reclassification: Task → Policy Only',
            `<form id="req-pol-form">
              <div class="form-row">
                <label class="form-label">Reason for Agency Head Review *</label>
                <input class="input" name="reason" required placeholder="e.g. Standing operating rule, no single completion date" />
              </div>
              <button type="submit" class="btn btn-primary btn-block">Send Policy Reclassification Request</button>
            </form>`,
            (mBody, close) => {
              mBody.querySelector('#req-pol-form').addEventListener('submit', async (e) => {
                e.preventDefault();
                try {
                  await api.requestDirectivePolicyChange(dirId, new FormData(e.target).get('reason'));
                  showToast('Reclassification request sent to Agency Head.');
                  close();
                  onNavigate('/manager');
                } catch (err) {
                  showToast(err.message, 'err');
                }
              });
            }
          );
        });
      });

      body.querySelectorAll('[data-dir-eod-done]').forEach((b) => {
        b.addEventListener('click', () => {
          const dirId = b.getAttribute('data-dir-eod-done');
          openModal(
            'Report Directive Completed (Mandatory Remarks for EOD)',
            `<form id="dir-done-form">
              <div class="form-row">
                <label class="form-label">Mandatory Completion Remarks (>= 8 chars) *</label>
                <textarea class="input" name="remarks" required placeholder="Describe verification & outcome before EOD consolidation"></textarea>
              </div>
              <button type="submit" class="btn btn-primary btn-block">Mark Ready for Consolidated EOD Report</button>
            </form>`,
            (mBody, close) => {
              mBody.querySelector('#dir-done-form').addEventListener('submit', async (e) => {
                e.preventDefault();
                try {
                  await api.reportDirectiveCompleteForEod(dirId, new FormData(e.target).get('remarks'));
                  showToast('Directive queued for End-of-Day report to Agency Head!');
                  close();
                  onNavigate('/manager');
                } catch (err) {
                  showToast(err.message, 'err');
                }
              });
            }
          );
        });
      });

      body.querySelectorAll('[data-mgr-sup-auth]').forEach((b) => {
        b.addEventListener('click', async () => {
          await api.authorizeTaskBySupervisor(b.getAttribute('data-mgr-sup-auth'));
          showToast('Task authorized! Ready for Manager Final OK.');
          onNavigate('/manager');
        });
      });

      body.querySelectorAll('[data-mgr-final-ok]').forEach((b) => {
        b.addEventListener('click', async () => {
          const tid = b.getAttribute('data-mgr-final-ok');
          const rem = body.querySelector(`#mgr-ok-rem-${tid}`)?.value || '';
          try {
            await api.finalOkTaskByManager(tid, rem);
            showToast('Final OK recorded! Queued for Consolidated EOD Report.');
            onNavigate('/manager');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      body.querySelector('#assign-task-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api.assignTask({
            assigned_to_user_id: fd.get('assigned_to_user_id'),
            title: fd.get('title'),
            due_date: fd.get('due_date'),
            parent_directive_id: fd.get('parent_directive_id') || null,
          });
          prefillDirectiveId = '';
          prefillTaskTitle = '';
          prefillAssigneeId = '';
          showToast('Task assigned to subordinate!');
          onNavigate('/manager');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      if (activeTeamSub === 'staff') {
        body.querySelector('#mgr-todo-rpl-btn')?.addEventListener('click', () => {
          openRplEmailWizardModal(user, staff, vehicles, config, () => onNavigate('/manager'));
        });
        body.querySelector('#mgr-board-onboard')?.addEventListener('click', () => {
          openStaffOnboardingModal(user, vehicles, null, () => onNavigate('/manager'));
        });
        renderActiveUsersBoard(
          body.querySelector('#mgr-active-board'),
          user,
          staff,
          () => onNavigate('/manager'),
          (st) => openStaffOnboardingModal(user, vehicles, st, () => onNavigate('/manager')),
          (st) => openResetPinModal(st, () => onNavigate('/manager'))
        );

        renderRoleHistoryExplorer(body.querySelector('#mgr-role-history-mount'), {
          currentUser: user,
          staff,
          trips,
          checklists,
          stockEntries: allStockEntries,
          tasks,
          officeFilings,
          auditLogs,
          config,
        });
      }
    }

    // TAB 4: DEDICATED GODOWN TAB (DESK ACCESS + STAGGERED SAFETY CHECKLISTS)
    else if (activeTab === 'godown') {
      body.innerHTML = `
        <div class="card" id="mgr-godown-hub-card">
          <div class="card-header">
            <div>
              <h3 class="card-title">${icon('warehouse', 18)} <span>Godown Operations &amp; Staggered Safety Checklists</span></h3>
              <p class="card-subtitle">Current Godown Incharge: <strong>${escapeHtml(config.godownInchargeName || 'Unassigned')}</strong> · Separate from Compliance for focused stock, Gate-In &amp; cylinder bay checks.</p>
            </div>
            <button type="button" class="btn btn-sm btn-primary" id="btn-mgr-open-godown">Stock &amp; Plant Truck Receipts</button>
          </div>
          <div class="table-wrap">
            <table class="table">
              <thead><tr><th>Date &amp; Cadence</th><th>Godown Incharge</th><th>Manager Direct Check &amp; Lock</th></tr></thead>
              <tbody>
                ${checklists
                  .map(
                    (c) => `<tr>
                      <td><strong>${escapeHtml(c.cadence)}</strong><br/>${escapeHtml(c.check_date)}</td>
                      <td>${escapeHtml(c.godown_ic_name)} (${escapeHtml(c.overall_status)})</td>
                      <td>${
                        c.mgr_authenticated_at
                          ? `<span class="badge badge-green">Checked &amp; Locked ✓ (${escapeHtml(c.mgr_authenticated_name)})</span>`
                          : `<button type="button" class="btn btn-sm btn-primary" data-mgr-auth="${escapeHtml(c.checklist_id)}">Direct Check &amp; Lock (Manager)</button>`
                      }</td>
                    </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
      body.querySelector('#btn-mgr-open-godown')?.addEventListener('click', () => {
        activeTab = 'eod_dss';
        activeEodSub = 'receipts';
        sessionStorage.setItem('vitaran_mgr_tab', 'eod_dss');
        sessionStorage.setItem('vitaran_mgr_esub', 'receipts');
        render();
      });
      body.querySelectorAll('[data-mgr-auth]').forEach((b) => {
        b.addEventListener('click', async () => {
          await api.authenticateGodownChecklistManager(b.getAttribute('data-mgr-auth'));
          showToast('Godown checklist checked & locked directly by Manager!');
          onNavigate('/manager');
        });
      });
    }

    // TAB 5: DEDICATED COMPLIANCE TAB (AUDITS, STATUTORY, FIRE, CLINICS, TRAINING, 1906, HSSC)
    else if (activeTab === 'compliance') {
      if (!['audits', 'statutory', 'fire', 'clinics', 'emp_training', 'complaints', 'hssc'].includes(activeComplianceSub)) {
        activeComplianceSub = 'audits';
      }
      const dueAuditsCount = (ioclAuditSchedules || []).filter((a) => {
        const rem = daysUntil(a.next_due_date);
        return rem !== null && rem <= Number(a.remind_before_days || 15);
      }).length;
      const subBtns = [
        ['audits', `IOCL Audit Schedule (${dueAuditsCount} Due)`],
        ['statutory', 'PESO / Scale / Folder'],
        ['fire', 'Fire Safety & Hub Audit'],
        ['clinics', 'Customer Safety Clinics'],
        ['emp_training', `Employee Training (${(empTrainings || []).length})`],
        ['complaints', '1906 Complaints'],
        ['hssc', 'HSSC Certs & Repairs'],
      ];
      body.innerHTML = `
        <div class="pill-group" style="margin-bottom:12px;">
          ${subBtns.map(([k, l]) => `<button type="button" class="tap-pill ${activeComplianceSub === k ? 'selected' : ''}" data-csub="${k}">${l}</button>`).join('')}
        </div>
        <div id="comp-sub-body"></div>
      `;
      body.querySelectorAll('[data-csub]').forEach((b) => {
        b.addEventListener('click', () => {
          activeComplianceSub = b.getAttribute('data-csub');
          sessionStorage.setItem('vitaran_mgr_csub', activeComplianceSub);
          renderTabBody();
        });
      });

      const sub = body.querySelector('#comp-sub-body');

      if (activeComplianceSub === 'audits') {
        const overdueAudits = (ioclAuditSchedules || []).filter((a) => {
          const rem = daysUntil(a.next_due_date);
          return rem !== null && rem < 0;
        });
        sub.innerHTML = `
          <div class="card" id="mgr-iocl-audit-schedule-card">
            <div class="card-header">
              <div>
                <h3 class="card-title">${icon('bell', 18)} <span>IOCL Mandated Fire &amp; Safety Audit Periodicity Schedule</span></h3>
                <p class="card-subtitle">Automated reminders fire on Manager (Action) with Info to Agency Head. Record Date of Action &amp; findings upon completion.</p>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${overdueAudits.length ? `<span class="badge badge-red">${overdueAudits.length} Overdue</span>` : `<span class="badge badge-green">0 Overdue</span>`}
                <span class="badge badge-navy">${ioclAuditSchedules.length} Mandated Audits</span>
              </div>
            </div>
            <div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Audit &amp; Standard</th>
                    <th>Periodicity</th>
                    <th>Last Action Date &amp; Action Taken</th>
                    <th>Next Due &amp; Reminder Status</th>
                    <th>Record Date of Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${(ioclAuditSchedules || [])
                    .map((a) => {
                      const rem = daysUntil(a.next_due_date);
                      const isOverdue = rem !== null && rem < 0;
                      const isDueSoon = rem !== null && !isOverdue && rem <= Number(a.remind_before_days || 15);
                      return `
                        <tr>
                          <td><strong>${escapeHtml(a.audit_title)}</strong><br/><span style="font-size:11px;color:var(--slate-600);">${escapeHtml(a.authority_standard)}</span></td>
                          <td><span class="badge badge-slate">${escapeHtml(a.periodicity_label)}</span></td>
                          <td>
                            <strong>${a.last_action_date ? formatIstDate(a.last_action_date) : '—'}</strong>
                            ${a.last_action_ref_no ? `<span class="badge badge-slate" style="margin-left:4px;">${escapeHtml(a.last_action_ref_no)}</span>` : ''}<br/>
                            <span style="font-size:11.5px;color:var(--slate-600);">${escapeHtml(a.last_action_taken || '—')}</span>
                          </td>
                          <td>
                            <strong>${formatIstDate(a.next_due_date)}</strong><br/>
                            <span class="badge ${rem === null ? 'badge-amber' : isOverdue ? 'badge-red' : isDueSoon ? 'badge-amber' : 'badge-green'}">
                              ${rem === null ? 'DATE UNSET' : isOverdue ? `OVERDUE (${Math.abs(rem)}d)` : isDueSoon ? `DUE IN ${rem}D` : `ON TRACK (${rem}d)`}
                            </span>
                          </td>
                          <td>
                            <div style="display:flex;gap:6px;flex-wrap:wrap;">
                              <button type="button" class="btn btn-sm ${isOverdue ? 'btn-danger' : 'btn-primary'}" data-rec-audit="${escapeHtml(a.schedule_id)}">Record Action Date</button>
                              <button type="button" class="btn btn-sm btn-outline" data-hist-audit="${escapeHtml(a.schedule_id)}">History (${(a.action_history_json || []).length})</button>
                            </div>
                          </td>
                        </tr>
                      `;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
          </div>
        `;

        sub.querySelectorAll('[data-rec-audit]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const sched = ioclAuditSchedules.find((x) => x.schedule_id === btn.getAttribute('data-rec-audit'));
            if (!sched) return;
            const calcNext = (dStr) => {
              const baseMs = new Date(`${dStr}T00:00:00+05:30`).getTime();
              return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
                new Date(baseMs + Number(sched.periodicity_days || 90) * 86400000)
              );
            };
            openModal(
              `Record Date of Action — ${sched.audit_title}`,
              `
                <form id="rec-iocl-audit-form">
                  <div class="alert-banner INFO" style="margin-bottom:10px;font-size:12px;">
                    <div><strong>${escapeHtml(sched.authority_standard)} • ${escapeHtml(sched.periodicity_label)}</strong><br/>Action recorded updates Next Due Date &amp; notifies Agency Head automatically.</div>
                  </div>
                  <div class="grid-2">
                    <div class="form-row">
                      <label class="form-label">Date of Action *</label>
                      <input class="input" type="date" name="action_date" id="aud-act-date" value="${today}" required />
                    </div>
                    <div class="form-row">
                      <label class="form-label">Auto Next Due Date (+${sched.periodicity_days}d)</label>
                      <input class="input" type="date" name="next_due_date" id="aud-next-date" value="${calcNext(today)}" required />
                    </div>
                  </div>
                  <div class="form-row">
                    <label class="form-label">Certificate / Drill Ref No</label>
                    <input class="input" name="ref_no" placeholder="e.g. LM-BLR-2026-884 / Hub-DRILL-Q4" />
                  </div>
                  <div class="form-row">
                    <label class="form-label">Action Taken &amp; Audit Findings (>= 6 chars) *</label>
                    <textarea class="input" name="action_taken" required placeholder="Describe inspection, calibration, mock drill, or statutory verification completed..."></textarea>
                  </div>
                  <button type="submit" class="btn btn-primary btn-block">${icon('check', 15)} <span>Save Date of Action &amp; Clear Reminder</span></button>
                </form>
              `,
              (mBody, close) => {
                const actIn = mBody.querySelector('#aud-act-date');
                const nextIn = mBody.querySelector('#aud-next-date');
                actIn?.addEventListener('change', () => {
                  if (actIn.value && nextIn) nextIn.value = calcNext(actIn.value);
                });
                mBody.querySelector('#rec-iocl-audit-form').addEventListener('submit', async (e) => {
                  e.preventDefault();
                  const fd = new FormData(e.target);
                  try {
                    await api.recordIoclAuditAction(sched.schedule_id, {
                      action_date: fd.get('action_date'),
                      next_due_date: fd.get('next_due_date'),
                      ref_no: fd.get('ref_no'),
                      action_taken: fd.get('action_taken'),
                    });
                    showToast('Audit Date of Action recorded! Next due date updated & Agency Head notified.');
                    close();
                    onNavigate('/manager');
                  } catch (err) {
                    showToast(err.message, 'err');
                  }
                });
              }
            );
          });
        });

        sub.querySelectorAll('[data-hist-audit]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const sched = ioclAuditSchedules.find((x) => x.schedule_id === btn.getAttribute('data-hist-audit'));
            if (!sched) return;
            const hist = Array.isArray(sched.action_history_json) ? sched.action_history_json : [];
            openModal(
              `Audit Action History — ${sched.audit_title}`,
              hist.length
                ? `<div class="table-wrap"><table class="table"><thead><tr><th>Action Date</th><th>Action Taken</th><th>Ref</th><th>Recorded By</th><th>Next Due Set</th></tr></thead><tbody>${hist
                    .map(
                      (h) => `<tr><td><strong>${formatIstDate(h.action_date)}</strong></td><td>${escapeHtml(h.action_taken)}</td><td>${escapeHtml(h.ref_no || '—')}</td><td>${escapeHtml(h.recorded_by || '—')}</td><td>${formatIstDate(h.next_due_date)}</td></tr>`
                    )
                    .join('')}</tbody></table></div>`
                : `<p style="color:var(--slate-600);">No past action dates recorded yet.</p>`
            );
          });
        });
      }

      else if (activeComplianceSub === 'statutory') {
        sub.innerHTML = `
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Statutory Physical Folder + Digital PDF Vault</h3>
                <p class="card-subtitle">Maintain numbered Physical Compliance Folder mirroring uploaded PDFs.</p>
              </div>
            </div>
            <div class="table-wrap" style="margin-bottom:14px;">
              <table class="table">
                <thead><tr><th>Folder Ref & Category</th><th>Doc No.</th><th>Validity From → To</th><th>Next Due</th><th>Physical?</th><th>PDF</th></tr></thead>
                <tbody>
                  ${complianceSuite.docs
                    .map((d) => {
                      const rem = daysUntil(d.next_due_date);
                      const cls = rem === null ? 'badge-amber' : rem <= 15 ? 'badge-red' : rem <= 30 ? 'badge-amber' : 'badge-green';
                      return `<tr>
                        <td><strong>${escapeHtml(d.physical_folder_ref)}</strong><br/>${escapeHtml(d.doc_title)}</td>
                        <td>${escapeHtml(d.doc_number)}</td>
                        <td>${formatIstDate(d.valid_from)} → ${formatIstDate(d.valid_to)}</td>
                        <td><span class="badge ${cls}">${formatIstDate(d.next_due_date)} (${rem !== null ? `${rem}d` : 'Unset'})</span></td>
                        <td>${d.filed_in_physical_folder ? '<span class="badge badge-green">YES</span>' : '<span class="badge badge-red">NO</span>'}</td>
                        <td>${d.pdf_doc_path ? `<button type="button" class="btn btn-sm btn-outline" data-view-doc="${escapeHtml(d.pdf_doc_path)}">View PDF</button>` : '—'}</td>
                      </tr>`;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
            ${renderDisclosure({
              id: 'mgr-add-comp-doc-disclosure',
              summary: '+ Add Statutory Document (Physical Folder + PDF)',
              open: false,
              bodyHtml: `<form id="add-comp-doc-form">
                <div class="grid-3">
                  <input class="input" name="doc_category" placeholder="Category (e.g. PESO / Scale)" required />
                  <input class="input" name="doc_title" placeholder="Document Title" required />
                  <input class="input" name="doc_number" placeholder="Document / License No." required />
                  <input class="input" type="date" name="issue_date" required />
                  <input class="input" type="date" name="valid_from" required />
                  <input class="input" type="date" name="valid_to" required />
                  <input class="input" type="date" name="next_due_date" required />
                  <input class="input" name="physical_folder_ref" placeholder="Folder Tab (e.g. FOLDER-01/TAB-D)" required />
                  <input class="input" type="file" accept=".pdf,image/jpeg,image/png,image/webp" id="comp-pdf-file" />
                </div>
                <label style="display:flex;gap:8px;margin:10px 0;font-size:13px;font-weight:600;">
                  <input type="checkbox" name="filed_in_physical_folder" checked /> Filed physically in Agency Compliance Folder
                </label>
                <button type="submit" class="btn btn-primary">Save Statutory Record</button>
              </form>`,
            })}
          </div>
        `;
        sub.querySelectorAll('[data-view-doc]').forEach((b) => {
          b.addEventListener('click', async () => {
            try {
              const url = await api.getSignedDocUrl(b.getAttribute('data-view-doc'));
              const safeImg = sanitizeImageSrc(url);
              const safeHref = sanitizeSafeUrl(url);
              openModal(
                'Private Document (60s Signed URL)',
                `${
                  safeImg ? `<img src="${escapeHtml(safeImg)}" style="max-width:100%;border-radius:10px;margin-bottom:8px;" alt="Compliance Document" />` : ''
                }${
                  canPrintOrDownload(user) && safeHref
                    ? `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline">Open / Download Document</a>`
                    : safeHref
                    ? `<span class="badge badge-slate">Download restricted to Supervisor / Manager</span>`
                    : `<div class="alert-banner WARNING">Signed document URL is unavailable or blocked by URL safety filter.</div>`
                }`
              );
            } catch (err) {
              showToast(err.message, 'err');
            }
          });
        });
        sub.querySelector('#add-comp-doc-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const fd = new FormData(e.target);
            const file = sub.querySelector('#comp-pdf-file').files?.[0];
            let pdfPath = null;
            if (file) {
              validateDocUpload(file);
              const compFile = await compressUploadIfImage(file, 'COMPLIANCE-DOC');
              pdfPath = (await api.uploadPrivateDoc('compliance-docs', compFile.file.name || file.name, compFile.file)).path;
            }
            await api.addComplianceDoc({
              doc_category: fd.get('doc_category'),
              doc_title: fd.get('doc_title'),
              doc_number: fd.get('doc_number'),
              issue_date: fd.get('issue_date'),
              valid_from: fd.get('valid_from'),
              valid_to: fd.get('valid_to'),
              next_due_date: fd.get('next_due_date'),
              physical_folder_ref: fd.get('physical_folder_ref'),
              filed_in_physical_folder: fd.get('filed_in_physical_folder') === 'on',
              pdf_doc_path: pdfPath,
            });
            showToast('Statutory record saved.');
            onNavigate('/manager');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      }

      else if (activeComplianceSub === 'fire') {
        sub.innerHTML = `
          <div class="card">
            <div class="card-header"><h3 class="card-title">Fire Safety Points (${complianceSuite.fireEquipment.length}) & Fire Section Audits</h3></div>
            <div class="table-wrap" style="margin-bottom:14px;">
              <table class="table">
                <thead><tr><th>Point & Location</th><th>Equipment & Capacity</th><th>Serial No</th><th>Last Refill</th><th>Valid Upto</th></tr></thead>
                <tbody>
                  ${complianceSuite.fireEquipment
                    .map((fe) => {
                      const rem = daysUntil(fe.valid_upto);
                      const cls = rem === null ? 'badge-amber' : rem <= 15 ? 'badge-red' : rem <= 30 ? 'badge-amber' : 'badge-green';
                      return `<tr>
                        <td><strong>${escapeHtml(fe.point_code)}</strong><br/>${escapeHtml(fe.location_name)}</td>
                        <td>${escapeHtml(fe.equipment_type)} (${escapeHtml(fe.capacity)})</td>
                        <td>${escapeHtml(fe.serial_no)}</td>
                        <td>${formatIstDate(fe.last_refill_date)}</td>
                        <td><span class="badge ${cls}">${formatIstDate(fe.valid_upto)} (${rem !== null ? `${rem}d` : 'Unset'})</span></td>
                      </tr>`;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
            <div class="table-wrap" style="margin-bottom:12px;">
              <table class="table">
                <thead><tr><th>Audit Date</th><th>Fire Section & Officer</th><th>Points</th><th>Observations</th><th>Next Due</th></tr></thead>
                <tbody>
                  ${complianceSuite.fireAudits.map((a) => `<tr><td>${formatIstDate(a.audit_date)}</td><td>${escapeHtml(a.audited_by_section)} (${escapeHtml(a.auditor_name)})</td><td>${a.total_points_inspected}</td><td>${escapeHtml(a.observations)}</td><td>${formatIstDate(a.next_audit_due)}</td></tr>`).join('')}
                </tbody>
              </table>
            </div>
            ${renderDisclosure({
              id: 'mgr-add-fire-audit-disclosure',
              summary: '+ Log Audit by Fire Section',
              open: false,
              bodyHtml: `<form id="add-fire-audit-form">
                <div class="grid-3">
                  <input class="input" type="date" name="audit_date" value="${today}" required />
                  <input class="input" name="audited_by_section" value="Central Distribution Hub Fire Section" required />
                  <input class="input" name="auditor_name" placeholder="Fire Officer Name" required />
                  <input class="input" type="number" name="total_points_inspected" value="${complianceSuite.fireEquipment.length}" required />
                  <input class="input" type="date" name="next_audit_due" required />
                  <input class="input" name="observations" placeholder="Audit observations" required />
                </div>
                <button type="submit" class="btn btn-primary" style="margin-top:10px;">Save Fire Section Audit</button>
              </form>`,
            })}
          </div>
        `;
        sub.querySelector('#add-fire-audit-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          await api.addFireAudit(Object.fromEntries(new FormData(e.target).entries()));
          showToast('Fire Section audit logged.');
          onNavigate('/manager');
        });
      }

      else if (activeComplianceSub === 'clinics') {
        sub.innerHTML = `
          <div class="card">
            <div class="card-header"><h3 class="card-title">Customer Fire Safety Trainings / Clinics</h3></div>
            <div class="table-wrap" style="margin-bottom:12px;">
              <table class="table">
                <thead><tr><th>Date</th><th>Location / Area</th><th>Conducted By</th><th>Attendance</th><th>Topics</th></tr></thead>
                <tbody>
                  ${complianceSuite.customerTrainings.map((c) => `<tr><td>${formatIstDate(c.training_date)}</td><td>Area ${c.area_code} — ${escapeHtml(c.location_name)}</td><td>${escapeHtml(c.conducted_by)}</td><td><strong>${c.attendance_total}</strong></td><td>${escapeHtml(c.topics_covered)}</td></tr>`).join('')}
                </tbody>
              </table>
            </div>
            ${renderDisclosure({
              id: 'mgr-add-clinic-disclosure',
              summary: '+ Record Customer Fire Safety Training / Clinic',
              open: false,
              bodyHtml: `<form id="add-clinic-form">
                <div class="grid-3">
                  <input class="input" type="date" name="training_date" value="${today}" required />
                  <input class="input" type="number" min="1" max="12" name="area_code" placeholder="Area (1-12)" required />
                  <input class="input" name="location_name" placeholder="Location" required />
                  <input class="input" name="conducted_by" placeholder="Conducted By" required />
                  <input class="input" type="number" min="1" name="attendance_total" placeholder="Total Attendance" required />
                  <input class="input" type="file" accept="image/*" multiple id="clinic-photos-in" />
                </div>
                <input class="input" name="topics_covered" placeholder="Topics covered" style="margin-top:8px;" required />
                <button type="submit" class="btn btn-primary" style="margin-top:10px;">Save Training Record</button>
              </form>`,
            })}
          </div>
        `;
        sub.querySelector('#clinic-photos-in').addEventListener('change', async (e) => {
          const files = Array.from(e.target.files || []);
          if (files.length > 6) {
            showToast('Maximum 6 photos allowed per safety clinic record (using first 6).', 'err');
          }
          clinicPhotos = [];
          for (const f of files.slice(0, 6)) {
            try {
              const compressed = await compressCameraImage(f, 'CLINIC');
              const safeImg = sanitizeImageSrc(compressed.dataUrl);
              if (safeImg) clinicPhotos.push(safeImg);
            } catch (err) {
              showToast(`Skipped ${f.name}: ${err.message}`, 'err');
            }
          }
          showToast(`${clinicPhotos.length} photo(s) compressed.`);
        });
        sub.querySelector('#add-clinic-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const fd = new FormData(e.target);
            await api.addCustomerTraining({
              training_date: fd.get('training_date'),
              area_code: Number(fd.get('area_code')),
              location_name: fd.get('location_name'),
              conducted_by: fd.get('conducted_by'),
              attendance_total: Number(fd.get('attendance_total')),
              topics_covered: fd.get('topics_covered'),
              photo_data_urls: clinicPhotos.slice(0, 6),
            });
            showToast('Customer safety clinic logged.');
            onNavigate('/manager');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      }

      else if (activeComplianceSub === 'complaints') {
        sub.innerHTML = `
          <div class="card">
            <div class="card-header"><h3 class="card-title">1906 Emergency Leak & Consumer Complaint Register</h3></div>
            <div class="table-wrap" style="margin-bottom:12px;">
              <table class="table">
                <thead><tr><th>Received</th><th>Type</th><th>Consumer</th><th>Assigned</th><th>Resolution</th><th>Status</th></tr></thead>
                <tbody>
                  ${complianceSuite.complaints.map((c) => `<tr><td>${formatIstDateTime(c.received_at)}</td><td>${escapeHtml(c.complaint_type)}</td><td>${escapeHtml(c.consumer_name_ref)}</td><td>${escapeHtml(c.assigned_staff_name)}</td><td>${escapeHtml(c.resolution_notes || '—')}</td><td><span class="badge ${c.status === 'RESOLVED' ? 'badge-green' : 'badge-red'}">${escapeHtml(c.status)}</span></td></tr>`).join('')}
                </tbody>
              </table>
            </div>
            ${renderDisclosure({
              id: 'mgr-add-cmp-disclosure',
              summary: '+ Log 1906 Emergency / Consumer Complaint',
              open: false,
              bodyHtml: `<form id="add-cmp-form">
                <div class="grid-3">
                  <select class="input" name="source"><option>1906_HELPLINE</option><option>IOCL_PORTAL</option><option>WALK_IN_SHOWROOM</option><option>PHONE</option></select>
                  <select class="input" name="complaint_type"><option>GAS_LEAK_EMERGENCY</option><option>DELAYED_DELIVERY</option><option>SHORT_WEIGHT</option><option>REGULATOR_HOSE</option><option>OTHER</option></select>
                  <input class="input" name="consumer_name_ref" placeholder="Consumer / House Ref" required />
                  <input class="input" type="number" name="area_code" min="1" max="12" placeholder="Area 1-12" />
                  <input class="input" name="assigned_staff_name" placeholder="Assigned Mechanic" required />
                  <select class="input" name="status"><option>RESOLVED</option><option>IN_PROGRESS</option><option>OPEN</option></select>
                </div>
                <input class="input" name="resolution_notes" placeholder="Resolution remarks" style="margin-top:8px;" />
                <button type="submit" class="btn btn-primary" style="margin-top:10px;">Log Complaint</button>
              </form>`,
            })}
          </div>
        `;
        sub.querySelector('#add-cmp-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          await api.addComplaint(Object.fromEntries(new FormData(e.target).entries()));
          showToast('1906 complaint logged.');
          onNavigate('/manager');
        });
      }

      else if (activeComplianceSub === 'emp_training') {
        const activeOpsStaff = staff.filter((s) => s.is_active && s.role !== 'SUPERADMIN' && s.role_rank >= 2);
        const ackedCount = (empTrainings || []).filter((r) => Boolean(r.head_acknowledged_at)).length;
        const pendingAckCount = (empTrainings || []).length - ackedCount;
        sub.innerHTML = `
          <div class="card" id="mgr-emp-training-card">
            <div class="card-header">
              <div>
                <h3 class="card-title">${icon('book', 17)} <span>Employee Training Register (Reported to Agency Head)</span></h3>
                <p class="card-subtitle">Manager maintains staff safety, leakage &amp; SOP training logs and reports them directly to Agency Head.</p>
              </div>
              <div class="calm-row">
                <span class="badge ${pendingAckCount ? 'badge-amber' : 'badge-green'}">${(empTrainings || []).length} Sessions · ${pendingAckCount} Pending Agency Head Ack</span>
                <button type="button" class="btn btn-sm btn-outline" id="btn-mgr-print-emp-training">${icon('printer', 14)} <span>Print Training Register (A4)</span></button>
              </div>
            </div>

            ${renderDisclosure({
              id: 'mgr-add-emp-training-disclosure',
              summary: '+ Record Employee Training Session & Report to Agency Head',
              open: false,
              bodyHtml: `<form id="add-emp-training-form">
                <div class="grid-3">
                  <div class="form-row"><label class="form-label">Training Date *</label><input class="input" type="date" name="training_date" value="${today}" required /></div>
                  <div class="form-row">
                    <label class="form-label">Training Type *</label>
                    <select class="input" name="training_type">
                      ${Object.entries(EMPLOYEE_TRAINING_TYPES).map(([k, lbl]) => `<option value="${k}">${escapeHtml(lbl)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="form-row"><label class="form-label">Duration (Mins) *</label><input class="input" type="number" min="5" max="480" name="duration_mins" value="30" required /></div>
                </div>
                <div class="grid-2">
                  <div class="form-row">
                    <label class="form-label">Topic *</label>
                    <input class="input" name="training_topic" id="emp-trn-topic" required minlength="4" placeholder="Enter topic or tap quick chip" />
                    <div class="quick-chips">
                      ${EMPLOYEE_TRAINING_PRESETS.map((p) => `<button type="button" class="chip-btn" data-trn-preset="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join('')}
                    </div>
                  </div>
                  <div class="form-row"><label class="form-label">Trainer / Instructor *</label><input class="input" name="trainer_name" value="${escapeHtml(user.full_name)} (Manager)" required /></div>
                </div>
                <div class="form-row">
                  <div class="calm-between" style="margin-bottom:6px;">
                    <label class="form-label" style="margin:0;">Employees Trained *</label>
                    <button type="button" class="btn btn-sm btn-outline" id="btn-emp-trn-all">Select All Operational Staff</button>
                  </div>
                  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:6px;">
                    ${activeOpsStaff
                      .map(
                        (st) => `<label style="display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--border-hairline);border-radius:6px;cursor:pointer;font-size:12.5px;">
                          <input type="checkbox" class="emp-trn-chk" value="${escapeHtml(st.user_id)}" data-name="${escapeHtml(st.full_name)}" />
                          <span><strong>${escapeHtml(st.full_name)}</strong> (${escapeHtml(ROLE_META[st.role]?.short || st.role)})</span>
                        </label>`
                      )
                      .join('')}
                  </div>
                </div>
                <div class="form-row"><label class="form-label">Outcome / Remarks</label><input class="input" name="remarks" placeholder="Practical drill performance / key takeaways" /></div>
                <button type="submit" class="btn btn-primary">${icon('check', 15)} <span>Save Training Record &amp; Report to Agency Head</span></button>
              </form>`,
            })}

            <div class="table-wrap" style="margin-top:12px;">
              <table class="table">
                <thead><tr><th>Date &amp; Topic</th><th>Trainer &amp; Mins</th><th>Employees Trained</th><th>Agency Head Status</th></tr></thead>
                <tbody>
                  ${
                    (empTrainings || []).length
                      ? empTrainings
                          .map(
                            (r) => `<tr>
                              <td><strong>${formatIstDate(r.training_date)}</strong> · ${escapeHtml(r.training_topic)}<div class="calm-muted">${escapeHtml(EMPLOYEE_TRAINING_TYPES[r.training_type] || r.training_type)}</div></td>
                              <td>${escapeHtml(r.trainer_name)}<div class="calm-muted">${r.duration_mins} mins</div></td>
                              <td><strong>${r.attendee_count || (r.attendee_names || []).length}</strong>: ${escapeHtml((r.attendee_names || []).join(', '))}</td>
                              <td>${
                                r.head_acknowledged_at
                                  ? `<span class="badge badge-green">Agency Head Ack ✓ (${escapeHtml(r.head_acknowledged_name || 'AGENCY_HEAD')})</span>`
                                  : `<span class="badge badge-amber">Reported to Agency Head · Pending Ack</span>`
                              }</td>
                            </tr>`
                          )
                          .join('')
                      : '<tr><td colspan="4" class="table-empty">No employee training records logged yet.</td></tr>'
                  }
                </tbody>
              </table>
            </div>
          </div>
        `;

        sub.querySelectorAll('[data-trn-preset]').forEach((b) => {
          b.addEventListener('click', () => {
            const inp = sub.querySelector('#emp-trn-topic');
            if (inp) inp.value = b.getAttribute('data-trn-preset');
          });
        });
        sub.querySelector('#btn-emp-trn-all')?.addEventListener('click', () => {
          sub.querySelectorAll('.emp-trn-chk').forEach((chk) => {
            chk.checked = true;
          });
        });
        sub.querySelector('#btn-mgr-print-emp-training')?.addEventListener('click', async () => {
          const stState = await api.getSupervisedTrainingState().catch(() => null);
          const printHtml = buildTrainingRecordPrintHtml({
            agencyName: config.agencyName,
            enrollments: stState?.enrollments || [],
            empTrainings: empTrainings || [],
            staff,
            refDate: today,
          });
          triggerPrint(true, printHtml, user, {
            doc_key: `EMP_TRAINING_REGISTER:${today}`,
            doc_type: 'EMPLOYEE_TRAINING_REGISTER',
            doc_title: `Training Record (${today})`,
            doc_date: today,
            folder_ref: 'Personnel & Training File',
          });
        });
        sub.querySelector('#add-emp-training-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const checked = Array.from(sub.querySelectorAll('.emp-trn-chk:checked'));
          if (!checked.length) {
            showToast('Select at least 1 employee who attended training.', 'err');
            return;
          }
          const fd = new FormData(e.target);
          try {
            await api.addEmployeeTrainingRecord({
              training_date: fd.get('training_date'),
              training_type: fd.get('training_type'),
              training_topic: fd.get('training_topic'),
              trainer_name: fd.get('trainer_name'),
              duration_mins: fd.get('duration_mins'),
              attendee_ids: checked.map((el) => el.value),
              attendee_names: checked.map((el) => el.getAttribute('data-name')),
              remarks: fd.get('remarks'),
            });
            showToast('Employee training recorded & reported to Agency Head ✓');
            onNavigate('/manager');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      }

      else if (activeComplianceSub === 'hssc') {
        sub.innerHTML = `
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">Staff HSSC Certifications & Vehicle Repairs</h3>
              <button type="button" class="btn btn-sm btn-primary" id="sub-rpl-btn">Generate PMKVY RPL Email</button>
            </div>
            <div class="table-wrap" style="margin-bottom:14px;">
              <table class="table">
                <thead><tr><th>Staff & Role</th><th>QP</th><th>Cert No</th><th>Refresher Due</th><th>Status</th></tr></thead>
                <tbody>
                  ${staff
                    .filter((s) => s.is_active)
                    .map((s) => {
                      const req = HSSC_ROLE_REQUIREMENTS[s.role] || {};
                      const rem = daysUntil(s.safety_training_valid_upto);
                      const hasCert = Boolean(String(s.hssc_cert_no || '').trim());
                      const statusCls = !hasCert || (rem !== null && rem <= 15) ? 'badge-red' : rem !== null && rem <= 30 ? 'badge-amber' : 'badge-green';
                      const statusTxt = !hasCert ? 'NOMINATE RPL' : rem !== null && rem <= 30 ? `DUE ${rem}D` : rem === null ? 'CERTIFIED' : 'COMPLIANT';
                      return `<tr>
                        <td><strong>${escapeHtml(s.full_name)}</strong><br/>${escapeHtml(ROLE_META[s.role]?.label || s.role)}</td>
                        <td>${escapeHtml(s.hssc_qp_code || req.qpCode || '—')}</td>
                        <td>${hasCert ? escapeHtml(s.hssc_cert_no) : '<span class="badge badge-red">UNCERTIFIED (RPL)</span>'}</td>
                        <td>${s.safety_training_valid_upto ? formatIstDate(s.safety_training_valid_upto) : '—'}</td>
                        <td><span class="badge ${statusCls}">${statusTxt}</span></td>
                      </tr>`;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
            <div class="table-wrap">
              <table class="table">
                <thead><tr><th>Date & Vehicle</th><th>Repair Work</th><th>Bill & Cost</th><th>Verified</th></tr></thead>
                <tbody>
                  ${repairs
                    .map(
                      (r) => `<tr>
                        <td>${formatIstDate(r.repair_date)} • <strong>${escapeHtml(r.vehicle_reg_no)}</strong></td>
                        <td>${escapeHtml(r.category)}: ${escapeHtml(r.description)}</td>
                        <td>${escapeHtml(r.bill_no)} — ${formatInr(r.cost_inr)}</td>
                        <td>${r.verified_at ? `<span class="badge badge-green">${escapeHtml(r.verified_by_name)}</span>` : `<button type="button" class="btn btn-sm btn-navy" data-ver-rep="${escapeHtml(r.repair_id)}">Verify Bill</button>`}</td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          </div>
        `;
        sub.querySelector('#sub-rpl-btn').addEventListener('click', () => openRplEmailWizardModal(user, staff, vehicles, config, () => onNavigate('/manager')));
        sub.querySelectorAll('[data-ver-rep]').forEach((b) => {
          b.addEventListener('click', async () => {
            await api.verifyRepair(b.getAttribute('data-ver-rep'));
            showToast('Repair bill verified.');
            onNavigate('/manager');
          });
        });
      }
    }
    bindResetRequestsCard(body, () => onNavigate('/manager'));
    bindMailFolderPuSignoffCard(body, { afternoonState, roleStage: 'MANAGER', config, today, user, onRefresh: () => onNavigate('/manager') });
  };

  render();
}
