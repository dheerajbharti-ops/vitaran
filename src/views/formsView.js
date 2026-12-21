// ============================================================================
// /forms — PRINTABLE COMPLIANCE, SUPERVISOR PRINT QUEUE & FILING VAULT
// 3 Calm Tabs: 1. Print Queue & Backlog | 2. Blank A4 Templates | 3. Office Routine
// ============================================================================
import { api } from '../lib/api.js';
import { IT_SECURITY_LOG_TYPES, ROLE_META, canPrintOrDownload, canSendToSupervisorPrint, evaluateDepartmentCoverage, getActiveViewRole, getAllowedFormTemplatesForRole, userHasRole } from '../data/areas.js';
import { escapeHtml, formatIstDate, formatIstDateTime, getIstToday } from '../lib/crypto.js';
import { t } from '../lib/i18n.js';
import { openModal, printBtnLabel, showToast, triggerPrint } from '../components/layout.js';
import { bindFocusHub, renderDisclosure, renderDrilldownBar, renderPageHeader, renderRoleFocusHub, renderSubSegmentBar, resolveFocusState } from '../components/flowKit.js';
import { openOicTemplateEditorModal } from '../components/templateEditor.js';
import { canCustomizePrintFormats, formatStudioBtnHtml, openAgencyPrintFormatStudioModal, openAreasEditorModal } from '../components/reportModal.js';
import { bindDepartmentCoverageCard, renderDepartmentCoverageCardHtml } from '../components/deptCoverageCard.js';
import { bindResetRequestsCard, openStaffOnboardingModal, renderResetRequestsCardHtml } from '../components/staffOnboarding.js';
import { bindVisualReportFlowCard, renderVisualReportFlowCardHtml } from '../components/reportBuzzFlow.js';
import { bindEodArchiveMonitorCard, renderEodArchiveMonitorCardHtml } from '../components/eodStackArchive.js';
import { bindFirstRunVettingQueueCard, renderFirstRunVettingQueueCardHtml } from '../components/firstRunOnboarding.js';
import { bindEssentialDataTrackerCard, renderEssentialDataTrackerCardHtml } from '../components/essentialDataTracker.js';
import { icon } from '../components/icons.js';
import { renderSideBookPreviewHtml } from '../components/visualKit.js';

export async function renderFormsView(root, user, onNavigate) {
  const viewRole = getActiveViewRole(user);
  const today = getIstToday();
  const canSeeFilingQueue = ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'].includes(viewRole);
  const canFileOfficeDocs = ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'].includes(viewRole);
  const canPrintForms = canPrintOrDownload(user) && ['SHIFT_SUPERVISOR', 'OPS_MANAGER'].includes(viewRole);
  const canQueuePrint = canSendToSupervisorPrint(user) && !['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'SUPERADMIN'].includes(viewRole);
  const [templates, config, vehicles, filings, ncoAuth, printFormats, printQueue, pendingResetReqs, surpriseChecksState, itSecurityLogs, eodArchiveStatus, firstRunQueue, supAttState, creditSalesList, essentialState, formsStaff, formsHandoverCases, formsAlerts, supTodayTrips] = await Promise.all([
    api.getTemplates(),
    api.getConfig(),
    api.listVehicles(),
    canFileOfficeDocs ? api.listOfficeDocFilings() : Promise.resolve([]),
    canFileOfficeDocs ? api.getNcoOfficeAuth(today) : Promise.resolve(null),
    canCustomizePrintFormats(user) && canFileOfficeDocs ? api.listAgencyPrintFormats(user) : Promise.resolve({}),
    canSeeFilingQueue ? api.listPrintFilingQueue(user) : Promise.resolve(null),
    viewRole === 'SHIFT_SUPERVISOR' ? api.listPendingResetRequests().catch(() => []) : Promise.resolve([]),
    viewRole === 'SHIFT_SUPERVISOR' ? api.listSurpriseChecks().catch(() => null) : Promise.resolve(null),
    canFileOfficeDocs ? api.listItSecurityLogs().catch(() => []) : Promise.resolve([]),
    canSeeFilingQueue ? api.listEodArchiveStatus(user).catch(() => null) : Promise.resolve(null),
    canSeeFilingQueue ? api.listFirstRunApprovals().catch(() => null) : Promise.resolve(null),
    canFileOfficeDocs ? api.listAttendance(today.slice(0, 7), today).catch(() => null) : Promise.resolve(null),
    canSeeFilingQueue ? api.listCreditSales().catch(() => []) : Promise.resolve([]),
    canSeeFilingQueue ? api.listEssentialDataStatus().catch(() => null) : Promise.resolve(null),
    viewRole === 'SHIFT_SUPERVISOR' ? api.listStaff().catch(() => []) : Promise.resolve([]),
    viewRole === 'SHIFT_SUPERVISOR' ? api.listHandoverCases().catch(() => []) : Promise.resolve([]),
    viewRole === 'SHIFT_SUPERVISOR' ? api.listAlerts().catch(() => []) : Promise.resolve([]),
    viewRole === 'SHIFT_SUPERVISOR' ? api.listTrips({ fromDate: today, toDate: today }).catch(() => []) : Promise.resolve([]),
  ]);

  const focusHint = sessionStorage.getItem('vitaran_forms_focus');
  if (focusHint) sessionStorage.removeItem('vitaran_forms_focus');

  let autoOpenBacklog = focusHint === 'backlog';
  const availableTabs = [
    ...(canSeeFilingQueue && printQueue ? ['queue'] : []),
    'templates',
    ...(canFileOfficeDocs ? ['office'] : []),
  ];
  const initialFormsFocus = resolveFocusState('vitaran_forms_tab', availableTabs);
  let viewMode = focusHint ? 'drill' : initialFormsFocus.mode; // 'hub' | 'drill'
  let activeFormsTab = initialFormsFocus.activeTab || (availableTabs.includes('queue') ? 'queue' : 'templates');
  if ((focusHint === 'print-queue' || focusHint === 'backlog' || focusHint === 'eod-archive') && availableTabs.includes('queue')) activeFormsTab = 'queue';
  else if (focusHint === 'templates') activeFormsTab = 'templates';
  else if (focusHint === 'office' && availableTabs.includes('office')) activeFormsTab = 'office';
  if (!availableTabs.includes(activeFormsTab)) activeFormsTab = availableTabs[0];
  let formsOfficeSub = sessionStorage.getItem('vitaran_forms_osub') || 'attendance';
  if (!['attendance', 'filings', 'it_security'].includes(formsOfficeSub)) formsOfficeSub = 'attendance';

  const allowedTplKeys = getAllowedFormTemplatesForRole(viewRole);
  let activeForm = allowedTplKeys[0] || 'trilingual_undertaking';
  let selVeh = vehicles[0]?.vehicle_reg_no || '';

  const render = () => {
    const tChecklist = templates.monthly_checklist;
    const tUndertaking = templates.trilingual_undertaking;
    const tGuide = templates.manager_guidebook;
    const tVisit = templates.iocl_visit_register;

    const allFormTabs = [
      ['monthly_checklist', '1. 31-Day Vehicle Checklist'],
      ['trilingual_undertaking', '2. Trilingual Undertaking (EN/HI/KN)'],
      ['manager_guidebook', '3. Manager Guidebook'],
      ['iocl_visit_register', '4. 2-Page IOCL Visit & Training'],
      ['sqc_1906', '5. SQC & 1906 Registers'],
      ['godown_register_book', '6. Day Sheet for Godown (Live Pockets)'],
      ['driver_logbook_page', '7. Day Sheet for Driver (Live Pockets)'],
    ];
    const areasList = Array.isArray(config?.areas) ? config.areas : [];
    const eastPockets = areasList.filter((a) => String(a.wing || a.side || '').toUpperCase() === 'EAST' || Number(a.code) <= Math.ceil(areasList.length / 2));
    const westPockets = areasList.filter((a) => !eastPockets.some((e) => e.code === a.code));
    const formTabs = allFormTabs.filter(([k]) => allowedTplKeys.includes(k));
    if (!formTabs.some(([k]) => k === activeForm)) activeForm = formTabs[0]?.[0] || 'trilingual_undertaking';

    const buildFormSheetHtml = (formKey) => {
      let out = '';

      if (formKey === 'monthly_checklist') {
        const days = Array.from({ length: 31 }, (_, i) => i + 1);
        out = `
        <div class="print-sheet">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:8px;">
            <div>
              <h2 style="margin:0;font-size:15px;">${escapeHtml(config.agencyName)} — ${escapeHtml(tChecklist.title)}</h2>
              <div style="font-size:11px;">Doc Ref: ${escapeHtml(tChecklist.docRef)} (${escapeHtml(tChecklist.revisionNo)}) • Vehicle: <strong>${escapeHtml(selVeh)}</strong> • Month/Year: ____________</div>
              <div style="font-size:11px;margin-top:3px;">${escapeHtml(tChecklist.headerNote)}</div>
            </div>
          </div>
          <table class="print-table">
            <thead>
              <tr>
                <th style="min-width:195px;">Daily Inspection Parameter</th>
                ${days.map((d) => `<th style="text-align:center;padding:2px;font-size:8.5pt;">${d}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${(tChecklist.items || [])
                .map(
                  (item) => `<tr>
                    <td style="font-size:9.5px;">${escapeHtml(item)}</td>
                    ${days.map(() => `<td style="padding:2px;"></td>`).join('')}
                  </tr>`
                )
                .join('')}
              <tr>
                <td><strong>Driver Initials</strong></td>
                ${days.map(() => `<td></td>`).join('')}
              </tr>
              <tr>
                <td><strong>Godown Keeper Initials</strong></td>
                ${days.map(() => `<td></td>`).join('')}
              </tr>
            </tbody>
          </table>
          <div class="sig-grid-4">
            ${(tChecklist.footerSignatories || ['Driver', 'Godown Keeper', 'Manager', 'Agency Head']).map((s) => `<div class="sig-box"><div><strong>${escapeHtml(s)}</strong></div><div class="sig-line">Sign &amp; Date</div></div>`).join('')}
          </div>
        </div>
      `;
      } else if (formKey === 'trilingual_undertaking') {
        out = `
        <div class="print-sheet">
          <div style="display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
            <div>
              <h2 style="margin:0;font-size:15px;">${escapeHtml(config.agencyName)} — ${escapeHtml(tUndertaking.title)}</h2>
              <div style="font-size:11px;">Form ID: <strong>${escapeHtml(tUndertaking.docRef)}</strong> (${escapeHtml(tUndertaking.revisionNo)}) • Effective: ${escapeHtml(tUndertaking.effectiveDate)}</div>
            </div>
          </div>
          <div style="font-size:12px;margin-bottom:8px;">
            Staff Name: ____________________________ Mobile No: _______________ Role: ________________ DL/HSSC No: ________________
          </div>
          <h4 style="margin:8px 0 4px;">A. ENGLISH UNDERTAKING</h4>
          <ol style="font-size:11.5px;margin:4px 0 10px 18px;">
            ${(tUndertaking.clausesEn || []).map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
          </ol>
          <h4 style="margin:8px 0 4px;">B. हिन्दी घोषणापत्र (HINDI)</h4>
          <ol style="font-size:11.5px;margin:4px 0 10px 18px;">
            ${(tUndertaking.clausesHi || []).map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
          </ol>
          <h4 style="margin:8px 0 4px;">C. ಕನ್ನಡ ಪ್ರತಿಜ್ಞಾ ಪತ್ರ (KANNADA)</h4>
          <ol style="font-size:11.5px;margin:4px 0 10px 18px;">
            ${(tUndertaking.clausesKn || []).map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
          </ol>
          <div class="sig-grid">
            <div class="sig-box"><div><strong>Staff Thumb / Signature</strong></div><div class="sig-line">Signed &amp; Understood</div></div>
            <div class="sig-box"><div><strong>Manager Witness</strong></div><div class="sig-line">Verified By</div></div>
            <div class="sig-box"><div><strong>Agency Head</strong></div><div class="sig-line">Approved</div></div>
          </div>
        </div>
      `;
      } else if (formKey === 'manager_guidebook') {
        out = `
        <div class="print-sheet">
          <div style="border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
            <h2 style="margin:0;font-size:16px;">${escapeHtml(config.agencyName)} — ${escapeHtml(tGuide.title)}</h2>
            <div style="font-size:11px;">Doc Ref: ${escapeHtml(tGuide.docRef)} (${escapeHtml(tGuide.revisionNo)}) • SAP Code: ${escapeHtml(config.sapCode)}</div>
          </div>
          ${(tGuide.sections || [])
            .map(
              (s) => `
            <div style="border:1px solid #000;padding:8px;margin-bottom:8px;" class="avoid-break">
              <h4 style="margin:0 0 4px;font-size:13px;">${escapeHtml(s.heading)}</h4>
              <p style="margin:0;font-size:11.5px;">${escapeHtml(s.body)}</p>
            </div>
          `
            )
            .join('')}
        </div>
      `;
      } else if (formKey === 'iocl_visit_register') {
        const blankRows = Array.from({ length: 8 }, (_, i) => i + 1);
        out = `
        <div class="print-sheet">
          <div style="border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
            <h2 style="margin:0;font-size:15px;">${escapeHtml(config.agencyName)} — ${escapeHtml(tVisit.title)} (PAGE 1 OF 2: IOCL VISITS)</h2>
            <div style="font-size:11px;">Doc Ref: ${escapeHtml(tVisit.docRef)} (${escapeHtml(tVisit.revisionNo)}) • IOCL MDG Section 11 Inspection Book</div>
          </div>
          <div style="border:1px solid #000;padding:6px;margin-bottom:8px;font-size:11px;">
            <strong>Mandatory Audit Scope:</strong> ${(tVisit.inspectionChecklist || []).map((pt) => escapeHtml(pt)).join(' | ')}
          </div>
          <table class="print-table">
            <thead><tr><th>Sl.</th><th>Date &amp; Time</th><th>Visiting IOCL / PESO / W&amp;M Officer</th><th>Designation</th><th>Observations &amp; Compliance Rating</th><th>Action Taken &amp; Manager / Officer Sign</th></tr></thead>
            <tbody>
              ${blankRows.map((i) => `<tr style="height:44px;"><td>${i}</td><td></td><td></td><td></td><td></td><td></td></tr>`).join('')}
            </tbody>
          </table>

          <div class="page-break"></div>

          <div style="border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
            <h2 style="margin:0;font-size:15px;">${escapeHtml(config.agencyName)} — STAFF TRAINING, MOCK DRILL &amp; HSSC REGISTER (PAGE 2 OF 2)</h2>
            <div style="font-size:11px;">Doc Ref: ${escapeHtml(tVisit.docRef)} • Tracks HSSC RPL (HYC/Q3201 / Q3401), Quarterly Fire Drills &amp; Annual Refreshers</div>
          </div>
          <table class="print-table">
            <thead><tr><th>Sl.</th><th>Date</th><th>Training / Mock Drill Topic</th><th>Trainer / Assessment Agency</th><th>Staff Attendees (Names / Count)</th><th>Cert / Assessment Outcome &amp; Agency Head Sign</th></tr></thead>
            <tbody>
              ${blankRows.map((i) => `<tr style="height:48px;"><td>${i}</td><td></td><td></td><td></td><td></td><td></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      `;
      } else if (formKey === 'godown_register_book') {
        const blankRows = Array.from({ length: 12 }, (_, i) => i + 1);
        out = `
        <div class="print-sheet">
          <div style="border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:8px;">
            <h2 style="margin:0;font-size:15px;">${escapeHtml(config.agencyName)} — DAY SHEET FOR GODOWN (STOCK &amp; CYLINDER HANDOFF)</h2>
            <div style="font-size:11px;">Synced to Live Delivery Pockets (${areasList.length} Areas) • Gate Out requires Supervisor / Manager Authorization</div>
          </div>
          <div style="border:1px solid #000;padding:5px 7px;margin-bottom:8px;font-size:10px;line-height:1.4;">
            <strong>East Pockets:</strong> ${eastPockets.map((a) => `[${a.code}] ${escapeHtml(a.name)}`).join(' · ') || '—'}<br/>
            <strong>West Pockets:</strong> ${westPockets.map((a) => `[${a.code}] ${escapeHtml(a.name)}`).join(' · ') || '—'}
          </div>
          <table class="print-table">
            <thead>
              <tr>
                <th>Date / Slot</th>
                <th>CHALLAN / VEHICLE NO</th>
                <th>14.2 KG Filled</th>
                <th>19 KG Filled</th>
                <th>5 KG Filled</th>
                <th>EMPTY Returned</th>
                <th>DEFECTIVE</th>
                <th>Godown Keeper Load &amp; Driver Receipt Tick</th>
              </tr>
            </thead>
            <tbody>
              ${blankRows
                .map(
                  (i) => `<tr style="height:34px;"><td>${i}.</td><td></td><td></td><td></td><td></td><td></td><td></td><td>[ ] Loaded · [ ] Driver Rx</td></tr>`
                )
                .join('')}
            </tbody>
          </table>
          <div class="sig-grid" style="grid-template-columns:repeat(3,1fr);">
            <div class="sig-box"><div><strong>Godown Keeper</strong></div><div class="sig-line">Sign &amp; Date</div></div>
            <div class="sig-box"><div><strong>Supervisor</strong></div><div class="sig-line">Gate Pass Verify Sign</div></div>
            <div class="sig-box"><div><strong>Manager</strong></div><div class="sig-line">Countersign</div></div>
          </div>
        </div>
      `;
      } else if (formKey === 'driver_logbook_page') {
        const blankRows = Array.from({ length: 12 }, (_, i) => i + 1);
        out = `
        <div class="print-sheet">
          <div style="border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:8px;">
            <h2 style="margin:0;font-size:15px;">${escapeHtml(config.agencyName)} — DAY SHEET FOR DRIVER (POCKET DELIVERY &amp; ODO LOG)</h2>
            <div style="font-size:11px;">Vehicle: <strong>${escapeHtml(selVeh)}</strong> • Synced to ${areasList.length} Live East/West Delivery Pockets</div>
          </div>
          <div style="border:1px solid #000;padding:5px 7px;margin-bottom:8px;font-size:10px;line-height:1.4;">
            <strong>East Pockets:</strong> ${eastPockets.map((a) => `[${a.code}] ${escapeHtml(a.name)}`).join(' · ') || '—'}<br/>
            <strong>West Pockets:</strong> ${westPockets.map((a) => `[${a.code}] ${escapeHtml(a.name)}`).join(' · ') || '—'}
          </div>
          <table class="print-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Delivery Pockets (East/West)</th>
                <th>START ODO KM (Photo ✓)</th>
                <th>END ODO KM (Photo ✓)</th>
                <th>DELIVERED Cyl</th>
                <th>UNDELIVERED</th>
                <th>EMPTY RETURNED</th>
                <th>DEFECTIVE</th>
                <th>Driver Receipt &amp; Gate Auth Sign</th>
              </tr>
            </thead>
            <tbody>
              ${blankRows
                .map(
                  (i) => `<tr style="height:34px;"><td>${i}.</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td>[ ] Rx / [ ] Ret</td></tr>`
                )
                .join('')}
            </tbody>
          </table>
          <div class="sig-grid" style="grid-template-columns:repeat(3,1fr);">
            <div class="sig-box"><div><strong>Driver</strong></div><div class="sig-line">Sign &amp; Odo Photo</div></div>
            <div class="sig-box"><div><strong>Godown Keeper (Gate In)</strong></div><div class="sig-line">Empty Count Sign</div></div>
            <div class="sig-box"><div><strong>Supervisor / Manager</strong></div><div class="sig-line">Gate Pass &amp; EOD Auth</div></div>
          </div>
        </div>
      `;
      } else {
        const blankRows = Array.from({ length: 10 }, (_, i) => i + 1);
        out = `
        <div class="print-sheet">
          <div style="border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:8px;">
            <h2 style="margin:0;font-size:15px;">${escapeHtml(config.agencyName)} — SQC / PDI WEIGHT CHECK &amp; 1906 COMPLAINT REGISTER</h2>
            <div style="font-size:11px;">IOCL MDG Mandatory Godown Quality Control &amp; Consumer Grievance Record</div>
          </div>
          <h4 style="margin:6px 0 4px;">Part A: Plant Truck SQC / Pre-Delivery Weight &amp; Leak Verification Register</h4>
          <table class="print-table">
            <thead><tr><th>Date</th><th>Truck / Challan No</th><th>Cylinders Weighed</th><th>Gross / Tare / Net OK?</th><th>Underweight / Leak Isolated</th><th>Godown Keeper &amp; Supervisor Sign</th></tr></thead>
            <tbody>
              ${blankRows.slice(0, 6).map(() => `<tr style="height:30px;"><td></td><td></td><td></td><td></td><td></td><td></td></tr>`).join('')}
            </tbody>
          </table>
          <h4 style="margin:12px 0 4px;">Part B: 1906 Emergency Gas Leak &amp; Consumer Complaint Register</h4>
          <table class="print-table">
            <thead><tr><th>Date &amp; Time</th><th>1906 / Source Ref</th><th>Consumer &amp; Area</th><th>Complaint / Leak Nature</th><th>Attended By (Mechanic)</th><th>Resolution Time &amp; Sign</th></tr></thead>
            <tbody>
              ${blankRows.slice(0, 6).map(() => `<tr style="height:30px;"><td></td><td></td><td></td><td></td><td></td><td></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      `;
      }
      return out;
    };

    const sheetHtml = buildFormSheetHtml(activeForm);

    const pendingFilingItems = (printQueue?.items || []).filter((it) => !it.is_printed_filed);
    const pendingPrintRequests = printQueue?.printRequests || [];
    const reqCount = printQueue?.pendingPrintRequestsCount || 0;
    const overdueCount = printQueue?.overdueGt2dCount || 0;
    const backlogCount = printQueue?.backlogGt3dCount || 0;

    const FORMS_HEAD_TITLES = {
      queue: 'Print & Filing Queue',
      templates: 'Blank A4 Templates',
      office: 'Office Filing & Routine',
    };

    const formsNowItems = [];
    if (overdueCount > 0 || backlogCount > 0) {
      formsNowItems.push({
        id: 'forms-now-queue',
        severity: 'critical',
        label: `${overdueCount + backlogCount} Escalated Print / Filing Item(s)`,
        meta: `${overdueCount} overdue (>2d) · ${backlogCount} filing backlog (>3d)`,
      });
    } else if (reqCount > 0 && printQueue) {
      formsNowItems.push({
        id: 'forms-now-queue',
        severity: 'warn',
        label: `${reqCount} Pending Print Request(s) in Queue`,
        meta: 'Print and certify filed registers',
      });
    }
    if (canFileOfficeDocs && !ncoAuth) {
      formsNowItems.push({
        id: 'forms-now-office',
        severity: 'warn',
        label: 'Daily Office Pre-Authorization Due',
        meta: 'Complete daily routine filing sign-off',
      });
    }

    const activeBuzzAlert =
      viewRole === 'SHIFT_SUPERVISOR'
        ? (formsAlerts || []).find((a) => a.alert_type === 'HEAD_REPORT_REMINDER_BUZZ') || null
        : null;
    const flowBannerType = sessionStorage.getItem('vitaran_report_flow_banner') || '';
    const showSupFlow =
      viewRole === 'SHIFT_SUPERVISOR' &&
      (Boolean(activeBuzzAlert) || ['morning', 'evening'].includes(flowBannerType));
    const supFlowType =
      activeBuzzAlert?.doc_type === 'EVENING_REPORT' || flowBannerType === 'evening' ? 'EVENING' : 'MORNING';
    const supDeptEval =
      viewRole === 'SHIFT_SUPERVISOR'
        ? evaluateDepartmentCoverage({
            staff: formsStaff,
            attendanceSummary: supAttState?.monthlySummary || [],
            handoverCases: formsHandoverCases,
            today,
            viewerRole: viewRole,
          })
        : null;
    const supFlowHtml = showSupFlow
      ? renderVisualReportFlowCardHtml({
          reportType: supFlowType,
          viewerRole: 'SHIFT_SUPERVISOR',
          buzzAlert: activeBuzzAlert,
          attendanceState: supAttState,
          deptEval: supDeptEval,
          vehicles,
          tripsToday: supTodayTrips,
          id: 'vitaran-visual-report-flow',
        })
      : '';

    const bindSupFlowEvents = () => {
      bindVisualReportFlowCard(root, {
        onJumpAttendance: () => {
          viewMode = 'drill';
          activeFormsTab = 'office';
          formsOfficeSub = 'attendance';
          sessionStorage.setItem('vitaran_forms_tab', 'office');
          sessionStorage.setItem('vitaran_forms_osub', 'attendance');
          render();
          root.querySelector('#sup-attendance-muster-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
        onJumpCoverage: () => {
          viewMode = 'drill';
          activeFormsTab = 'queue';
          sessionStorage.setItem('vitaran_forms_tab', 'queue');
          render();
          root.querySelector('#sup-dept-coverage-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
        onJumpOps: () => {
          viewMode = 'drill';
          activeFormsTab = 'office';
          formsOfficeSub = 'filings';
          sessionStorage.setItem('vitaran_forms_tab', 'office');
          sessionStorage.setItem('vitaran_forms_osub', 'filings');
          render();
        },
        onDismiss: () => {
          sessionStorage.removeItem('vitaran_report_flow_banner');
          render();
        },
      });
    };

    if (viewMode === 'hub' && availableTabs.length > 1) {
      root.innerHTML = renderRoleFocusHub({
        id: 'forms-focus-hub',
        roleTitle: 'Forms & Print Vault',
        meta: printQueue ? `${reqCount} print requests · ${overdueCount + backlogCount} escalated` : 'Statutory blank A4 registers & templates',
        scoresheetHtml: supFlowHtml,
        doNowTitle: 'Active Now',
        doNowItems: formsNowItems,
        emptyText: 'Print queue and office filing are clear.',
        heads: [
          ...(printQueue
            ? [
                {
                  key: 'queue',
                  title: 'Print & Filing Queue',
                  ico: 'printer',
                  badgeText: reqCount > 0 || overdueCount > 0 ? `${reqCount} Pending` : 'Clear',
                  badgeClass: overdueCount > 0 || backlogCount > 0 ? 'badge-red' : reqCount > 0 ? 'badge-amber' : 'badge-slate',
                  meta: 'Print finalized docs & clear >3d filing backlog',
                },
              ]
            : []),
          {
            key: 'templates',
            title: 'Blank A4 Templates',
            ico: 'fileText',
            badgeText: `${formTabs.length} Forms`,
            badgeClass: 'badge-slate',
            meta: 'Standard IOCL registers, checklists & undertakings',
          },
          ...(canFileOfficeDocs
            ? [
                {
                  key: 'office',
                  title: 'Office Filing & Routine',
                  ico: 'folderCheck',
                  badgeText: !ncoAuth ? 'Pre-Auth Due' : 'Done',
                  badgeClass: !ncoAuth ? 'badge-amber' : 'badge-green',
                  meta: 'Daily pre-auth and physical file log',
                },
              ]
            : []),
        ],
      });

      root.querySelectorAll('[data-forms-osub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        formsOfficeSub = btn.getAttribute('data-forms-osub') || 'attendance';
        sessionStorage.setItem('vitaran_forms_osub', formsOfficeSub);
        render();
      });
    });

    bindFocusHub(root, {
        onNowClick: (id) => {
          viewMode = 'drill';
          activeFormsTab = id === 'forms-now-office' ? 'office' : 'queue';
          sessionStorage.setItem('vitaran_forms_tab', activeFormsTab);
          render();
        },
        onHeadClick: (headKey) => {
          viewMode = 'drill';
          activeFormsTab = headKey;
          sessionStorage.setItem('vitaran_forms_tab', activeFormsTab);
          render();
        },
      });
      bindSupFlowEvents();
      return;
    }

    root.innerHTML = `
      ${
        availableTabs.length > 1
          ? renderDrilldownBar({
              backLabel: 'All Vault Areas',
              activeTitle: FORMS_HEAD_TITLES[activeFormsTab] || 'Forms & Vault',
            })
          : renderPageHeader({
              title: 'Blank A4 Templates',
              subtitle: 'Statutory blank A4 registers and checklists.',
            })
      }

      ${viewRole === 'SHIFT_SUPERVISOR' && activeFormsTab === 'queue' ? `${supFlowHtml}${renderResetRequestsCardHtml(pendingResetReqs)}` : ''}
      ${
        viewRole === 'SHIFT_SUPERVISOR' && activeFormsTab === 'queue'
          ? renderDepartmentCoverageCardHtml({
              deptEval: supDeptEval,
              staff: formsStaff,
              attendanceSummary: supAttState?.monthlySummary || [],
              user,
              mode: 'desk',
              id: 'sup-dept-coverage-card',
            })
          : ''
      }

      ${
        activeFormsTab === 'queue' && printQueue
          ? `<div class="card no-print" id="supervisor-print-queue-card">
              <div class="card-header">
                <div>
                  <h2 class="card-title">${icon('printer', 17)} <span>Supervisor Print Queue</span></h2>
                  <p class="card-subtitle">Staff print requests arrive here for physical A4 printing &amp; filing. Pending &gt; 2 days automatically flags Manager.</p>
                </div>
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                  ${overdueCount > 0 ? `<span class="badge badge-red">${overdueCount} Overdue (&gt;2d)</span>` : `<span class="badge badge-green">0 Overdue</span>`}
                  <span class="badge badge-navy">${reqCount} Pending Print</span>
                </div>
              </div>
              ${
                overdueCount > 0 || backlogCount > 0
                  ? `<div class="alert-banner CRITICAL" style="margin-bottom:12px;">
                      ${icon('alert', 16)}
                      <div><strong>ATTENTION REQUIRED:</strong> ${overdueCount > 0 ? `${overdueCount} print request(s) &gt; 2 days` : ''}${overdueCount > 0 && backlogCount > 0 ? ' · ' : ''}${backlogCount > 0 ? `${backlogCount} physical filing backlog &gt; 3 days` : ''}.</div>
                    </div>`
                  : ''
              }
              <div class="table-wrap">
                <table class="table">
                  <thead><tr><th>Document &amp; Type</th><th>Sent By</th><th>Date &amp; Age</th><th>Folder Ref</th><th>Actions</th></tr></thead>
                  <tbody>
                    ${
                      pendingPrintRequests.length
                        ? pendingPrintRequests
                            .map((req) => {
                              const roleLabel = ROLE_META[req.requested_by_role]?.short || ROLE_META[req.requested_by_role]?.label || req.requested_by_role || 'Staff';
                              return `<tr>
                                <td><strong>${escapeHtml(req.doc_title)}</strong><div class="calm-muted">${escapeHtml(req.doc_type)}</div></td>
                                <td><strong>${escapeHtml(req.requested_by_name || 'Staff')}</strong><div class="calm-muted">${escapeHtml(roleLabel)}</div></td>
                                <td>${formatIstDate(String(req.requested_at || req.doc_date).slice(0, 10))} <span class="badge ${req.is_overdue_gt2d ? 'badge-red' : 'badge-amber'}">${req.age_days}d${req.is_overdue_gt2d ? ' • &gt;2d' : ''}</span></td>
                                <td><span class="badge badge-navy">${escapeHtml(req.folder_ref)}</span></td>
                                <td>${
                                  canPrintForms
                                    ? `<div class="calm-row">
                                        <button type="button" class="btn btn-sm btn-outline" data-print-req-id="${escapeHtml(req.request_id)}">🖨 Print (A4)</button>
                                        <button type="button" class="btn btn-sm btn-primary" data-complete-req-id="${escapeHtml(req.request_id)}">✓ Mark Printed &amp; Filed</button>
                                      </div>`
                                    : `<span class="badge badge-amber">Queued at Supervisor</span>`
                                }</td>
                              </tr>`;
                            })
                            .join('')
                        : `<tr><td colspan="5" style="color:var(--green-700);">No pending documents in Supervisor Print Queue ✓</td></tr>`
                    }
                  </tbody>
                </table>
              </div>
            </div>

            ${
              (creditSalesList || []).some((c) => c.status === 'CREDIT_PENDING')
                ? renderDisclosure({
                    id: 'sup-lgs-credit-reminder-card',
                    summary: `Daily LGS Payment Due Reminder (${creditSalesList.filter((c) => c.status === 'CREDIT_PENDING').length} Pending Credit)`,
                    count: `${creditSalesList.filter((c) => c.status === 'CREDIT_PENDING').length} Pending`,
                    badgeClass: 'badge-red',
                    open: false,
                    bodyHtml: `<div class="table-wrap">
                      <table class="table">
                        <thead><tr><th>LGS Party &amp; Truck/Ref</th><th>Dispatch &amp; Due</th><th>Amount Due ₹</th><th>Reminder Status</th></tr></thead>
                        <tbody>
                          ${creditSalesList
                            .filter((c) => c.status === 'CREDIT_PENDING')
                            .map(
                              (cs) => `<tr>
                                <td>${cs.is_truckload ? `<span class="badge badge-navy">TRUCKLOAD</span> ` : ''}<strong>${escapeHtml(cs.party_name)}</strong><div class="calm-muted">${escapeHtml(cs.vehicle_or_challan_ref || cs.remarks || '')}</div></td>
                                <td>Sent ${formatIstDate(cs.sale_date)}<br/>Due <strong>${formatIstDate(cs.due_date)}</strong></td>
                                <td><strong>${Number(cs.amount_inr || 0).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })}</strong></td>
                                <td><span class="badge ${cs.last_reminder_forwarded_at ? 'badge-red' : 'badge-amber'}">${cs.last_reminder_forwarded_at ? `Accounts Forwarded (${cs.reminder_count || 1}×)` : 'Daily Follow-Up Active'}</span></td>
                              </tr>`
                            )
                            .join('')}
                        </tbody>
                      </table>
                    </div>`,
                  })
                : ''
            }

            ${renderDisclosure({
              id: 'forms-trackers-disclosure',
              summary: 'EOD Archive, First-Run Vetting & Essential Data Trackers',
              open: focusHint === 'eod-archive',
              bodyHtml: `
                ${renderEssentialDataTrackerCardHtml({ state: essentialState, viewRole })}
                ${renderEodArchiveMonitorCardHtml({ status: eodArchiveStatus, user, viewRole, mode: 'supervisor' })}
                ${renderFirstRunVettingQueueCardHtml({ queue: firstRunQueue, viewRole })}
              `,
            })}

            ${
              canSeeFilingQueue
                ? `<details class="calm-disclosure no-print" id="forms-backlog-details" ${autoOpenBacklog ? 'open' : ''}>
                    <summary class="calm-disclosure-summary">
                      <span>Physical Filing Backlog Tracker</span>
                      <span class="calm-row"><span class="badge ${backlogCount > 0 ? 'badge-red' : 'badge-slate'}">${backlogCount} Overdue (&gt;3d) · ${printQueue.pendingCount} Unfiled</span><span class="calm-muted">▾</span></span>
                    </summary>
                    <div class="calm-disclosure-body" id="forms-print-backlog-card">
                      <div class="table-wrap">
                        <table class="table">
                          <thead><tr><th>Document</th><th>Date &amp; Age</th><th>Folder Ref</th><th>Action</th></tr></thead>
                          <tbody>
                            ${
                              pendingFilingItems.length
                                ? pendingFilingItems
                                    .map(
                                      (it) => `<tr>
                                        <td><strong>${escapeHtml(it.doc_title)}</strong> <span class="badge badge-slate">${escapeHtml(it.doc_type)}</span></td>
                                        <td>${formatIstDate(it.doc_date)} <span class="badge ${it.is_backlog_gt3d ? 'badge-red' : 'badge-amber'}">${it.age_days}d${it.is_backlog_gt3d ? ' OVERDUE' : ''}</span></td>
                                        <td><span class="badge badge-navy">${escapeHtml(it.folder_ref)}</span></td>
                                        <td>${
                                          canPrintForms
                                            ? `<button type="button" class="btn btn-sm btn-primary" data-mark-filed="${escapeHtml(it.doc_key)}" data-filed-type="${escapeHtml(it.doc_type)}" data-filed-title="${escapeHtml(it.doc_title)}" data-filed-date="${escapeHtml(it.doc_date)}" data-filed-folder="${escapeHtml(it.folder_ref)}">${icon('check', 13)} <span>Mark Printed &amp; Filed ✓</span></button>`
                                            : `<span class="badge badge-slate">Supervisor / Manager Only</span>`
                                        }</td>
                                      </tr>`
                                    )
                                    .join('')
                                : `<tr><td colspan="4" style="color:var(--green-700);">All generated agency documents are printed &amp; filed ✓</td></tr>`
                            }
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </details>`
                : ''
            }`
          : ''
      }

      ${
        activeFormsTab === 'templates'
          ? `<div class="vk-book-layout">
              <div class="card no-print">
              <div class="card-header">
                <div>
                  <h2 class="card-title">Blank A4 Compliance &amp; Register Templates</h2>
                  <p class="card-subtitle">Select any register below to preview or print.</p>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  ${canCustomizePrintFormats(user) ? formatStudioBtnHtml('btn-forms-format-studio', 'CUSTOM_AGENCY_FORM', 'Share / Fresh Format') : ''}
                  ${
                    (viewRole === 'SUPERADMIN' || (viewRole === 'AGENCY_HEAD' && config?.headCapabilities?.cap_compliance_templates !== false)) && !['sqc_1906', 'godown_register_book', 'driver_logbook_page'].includes(activeForm)
                      ? `<button type="button" class="btn btn-sm btn-outline" id="btn-edit-active-tpl">✏ Edit Template</button>`
                      : ''
                  }
                  ${
                    canQueuePrint
                      ? `<button type="button" class="btn btn-primary" id="btn-print-form">🖨 ${escapeHtml(printBtnLabel(user, 'Print / Save A4 PDF', 'Send to Supervisor to Print'))}</button>`
                      : `<span class="badge badge-slate">Print / PDF: Operational Staff Only</span>`
                  }
                </div>
              </div>

              <div class="form-row" style="max-width:300px;margin-bottom:12px;">
                <label class="form-label">Vehicle (for Vehicle Checklist / Logbook)</label>
                <select class="input" id="f-veh-sel">
                  ${vehicles.map((v) => `<option value="${escapeHtml(v.vehicle_reg_no)}" ${v.vehicle_reg_no === selVeh ? 'selected' : ''}>${escapeHtml(v.vehicle_reg_no)}</option>`).join('')}
                </select>
              </div>

              <div class="table-wrap">
                <table class="table">
                  <thead><tr><th>Blank A4 Register / Form</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>
                    ${formTabs
                      .map(
                        ([k, l]) => `<tr>
                          <td><strong>${escapeHtml(l)}</strong><div class="calm-muted">${escapeHtml(templates[k]?.title || k)}</div></td>
                          <td>${activeForm === k ? '<span class="badge badge-navy">Selected</span>' : '<span class="badge badge-slate">A4 Ready</span>'}</td>
                          <td>
                            <button type="button" class="btn btn-sm ${activeForm === k ? 'btn-primary' : 'btn-outline'}" data-preview-ftab="${escapeHtml(k)}">Preview &amp; Print →</button>
                          </td>
                        </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>
            ${renderSideBookPreviewHtml({
              title: 'Register Book',
              subtitle: templates[activeForm]?.docRef || 'A4 Form',
              rows: formTabs.map(([k, l]) => ({
                label: l.replace(/^\d+\.\s*/, ''),
                val: k === activeForm ? 'Selected' : 'A4',
              })),
            })}
            </div>`
          : ''
      }

      ${
        activeFormsTab === 'office'
          ? `${renderSubSegmentBar({
              activeKey: formsOfficeSub,
              dataAttr: 'data-forms-osub',
              items: [
                {
                  key: 'attendance',
                  label: '1. Attendance Muster',
                  badgeText: supAttState?.pendingManagerApprovalCount ? `${supAttState.pendingManagerApprovalCount} Pend` : 'Today',
                  badgeClass: supAttState?.pendingManagerApprovalCount ? 'badge-amber' : 'badge-green',
                },
                {
                  key: 'filings',
                  label: '2. Pre-Auth & Filings',
                  badgeText: ncoAuth ? 'Auth ✓' : `${filings.length}`,
                  badgeClass: ncoAuth ? 'badge-green' : 'badge-slate',
                },
                {
                  key: 'it_security',
                  label: '3. IT Security Logs',
                  badgeText: `${(itSecurityLogs || []).length}`,
                },
              ],
            })}
            ${
              formsOfficeSub === 'attendance'
                ? `${
                    ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'].includes(viewRole) && supAttState
                      ? `<div class="card no-print" id="sup-attendance-muster-card" style="margin-bottom:14px;">
                          <div class="card-header">
                            <div>
                              <h2 class="card-title">${icon('users', 17)} <span>Daily Staff Attendance Muster (${formatIstDate(today)})</span></h2>
                              <p class="card-subtitle">Supervisor marks Present (P), Late (L), or Absent (A). Entries require Manager approval before Morning Report.</p>
                            </div>
                            <span class="badge ${supAttState.pendingManagerApprovalCount ? 'badge-amber' : 'badge-green'}">
                              ${supAttState.pendingManagerApprovalCount ? `${supAttState.pendingManagerApprovalCount} Pending Manager Approval` : 'Approved / Clear ✓'}
                            </span>
                          </div>
                          <div class="table-wrap">
                            <table class="table">
                              <thead><tr><th>Staff Member &amp; Pay Role</th><th>Mark Today</th><th>Approval Status</th></tr></thead>
                              <tbody>
                                ${
                                  (supAttState.monthlySummary || []).length
                                    ? supAttState.monthlySummary
                                        .map((r) => {
                                          const appSt = r.statusOnDate
                                            ? r.approvalStatusOnDate === 'PENDING_MANAGER_APPROVAL'
                                              ? `<span class="badge badge-amber">Pending Manager Approval</span>`
                                              : `<span class="badge badge-green">Approved (${escapeHtml(r.managerApprovedByOnDate || 'Mgr')}) ✓</span>`
                                            : `<span class="calm-muted">Unmarked</span>`;
                                          return `<tr>
                                            <td><strong>${escapeHtml(r.full_name)}</strong><div class="calm-muted">${escapeHtml(r.pay_role_label || r.role_label)} · ${escapeHtml(r.mobile_no)}</div></td>
                                            <td>
                                              <div class="v-att-toggle" role="group" aria-label="Attendance for ${escapeHtml(r.full_name)}">
                                                <button type="button" class="v-att-toggle-btn ${r.statusOnDate === 'PRESENT' ? 'is-present' : ''}" data-sup-att-mark="PRESENT" data-uid="${escapeHtml(r.user_id)}">Present</button>
                                                <button type="button" class="v-att-toggle-btn ${r.statusOnDate === 'PRESENT_LATE' ? 'is-late' : ''}" data-sup-att-mark="PRESENT_LATE" data-uid="${escapeHtml(r.user_id)}">Late</button>
                                                <button type="button" class="v-att-toggle-btn ${r.statusOnDate === 'ABSENT' ? 'is-absent' : ''}" data-sup-att-mark="ABSENT" data-uid="${escapeHtml(r.user_id)}">Absent</button>
                                              </div>
                                            </td>
                                            <td>${appSt}</td>
                                          </tr>`;
                                        })
                                        .join('')
                                    : `<tr><td colspan="3" class="calm-muted">No active operational crew onboarded yet.</td></tr>`
                                }
                              </tbody>
                            </table>
                          </div>
                        </div>`
                      : `<div class="card no-print"><p class="calm-muted" style="margin:0;">Attendance muster is managed by Supervisor / Manager.</p></div>`
                  }
                  ${
                    viewRole === 'SHIFT_SUPERVISOR'
                      ? (() => {
                          const SUP_SUB = ['GODOWN_KEEPER', 'BILLING_CLERK', 'ACCOUNTS', 'DRIVER', 'CO_DRIVER', 'MECHANIC'];
                          const subStaff = (formsStaff || []).filter(
                            (s) =>
                              s &&
                              s.is_active !== false &&
                              !s.is_app_owner &&
                              s.user_id !== user.user_id &&
                              (s.role_rank ?? 3) === 3 &&
                              SUP_SUB.includes(s.pay_role || s.role)
                          );
                          return `<details id="sup-edit-staff-roster" class="card no-print" style="margin-bottom:14px;">
                            <summary style="cursor:pointer;font-size:13px;font-weight:700;">Edit Subordinate Staff Names &amp; Details (${subStaff.length}) ▾</summary>
                            <div style="display:flex;flex-direction:column;gap:6px;margin-top:10px;">
                              ${
                                subStaff.length
                                  ? subStaff
                                      .map(
                                        (st) => `
                                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px;border:1px solid var(--slate-200);border-radius:8px;">
                                          <div>
                                            <strong>${escapeHtml(st.full_name)}</strong>
                                            <span class="calm-muted"> · ${escapeHtml(ROLE_META[st.pay_role || st.role]?.short || st.role)} · ${escapeHtml(st.mobile_no)}</span>
                                          </div>
                                          <button type="button" class="btn btn-sm btn-outline" data-sup-edit-staff="${escapeHtml(st.user_id)}">Edit Name / Profile</button>
                                        </div>`
                                      )
                                      .join('')
                                  : `<div class="calm-muted">No subordinate operational staff found.</div>`
                              }
                            </div>
                          </details>`;
                        })()
                      : ''
                  }`
                : formsOfficeSub === 'filings'
                ? `${
                    viewRole === 'SHIFT_SUPERVISOR'
                      ? (() => {
                          const supChk = (surpriseChecksState?.records || []).find((r) => r.check_date === today && r.target_domain === 'SUPERVISOR');
                          return `<div class="info-strip no-print" style="margin-bottom:10px;">
                            <span><strong>Supervisor Daily IOCL Surprise Check:</strong> ${supChk ? escapeHtml(supChk.selected_check_title) : 'Awaiting Agency Head daily selection (1 of 3)'}</span>
                            ${
                              supChk?.status === 'SUBMITTED_EOD' || supChk?.status === 'REVIEWED_HEAD'
                                ? `<span class="badge badge-green">Submitted EOD ✓</span>`
                                : `<a href="/godown" data-nav-gdn-surprise="1" class="badge badge-amber">Open on Godown Desk →</a>`
                            }
                          </div>`;
                        })()
                      : ''
                  }
                  ${
                    viewRole === 'SHIFT_SUPERVISOR'
                      ? ncoAuth
                        ? `<div class="info-strip no-print">
                            <span>✓ <strong>Supervisor Daily Office Pre-Auth Completed</strong> by ${escapeHtml(ncoAuth.auth_by_name)} at ${formatIstDateTime(ncoAuth.auth_at)} (${ncoAuth.checked_items?.length || 0} items)</span>
                            <span class="badge badge-green">Fed to Evening Report ✓</span>
                          </div>`
                        : `<div class="card no-print">
                            <div class="card-header">
                              <div>
                                <h2 class="card-title">${icon('shield', 17)} <span>Supervisor Daily Office Pre-Auth (Feeds Evening Report)</span></h2>
                                <p class="card-subtitle">Verify daily statutory binders &amp; routine logs before 17:30 HR Manager Evening Report.</p>
                              </div>
                              <span class="badge badge-amber">Pre-Auth Due</span>
                            </div>
                            <form id="sup-office-preauth-form">
                              <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:10px;font-size:13px;">
                                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                                  <input type="checkbox" name="sup_chk" value="31-Day Vehicle & Safety Binders Verified" checked />
                                  <span>31-Day Vehicle &amp; Safety Binders Verified</span>
                                </label>
                                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                                  <input type="checkbox" name="sup_chk" value="Statutory Folder, Legal Metrology & PESO Files Up to Date" checked />
                                  <span>Statutory Folder, Legal Metrology &amp; PESO Files Up to Date</span>
                                </label>
                                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                                  <input type="checkbox" name="sup_chk" value="SQC, 1906 & Subordinate Task Verification Logs Audited" checked />
                                  <span>SQC, 1906 &amp; Subordinate Task Verification Logs Audited</span>
                                </label>
                              </div>
                              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                                <input class="input" style="flex:1;min-width:220px;" name="sup_remarks" value="All routine office documentation verified clean by Supervisor." placeholder="Optional remarks..." />
                                <button type="submit" class="btn btn-primary" id="btn-sup-office-preauth">${icon('check', 15)} <span>Authenticate Office Routine → Evening Report</span></button>
                              </div>
                            </form>
                          </div>`
                      : ''
                  }

                  <div class="card no-print">
                    <div class="card-header">
                      <div>
                        <h2 class="card-title">${icon('folderCheck', 17)} <span>${escapeHtml(t('office_doc_h'))}</span></h2>
                        <p class="card-subtitle">Statutory binders, monthly checklists &amp; IOCL registers filed in Agency Office.</p>
                      </div>
                      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                        ${
                          canFileOfficeDocs && viewRole !== 'SUPERADMIN' && config?.headCapabilities?.cap_delivery_areas !== false
                            ? `<button type="button" class="btn btn-sm btn-outline" id="btn-forms-manage-areas">${icon('settings', 14)} <span>Delivery Pockets</span></button>`
                            : ''
                        }
                        <span class="badge badge-navy">${escapeHtml(t('office_doc_badge'))}</span>
                      </div>
                    </div>

                    ${
                      canFileOfficeDocs
                        ? renderDisclosure({
                            id: 'forms-new-filing-disclosure',
                            summary: `+ ${t('office_doc_btn')}`,
                            open: false,
                            bodyHtml: `<form id="office-doc-filing-form">
                              <div class="grid-3">
                                <div class="form-row">
                                  <label class="form-label">Office Document / Register Name *</label>
                                  <input class="input" name="doc_name" id="odf-name" required placeholder="e.g. Monthly Vehicle Checklists Binder" />
                                  <div class="quick-chips">
                                    <button type="button" class="chip-btn" data-odf-doc="31-Day Vehicle Checklists Filed">31-Day Checklists</button>
                                    <button type="button" class="chip-btn" data-odf-doc="Staff Trilingual Undertakings">Undertakings</button>
                                    <button type="button" class="chip-btn" data-odf-doc="PESO & Legal Metrology File">PESO/Scale File</button>
                                  </div>
                                </div>
                                <div class="form-row">
                                  <label class="form-label">Physical Folder / Shelf Ref *</label>
                                  <input class="input" name="folder_ref" required value="OFF-REG-0${(filings.length % 9) + 1}" />
                                </div>
                                <div class="form-row">
                                  <label class="form-label">Filing Remarks</label>
                                  <input class="input" name="remarks" value="Verified serial order & filed by Supervisor" />
                                </div>
                              </div>
                              <button type="submit" class="btn btn-primary">${icon('check', 15)} <span>${escapeHtml(t('office_doc_btn'))}</span></button>
                            </form>`,
                          })
                        : ''
                    }

                    <div class="table-wrap">
                      <table class="table">
                        <thead><tr><th>Document Filed</th><th>Folder Ref</th><th>Filed By</th><th>IST Time &amp; Remarks</th></tr></thead>
                        <tbody>
                          ${
                            filings.length
                              ? filings
                                  .slice(0, 8)
                                  .map(
                                    (f) => `<tr>
                                      <td><strong>${escapeHtml(f.doc_name)}</strong></td>
                                      <td><span class="badge badge-slate">${escapeHtml(f.folder_ref)}</span></td>
                                      <td>${escapeHtml(f.filed_by_name)} <span class="badge badge-navy">${escapeHtml(ROLE_META[f.filed_by_role]?.short || f.filed_by_role)}</span></td>
                                      <td style="font-size:12px;">${formatIstDateTime(f.filed_at)}<br/>${escapeHtml(f.remarks || '')}</td>
                                    </tr>`
                                  )
                                  .join('')
                              : `<tr><td colspan="4" style="color:var(--slate-600);">No office filings logged yet.</td></tr>`
                          }
                        </tbody>
                      </table>
                    </div>
                  </div>`
                : `<div class="card no-print" id="sup-it-security-card">
                    <div class="card-header">
                      <div>
                        <h2 class="card-title">${icon('shield', 17)} <span>Supervisor IT Security, Computer Logs &amp; IOCL Least-Privilege Profiles</span></h2>
                        <p class="card-subtitle">PC user account creation audit, lower-privilege IOCL/SDMS billing &amp; sales profiles, and computer event log endorsement.</p>
                      </div>
                      <span class="badge badge-navy">${(itSecurityLogs || []).length} Record(s)</span>
                    </div>
                    ${
                      ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'].includes(viewRole)
                        ? renderDisclosure({
                            id: 'sup-it-sec-form-disclosure',
                            summary: '+ Endorse IT Security Check / PC & IOCL Profile Audit',
                            open: viewRole === 'SHIFT_SUPERVISOR',
                            bodyHtml: `<form id="sup-it-security-form">
                              <div class="grid-3">
                                <div class="form-row">
                                  <label class="form-label">Check Category *</label>
                                  <select class="input" name="log_type" required>
                                    ${Object.entries(IT_SECURITY_LOG_TYPES || {})
                                      .map(([k, lbl]) => `<option value="${escapeHtml(k)}">${escapeHtml(lbl)}</option>`)
                                      .join('')}
                                  </select>
                                </div>
                                <div class="form-row">
                                  <label class="form-label">Workstation / PC Name *</label>
                                  <input class="input" name="workstation_name" required value="Billing Counter PC #1 (IOCL SDMS)" placeholder="e.g. Billing PC #1" />
                                </div>
                                <div class="form-row">
                                  <label class="form-label">User Account / IOCL Profile Verified *</label>
                                  <input class="input" name="profile_or_account" required value="vitaran_billing_ops (Standard Billing Clerk)" placeholder="Account or SDMS role" />
                                </div>
                              </div>
                              <div class="grid-2">
                                <div class="form-row">
                                  <label class="form-label">Verification Summary *</label>
                                  <input class="input" name="summary" required value="Checked OS user creation log & verified IOCL SDMS runs on lower-privilege billing/sales profile (no admin/delete privilege)." />
                                </div>
                                <div class="form-row">
                                  <label class="form-label">Findings / Remarks</label>
                                  <input class="input" name="findings" value="Zero rogue local accounts or USB bypasses; auto-screen-lock active." />
                                </div>
                              </div>
                              <label style="display:flex;align-items:center;gap:8px;margin-bottom:10px;font-size:13px;cursor:pointer;">
                                <input type="checkbox" name="lower_priv_verified" checked />
                                <span><strong>Least-Privilege Confirmed:</strong> Billing/Sales operator uses non-Admin OS account &amp; lower-privilege IOCL profile.</span>
                              </label>
                              <button type="submit" class="btn btn-primary" id="btn-submit-it-security">${icon('check', 15)} <span>Endorse IT Security Record → Evening &amp; Agency Head Audit</span></button>
                            </form>`,
                          })
                        : ''
                    }
                    <div class="table-wrap" style="margin-top:8px;">
                      <table class="table">
                        <thead><tr><th>Date &amp; Workstation</th><th>IT Security Check &amp; Profile</th><th>Least-Privilege</th><th>Supervisor Endorsement</th><th>Agency Head Audit</th></tr></thead>
                        <tbody>
                          ${
                            (itSecurityLogs || []).length
                              ? itSecurityLogs
                                  .slice(0, 10)
                                  .map(
                                    (l) => `<tr>
                                      <td><strong>${formatIstDate(l.log_date)}</strong><br/><span class="calm-muted">${escapeHtml(l.workstation_name)}</span></td>
                                      <td><span class="badge badge-slate">${escapeHtml(IT_SECURITY_LOG_TYPES?.[l.log_type] || l.log_type)}</span><div style="font-size:12px;margin-top:3px;"><strong>${escapeHtml(l.profile_or_account)}</strong> — ${escapeHtml(l.summary)}</div><div class="calm-muted">${escapeHtml(l.findings || '')}</div></td>
                                      <td>${l.lower_priv_verified ? '<span class="badge badge-green">Lower-Priv ✓</span>' : '<span class="badge badge-red">Flagged</span>'}</td>
                                      <td style="font-size:12px;">${escapeHtml(l.endorsed_by_name)}<br/><span class="calm-muted">${formatIstDateTime(l.endorsed_at)}</span></td>
                                      <td style="font-size:12px;">${
                                        l.head_reviewed_at
                                          ? `<span class="badge badge-green">Noted by Agency Head ✓</span><div class="calm-muted">${escapeHtml(l.head_remarks || '')}</div>`
                                          : ['AGENCY_HEAD', 'SUPERADMIN'].includes(viewRole)
                                          ? `<button type="button" class="btn btn-sm btn-outline" data-ack-itsec="${escapeHtml(l.log_id)}">Acknowledge</button>`
                                          : '<span class="badge badge-amber">Pending Agency Head</span>'
                                      }</td>
                                    </tr>`
                                  )
                                  .join('')
                              : `<tr><td colspan="5" class="calm-muted">No IT security checks logged yet.</td></tr>`
                          }
                        </tbody>
                      </table>
                    </div>
                  </div>`
            }`
          : ''
      }
    `;

    if (viewRole === 'SHIFT_SUPERVISOR') {
      bindResetRequestsCard(root, () => onNavigate('/forms'));
    }

    if (activeFormsTab === 'queue' && eodArchiveStatus) {
      bindEodArchiveMonitorCard(root, {
        status: eodArchiveStatus,
        user,
        viewRole,
        onRefresh: () => onNavigate('/forms'),
      });
    }
    if (activeFormsTab === 'queue' && firstRunQueue) {
      bindFirstRunVettingQueueCard(root, { onRefresh: () => onNavigate('/forms') });
    }
    if (activeFormsTab === 'queue' && essentialState) {
      bindEssentialDataTrackerCard(root, { onRefresh: () => onNavigate('/forms') });
    }
    root.querySelectorAll('[data-sup-att-mark]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const status = btn.getAttribute('data-sup-att-mark');
        const uid = btn.getAttribute('data-uid');
        try {
          await api.markStaffAttendance({ attendance_date: today, user_id: uid, status });
          showToast(
            viewRole === 'SHIFT_SUPERVISOR'
              ? `Marked ${status === 'PRESENT' ? 'P' : status === 'PRESENT_LATE' ? 'P(late)' : 'A'} → sent for Manager approval before Morning Report ✓`
              : `Marked ${status === 'PRESENT' ? 'P' : status === 'PRESENT_LATE' ? 'P(late)' : 'A'} ✓`
          );
          onNavigate('/forms');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    });

    root.querySelectorAll('[data-forms-osub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        formsOfficeSub = btn.getAttribute('data-forms-osub') || 'attendance';
        sessionStorage.setItem('vitaran_forms_osub', formsOfficeSub);
        render();
      });
    });

    bindFocusHub(root, {
      onBack: () => {
        viewMode = 'hub';
        sessionStorage.removeItem('vitaran_forms_tab');
        render();
      },
    });
    if (viewRole === 'SHIFT_SUPERVISOR') {
      bindSupFlowEvents();
      bindDepartmentCoverageCard(root, {
        user,
        vehicles,
        staff: formsStaff,
        onUpdated: () => onNavigate('/forms'),
      });
      root.querySelectorAll('[data-sup-edit-staff]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = (formsStaff || []).find((s) => s.user_id === btn.getAttribute('data-sup-edit-staff'));
          if (!target) return;
          openStaffOnboardingModal(user, vehicles || [], target, () => renderFormsView(root, user, onNavigate));
        });
      });
    }
    root.querySelectorAll('[data-forms-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        activeFormsTab = b.getAttribute('data-forms-tab');
        sessionStorage.setItem('vitaran_forms_tab', activeFormsTab);
        render();
      });
    });

    root.querySelectorAll('[data-odf-doc]').forEach((b) => {
      b.addEventListener('click', () => {
        const inp = root.querySelector('#odf-name');
        if (inp) inp.value = b.getAttribute('data-odf-doc');
      });
    });

    root.querySelector('#office-doc-filing-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api.logOfficeDocFiling({
          doc_name: fd.get('doc_name'),
          folder_ref: fd.get('folder_ref'),
          remarks: fd.get('remarks'),
        });
        showToast('Office documentation filing certified & recorded!');
        onNavigate('/forms');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    root.querySelectorAll('[data-preview-ftab]').forEach((b) => {
      b.addEventListener('click', () => {
        activeForm = b.getAttribute('data-preview-ftab');
        const previewHtml = buildFormSheetHtml(activeForm);
        const tabLabel = formTabs.find(([k]) => k === activeForm)?.[1] || activeForm;
        openModal(
          `Blank A4 Preview — ${tabLabel}`,
          `<div class="calm-row" style="justify-content:flex-end;margin-bottom:10px;">
            ${
              canQueuePrint
                ? `<button type="button" class="btn btn-sm btn-primary" id="btn-modal-print-form">🖨 ${escapeHtml(printBtnLabel(user, 'Print / Save A4 PDF', 'Send to Supervisor to Print'))}</button>`
                : `<span class="badge badge-slate">Print / PDF: Operational Staff Only</span>`
            }
          </div>
          <div style="overflow-x:auto;border:1px solid var(--border-hairline);border-radius:8px;padding:10px;background:#fff;">
            ${previewHtml}
          </div>`,
          (mBody, close) => {
            mBody.querySelector('#btn-modal-print-form')?.addEventListener('click', () => {
              close();
              triggerPrint(activeForm === 'monthly_checklist', previewHtml, user, {
                doc_key: `FORM_TEMPLATE:${activeForm}:${today}`,
                doc_type: 'COMPLIANCE_FORM',
                doc_title: `Compliance Form — ${templates[activeForm]?.title || activeForm}`,
                doc_date: today,
                folder_ref: 'Agency Office Binder',
              });
            });
          }
        );
      });
    });

    root.querySelector('#f-veh-sel')?.addEventListener('change', (e) => {
      selVeh = e.target.value;
      render();
    });

    root.querySelector('#btn-print-form')?.addEventListener('click', () => {
      const meta = {
        doc_key: `FORM_TEMPLATE:${activeForm}:${today}`,
        doc_type: 'COMPLIANCE_FORM',
        doc_title: `Compliance Form — ${templates[activeForm]?.title || activeForm}`,
        doc_date: today,
        folder_ref: 'Agency Office Binder',
      };
      triggerPrint(activeForm === 'monthly_checklist', sheetHtml, user, meta);
    });

    root.querySelectorAll('[data-print-req-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const req = (printQueue?.printRequests || []).find((r) => r.request_id === btn.getAttribute('data-print-req-id'));
        if (!req) return;
        triggerPrint(Boolean(req.landscape), req.html_content, user, { directPrint: true });
      });
    });

    root.querySelectorAll('[data-complete-req-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const req = (printQueue?.printRequests || []).find((r) => r.request_id === btn.getAttribute('data-complete-req-id'));
        if (!req) return;
        try {
          await api.markDocumentPrintedAndFiled({
            request_id: req.request_id,
            doc_key: req.doc_key,
            doc_type: req.doc_type,
            doc_title: req.doc_title,
            doc_date: req.doc_date,
            folder_ref: req.folder_ref,
            filing_remarks: 'Printed A4 by Supervisor & filed in physical binder',
          });
          showToast('Document printed & marked Filed ✓');
          onNavigate('/forms');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    });

    root.querySelectorAll('[data-mark-filed]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.markDocumentPrintedAndFiled({
            doc_key: btn.getAttribute('data-mark-filed'),
            doc_type: btn.getAttribute('data-filed-type'),
            doc_title: btn.getAttribute('data-filed-title'),
            doc_date: btn.getAttribute('data-filed-date'),
            folder_ref: btn.getAttribute('data-filed-folder'),
            filing_remarks: 'Printed A4 & filed in physical binder',
          });
          showToast('Document marked Printed & Physically Filed ✓');
          onNavigate('/forms');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    });

    root.querySelector('#btn-forms-format-studio')?.addEventListener('click', () => {
      openAgencyPrintFormatStudioModal(config, printFormats, user, () => onNavigate('/forms'), 'CUSTOM_AGENCY_FORM');
    });

    root.querySelector('#btn-edit-active-tpl')?.addEventListener('click', () => {
      const tplObj = templates[activeForm];
      if (tplObj) {
        openOicTemplateEditorModal(activeForm, tplObj, () => onNavigate('/forms'));
      }
    });

    root.querySelector('#btn-forms-manage-areas')?.addEventListener('click', () => {
      openAreasEditorModal(config, () => onNavigate('/forms'), user);
    });

    root.querySelector('[data-nav-gdn-surprise]')?.addEventListener('click', (e) => {
      e.preventDefault();
      onNavigate('/godown');
    });

    root.querySelector('#sup-it-security-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await api.logItSecurityCheck({
          log_date: today,
          log_type: fd.get('log_type'),
          workstation_name: fd.get('workstation_name'),
          profile_or_account: fd.get('profile_or_account'),
          summary: fd.get('summary'),
          findings: fd.get('findings'),
          lower_priv_verified: Boolean(fd.get('lower_priv_verified')),
        });
        showToast('IT Security & least-privilege profile check endorsed ✓');
        onNavigate('/forms');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    root.querySelectorAll('[data-ack-itsec]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.acknowledgeItSecurityOic(btn.getAttribute('data-ack-itsec'), 'Verified & noted for IOCL IT Audit compliance.');
          showToast('IT Security record acknowledged by Agency Head ✓');
          onNavigate('/forms');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    });

    root.querySelector('#sup-office-preauth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const checked = Array.from(root.querySelectorAll('input[name="sup_chk"]:checked')).map((el) => el.value);
      const remarks = root.querySelector('input[name="sup_remarks"]')?.value || '';
      try {
        await api.submitNcoOfficeAuth({ reportDate: today, checkedItems: checked, remarks });
        showToast('Office routine authenticated by Supervisor! Surfaced in Manager Evening Report.');
        onNavigate('/forms');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  };

  render();
}
