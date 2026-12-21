// ============================================================================
// /godown — GODOWN INCHARGE & GATE MODULE
// Active Godown Incharge assigned by Manager (incl. Supervisor)
// Godown Safety Checks go directly: Godown Incharge -> Manager
// ============================================================================
import { api } from '../lib/api.js';
import { IOCL_RECEIPT_GODOWN_CHECKS, STAGGERED_GODOWN_CHECKLISTS, ROLE_META, canPrintOrDownload, canSendToSupervisorPrint, getActiveViewRole, userHasRole } from '../data/areas.js';
import { daysUntil, escapeHtml, formatInr, formatIstDate, formatIstDateTime, getIstToday, sanitizeImageSrc } from '../lib/crypto.js';
import { t } from '../lib/i18n.js';
import { compressCameraImage } from '../lib/imageCompress.js';
import { runFreeTierOcr } from '../lib/ocrHelper.js';
import { openModal, printBtnLabel, showToast, triggerPrint } from '../components/layout.js';
import { icon } from '../components/icons.js';
import { bindFocusHub, bindWorkbench, renderDisclosure, renderDrilldownBar, renderMetricRow, renderPageHeader, renderRoleFocusHub, renderSubSegmentBar, renderWorkbench, resolveFocusState } from '../components/flowKit.js';
import { renderSelfEssentialDataBannerHtml } from '../components/essentialDataTracker.js';
import { bindResetRequestsCard, openStaffOnboardingModal, renderResetRequestsCardHtml } from '../components/staffOnboarding.js';
import { renderTrainingTaskSummaryHtml } from '../components/supervisedTrainingChecklist.js';
import { bindSupervisorAfternoonDesk, renderSupervisorAfternoonDeskHtml } from '../components/supervisorAfternoonDesk.js';
import { renderGodownBayVisualHtml, renderSupervisorVisualCueHtml, updateGodownBayVisual } from '../components/visualKit.js';
import {
  buildDriverGatePassPrintHtml,
  buildIoclStockReceiptReportHtml,
  canCustomizePrintFormats,
  formatStudioBtnHtml,
  openAgencyPrintFormatStudioModal,
  openAreasEditorModal,
  renderZonedPocketPillsHtml,
} from '../components/reportModal.js';

function getCurrentPeriodKey(cadence, todayStr) {
  const d = new Date(`${todayStr}T00:00:00+05:30`);
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  if (cadence === 'DAILY') return todayStr;
  if (cadence === 'WEEKLY') {
    const startOfYear = new Date(`${yr}-01-01T00:00:00+05:30`);
    const wk = Math.ceil(((d - startOfYear) / 86400000 + startOfYear.getDay() + 1) / 7);
    return `${yr}-W${String(wk).padStart(2, '0')}`;
  }
  if (cadence.startsWith('MONTHLY')) return `${yr}-${mo}-${cadence}`;
  if (cadence === 'QUARTERLY') return `${yr}-Q${Math.ceil((d.getMonth() + 1) / 3)}`;
  return `${yr}-${cadence}`;
}

function getDueCadencesForToday(todayStr) {
  const d = new Date(`${todayStr}T00:00:00+05:30`);
  const dayOfMonth = d.getDate();
  const month = d.getMonth() + 1;
  const dow = d.getDay(); // 6 = Saturday
  const due = ['DAILY'];
  if (dow === 6) due.push('WEEKLY');
  if (dayOfMonth <= 7) due.push('MONTHLY_W1');
  else if (dayOfMonth <= 14) due.push('MONTHLY_W2');
  else if (dayOfMonth <= 21) due.push('MONTHLY_W3');
  else due.push('MONTHLY_W4');
  if ([2, 5, 8, 11].includes(month)) due.push('QUARTERLY');
  if (month === 1) due.push('ANNUAL_Q1');
  if (month === 4) due.push('ANNUAL_Q2');
  if (month === 7) due.push('ANNUAL_Q3');
  if (month === 10) due.push('ANNUAL_Q4');
  return due;
}

export async function renderGodownView(root, user, onNavigate) {
  const viewRole = getActiveViewRole(user);
  const today = getIstToday();
  const [vehicles, staff, trips, stockEntries, config, checklists, criticalMismatches, pendingResetReqs, surpriseChecksState, eodArchiveStatus, essentialState, stTrainingState, afternoonState] = await Promise.all([
    api.listVehicles(),
    api.listStaff(),
    api.listTrips({ fromDate: today, toDate: today }),
    api.listStockEntries(today),
    api.getConfig(),
    api.listGodownChecklists(),
    api.listCriticalMismatches(),
    viewRole === 'SHIFT_SUPERVISOR' ? api.listPendingResetRequests().catch(() => []) : Promise.resolve([]),
    viewRole === 'SHIFT_SUPERVISOR' ? api.listSurpriseChecks().catch(() => ({ today, candidates: { SUPERVISOR: [] }, records: [] })) : Promise.resolve(null),
    viewRole === 'SHIFT_SUPERVISOR' ? api.listEodArchiveStatus(user).catch(() => null) : Promise.resolve(null),
    api.listEssentialDataStatus().catch(() => null),
    viewRole === 'SHIFT_SUPERVISOR' ? api.getSupervisedTrainingState().catch(() => null) : Promise.resolve(null),
    viewRole === 'SHIFT_SUPERVISOR' ? api.getSupervisorAfternoonState(today).catch(() => null) : Promise.resolve(null),
  ]);

  const gdnOpeningTotal = stockEntries
    .filter((s) => s.entry_type === 'OPENING_STOCK' || s.entry_type === 'OPENING')
    .reduce((a, s) => a + Number(s.filled_14kg || 0) + Number(s.filled_19kg || 0) + Number(s.filled_5kg || 0), 0);
  const gdnPlantTotal = stockEntries
    .filter((s) => s.entry_type === 'PLANT_RECEIPT')
    .reduce((a, s) => a + Number(s.filled_14kg || 0) + Number(s.filled_19kg || 0) + Number(s.filled_5kg || 0), 0);
  const gdnDeliveredTotal = trips.reduce((a, tr) => {
    if (tr.delivered_count !== null && tr.delivered_count !== undefined) return a + Number(tr.delivered_count);
    const outT = Number(tr.filled_out_14kg || 0) + Number(tr.filled_out_19kg || 0) + Number(tr.filled_out_5kg || 0);
    return a + Math.max(0, outT - Number(tr.godown_undelivered_filled_returned || 0));
  }, 0);
  const gdnExpectedClosing = gdnOpeningTotal + gdnPlantTotal - gdnDeliveredTotal;
  const godownMismatches = (criticalMismatches || []).filter((m) => m.domain === 'GODOWN');

  const drivers = staff.filter((s) => s.is_active && s.role === 'DRIVER');
  const coDrivers = staff.filter((s) => s.is_active && s.role === 'CO_DRIVER');
  const pendingBillingTrips = trips.filter((tItem) => !tItem.godown_out_at);
  const awaitingGateIn = trips.filter((tItem) => tItem.godown_out_at && !tItem.godown_in_at);
  const pendingJwoChecklists = checklists.filter((c) => !c.mgr_authenticated_at);

  const dueCadences = getDueCadencesForToday(today);
  const dueDefinitions = STAGGERED_GODOWN_CHECKLISTS.filter((c) => dueCadences.includes(c.cadence));
  const dailyDefDue = dueDefinitions.some((def) => {
    if (def.cadence !== 'DAILY') return false;
    const pKey = getCurrentPeriodKey(def.cadence, today);
    return !checklists.some((c) => c.cadence === def.cadence && c.period_key === pKey);
  });
  const pendingStage1Plant = stockEntries.filter((s) => s.entry_type === 'PLANT_RECEIPT' && !s.godown_checks_completed_at);

  const validTabs = viewRole === 'SHIFT_SUPERVISOR' ? ['out', 'in', 'stock', 'safety', 'afternoon'] : ['out', 'in', 'stock', 'safety'];
  const initialGdnFocus = resolveFocusState('vitaran_gdn_tab', validTabs);
  let viewMode = initialGdnFocus.mode; // 'hub' | 'drill'
  let activeTab = initialGdnFocus.activeTab || (dailyDefDue && !pendingBillingTrips.length ? 'safety' : 'out');
  let activeStockSub = sessionStorage.getItem('vitaran_gdn_ssub') || 'receipt';
  if (!['receipt', 'verify'].includes(activeStockSub)) activeStockSub = 'receipt';
  const gatePassCheckState = {}; // tripId -> { driver_docs, chain_secured, vehicle_fit }

  let selectedTripOutId = pendingBillingTrips[0]?.trip_id || '';
  let selectedVeh = pendingBillingTrips[0]?.vehicle_reg_no || vehicles[0]?.vehicle_reg_no || '';
  let selectedAreas = pendingBillingTrips[0]?.area_codes?.length ? [...pendingBillingTrips[0].area_codes] : [1, 2];
  let selectedTripInId = awaitingGateIn[0]?.trip_id || '';
  let regPhotoDataUrl = null;
  let regPhotoSizeKb = 0;
  let ocrSummaryText = '';
  let activeSafetyKey = '';

  const render = () => {
    const prefillTrip = trips.find((tItem) => tItem.trip_id === selectedTripOutId);
    const vehObj = vehicles.find((v) => v.vehicle_reg_no === (prefillTrip?.vehicle_reg_no || selectedVeh)) || vehicles[0];
    const defDriver = drivers.find((d) => d.user_id === (prefillTrip?.driver_id || vehObj?.default_driver_id)) || drivers[0];
    const defCoDriver = coDrivers.find((c) => c.user_id === (prefillTrip?.co_driver_id || vehObj?.default_codriver_id)) || coDrivers[0];

    const gdnFocusItems = [];
    if (viewRole === 'SHIFT_SUPERVISOR' && pendingResetReqs.length > 0) {
      gdnFocusItems.push({
        id: 'gdn-f-resets',
        severity: 'warn',
        label: `${pendingResetReqs.length} staff password reset request(s) awaiting Supervisor approval`,
        meta: pendingResetReqs.map((r) => r.target_name).slice(0, 3).join(', '),
        cta: 'Review Requests →',
      });
    }
    if (dailyDefDue) {
      gdnFocusItems.push({
        id: 'gdn-f-safe',
        severity: 'warn',
        label: 'Daily Morning Opening & Safety Check due before dispatch',
        meta: '5 quick physical bay/leak checks (~30 sec).',
        cta: 'Safety Check →',
      });
    }
    if (pendingBillingTrips.length > 0) {
      gdnFocusItems.push({
        id: 'gdn-f-out',
        severity: 'info',
        label: `${pendingBillingTrips.length} vehicle(s) allocated by Morning Billing awaiting Gate Out`,
        meta: pendingBillingTrips.map((tr) => tr.vehicle_reg_no).join(', '),
        cta: 'Gate Out →',
      });
    }
    if (awaitingGateIn.length > 0) {
      gdnFocusItems.push({
        id: 'gdn-f-in',
        severity: 'warn',
        label: `${awaitingGateIn.length} dispatched vehicle(s) awaiting EOD Gate In return`,
        meta: awaitingGateIn.map((tr) => tr.vehicle_reg_no).join(', '),
        cta: 'Gate In →',
      });
    } else if (pendingStage1Plant.length > 0) {
      gdnFocusItems.push({
        id: 'gdn-f-plant',
        severity: 'info',
        label: `${pendingStage1Plant.length} plant truck receipt(s) waiting Stage 1 GK check`,
        meta: 'Complete Stage 1 check to unlock Manager audit.',
        cta: 'Plant Checks →',
      });
    }

    const GDN_HEAD_TITLES = {
      out: t('gdn_tab_out'),
      in: t('gdn_tab_in'),
      stock: t('gdn_tab_stock'),
      safety: t('gdn_tab_safety'),
      afternoon: 'Afternoon Docs & Mail',
    };

    const gdnHeads = [
      {
        key: 'out',
        title: 'Gate Out Dispatch',
        ico: 'godownOut',
        badgeText: pendingBillingTrips.length ? `${pendingBillingTrips.length} Waiting` : 'Clear',
        badgeClass: pendingBillingTrips.length ? 'badge-red' : 'badge-slate',
        meta: 'Issue filled cylinders & verify vehicle loading',
      },
      {
        key: 'in',
        title: 'Gate In Return',
        ico: 'godownIn',
        badgeText: awaitingGateIn.length ? `${awaitingGateIn.length} Returning` : 'Clear',
        badgeClass: awaitingGateIn.length ? 'badge-amber' : 'badge-slate',
        meta: 'Count returning empty, undelivered & defective',
      },
      {
        key: 'stock',
        title: 'Stock & Plant Receipt',
        ico: 'warehouse',
        badgeText: `${gdnExpectedClosing} cyl`,
        badgeClass: gdnExpectedClosing < 200 ? 'badge-red' : 'badge-slate',
        meta: `Open ${gdnOpeningTotal} + Plant ${gdnPlantTotal} · SQC & EOD count`,
      },
      {
        key: 'safety',
        title: 'Safety Checklists',
        ico: 'shield',
        badgeText: dailyDefDue ? 'Due Today' : 'Done',
        badgeClass: dailyDefDue ? 'badge-amber' : 'badge-green',
        meta: 'Daily & weekly godown fire and leak checks',
      },
      ...(viewRole === 'SHIFT_SUPERVISOR'
        ? [
            {
              key: 'afternoon',
              title: 'Afternoon Docs & Mail',
              ico: 'book',
              meta: 'Supervisor afternoon routine & Mail Folder PU',
            },
          ]
        : []),
    ];

    const supVisualCueHtml =
      viewRole === 'SHIFT_SUPERVISOR'
        ? renderSupervisorVisualCueHtml({
            steps: [
              { label: 'Bay Safety', iconKey: 'GODOWN', done: !dailyDefDue, warn: dailyDefDue },
              { label: 'Gate Dispatch', iconKey: 'DELIVERY', done: !pendingBillingTrips.length && !awaitingGateIn.length, warn: Boolean(pendingBillingTrips.length) },
              { label: 'Mail Folder', iconKey: 'BILLING', done: Boolean(afternoonState?.todayLog) },
              { label: 'Print Stack', iconKey: 'MANAGEMENT', done: !(pendingResetReqs || []).length },
            ],
          })
        : '';

    if (viewMode === 'hub') {
      root.innerHTML = renderRoleFocusHub({
        id: 'gdn-focus-hub',
        roleTitle: viewRole === 'SHIFT_SUPERVISOR' ? 'Supervisor Desk' : 'Godown Operations',
        meta: `${formatIstDate(today)} · ${gdnExpectedClosing} cyl`,
        scoresheetHtml: supVisualCueHtml,
        doNowTitle: 'Active Now',
        doNowItems: gdnFocusItems,
        emptyText: 'All godown checks are clear.',
        heads: gdnHeads,
      });

      bindFocusHub(root, {
        onNowClick: (id) => {
          viewMode = 'drill';
          if (id === 'gdn-f-out') activeTab = 'out';
          else if (id === 'gdn-f-in') activeTab = 'in';
          else if (id === 'gdn-f-safety') activeTab = 'safety';
          else activeTab = 'stock';
          sessionStorage.setItem('vitaran_gdn_tab', activeTab);
          render();
        },
        onHeadClick: (headKey) => {
          viewMode = 'drill';
          activeTab = headKey;
          sessionStorage.setItem('vitaran_gdn_tab', activeTab);
          render();
        },
      });
      return;
    }

    root.innerHTML = `
      ${renderDrilldownBar({
        backLabel: 'All Godown Areas',
        activeTitle: GDN_HEAD_TITLES[activeTab] || 'Godown Operations',
        actionsHtml:
          viewRole === 'SHIFT_SUPERVISOR'
            ? `<button type="button" class="btn btn-sm btn-outline" id="sup-mark-att-btn">Mark Attendance</button>`
            : '',
      })}
      ${supVisualCueHtml}

      ${viewRole === 'SHIFT_SUPERVISOR' && activeTab === 'out' ? renderResetRequestsCardHtml(pendingResetReqs) : ''}

      ${
        activeTab === 'afternoon' && viewRole === 'SHIFT_SUPERVISOR'
          ? renderSupervisorAfternoonDeskHtml({ afternoonState, stTrainingState, today, user, config })
          : activeTab === 'out'
          ? `
        <div class="card gate-zone-out">
          <div class="card-header">
            <div>
              <h2 class="card-title">${icon('godownOut', 20)} <span>${escapeHtml(t('gdn_tab_out'))}</span> <span class="gate-pill-out" style="margin-left:6px;">OUT FROM GODOWN DOORS</span></h2>
              <p class="card-subtitle">Stamped ID: <strong>${escapeHtml(user.full_name)}</strong> (${escapeHtml(user.mobile_no)})</p>
            </div>
            ${pendingBillingTrips.length ? `<span class="badge badge-red">${pendingBillingTrips.length} Waiting Out</span>` : ''}
          </div>

          ${
            pendingBillingTrips.length
              ? `<div class="form-row">
                  <label class="form-label">Auto-Pull From Morning Billing</label>
                  <div class="pill-group">
                    ${pendingBillingTrips
                      .map(
                        (bt) => `
                      <button type="button" class="tap-pill ${bt.trip_id === selectedTripOutId ? 'selected' : ''}" data-pull-bt="${escapeHtml(bt.trip_id)}">
                        ${icon('receipt', 14)} ${escapeHtml(bt.vehicle_reg_no)} — ${escapeHtml(bt.driver_name)} (${bt.invoice_issued_14kg}/${bt.invoice_issued_19kg}/${bt.invoice_issued_5kg})
                      </button>
                    `
                      )
                      .join('')}
                    <button type="button" class="tap-pill ${!selectedTripOutId ? 'selected' : ''}" data-pull-bt="">Manual Entry</button>
                  </div>
                </div>`
              : ''
          }

          <form id="godown-out-form">
            ${renderGodownBayVisualHtml({
              id: 'vk-gdn-bay-out',
              mode: 'out',
              opening: gdnOpeningTotal + gdnPlantTotal,
              outgoing: Number(prefillTrip?.invoice_issued_14kg ?? 0) + Number(prefillTrip?.invoice_issued_5kg ?? 0),
              vehicleReg: prefillTrip?.vehicle_reg_no || selectedVeh,
            })}
            ${
              prefillTrip
                ? `<details class="vitaran-details">
                    <summary>Pre-filled from Billing: ${escapeHtml(prefillTrip.vehicle_reg_no)} · ${escapeHtml(defDriver?.full_name || '—')} — Change Crew / Vehicle</summary>
                    <div class="vitaran-details-body">
                      <div class="form-row">
                        <label class="form-label">Vehicle *</label>
                        <div class="pill-group">
                          ${vehicles
                            .map(
                              (v) => `
                            <button type="button" class="tap-pill ${v.vehicle_reg_no === (prefillTrip?.vehicle_reg_no || selectedVeh) ? 'selected' : ''}" data-gveh="${escapeHtml(v.vehicle_reg_no)}">
                              ${icon('truck', 15)} ${escapeHtml(v.vehicle_reg_no)}
                            </button>
                          `
                            )
                            .join('')}
                        </div>
                      </div>
                      <div class="grid-2">
                        <div class="form-row" style="margin-bottom:0;">
                          <label class="form-label">Driver *</label>
                          <select class="input" name="driver_id">
                            ${drivers.map((d) => `<option value="${escapeHtml(d.user_id)}" ${d.user_id === defDriver?.user_id ? 'selected' : ''}>${escapeHtml(d.full_name)}</option>`).join('')}
                          </select>
                        </div>
                        <div class="form-row" style="margin-bottom:0;">
                          <label class="form-label">Co-Driver</label>
                          <select class="input" name="co_driver_id">
                            ${coDrivers.map((c) => `<option value="${escapeHtml(c.user_id)}" ${c.user_id === defCoDriver?.user_id ? 'selected' : ''}>${escapeHtml(c.full_name)}</option>`).join('')}
                          </select>
                        </div>
                      </div>
                    </div>
                  </details>`
                : `<div class="form-row">
                    <label class="form-label">Vehicle *</label>
                    <div class="pill-group">
                      ${vehicles
                        .map(
                          (v) => `
                        <button type="button" class="tap-pill ${v.vehicle_reg_no === selectedVeh ? 'selected' : ''}" data-gveh="${escapeHtml(v.vehicle_reg_no)}">
                          ${icon('truck', 15)} ${escapeHtml(v.vehicle_reg_no)}
                        </button>
                      `
                        )
                        .join('')}
                    </div>
                  </div>
                  <div class="grid-2">
                    <div class="form-row">
                      <label class="form-label">Driver *</label>
                      <select class="input" name="driver_id">
                        ${drivers.map((d) => `<option value="${escapeHtml(d.user_id)}" ${d.user_id === defDriver?.user_id ? 'selected' : ''}>${escapeHtml(d.full_name)}</option>`).join('')}
                      </select>
                    </div>
                    <div class="form-row">
                      <label class="form-label">Co-Driver</label>
                      <select class="input" name="co_driver_id">
                        ${coDrivers.map((c) => `<option value="${escapeHtml(c.user_id)}" ${c.user_id === defCoDriver?.user_id ? 'selected' : ''}>${escapeHtml(c.full_name)}</option>`).join('')}
                      </select>
                    </div>
                  </div>`
            }

            <div class="info-strip" style="margin-bottom:12px;">
              <span><strong>3-Wheeler Bay Loading</strong> · Gate Pass checked at exit</span>
              <span class="badge badge-slate">Cylinders Only</span>
            </div>

            <div class="grid-2">
              <div class="form-row">
                <label class="form-label">Filled 14.2 kg (Domestic Delivery)</label>
                <div class="num-stepper">
                  <button type="button" class="step-btn" data-gstep="#g-out-14" data-delta="-5">−5</button>
                  <input class="input" type="number" min="0" name="filled_out_14kg" id="g-out-14" value="${prefillTrip?.invoice_issued_14kg ?? 0}" required />
                  <button type="button" class="step-btn" data-gstep="#g-out-14" data-delta="5">+5</button>
                </div>
              </div>
              <div class="form-row">
                <label class="form-label">Empties Out</label>
                <div class="num-stepper">
                  <button type="button" class="step-btn" data-gstep="#g-out-emp" data-delta="-1">${icon('minus', 16)}</button>
                  <input class="input" type="number" min="0" name="empty_out_total" id="g-out-emp" value="0" required />
                  <button type="button" class="step-btn" data-gstep="#g-out-emp" data-delta="1">${icon('plus', 16)}</button>
                </div>
              </div>
            </div>
            <input type="hidden" name="filled_out_19kg" id="g-out-19" value="0" />
            <details class="vitaran-details" ${(prefillTrip?.invoice_issued_5kg || 0) > 0 ? 'open' : ''}>
              <summary>Optional 5 kg Load (Usually 0)</summary>
              <div class="vitaran-details-body">
                <div class="form-row" style="margin-bottom:0;">
                  <label class="form-label">Filled 5 kg</label>
                  <div class="num-stepper">
                    <button type="button" class="step-btn" data-gstep="#g-out-5" data-delta="-1">${icon('minus', 16)}</button>
                    <input class="input" type="number" min="0" name="filled_out_5kg" id="g-out-5" value="${prefillTrip?.invoice_issued_5kg ?? 0}" required />
                    <button type="button" class="step-btn" data-gstep="#g-out-5" data-delta="1">${icon('plus', 16)}</button>
                  </div>
                </div>
              </div>
            </details>

            <button type="submit" class="btn btn-gate-out btn-block">${icon('godownOut', 17)} <span>Record Gate Out Load → Handover to Driver</span></button>
          </form>
        </div>

        <details class="vitaran-details">
          <summary>Today's Dispatches &amp; Gate Passes (${trips.length})</summary>
          <div class="vitaran-details-body">
            <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
              ${canCustomizePrintFormats(user) ? formatStudioBtnHtml('btn-gdn-out-format-studio', 'DRIVER_GATE_PASS', 'Share / Fresh Format') : ''}
              <button type="button" class="btn btn-sm btn-outline" id="btn-gdn-open-logbook">${icon('book', 14)} <span>Open Vehicle Logbook →</span></button>
            </div>
            <div class="table-wrap">
              <table class="table">
                <thead><tr><th>Vehicle &amp; Driver</th><th>Out (14.2 / 19 / 5)</th><th>Driver &amp; Gate Status</th><th>Return</th><th>Gate Pass</th></tr></thead>
                <tbody>
                  ${
                    trips.length
                      ? trips
                          .map(
                            (tr) => `
                          <tr>
                            <td><strong>${escapeHtml(tr.vehicle_reg_no)}</strong><div style="font-size:11px;color:var(--slate-500);">${escapeHtml(tr.driver_name || '—')} · ${escapeHtml(tr.pos_terminal_id || 'POS')}</div></td>
                            <td>${tr.godown_out_at ? `${tr.filled_out_14kg} / ${tr.filled_out_19kg} / ${tr.filled_out_5kg}` : `${tr.invoice_issued_14kg} / ${tr.invoice_issued_19kg} / ${tr.invoice_issued_5kg} (Inv)`}</td>
                            <td>${
                              tr.driver_submitted_at
                                ? `<span class="gate-pill-in">${icon('godownIn', 12)} <span>Closed · ${tr.delivered_count} Deliv / ${tr.undelivered_count} Ret</span></span>`
                                : tr.driver_started_at
                                ? `<span class="gate-pill-out">${icon('godownOut', 12)} <span>On Route (OUT)</span></span>`
                                : tr.godown_out_at
                                ? `<span class="gate-pill-out">${icon('godownOut', 12)} <span>Gate Out</span></span>`
                                : `<span class="badge badge-slate">Awaiting Gate Out</span>`
                            }</td>
                            <td>${tr.godown_in_at ? `<span class="gate-pill-in">${icon('godownIn', 12)} <span>IN · ${tr.godown_empty_returned}E + ${tr.godown_undelivered_filled_returned}F</span></span>` : `<span class="badge badge-slate">Pending</span>`}</td>
                            <td>${tr.godown_out_at ? `<button type="button" class="btn btn-sm btn-outline" data-gdn-gate-pass="${escapeHtml(tr.trip_id)}">${icon('printer', 13)} <span>Gate Pass</span></button>` : '—'}</td>
                          </tr>
                        `
                          )
                          .join('')
                      : `<tr><td colspan="5" style="color:var(--slate-500);">No trips scheduled yet today.</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>
        </details>
      `
          : activeTab === 'in'
          ? `
        <div class="card gate-zone-in">
          <div class="card-header">
            <div>
              <h2 class="card-title">${icon('godownIn', 20)} <span>${escapeHtml(t('gdn_tab_in'))}</span> <span class="gate-pill-in" style="margin-left:6px;">INTO GODOWN DOORS</span></h2>
              <p class="card-subtitle">Count cylinders physically unloaded from returning vehicle.</p>
            </div>
            ${awaitingGateIn.length ? `<span class="badge badge-green">${awaitingGateIn.length} Returning In</span>` : ''}
          </div>

          ${
            !awaitingGateIn.length
              ? `<p style="color:var(--slate-600);">All dispatched vehicles have completed Gate In.</p>`
              : `
            <div class="form-row">
              <label class="form-label">Select Returning Vehicle</label>
              <div class="pill-group">
                ${awaitingGateIn
                  .map((tr) => {
                    const outTotal = tr.filled_out_14kg + tr.filled_out_19kg + tr.filled_out_5kg;
                    return `<button type="button" class="tap-pill ${tr.trip_id === selectedTripInId ? 'selected' : ''}" data-gin-trip="${escapeHtml(tr.trip_id)}">
                      ${icon('truck', 15)} ${escapeHtml(tr.vehicle_reg_no)} — ${escapeHtml(tr.driver_name)} (${outTotal} Out)
                    </button>`;
                  })
                  .join('')}
              </div>
            </div>
            ${(() => {
              const tIn = awaitingGateIn.find((tr) => tr.trip_id === selectedTripInId) || awaitingGateIn[0];
              const outTotal = tIn.filled_out_14kg + tIn.filled_out_19kg + tIn.filled_out_5kg;
              return `
                <div style="margin-bottom:12px;">
                  <button type="button" class="btn btn-success btn-block" id="btn-all-delivered-in">
                    ${icon('zap', 17)} <span>${escapeHtml(t('gdn_all_deliv', { n: outTotal }))}</span>
                  </button>
                </div>
                <form id="godown-in-form">
                  ${renderGodownBayVisualHtml({
                    id: 'vk-gdn-bay-in',
                    mode: 'in',
                    opening: gdnExpectedClosing,
                    outgoing: 0,
                    vehicleReg: tIn.vehicle_reg_no,
                  })}
                  <div class="grid-3">
                    <div class="form-row">
                      <label class="form-label">${escapeHtml(t('gdn_empty_ret'))} *</label>
                      <div class="num-stepper">
                        <button type="button" class="step-btn" data-gstep="#gin-empty" data-delta="-1">${icon('minus', 17)}</button>
                        <input class="input" type="number" min="0" name="godown_empty_returned" id="gin-empty" required placeholder="Tap count" />
                        <button type="button" class="step-btn" data-gstep="#gin-empty" data-delta="1">${icon('plus', 17)}</button>
                      </div>
                    </div>
                    <div class="form-row">
                      <label class="form-label">${escapeHtml(t('gdn_undel_ret'))} *</label>
                      <div class="num-stepper">
                        <button type="button" class="step-btn" data-gstep="#gin-undel" data-delta="-1">${icon('minus', 17)}</button>
                        <input class="input" type="number" min="0" name="godown_undelivered_filled_returned" id="gin-undel" required value="0" />
                        <button type="button" class="step-btn" data-gstep="#gin-undel" data-delta="1">${icon('plus', 17)}</button>
                      </div>
                    </div>
                    <div class="form-row">
                      <label class="form-label">${escapeHtml(t('gdn_def_ret'))}</label>
                      <div class="num-stepper">
                        <button type="button" class="step-btn" data-gstep="#gin-def" data-step-delta="-1" data-delta="-1">${icon('minus', 17)}</button>
                        <input class="input" type="number" min="0" name="godown_defective_returned" id="gin-def" value="0" required />
                        <button type="button" class="step-btn" data-gstep="#gin-def" data-step-delta="1" data-delta="1">${icon('plus', 17)}</button>
                      </div>
                    </div>
                  </div>
                  <button type="submit" class="btn btn-gate-in btn-block">${icon('godownIn', 17)} <span>${escapeHtml(t('gdn_in_btn'))}</span></button>
                </form>
              `;
            })()}
          `
          }
        </div>
      `
          : activeTab === 'stock'
          ? `
        ${renderSubSegmentBar({
          activeKey: activeStockSub,
          dataAttr: 'data-gdn-ssub',
          items: [
            { key: 'receipt', label: '1. Plant Receipt & Stock Log', badgeText: stockEntries.length },
            { key: 'verify', label: '2. EOD Physical Stock Check', badgeText: godownMismatches.some((m) => !m.resolved_at) ? 'Mismatch' : `Exp ${gdnExpectedClosing}`, badgeClass: godownMismatches.some((m) => !m.resolved_at) ? 'badge-red' : 'badge-slate' },
          ],
        })}

        ${
          activeStockSub === 'receipt'
            ? `<div class="card">
                <div class="card-header">
                  <div>
                    <h3 class="card-title">${icon('calculator', 17)} <span>Opening Stock &amp; IOCL Plant Truck SQC</span></h3>
                    <p class="card-subtitle">Log morning opening stock or plant receipt + Stage 1 5-point safety checks.</p>
                  </div>
                  ${
                    ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'].includes(viewRole)
                      ? `<button type="button" class="btn btn-sm btn-outline" id="btn-gdn-format-studio">${icon('printer', 14)} <span>Format Studio</span></button>`
                      : ''
                  }
                </div>
                <form id="stock-entry-form">
                  <div class="form-row">
                    <label class="form-label">Entry Type</label>
                    <select class="input" name="entry_type" id="stk-type">
                      <option value="PLANT_RECEIPT">IOCL Plant Truck Receipt (Needs 10% SQC)</option>
                      <option value="OPENING_STOCK">Morning Opening Stock</option>
                    </select>
                  </div>
                  <div class="grid-2" id="stk-plant-meta">
                    <div class="form-row"><label class="form-label">Plant Truck No</label><input class="input" name="plant_truck_no" placeholder="KA-01-XX-0000" /></div>
                    <div class="form-row"><label class="form-label">Challan No</label><input class="input" name="challan_no" value="IOCL-DEV-${today.replaceAll('-', '')}-" /></div>
                  </div>
                  <div class="inline-callout" style="margin-bottom:10px;">
                    Saving a Plant Truck Receipt automatically notifies <strong>Billing</strong> (Stock In) and deducts invoice expenditure from <strong>Accounts IOCL PAD Ledger</strong> (alerts Agency Head, Manager &amp; Accounts if PAD falls below ₹3,00,000).
                  </div>
                  <div class="grid-3" id="stk-payment-box">
                    <div class="form-row">
                      <label class="form-label">Intake Payment Mode *</label>
                      <select class="input" name="payment_status" id="stk-pay-status">
                        <option value="PAID_PAD" selected>PAID VIA IOCL PAD (Auto-Debit Accounts PAD)</option>
                        <option value="PAID">PAID Direct (RTGS / Portal Done)</option>
                        <option value="CREDIT">CREDIT (Clear within 5 Days)</option>
                      </select>
                    </div>
                    <div class="form-row">
                      <label class="form-label" style="display:flex;justify-content:space-between;align-items:center;">
                        <span>Invoice / PAD Debit (₹) *</span>
                        <button type="button" class="chip-btn" id="btn-stk-auto-inv">Auto-Estimate ₹</button>
                      </label>
                      <input class="input" type="number" step="0.01" min="0" name="invoice_amount_inr" id="stk-inv-amt" value="${(180 * Number(config?.rspRates?.kg14 || 853)).toFixed(2)}" />
                    </div>
                    <div class="form-row"><label class="form-label">Payment / PAD Ref</label><input class="input" name="payment_ref" placeholder="IOCL-PAD / RTGS Ref" /></div>
                  </div>
                  <div class="grid-3">
                    <div class="form-row"><label class="form-label">Filled 14.2 kg</label><input class="input" type="number" min="0" name="filled_14kg" id="stk-f14" value="180" required /></div>
                    <div class="form-row"><label class="form-label">Filled 19 kg</label><input class="input" type="number" min="0" name="filled_19kg" id="stk-f19" value="0" required /></div>
                    <div class="form-row"><label class="form-label">Filled 5 kg</label><input class="input" type="number" min="0" name="filled_5kg" id="stk-f5" value="0" required /></div>
                    <div class="form-row"><label class="form-label">Empties Total</label><input class="input" type="number" min="0" name="empty_total" value="180" required /></div>
                    <div class="form-row"><label class="form-label">PR Stock</label><input class="input" type="number" min="0" name="pr_stock_qty" value="25" /></div>
                    <div class="form-row"><label class="form-label">Suraksha Hoses</label><input class="input" type="number" min="0" name="suraksha_hose_qty" value="40" /></div>
                  </div>

                  <div class="calm-section-div" id="stk-sqc-box">
                    <div class="calm-section-label">2. 10-Sec Weight &amp; Leak Check (10% SQC)</div>
                    <div class="grid-3">
                      <div class="form-row"><label class="form-label">Weighed (10% Auto)</label><input class="input" type="number" min="0" name="sqc_cylinders_weighed" id="stk-sqc-cnt" value="18" /></div>
                      <div class="form-row"><label class="form-label">Underweight</label><input class="input" type="number" min="0" name="sqc_underweight_count" value="0" /></div>
                      <div class="form-row"><label class="form-label">Leak / Defective</label><input class="input" type="number" min="0" name="sqc_leak_defective_count" value="0" /></div>
                    </div>
                    <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;">
                      <input type="checkbox" name="sqc_calibrated_scale_ok" required /> Calibrated Weighing Scale Zero Checked OK *
                    </label>
                  </div>

                  <div class="calm-section-div" id="stk-gdn-checks-box">
                    <div class="calm-section-label">3. Stage 1: Godown Keeper 5-Point Plant Checks</div>
                    <div class="calm-muted" style="margin:0 0 8px;">Tick all 5 unloading checks to unlock Manager Stage 2 verification.</div>
                    ${IOCL_RECEIPT_GODOWN_CHECKS.map(
                      (c) => `
                      <label style="display:flex;align-items:flex-start;gap:8px;font-size:13px;margin-bottom:8px;cursor:pointer;">
                        <input type="checkbox" name="gdn_chk_key" value="${escapeHtml(c.key)}" />
                        <span><strong>Step ${c.step}: ${escapeHtml(c.title)}</strong> — ${escapeHtml(c.desc)}</span>
                      </label>
                    `
                    ).join('')}
                  </div>

                  ${
                    ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'].includes(viewRole)
                      ? `<details class="vitaran-details" id="stk-labour-box">
                          <summary>Unloading Labour Expenditure (Optional)</summary>
                          <div class="vitaran-details-body">
                            <div class="grid-3">
                              <div class="form-row"><label class="form-label">Labour Charges (₹)</label><input class="input" type="number" min="0" step="1" name="labour_charges_inr" value="0" /></div>
                              <div class="form-row"><label class="form-label">Labour Remarks</label><input class="input" name="labour_remarks" placeholder="e.g. 4 loaders unloading" /></div>
                              <div class="form-row">
                                <label class="form-label">Funding Source</label>
                                <select class="input" name="labour_paid_from_advance">
                                  <option value="true">Against ₹5,000 Cash Advance</option>
                                  <option value="false">Direct / Non-Advance Payment</option>
                                </select>
                              </div>
                            </div>
                          </div>
                        </details>`
                      : ''
                  }

                  <details class="vitaran-details" ${config?.photoMandates?.mandate_godown_register_photo || regPhotoDataUrl ? 'open' : ''} id="gdn-reg-photo-box">
                    <summary>Godown Register Photo &amp; Free OCR (${config?.photoMandates?.mandate_godown_register_photo ? 'Photo Required *' : 'Optional'})</summary>
                    <div class="vitaran-details-body">
                      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                        <label class="btn btn-sm btn-outline" for="gdn-reg-photo" style="cursor:pointer;">
                          ${icon('camera', 15)} <span>${regPhotoDataUrl ? `Retake Register Photo (${regPhotoSizeKb} KB)` : 'Upload / Capture Register Photo'}</span>
                        </label>
                        <input id="gdn-reg-photo" type="file" accept="image/*" capture="environment" style="display:none;" />
                        ${
                          regPhotoDataUrl
                            ? `<button type="button" class="btn btn-sm btn-navy" id="btn-gdn-run-ocr">
                                ${icon('zap', 14)} <span>Extract via Free OCR</span>
                              </button>`
                            : ''
                        }
                      </div>
                      ${
                        regPhotoDataUrl && sanitizeImageSrc(regPhotoDataUrl)
                          ? `<img src="${escapeHtml(sanitizeImageSrc(regPhotoDataUrl))}" class="photo-thumb" alt="Godown Register Page" />`
                          : ''
                      }
                      ${
                        ocrSummaryText
                          ? `<div class="alert-banner INFO" style="margin-top:8px;padding:7px 10px;font-size:11.5px;"><div>${escapeHtml(ocrSummaryText)}</div></div>`
                          : ''
                      }
                    </div>
                  </details>

                  <button type="submit" class="btn btn-primary btn-block">${icon('check', 16)} <span>Save Stock &amp; SQC Log (Notify Billing + PAD)</span></button>
                </form>

                ${renderDisclosure({
                  id: 'gdn-lgs-credit-disclosure',
                  summary: '+ Log Truckload Given on Credit to LGS (Notify Accounts for Daily Reminder)',
                  open: false,
                  bodyHtml: `<form id="gdn-lgs-credit-form">
                    <div class="grid-3">
                      <div class="form-row"><label class="form-label">LGS Unit / Party *</label><input class="input" name="party_name" value="LGS — Central Distribution Hub Bulk Truckload" required /></div>
                      <div class="form-row"><label class="form-label">Truck / Challan Ref</label><input class="input" name="vehicle_or_challan_ref" placeholder="XX-00 / Challan No" /></div>
                      <div class="form-row"><label class="form-label">Amount Due (₹) *</label><input class="input" type="number" step="0.01" min="1" name="amount_inr" value="${(180 * Number(config?.rspRates?.kg14 || 853)).toFixed(2)}" required /></div>
                      <div class="form-row"><label class="form-label">14.2 kg Qty</label><input class="input" type="number" min="0" name="cylinders_14kg" value="180" /></div>
                      <div class="form-row"><label class="form-label">19 kg Qty</label><input class="input" type="number" min="0" name="cylinders_19kg" value="0" /></div>
                      <div class="form-row"><label class="form-label">Remarks</label><input class="input" name="remarks" placeholder="Credit truckload dispatch" /></div>
                    </div>
                    <button type="submit" class="btn btn-primary">${icon('check', 14)} <span>Log LGS Credit Truckload → Notify Accounts</span></button>
                  </form>`,
                })}
              </div>

              <details class="vitaran-details">
                <summary>Today's Stock Ledger (${stockEntries.length})</summary>
                <div class="vitaran-details-body">
                  <div class="table-wrap">
                    <table class="table">
                      <thead><tr><th>Type &amp; Challan</th><th>14.2 / 19 / 5</th><th>SQC &amp; Payment</th><th>Checks &amp; Report</th></tr></thead>
                      <tbody>
                        ${stockEntries
                          .map((s) => {
                            const isPlant = s.entry_type === 'PLANT_RECEIPT';
                            const dueDays = s.payment_due_date ? daysUntil(s.payment_due_date) : null;
                            const isCreditOverdue = s.payment_status === 'CREDIT' && dueDays !== null && dueDays < 0;
                            const sqcBad = s.sqc_underweight_count > 0 || s.sqc_leak_defective_count > 0;
                            return `
                          <tr>
                            <td>
                              <strong>${escapeHtml(s.entry_type)}</strong>
                              <div style="font-size:11px;color:var(--slate-500);">${escapeHtml(s.plant_truck_no || '')} ${escapeHtml(s.challan_no || '')} · By ${escapeHtml(s.entered_by_name)}</div>
                            </td>
                            <td>${s.filled_14kg} / ${s.filled_19kg} / ${s.filled_5kg}</td>
                            <td>
                              <span class="badge ${sqcBad ? 'badge-red' : 'badge-green'}">SQC ${s.sqc_cylinders_weighed} (UW:${s.sqc_underweight_count}/L:${s.sqc_leak_defective_count})</span>
                              ${
                                isPlant
                                  ? `<span class="badge ${isCreditOverdue ? 'badge-red' : s.payment_status === 'CREDIT' ? 'badge-amber' : 'badge-slate'}" style="margin-left:4px;">${s.payment_status === 'CREDIT' ? (isCreditOverdue ? 'OVERDUE >5D' : `CREDIT ${formatIstDate(s.payment_due_date)}`) : escapeHtml(s.payment_status || 'PAID')}</span>`
                                  : ''
                              }
                              ${
                                Number(s.labour_charges_inr || 0) > 0
                                  ? `<div style="font-size:11px;color:var(--slate-600);margin-top:3px;">Labour: ${formatInr(s.labour_charges_inr)} (${s.labour_paid_from_advance ? '₹5k Adv' : 'Direct'})</div>`
                                  : ''
                              }
                            </td>
                            <td>
                              ${
                                isPlant
                                  ? `<div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start;">
                                      <span style="font-size:11.5px;color:var(--slate-600);">GK: ${s.godown_checks_completed_at ? '✓' : 'Pending'} · Mgr: ${s.manager_checks_completed_at ? '✓' : 'Pending'}</span>
                                      <div style="display:flex;gap:4px;flex-wrap:wrap;">
                                        ${!s.godown_checks_completed_at ? `<button type="button" class="btn btn-sm btn-primary" data-gdn-complete-chk="${escapeHtml(s.entry_id)}">Stage 1 GK</button>` : ''}
                                        ${!s.manager_checks_completed_at && ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'].includes(viewRole) ? `<button type="button" class="btn btn-sm btn-outline" data-gdn-edit-labour="${escapeHtml(s.entry_id)}">Labour ₹</button>` : ''}
                                        <button type="button" class="btn btn-sm btn-outline" data-print-receipt-rep="${escapeHtml(s.entry_id)}">${icon('printer', 13)} <span>Report</span></button>
                                      </div>
                                    </div>`
                                  : '—'
                              }
                            </td>
                          </tr>
                        `;
                          })
                          .join('')}
                      </tbody>
                    </table>
                  </div>
                </div>
              </details>`
            : `<div class="card" id="gdn-critical-verify-card">
                <div class="card-header">
                  <div>
                    <h3 class="card-title">${icon('shield', 17)} <span>EOD Physical Stock Count Check</span></h3>
                    <p class="card-subtitle">System Book Closing: <strong>${gdnExpectedClosing} filled</strong> (Opening ${gdnOpeningTotal} + Plant ${gdnPlantTotal} − Delivered ${gdnDeliveredTotal}).</p>
                  </div>
                </div>
                <form id="gdn-stock-verify-form">
                  <div class="grid-2" style="align-items:end;">
                    <div class="form-row">
                      <label class="form-label" for="gdn-phys-verify-in">Godown Physical Filled Cylinders Count *</label>
                      <input class="input" type="number" min="0" id="gdn-phys-verify-in" required placeholder="Enter physical bay total (Expected ${gdnExpectedClosing})" />
                    </div>
                    <div id="gdn-match-status-box" style="margin-bottom:12px;"></div>
                  </div>
                  <div id="gdn-mismatch-controls" style="display:none;margin-bottom:12px;">
                    <div class="form-row">
                      <label class="form-label" for="gdn-mismatch-rem" style="color:var(--red-700);">Mandatory Mismatch Remarks (Manager Reason Required) *</label>
                      <input class="input" id="gdn-mismatch-rem" placeholder="Explain exact physical variance (>= 8 chars)..." />
                    </div>
                    <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;color:var(--red-700);cursor:pointer;">
                      <input type="checkbox" id="gdn-mismatch-chk" />
                      <span>I confirm this critical Godown Stock mismatch and raise RED alert to stakeholders &amp; Manager.</span>
                    </label>
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="submit" class="btn btn-primary" id="btn-gdn-confirm-verify" style="display:none;">
                      ${icon('check', 15)} <span>Confirm Stock Match ✓</span>
                    </button>
                    <button type="submit" class="btn btn-danger" id="btn-gdn-confirm-mismatch" style="display:none;">
                      ${icon('alert', 15)} <span>Confirm RED Mismatch &amp; Notify All</span>
                    </button>
                  </div>
                </form>

                ${
                  godownMismatches.length
                    ? `<div style="margin-top:14px;">
                        <strong style="font-size:12.5px;color:var(--red-700);">Logged Godown Critical Mismatches</strong>
                        <div class="table-wrap" style="margin-top:6px;">
                          <table class="table">
                            <thead><tr><th>Date &amp; Ref</th><th>Expected vs Entered</th><th>Remarks</th><th>Manager Reason</th></tr></thead>
                            <tbody>
                              ${godownMismatches
                                .map(
                                  (m) => `<tr>
                                    <td><strong>${escapeHtml(m.report_date)}</strong> <span class="badge badge-red">${escapeHtml(m.variance_text)}</span></td>
                                    <td>Sys: ${escapeHtml(m.expected_summary)} · Ent: ${escapeHtml(m.entered_summary)}</td>
                                    <td>${escapeHtml(m.staff_remarks)}</td>
                                    <td>${m.resolved_at ? `<span class="badge badge-amber">${escapeHtml(m.manager_reason)}</span>` : `<span class="badge badge-red">Awaiting Manager</span>`}</td>
                                  </tr>`
                                )
                                .join('')}
                            </tbody>
                          </table>
                        </div>
                      </div>`
                    : ''
                }
              </div>`
        }
      `
          : (() => {
            const safetyQueue = dueDefinitions.map((def, idx) => {
              const pKey = getCurrentPeriodKey(def.cadence, today);
              const alreadyDone = checklists.find((c) => c.cadence === def.cadence && c.period_key === pKey);
              return {
                id: `${def.cadence}:${pKey}`,
                idx,
                def,
                pKey,
                alreadyDone,
                title: def.title,
                subtitle: def.scheduleHint,
                statusBadge: alreadyDone
                  ? { label: 'SUBMITTED ✓', tone: 'green' }
                  : { label: 'DUE NOW', tone: 'amber' }
              };
            });
            return `
        ${renderWorkbench({
          id: 'gdn-safety-wb',
          title: `Godown Safety Check (${today})`,
          subtitle: t('gdn_safety_chain'),
          items: safetyQueue,
          emptyTitle: 'No safety checklists due today',
          emptyBody: 'All scheduled godown checks are complete for this period.',
          renderActive: (item) =>
            item.alreadyDone
              ? `<div style="font-size:13px;line-height:1.6;">
                  <div style="margin-bottom:8px;"><strong>${escapeHtml(item.def.title)}</strong> <span class="badge badge-green">SUBMITTED ✓</span></div>
                  Godown Incharge: <strong>${escapeHtml(item.alreadyDone.godown_ic_name)}</strong> (${formatIstDateTime(item.alreadyDone.godown_ic_at)})<br/>
                  Manager: ${item.alreadyDone.mgr_authenticated_name ? `<span class="badge badge-green">Checked & Locked (${escapeHtml(item.alreadyDone.mgr_authenticated_name)})</span>` : `<span class="badge badge-amber">Awaiting Manager</span>`}
                </div>`
              : `<form class="gchk-form" data-cadence="${escapeHtml(item.def.cadence)}" data-pkey="${escapeHtml(item.pKey)}">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
                    <strong>${escapeHtml(item.def.title)}</strong>
                    <span class="badge badge-amber">DUE NOW · ${escapeHtml(item.def.scheduleHint)}</span>
                  </div>
                  ${item.def.items
                    .map(
                      (checkLabel, iIdx) => `
                    <label style="display:flex;align-items:flex-start;gap:10px;font-size:13.5px;min-height:44px;padding:6px 0;cursor:pointer;">
                      <input type="checkbox" name="chk_${item.idx}_${iIdx}" style="width:20px;height:20px;margin-top:2px;flex-shrink:0;" />
                      <span>${escapeHtml(checkLabel)}</span>
                    </label>
                  `
                    )
                    .join('')}
                  <input class="input" name="remarks" placeholder="Observation / defect note" style="min-height:44px;font-size:13px;margin:10px 0;" />
                  <button type="submit" class="btn btn-lg btn-primary btn-block">${escapeHtml(t('gdn_submit_chk'))}</button>
                </form>`
        })}

        ${renderDisclosure({
          id: 'gdn-safety-log-disclosure',
          summary: `Godown Check Verification Log (${checklists.length})`,
          open: pendingJwoChecklists.length > 0 && ['OPS_MANAGER', 'AGENCY_HEAD'].includes(viewRole),
          bodyHtml: `
            <div class="table-wrap">
              <table class="table">
                <thead><tr><th>Cadence &amp; Period</th><th>Status</th><th>Godown Incharge</th><th>Manager Check</th></tr></thead>
                <tbody>
                  ${
                    checklists.length
                      ? checklists
                          .map(
                            (c) => `
                        <tr>
                          <td><strong>${escapeHtml(c.cadence)}</strong><br/><span style="font-size:11px;">${escapeHtml(c.check_date)}</span></td>
                          <td><span class="badge ${c.overall_status === 'PASS' ? 'badge-green' : 'badge-red'}">${escapeHtml(c.overall_status)}</span></td>
                          <td>${escapeHtml(c.godown_ic_name)}<br/><span style="font-size:11px;">${formatIstDateTime(c.godown_ic_at)}</span></td>
                          <td>
                            ${
                              c.mgr_authenticated_at
                                ? `<span class="badge badge-green">${escapeHtml(c.mgr_authenticated_name)} (Locked)</span>`
                                : ['OPS_MANAGER', 'AGENCY_HEAD'].includes(viewRole)
                                ? `<button type="button" class="btn btn-sm btn-primary" data-mgr-direct-check="${escapeHtml(c.checklist_id)}">Check &amp; Lock</button>`
                                : `<span class="badge badge-amber">Awaiting Manager</span>`
                            }
                          </td>
                        </tr>
                      `
                          )
                          .join('')
                      : '<tr><td colspan="4" class="table-empty">No godown safety checklists logged yet.</td></tr>'
                  }
                </tbody>
              </table>
            </div>`
        })}`;
          })()
      }
    `;

    bindWorkbench(root, 'gdn-safety-wb', (nextKey) => {
      activeSafetyKey = nextKey;
      render();
    });

    if (viewRole === 'SHIFT_SUPERVISOR') {
      bindResetRequestsCard(root, () => onNavigate('/godown'));

      root.querySelectorAll('[data-gp-step-trip]').forEach((chk) => {
        chk.addEventListener('change', () => {
          const tripId = chk.getAttribute('data-gp-step-trip');
          const key = chk.getAttribute('data-gp-step-key');
          if (!gatePassCheckState[tripId]) {
            gatePassCheckState[tripId] = { driver_docs: false, chain_secured: false, vehicle_fit: false };
          }
          gatePassCheckState[tripId][key] = chk.checked;
          if (!chk.checked) {
            if (key === 'driver_docs') {
              gatePassCheckState[tripId].chain_secured = false;
              gatePassCheckState[tripId].vehicle_fit = false;
            } else if (key === 'chain_secured') {
              gatePassCheckState[tripId].vehicle_fit = false;
            }
          }
          render();
        });
      });

      root.querySelectorAll('[data-sup-auth-gate]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const tripId = btn.getAttribute('data-sup-auth-gate');
          const stage = btn.getAttribute('data-stage') || 'START';
          const checks = stage === 'START' ? (gatePassCheckState[tripId] || { driver_docs: false, chain_secured: false, vehicle_fit: false }) : null;
          try {
            await api.authorizeGateOutAndVerifyOdo(tripId, { stage, checks });
            showToast(stage === 'START' ? 'All 3 checks verified & Gate Pass issued by Supervisor ✓' : 'End Odometer photo verified by Supervisor ✓');
            onNavigate('/godown');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      if (activeTab === 'afternoon') {
        bindSupervisorAfternoonDesk(root, {
          afternoonState,
          config,
          today,
          user,
          onRefresh: () => onNavigate('/godown'),
          onNavigate,
        });
      }

      root.querySelector('#sup-surprise-eod-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api.submitSurpriseCheckEod(fd.get('check_id'), {
            items_checked_count: fd.get('items_checked_count'),
            defects_found_count: fd.get('defects_found_count'),
            outcome: fd.get('outcome'),
            findings_remarks: fd.get('findings_remarks'),
          });
          showToast('Supervisor EOD Surprise Check submitted to Agency Head ✓');
          onNavigate('/godown');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    }

    root.querySelectorAll('[data-st-quick-onboard]').forEach((btn) =>
      btn.addEventListener('click', () => {
        openStaffOnboardingModal(user, vehicles, null, () => onNavigate('/godown'), { defaultRole: btn.getAttribute('data-st-quick-onboard') });
      })
    );
    root.querySelectorAll('[data-st-open-checklist]').forEach((btn) =>
      btn.addEventListener('click', () => {
        sessionStorage.setItem('vitaran_trn_tab', 'supervised');
        sessionStorage.setItem('vitaran_st_playlist', btn.getAttribute('data-st-open-checklist'));
        onNavigate('/training');
      })
    );

    root.querySelector('#sup-onboard-fn-btn')?.addEventListener('click', () => {
      openStaffOnboardingModal(user, vehicles, null, () => onNavigate('/godown'));
    });

    root.querySelector('#sup-mark-att-btn')?.addEventListener('click', () => {
      sessionStorage.setItem('vitaran_forms_focus', 'office');
      onNavigate('/forms');
    });

    root.querySelector('#btn-gdn-ed-go')?.addEventListener('click', () => {
      activeTab = dailyDefDue && stockEntries.length > 0 ? 'safety' : 'stock';
      sessionStorage.setItem('vitaran_gdn_tab', activeTab);
      render();
    });

    root.querySelector('#btn-gdn-open-eod-archive')?.addEventListener('click', () => {
      sessionStorage.setItem('vitaran_forms_focus', 'eod-archive');
      onNavigate('/forms');
    });

    bindFocusHub(root, {
      onBack: () => {
        viewMode = 'hub';
        sessionStorage.removeItem('vitaran_gdn_tab');
        render();
      },
    });
    root.querySelectorAll('[data-gtab]').forEach((b) => {
      b.addEventListener('click', () => {
        activeTab = b.getAttribute('data-gtab');
        sessionStorage.setItem('vitaran_gdn_tab', activeTab);
        render();
      });
    });

    root.querySelectorAll('[data-gstep]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const el = root.querySelector(btn.getAttribute('data-gstep'));
        if (!el) return;
        const d = Number(btn.getAttribute('data-delta'));
        el.value = Math.max(0, Number(el.value || 0) + d);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });

    if (activeTab === 'out') {
      const syncBayOut = () => {
        const outTot = Number(root.querySelector('#g-out-14')?.value || 0) + Number(root.querySelector('#g-out-5')?.value || 0);
        updateGodownBayVisual(root.querySelector('#vk-gdn-bay-out'), {
          opening: gdnOpeningTotal + gdnPlantTotal,
          outgoing: outTot,
          mode: 'out',
        });
      };
      root.querySelector('#g-out-14')?.addEventListener('input', syncBayOut);
      root.querySelector('#g-out-5')?.addEventListener('input', syncBayOut);
      root.querySelector('#btn-gdn-open-logbook')?.addEventListener('click', () => onNavigate('/logbook'));
      root.querySelector('#btn-gdn-out-format-studio')?.addEventListener('click', async () => {
        try {
          const formats = await api.listAgencyPrintFormats(user);
          openAgencyPrintFormatStudioModal(config, formats, user, () => onNavigate('/godown'), 'DRIVER_GATE_PASS');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
      root.querySelectorAll('[data-gdn-gate-pass]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const tr = trips.find((x) => x.trip_id === btn.getAttribute('data-gdn-gate-pass'));
          if (!tr) return;
          try {
            const formats = await api.listAgencyPrintFormats(user);
            const html = buildDriverGatePassPrintHtml(config, tr, formats);
            openModal(
              `Driver Loading Sheet & Gate Pass — ${tr.vehicle_reg_no}`,
              `
                <div style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:8px;">
                  ${canCustomizePrintFormats(user) ? formatStudioBtnHtml('btn-gp-share-fmt', 'DRIVER_GATE_PASS', 'Share / Fresh Format') : ''}
                  ${
                    canSendToSupervisorPrint(user)
                      ? `<button type="button" class="btn btn-sm btn-primary" id="btn-gp-print-now">${icon('printer', 14)} <span>${escapeHtml(printBtnLabel(user, 'Print Gate Pass (A4)', 'Send Gate Pass to Supervisor Print'))}</span></button>`
                      : `<span class="badge badge-slate">Print: Operational Staff Only</span>`
                  }
                </div>
                <div style="max-height:70vh;overflow:auto;background:#fff;border:1px solid var(--slate-300);border-radius:8px;padding:8px;">${html}</div>
              `,
              (mBody) => {
                mBody.querySelector('#btn-gp-print-now')?.addEventListener('click', () =>
                  triggerPrint(false, html, user, {
                    doc_key: `GATE_PASS:${tr.trip_id}`,
                    doc_type: 'GATE_PASS',
                    doc_title: `Driver Gate Pass (${tr.vehicle_reg_no} • ${tr.driver_name || 'Driver'})`,
                    doc_date: tr.trip_date || today,
                    folder_ref: 'Folder 3 — Driver Gate Passes',
                  })
                );
                mBody.querySelector('#btn-gp-share-fmt')?.addEventListener('click', () => {
                  openAgencyPrintFormatStudioModal(config, formats, user, () => onNavigate('/godown'), 'DRIVER_GATE_PASS');
                });
              }
            );
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });
      root.querySelectorAll('[data-pull-bt]').forEach((b) => {
        b.addEventListener('click', () => {
          selectedTripOutId = b.getAttribute('data-pull-bt');
          const bt = trips.find((tr) => tr.trip_id === selectedTripOutId);
          if (bt) {
            selectedVeh = bt.vehicle_reg_no;
            selectedAreas = bt.area_codes?.length ? [...bt.area_codes] : [1, 2];
          }
          render();
        });
      });

      root.querySelectorAll('[data-gveh]').forEach((b) => {
        b.addEventListener('click', () => {
          if (selectedTripOutId) {
            showToast('Switched to manual vehicle — linked Billing invoice detached.', 'info');
          }
          selectedTripOutId = '';
          selectedVeh = b.getAttribute('data-gveh');
          const vObj = vehicles.find((v) => v.vehicle_reg_no === selectedVeh);
          const vZone = vObj?.default_route_zone || (/4109/.test(selectedVeh) ? 'WEST' : 'EAST');
          const zoneCodes = (config.areas || []).filter((a) => (a.zone || 'EAST') === vZone).map((a) => a.code);
          if (zoneCodes.length) selectedAreas = zoneCodes.slice(0, 3);
          render();
        });
      });

      root.querySelector('#btn-gdn-edit-pockets')?.addEventListener('click', () => {
        openAreasEditorModal(config, () => onNavigate('/godown'), user);
      });

      root.querySelectorAll('[data-garea]').forEach((b) => {
        b.addEventListener('click', () => {
          const code = Number(b.getAttribute('data-garea'));
          selectedAreas = selectedAreas.includes(code) ? selectedAreas.filter((x) => x !== code) : [...selectedAreas, code].sort((a, b) => a - b);
          render();
        });
      });

      root.querySelector('#godown-out-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const drv = drivers.find((d) => d.user_id === fd.get('driver_id'));
        const codrv = coDrivers.find((c) => c.user_id === fd.get('co_driver_id'));
        try {
          await api.submitGodownGateOut({
            trip_id: selectedTripOutId || null,
            vehicle_reg_no: prefillTrip?.vehicle_reg_no || selectedVeh,
            driver_id: drv?.user_id,
            driver_name: drv?.full_name,
            driver_mobile: drv?.mobile_no,
            driver_dl_no: drv?.dl_number,
            driver_dl_valid_upto: drv?.dl_valid_upto,
            co_driver_id: codrv?.user_id,
            co_driver_name: codrv?.full_name,
            area_codes: selectedAreas,
            filled_out_14kg: fd.get('filled_out_14kg'),
            filled_out_19kg: fd.get('filled_out_19kg'),
            filled_out_5kg: fd.get('filled_out_5kg'),
            empty_out_total: fd.get('empty_out_total'),
          });
          showToast('Godown cylinder load recorded & handed over to Driver! Awaiting Driver locations & Manager/Supervisor Gate Pass.');
          onNavigate('/godown');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    } else if (activeTab === 'in') {
      root.querySelectorAll('[data-gin-trip]').forEach((b) => {
        b.addEventListener('click', () => {
          selectedTripInId = b.getAttribute('data-gin-trip');
          render();
        });
      });

      const syncBayIn = () => {
        const inTot = Number(root.querySelector('#gin-empty')?.value || 0) + Number(root.querySelector('#gin-undel')?.value || 0);
        updateGodownBayVisual(root.querySelector('#vk-gdn-bay-in'), {
          opening: gdnExpectedClosing,
          outgoing: inTot,
          mode: 'in',
        });
      };
      root.querySelector('#gin-empty')?.addEventListener('input', syncBayIn);
      root.querySelector('#gin-undel')?.addEventListener('input', syncBayIn);

      root.querySelector('#btn-all-delivered-in')?.addEventListener('click', () => {
        const tIn = awaitingGateIn.find((tr) => tr.trip_id === selectedTripInId) || awaitingGateIn[0];
        const outTotal = tIn.filled_out_14kg + tIn.filled_out_19kg + tIn.filled_out_5kg;
        root.querySelector('#gin-empty').value = outTotal;
        root.querySelector('#gin-undel').value = 0;
        root.querySelector('#gin-def').value = 0;
        syncBayIn();
      });

      root.querySelector('#godown-in-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const tIn = awaitingGateIn.find((tr) => tr.trip_id === selectedTripInId) || awaitingGateIn[0];
        try {
          await api.submitGodownGateIn(tIn.trip_id, {
            godown_empty_returned: fd.get('godown_empty_returned'),
            godown_undelivered_filled_returned: fd.get('godown_undelivered_filled_returned'),
            godown_defective_returned: fd.get('godown_defective_returned'),
          });
          showToast(`Gate In recorded for ${tIn.vehicle_reg_no}!`);
          onNavigate('/godown');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    } else if (activeTab === 'stock') {
      root.querySelectorAll('[data-gdn-ssub]').forEach((b) => {
        b.addEventListener('click', () => {
          activeStockSub = b.getAttribute('data-gdn-ssub');
          sessionStorage.setItem('vitaran_gdn_ssub', activeStockSub);
          render();
        });
      });
      const stkType = root.querySelector('#stk-type');
      const plantMeta = root.querySelector('#stk-plant-meta');
      const payBox = root.querySelector('#stk-payment-box');
      const sqcBox = root.querySelector('#stk-sqc-box');
      const gdnChkBox = root.querySelector('#stk-gdn-checks-box');
      const labBox = root.querySelector('#stk-labour-box');
      const syncStkVisibility = () => {
        if (!stkType) return;
        const isPlant = stkType.value === 'PLANT_RECEIPT';
        if (plantMeta) plantMeta.style.display = isPlant ? 'grid' : 'none';
        if (payBox) payBox.style.display = isPlant ? 'grid' : 'none';
        if (sqcBox) sqcBox.style.display = isPlant ? 'block' : 'none';
        if (gdnChkBox) gdnChkBox.style.display = isPlant ? 'block' : 'none';
        if (labBox) labBox.style.display = isPlant ? 'block' : 'none';
      };
      stkType?.addEventListener('change', syncStkVisibility);
      syncStkVisibility();

      const updateSqcTarget = () => {
        const total =
          Number(root.querySelector('#stk-f14')?.value || 0) +
          Number(root.querySelector('#stk-f19')?.value || 0) +
          Number(root.querySelector('#stk-f5')?.value || 0);
        const cntEl = root.querySelector('#stk-sqc-cnt');
        if (cntEl) cntEl.value = Math.max(1, Math.ceil(total * 0.1));
      };
      ['#stk-f14', '#stk-f19', '#stk-f5'].forEach((id) => root.querySelector(id)?.addEventListener('input', updateSqcTarget));

      root.querySelector('#gdn-reg-photo')?.addEventListener('change', async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
          const res = await compressCameraImage(f, `GDN-REG-${today}`);
          const safeUri = sanitizeImageSrc(res.dataUrl);
          if (!safeUri) throw new Error('Invalid compressed image URI.');
          regPhotoDataUrl = safeUri;
          regPhotoSizeKb = res.sizeKb;
          showToast(`Register page photo ready (${regPhotoSizeKb} KB). Tap "Extract via Free OCR" to auto-fill.`);
          render();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      root.querySelector('#btn-gdn-run-ocr')?.addEventListener('click', async () => {
        if (!regPhotoDataUrl) return;
        const btn = root.querySelector('#btn-gdn-run-ocr');
        if (btn) btn.disabled = true;
        try {
          const ocr = await runFreeTierOcr(regPhotoDataUrl, 'GODOWN');
          if (!ocr.matched || !ocr.fields) {
            ocrSummaryText = ocr.rawText || 'No matching register figures detected — please enter values manually.';
            showToast(ocrSummaryText, 'info');
            render();
            return;
          }
          const f = ocr.fields;
          if (f.filled_14kg !== null && f.filled_14kg !== undefined) root.querySelector('#stk-f14').value = f.filled_14kg;
          if (f.filled_19kg !== null && f.filled_19kg !== undefined) root.querySelector('#stk-f19').value = f.filled_19kg;
          if (f.filled_5kg !== null && f.filled_5kg !== undefined) root.querySelector('#stk-f5').value = f.filled_5kg;
          if (f.empty_total !== null && f.empty_total !== undefined) {
            const empEl = root.querySelector('input[name="empty_total"]');
            if (empEl) empEl.value = f.empty_total;
          }
          if (f.challan_no) {
            const chEl = root.querySelector('input[name="challan_no"]');
            if (chEl) chEl.value = f.challan_no;
          }
          updateSqcTarget();
          ocrSummaryText = `OCR [${ocr.source}]: 14.2kg=${f.filled_14kg ?? '—'}, 19kg=${f.filled_19kg ?? '—'}, Empty=${f.empty_total ?? '—'}. Verify numbers before saving.`;
          showToast('OCR extracted register figures — please verify before saving!');
          render();
        } catch (err) {
          showToast(err.message, 'err');
        } finally {
          if (btn) btn.disabled = false;
        }
      });

      root.querySelector('#btn-stk-auto-inv')?.addEventListener('click', () => {
        const f14 = Number(root.querySelector('#stk-f14')?.value || 0);
        const f19 = Number(root.querySelector('#stk-f19')?.value || 0);
        const f5 = Number(root.querySelector('#stk-f5')?.value || 0);
        const invEl = root.querySelector('#stk-inv-amt');
        if (invEl) {
          const est = f14 * Number(config?.rspRates?.kg14 || 853) + f19 * Number(config?.rspRates?.kg19 || 1732) + f5 * Number(config?.rspRates?.kg5 || 310);
          invEl.value = est.toFixed(2);
          showToast(`Estimated invoice ₹${est.toLocaleString('en-IN')} filled — adjust to exact IOCL challan total if needed.`, 'info');
        }
      });

      root.querySelector('#gdn-lgs-credit-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await api.logCreditSale({
            sale_date: today,
            party_name: fd.get('party_name'),
            destination_type: 'LGS',
            cylinders_14kg: Number(fd.get('cylinders_14kg') || 0),
            cylinders_19kg: Number(fd.get('cylinders_19kg') || 0),
            cylinders_5kg: 0,
            amount_inr: Number(fd.get('amount_inr') || 0),
            is_truckload: true,
            vehicle_or_challan_ref: String(fd.get('vehicle_or_challan_ref') || ''),
            remarks: String(fd.get('remarks') || ''),
          });
          showToast('LGS Credit Truckload logged — visible to Accounts for daily reminders to Manager & Supervisor ✓');
          onNavigate('/godown');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      root.querySelector('#stock-entry-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (config?.photoMandates?.mandate_godown_register_photo && !regPhotoDataUrl) {
          showToast('Manager Mandate Active: Upload/capture the Godown Daily Register page photo before saving.', 'err');
          return;
        }
        const fd = new FormData(e.target);
        const gdnCheckedKeys = fd.getAll('gdn_chk_key');
        try {
          await api.addStockEntry({
            entry_date: today,
            entry_type: fd.get('entry_type'),
            plant_truck_no: fd.get('plant_truck_no'),
            challan_no: fd.get('challan_no'),
            payment_status: fd.get('payment_status') || 'PAID_PAD',
            invoice_amount_inr: Number(fd.get('invoice_amount_inr') || 0),
            payment_ref: fd.get('payment_ref') || '',
            labour_charges_inr: Number(fd.get('labour_charges_inr') || 0),
            labour_remarks: fd.get('labour_remarks') || '',
            labour_paid_from_advance: String(fd.get('labour_paid_from_advance') || '') === 'true',
            godown_receipt_checks_json: gdnCheckedKeys,
            filled_14kg: Number(fd.get('filled_14kg')),
            filled_19kg: Number(fd.get('filled_19kg')),
            filled_5kg: Number(fd.get('filled_5kg')),
            empty_total: Number(fd.get('empty_total')),
            pr_stock_qty: Number(fd.get('pr_stock_qty')),
            suraksha_hose_qty: Number(fd.get('suraksha_hose_qty')),
            sqc_cylinders_weighed: Number(fd.get('sqc_cylinders_weighed')),
            sqc_underweight_count: Number(fd.get('sqc_underweight_count')),
            sqc_leak_defective_count: Number(fd.get('sqc_leak_defective_count')),
            sqc_calibrated_scale_ok: fd.get('sqc_calibrated_scale_ok') === 'on',
            register_photo_data_url: regPhotoDataUrl,
            ocr_extracted_summary: ocrSummaryText || null,
          });
          showToast('Stock entry & SQC check logged.');
          onNavigate('/godown');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      root.querySelectorAll('[data-gdn-complete-chk]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const eid = btn.getAttribute('data-gdn-complete-chk');
          const rec = stockEntries.find((s) => s.entry_id === eid);
          if (!rec) return;
          openModal(
            `Stage 1: Godown Keeper Receipt Checks — ${rec.challan_no || rec.plant_truck_no}`,
            `
              <form id="gdn-stage1-modal-form">
                <p style="font-size:12.5px;color:var(--slate-600);margin-top:0;">Confirm all 5 unloading safety &amp; SQC checks to unlock Stage 2 Manager sequential verification.</p>
                ${IOCL_RECEIPT_GODOWN_CHECKS.map(
                  (c) => `
                  <label style="display:flex;align-items:flex-start;gap:8px;font-size:12.5px;margin-bottom:8px;cursor:pointer;">
                    <input type="checkbox" name="gdn_m_chk" value="${escapeHtml(c.key)}" required />
                    <span><strong>Step ${c.step}: ${escapeHtml(c.title)}</strong><br/><span style="font-size:11.5px;color:var(--slate-600);">${escapeHtml(c.desc)}</span></span>
                  </label>
                `
                ).join('')}
                <button type="submit" class="btn btn-primary btn-block" style="margin-top:8px;">Confirm All 5 Stage 1 Checks ✓</button>
              </form>
            `,
            (mBody, close) => {
              mBody.querySelector('#gdn-stage1-modal-form').addEventListener('submit', async (e) => {
                e.preventDefault();
                const keys = new FormData(e.target).getAll('gdn_m_chk');
                try {
                  await api.submitGodownReceiptChecks(eid, keys);
                  showToast('Stage 1 Godown Keeper receipt checks completed! Ready for Manager Stage 2.');
                  close();
                  onNavigate('/godown');
                } catch (err) {
                  showToast(err.message, 'err');
                }
              });
            }
          );
        });
      });

      root.querySelectorAll('[data-gdn-edit-labour]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const eid = btn.getAttribute('data-gdn-edit-labour');
          const rec = stockEntries.find((s) => s.entry_id === eid);
          if (!rec) return;
          openModal(
            `Plant Unloading Labour Payment — ${rec.challan_no || rec.plant_truck_no}`,
            `
              <form id="gdn-edit-labour-form">
                <p style="font-size:12.5px;color:var(--slate-600);margin-top:0;">
                  Logged by: <strong>${escapeHtml(user.full_name)}</strong> (${escapeHtml(ROLE_META[user.role]?.label || user.role)}). Syncs live to Accounts &amp; Cash Advance ledger.
                </p>
                <div class="form-row">
                  <label class="form-label">Unloading Labour Charges (₹) *</label>
                  <input class="input" type="number" min="0" step="1" name="labour_charges_inr" value="${Number(rec.labour_charges_inr || 0)}" required />
                </div>
                <div class="form-row">
                  <label class="form-label">Labour / Unloading Remarks *</label>
                  <input class="input" name="labour_remarks" value="${escapeHtml(rec.labour_remarks || '')}" placeholder="e.g. 4 loaders unloading 190 cyls" />
                </div>
                <div class="form-row">
                  <label class="form-label">Paid Against Manager ₹5,000 Cash Advance? *</label>
                  <select class="input" name="labour_paid_from_advance">
                    <option value="true" ${rec.labour_paid_from_advance !== false ? 'selected' : ''}>Yes — Deduct from Active ₹5,000 Cash Advance</option>
                    <option value="false" ${rec.labour_paid_from_advance === false ? 'selected' : ''}>No — Direct Agency / Non-Advance Payment</option>
                  </select>
                </div>
                <button type="submit" class="btn btn-primary btn-block">${icon('check', 15)} <span>Save Labour Expenditure → Accounts</span></button>
              </form>
            `,
            (mBody, close) => {
              mBody.querySelector('#gdn-edit-labour-form').addEventListener('submit', async (e) => {
                e.preventDefault();
                const fd = new FormData(e.target);
                try {
                  await api.updateStockReceiptLabour(
                    eid,
                    Number(fd.get('labour_charges_inr') || 0),
                    fd.get('labour_remarks') || '',
                    { labourPaidFromAdvance: String(fd.get('labour_paid_from_advance')) === 'true' }
                  );
                  showToast('Labour expenditure recorded with role attribution → visible on Accounts!');
                  close();
                  onNavigate('/godown');
                } catch (err) {
                  showToast(err.message, 'err');
                }
              });
            }
          );
        });
      });

      root.querySelectorAll('[data-print-receipt-rep]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const rec = stockEntries.find((s) => s.entry_id === btn.getAttribute('data-print-receipt-rep'));
          if (!rec) return;
          const html = buildIoclStockReceiptReportHtml(config, rec);
          openModal(
            'IOCL Plant Stock Receipt Check Report (A4 Preview)',
            `
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-bottom:8px;">
                ${canCustomizePrintFormats(user) ? formatStudioBtnHtml('btn-gdn-rcpt-share-fmt', 'IOCL_RECEIPT_CHECK', 'Share / Fresh Format') : ''}
                ${
                  canSendToSupervisorPrint(user)
                    ? `<button type="button" class="btn btn-sm btn-primary" id="btn-gdn-do-print">${icon('printer', 14)} <span>${escapeHtml(printBtnLabel(user, 'Print / Save A4 PDF', 'Send Receipt to Supervisor Print'))}</span></button>`
                    : `<span class="badge badge-slate">Print: Operational Staff Only</span>`
                }
              </div>
              <div style="max-height:70vh;overflow:auto;background:#fff;border:1px solid var(--slate-300);border-radius:8px;padding:8px;">
                ${html}
              </div>
            `,
            (mBody) => {
              mBody.querySelector('#btn-gdn-do-print')?.addEventListener('click', () =>
                triggerPrint(false, html, user, {
                  doc_key: `PLANT_RECEIPT:${rec.entry_id}`,
                  doc_type: 'PLANT_RECEIPT',
                  doc_title: `IOCL Plant Stock Receipt (${rec.challan_no || rec.plant_truck_no || rec.entry_date})`,
                  doc_date: rec.entry_date || today,
                  folder_ref: 'Folder 1 — Stock & Plant Receipt',
                })
              );
              mBody.querySelector('#btn-gdn-rcpt-share-fmt')?.addEventListener('click', async () => {
                const fmts = await api.listAgencyPrintFormats(user);
                openAgencyPrintFormatStudioModal(config, fmts, user, () => onNavigate('/godown'), 'IOCL_RECEIPT_CHECK');
              });
            }
          );
        });
      });

      root.querySelector('#btn-gdn-format-studio')?.addEventListener('click', async () => {
        try {
          const formats = await api.listAgencyPrintFormats(user);
          openAgencyPrintFormatStudioModal(config, formats, user, () => onNavigate('/godown'), 'DSS_2PAGE');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      const physIn = root.querySelector('#gdn-phys-verify-in');
      const statusBox = root.querySelector('#gdn-match-status-box');
      const mmControls = root.querySelector('#gdn-mismatch-controls');
      const btnMatch = root.querySelector('#btn-gdn-confirm-verify');
      const btnMm = root.querySelector('#btn-gdn-confirm-mismatch');
      const mmRem = root.querySelector('#gdn-mismatch-rem');
      const mmChk = root.querySelector('#gdn-mismatch-chk');

      const syncVerifyState = () => {
        if (!statusBox) return;
        if (!physIn || physIn.value === '') {
          statusBox.innerHTML = `<div class="kpi-box"><div class="kpi-label">App Verification</div><div style="font-size:12.5px;color:var(--slate-600);">Enter physical stock total to check against records (${gdnExpectedClosing}).</div></div>`;
          if (mmControls) mmControls.style.display = 'none';
          if (btnMatch) btnMatch.style.display = 'none';
          if (btnMm) btnMm.style.display = 'none';
          return;
        }
        const entered = Number(physIn.value);
        const diff = entered - gdnExpectedClosing;
        if (diff === 0) {
          statusBox.innerHTML = `<div class="alert-banner INFO" style="background:var(--green-100);color:var(--green-700);border-color:var(--green-600);"><div><strong>AS PER RECORDS MATCH ✓</strong> (${entered} = System ${gdnExpectedClosing})</div></div>`;
          if (mmControls) mmControls.style.display = 'none';
          if (mmRem) mmRem.required = false;
          if (mmChk) mmChk.required = false;
          if (btnMatch) btnMatch.style.display = 'inline-flex';
          if (btnMm) btnMm.style.display = 'none';
        } else {
          statusBox.innerHTML = `<div class="alert-banner CRITICAL"><div><strong>MISMATCH — RED ALERT:</strong> Entered ${entered} vs System ${gdnExpectedClosing} (Variance: ${diff > 0 ? '+' : ''}${diff} cyl)</div></div>`;
          if (mmControls) mmControls.style.display = 'block';
          if (mmRem) mmRem.required = true;
          if (mmChk) mmChk.required = true;
          if (btnMatch) btnMatch.style.display = 'none';
          if (btnMm) btnMm.style.display = 'inline-flex';
        }
      };
      physIn?.addEventListener('input', syncVerifyState);
      syncVerifyState();

      root.querySelector('#gdn-stock-verify-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const entered = Number(physIn.value);
        const diff = entered - gdnExpectedClosing;
        try {
          if (diff === 0) {
            await api.recordAuditEvent('GODOWN_STOCK_MATCH_CONFIRMED', {
              expected: gdnExpectedClosing,
              entered,
            });
            showToast('AS PER RECORDS MATCH ✓ — Physical stock confirmed & logged!');
          } else {
            if (!mmChk.checked) {
              showToast('Tick the confirmation checkbox to log the critical mismatch.', 'err');
              return;
            }
            await api.logCriticalMismatch({
              domain: 'GODOWN',
              entityRef: `Godown Stock (${today})`,
              expectedSummary: `${gdnExpectedClosing} filled`,
              enteredSummary: `${entered} filled`,
              varianceText: `${diff > 0 ? '+' : ''}${diff} cyl`,
              staffRemarks: mmRem.value,
            });
            showToast('RED Critical Stock Mismatch logged! Visible to all & Manager Reason required.', 'err');
          }
          onNavigate('/godown');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    } else {
      root.querySelectorAll('.gchk-form').forEach((form) => {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const cadence = form.getAttribute('data-cadence');
          const pKey = form.getAttribute('data-pkey') || today;
          const def = STAGGERED_GODOWN_CHECKLISTS.find((d) => d.cadence === cadence);
          const checks = Array.from(form.querySelectorAll('input[type="checkbox"]'));
          const items_json = def.items.map((label, i) => ({ item: label, ok: Boolean(checks[i]?.checked) }));
          const remarks = form.querySelector('input[name="remarks"]').value;
          try {
            await api.submitGodownChecklist({ cadence, period_key: pKey, items_json, remarks });
            showToast(`${cadence} Godown Check submitted → Manager!`);
            onNavigate('/godown');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      root.querySelectorAll('[data-mgr-direct-check]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await api.authenticateGodownChecklistManager(btn.getAttribute('data-mgr-direct-check'));
            showToast('Godown check directly verified & locked by Manager!');
            onNavigate('/godown');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });
    }
  };

  render();
}
