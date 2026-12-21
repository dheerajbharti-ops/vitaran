// ============================================================================
// /driver — ICON-FIRST, PRE-FILLED & TRILINGUAL DRIVER MOBILE INTERFACE
// Big SVG icons, -/+ steppers, +15/+25/+35 km Odo chips, visual Camera capture
// ============================================================================
import { api } from '../lib/api.js';
import { escapeHtml, formatIstDateTime, getIstToday, sanitizeImageSrc } from '../lib/crypto.js';
import { compressCameraImage } from '../lib/imageCompress.js';
import { runFreeTierOcr } from '../lib/ocrHelper.js';
import { t } from '../lib/i18n.js';
import { openModal, showToast } from '../components/layout.js';
import { icon } from '../components/icons.js';
import { bindFocusHub, renderDrilldownBar, renderPageHeader, renderRoleFocusHub, resolveFocusState } from '../components/flowKit.js';
import { renderSelfEssentialDataBannerHtml } from '../components/essentialDataTracker.js';
import { buildDriverGatePassPrintHtml, renderZonedPocketPillsHtml } from '../components/reportModal.js';
import { openAddVehicleOnboardingModal } from '../components/firstRunOnboarding.js';
import { renderDriverLoaderVisualHtml, updateDriverLoaderVisual } from '../components/visualKit.js';

const CHECK_META = {
  spark_arrestor: { ico: 'zap', tKey: 'drv_chk_spark' },
  fire_extinguisher: { ico: 'flame', tKey: 'drv_chk_fire' },
  brakes_tyres_lights: { ico: 'truck', tKey: 'drv_chk_brakes' },
  upright_loading: { ico: 'warehouse', tKey: 'drv_chk_upright' },
  chaining_locking: { ico: 'lock', tKey: 'drv_chk_chain' },
  safety_caps_seals: { ico: 'shield', tKey: 'drv_chk_seals' },
  haz_signage_1906: { ico: 'alert', tKey: 'drv_chk_1906' },
  uniform_ppe_id: { ico: 'user', tKey: 'drv_chk_ppe' },
  iocl_app_upi: { ico: 'globe', tKey: 'drv_chk_upi' },
  pos_machine: { ico: 'calculator', tKey: 'drv_chk_pos' },
};

export async function renderDriverView(root, user, onNavigate) {
  const today = getIstToday();
  const [vehicles, trips, config, essentialState] = await Promise.all([
    api.listVehicles(),
    api.listTrips({ fromDate: today, toDate: today }),
    api.getConfig(),
    api.listEssentialDataStatus().catch(() => null),
  ]);

  const toStart = trips.filter((tItem) => tItem.godown_out_at && !tItem.driver_started_at);
  const awaitingGatePass = trips.filter((tItem) => tItem.godown_out_at && tItem.driver_started_at && !tItem.gate_out_authorized_at);
  const authorizedGatePasses = trips.filter((tItem) => Boolean(tItem.gate_out_authorized_at));
  const toClose = trips.filter((tItem) => tItem.driver_started_at && !tItem.driver_submitted_at);

  const initialDrvFocus = resolveFocusState('vitaran_drv_tab', ['start', 'close', 'repair']);
  let viewMode = initialDrvFocus.mode; // 'hub' | 'drill'
  let activeTab = initialDrvFocus.activeTab || (toClose.length && !toStart.length ? 'close' : 'start');
  let selectedStartId = toStart[0]?.trip_id || '';
  let selectedCloseId = toClose[0]?.trip_id || '';
  let startStep = 1;
  let closeStep = 1;

  const checkState = Object.fromEntries(config.preTripChecklist.map((c) => [c.key, false]));
  let odoOverrideUnlocked = false;
  let fuelExpanded = false;
  let highlightMissing = false;
  let startAreas = [];
  let startReceiptConfirmed = false;
  let startOdoPhotoDataUrl = null;
  let startOdoPhotoBlob = null;
  let startOdoPhotoSizeKb = 0;

  const makeDemoOdoSampleDataUrl = (labelText) => {
    const cvs = document.createElement('canvas');
    cvs.width = 320;
    cvs.height = 180;
    const ctx = cvs.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 320, 180);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('VITARAN ODOMETER', 24, 48);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 28px monospace';
    ctx.fillText(String(labelText || '00000 KM'), 24, 98);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px sans-serif';
    ctx.fillText(new Date().toLocaleString('en-IN'), 24, 142);
    return cvs.toDataURL('image/jpeg', 0.82);
  };

  const rejCounts = Object.fromEntries(config.rejectionReasons.map((r) => [r.key, 0]));
  let closeAreas = [];
  let eodPhotoDataUrl = null;
  let eodPhotoBlob = null;
  let eodPhotoSizeKb = 0;
  let logbookPhotoDataUrl = null;
  let logbookPhotoSizeKb = 0;
  let drvOcrSummary = '';

  let repairVeh = vehicles[0]?.vehicle_reg_no || '';
  let repairCat = 'Tyre/Puncture';
  let repairDesc = '';
  let repairPhotoDataUrl = null;
  let repairPhotoBlob = null;

  const render = () => {
    const startTrip = toStart.find((tItem) => tItem.trip_id === selectedStartId) || toStart[0];
    const startVeh = vehicles.find((v) => v.vehicle_reg_no === startTrip?.vehicle_reg_no);
    const chainedStartOdo = startVeh?.last_odometer_km || 0;
    const startLoadedTotal = startTrip
      ? startTrip.filled_out_14kg + startTrip.filled_out_19kg + startTrip.filled_out_5kg
      : 0;
    if (startTrip && !startAreas.length && Array.isArray(startTrip.area_codes) && startTrip.area_codes.length) {
      startAreas = [...startTrip.area_codes];
    }

    const closeTrip = toClose.find((tItem) => tItem.trip_id === selectedCloseId) || toClose[0];
    if (closeTrip && !closeAreas.length) {
      closeAreas = closeTrip.area_codes?.length ? [...closeTrip.area_codes] : [1];
    }

    const checkedCount = config.preTripChecklist.filter((c) => checkState[c.key]).length;
    const totalChecks = config.preTripChecklist.length;

    const activeVehPlate = (activeTab === 'close' ? closeTrip?.vehicle_reg_no : startTrip?.vehicle_reg_no) || vehicles[0]?.vehicle_reg_no || 'No Vehicle Added';
    const activeLoaded = activeTab === 'close'
      ? Number(closeTrip?.filled_out_14kg || 0) + Number(closeTrip?.filled_out_19kg || 0) + Number(closeTrip?.filled_out_5kg || 0)
      : startLoadedTotal;
    const pendingVehs = (vehicles || []).filter((v) => v.onboarding_status && v.onboarding_status !== 'APPROVED');

    const DRV_HEAD_TITLES = {
      start: t('drv_tab_start'),
      close: t('drv_tab_close'),
      repair: t('drv_tab_repair'),
    };

    const drvNowItems = [];
    if (toClose.length) {
      drvNowItems.push({
        id: 'drv-now-close',
        severity: 'warn',
        label: `Close ${toClose.length} Active Delivery Trip(s)`,
        meta: `${closeTrip?.vehicle_reg_no || activeVehPlate} · Record closing odo & deliveries`,
      });
    }
    if (toStart.length) {
      drvNowItems.push({
        id: 'drv-now-start',
        severity: 'warn',
        label: `Start ${toStart.length} Loaded Trip(s) at Gate Out`,
        meta: `${startTrip?.vehicle_reg_no || activeVehPlate} · ${startLoadedTotal} cylinders loaded`,
      });
    }

    if (viewMode === 'hub') {
      root.innerHTML = renderRoleFocusHub({
        id: 'drv-focus-hub',
        roleTitle: 'Driver Trip Desk',
        meta: `${activeVehPlate} · ${activeLoaded} cyl loaded · Zero cash collection`,
        doNowTitle: 'Active Trip Now',
        doNowItems: drvNowItems,
        emptyText: 'No pending trips right now. You are on standby.',
        heads: [
          {
            key: 'start',
            title: 'Start Trip',
            ico: 'truck',
            badgeText: toStart.length ? `${toStart.length} Ready` : 'None',
            badgeClass: toStart.length ? 'badge-amber' : 'badge-slate',
            meta: '10-point safety check, start odo & gate pass',
          },
          {
            key: 'close',
            title: 'Close Trip',
            ico: 'checkSquare',
            badgeText: toClose.length ? `${toClose.length} Active` : 'None',
            badgeClass: toClose.length ? 'badge-amber' : 'badge-slate',
            meta: 'Closing odo photo, deliveries & rejections',
          },
          {
            key: 'repair',
            title: 'Vehicle Repairs',
            ico: 'wrench',
            meta: 'Log workshop service & repair bills',
          },
        ],
      });

      bindFocusHub(root, {
        onNowClick: (id) => {
          viewMode = 'drill';
          activeTab = id === 'drv-now-close' ? 'close' : 'start';
          sessionStorage.setItem('vitaran_drv_tab', activeTab);
          render();
        },
        onHeadClick: (headKey) => {
          viewMode = 'drill';
          activeTab = headKey;
          sessionStorage.setItem('vitaran_drv_tab', activeTab);
          render();
        },
      });
      return;
    }

    root.innerHTML = `
      ${renderDrilldownBar({
        backLabel: 'All Driver Areas',
        activeTitle: DRV_HEAD_TITLES[activeTab] || 'Driver Trip Desk',
        actionsHtml: `<button type="button" class="btn btn-sm btn-outline" id="btn-drv-add-vehicle">${icon('plus', 14)} <span>Add Vehicle</span></button>`,
      })}

      ${
        activeTab === 'start' && authorizedGatePasses.length
          ? `<div class="card no-print" id="drv-issued-gatepass-card" style="border:2px solid #16a34a;background:#f0fdf4;margin-bottom:12px;">
              <div class="card-header" style="margin-bottom:8px;">
                <div>
                  <h3 class="card-title" style="color:#15803d;">${icon('shield', 18)} <span>Gate Pass Issued — Cleared to Exit Gate</span></h3>
                  <p class="card-subtitle">Show this digital Gate Pass at the Station / Godown Security Gate.</p>
                </div>
                <span class="badge badge-green">GATE PASS ACTIVE ✓</span>
              </div>
              <div style="display:flex;flex-direction:column;gap:8px;">
                ${authorizedGatePasses
                  .map((gp) => {
                    const tot = Number(gp.filled_out_14kg || 0) + Number(gp.filled_out_19kg || 0) + Number(gp.filled_out_5kg || 0);
                    const modeLbl = gp.gate_chk_mode === 'MANAGER_DIRECT_AUTO' ? 'Approved Directly by Manager' : 'Verified Step-by-Step by Supervisor';
                    return `<div class="info-strip" style="background:#fff;border:1px solid #bbf7d0;flex-wrap:wrap;gap:8px;">
                      <div>
                        <div><strong>${escapeHtml(gp.vehicle_reg_no)}</strong> · <strong>${tot} Filled</strong> (14.2:${gp.filled_out_14kg || 0} · 19:${gp.filled_out_19kg || 0} · 5:${gp.filled_out_5kg || 0}) · Odo: <strong>${gp.start_odometer_km} km</strong></div>
                        <div class="calm-muted" style="font-size:12px;">Authorized by <strong>${escapeHtml(gp.gate_out_authorized_name || 'Authorized')}</strong> (${escapeHtml(modeLbl)}) · ${escapeHtml(formatIstDateTime(gp.gate_out_authorized_at))}</div>
                      </div>
                      <button type="button" class="btn btn-sm btn-primary" data-drv-view-gp="${escapeHtml(gp.trip_id)}">${icon('eye', 14)} <span>Show Gate Pass</span></button>
                    </div>`;
                  })
                  .join('')}
              </div>
            </div>`
          : ''
      }

      ${
        activeTab === 'start'
          ? `
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">${icon('shield', 18)} <span>${escapeHtml(t('drv_morning_h'))}</span></h2>
              <p class="card-subtitle">${escapeHtml(t('drv_morning_sub'))}</p>
            </div>
            ${startTrip ? `<span class="badge ${checkedCount === totalChecks ? 'badge-green' : 'badge-amber'}">Pre-Trip (${checkedCount} / ${totalChecks})</span>` : ''}
          </div>

          ${
            !startTrip
              ? `<p style="color:var(--slate-600);">No delivery vehicle waiting at Godown Load Handover right now.</p>
                 ${
                   awaitingGatePass.length
                     ? `<div class="calm-section-div">
                         ${awaitingGatePass
                           .map(
                             (gp) => `<div class="info-strip" style="margin-bottom:8px;">
                               <span><strong>${escapeHtml(gp.vehicle_reg_no)}</strong> · Odo ${gp.start_odometer_km} km · Locations: ${escapeHtml((gp.area_codes || []).map((c) => `Area ${c}`).join(', ') || '—')}</span>
                               <span class="badge badge-amber">Awaiting Manager / Supervisor Gate Pass</span>
                             </div>`
                           )
                           .join('')}
                       </div>`
                     : ''
                 }`
              : `
            ${
              toStart.length > 1
                ? `<div class="pill-group" style="margin-bottom:12px;">
                    ${toStart
                      .map(
                        (tr) => `<button type="button" class="tap-pill ${tr.trip_id === startTrip.trip_id ? 'selected' : ''}" data-start-sel="${escapeHtml(tr.trip_id)}">${icon('truck', 15)} ${escapeHtml(tr.vehicle_reg_no)}</button>`
                      )
                      .join('')}
                  </div>`
                : ''
            }

            <div class="info-strip" style="margin-bottom:12px;">
              <span><strong>${escapeHtml(startTrip.vehicle_reg_no)}</strong> · ${escapeHtml(startTrip.pos_terminal_id || 'POS')}</span>
              <span><strong>${startLoadedTotal} Filled</strong> (14.2:${startTrip.filled_out_14kg} · 19:${startTrip.filled_out_19kg} · 5:${startTrip.filled_out_5kg})</span>
            </div>

            <div class="calm-step-bar no-print">
              <button type="button" class="calm-step-pill ${startStep === 1 ? 'is-active' : checkedCount === totalChecks ? 'is-done' : ''}" data-drv-sstep="1">
                <span>1. Safety Grid (${checkedCount}/${totalChecks})</span>
                <span>${checkedCount === totalChecks ? '✓' : '→'}</span>
              </button>
              <button type="button" class="calm-step-pill ${startStep === 2 ? 'is-active' : ''}" data-drv-sstep="2">
                <span>2. Odo &amp; Load</span>
                <span>→</span>
              </button>
            </div>

            <div style="${startStep === 1 ? '' : 'display:none;'}">
              <div class="check-grid" style="margin-bottom:14px;">
                ${config.preTripChecklist
                  .map((c) => {
                    const meta = CHECK_META[c.key] || { ico: 'check' };
                    const shortText = meta.tKey ? t(meta.tKey) : c.label;
                    const flash = highlightMissing && !checkState[c.key] ? 'missing-flash' : '';
                    return `
                    <div class="check-card ${checkState[c.key] ? 'checked' : ''} ${flash}" data-chk-key="${escapeHtml(c.key)}" title="${escapeHtml(c.std)}">
                      <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                        <span class="glass-icon-btn" style="width:32px;height:32px;">${icon(meta.ico, 16)}</span>
                        <div style="min-width:0;">
                          <div style="font-size:13px;font-weight:700;line-height:1.25;">${escapeHtml(shortText)}</div>
                        </div>
                      </div>
                      <span class="check-badge">${checkState[c.key] ? '✓ OK' : 'TAP'}</span>
                    </div>
                  `;
                  })
                  .join('')}
              </div>
              <button type="button" class="btn btn-primary btn-block driver-touch" id="btn-drv-start-next">
                <span>Continue to Odo &amp; Cylinders (${checkedCount}/${totalChecks}) →</span>
              </button>
            </div>

            <form id="driver-start-form" style="${startStep === 2 ? '' : 'display:none;'}">
              ${renderDriverLoaderVisualHtml({
                id: 'vk-drv-start-loader',
                vehicleReg: startTrip.vehicle_reg_no,
                totalCyl: startLoadedTotal,
                mode: 'load',
              })}
              <div class="grid-2">
                <div class="form-row">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <label class="form-label">${escapeHtml(t('drv_start_odo'))}</label>
                    <button type="button" class="btn btn-sm btn-outline" id="btn-unlock-odo" style="min-height:28px;font-size:11px;">
                      ${escapeHtml(odoOverrideUnlocked ? t('drv_lock_odo') : t('drv_adjust_odo'))}
                    </button>
                  </div>
                  <input class="input" type="number" name="start_odometer_km" id="d-start-odo" value="${chainedStartOdo}" ${!odoOverrideUnlocked && config.antiFraud?.lockStartOdoToLastEnd ? 'readonly' : ''} required />
                </div>

                <div class="form-row">
                  <label class="form-label">${escapeHtml(t('drv_loaded_lbl'))} *</label>
                  <div class="num-stepper">
                    <button type="button" class="step-btn" data-step-target="#d-start-loaded" data-step-delta="-1">${icon('minus', 18)}</button>
                    <input class="input" type="number" min="0" name="driver_loaded_confirmed" id="d-start-loaded" value="${startLoadedTotal}" required />
                    <button type="button" class="step-btn" data-step-target="#d-start-loaded" data-step-delta="1">${icon('plus', 18)}</button>
                  </div>
                  <div class="quick-chips">
                    <button type="button" class="chip-btn" data-set-target="#d-start-loaded" data-set-val="${startLoadedTotal}">✓ All ${startLoadedTotal} OK</button>
                  </div>
                </div>
              </div>

              ${
                odoOverrideUnlocked
                  ? `<div class="form-row">
                      <label class="form-label" style="color:var(--red-700);">Reason for Odometer Difference *</label>
                      <input class="input" name="odo_gap_reason" id="d-odo-gap-reason" required placeholder="Tap reason chip below or type" />
                      <div class="quick-chips">
                        <button type="button" class="chip-btn" data-set-target="#d-odo-gap-reason" data-set-val="Workshop test run">Workshop Test</button>
                        <button type="button" class="chip-btn" data-set-target="#d-odo-gap-reason" data-set-val="Fuel pump detour">Fuel Pump</button>
                        <button type="button" class="chip-btn" data-set-target="#d-odo-gap-reason" data-set-val="Godown yard move">Bay Move</button>
                      </div>
                    </div>`
                  : ''
              }

              <div class="form-row">
                <button type="button" class="btn btn-sm btn-outline" id="btn-toggle-fuel">
                  ${icon('flame', 15)} <span>${escapeHtml(t('drv_fuel_btn'))}</span>
                </button>
              </div>
              ${
                fuelExpanded
                  ? `<div class="grid-2">
                      <div class="form-row">
                        <label class="form-label">Diesel (Litres)</label>
                        <input class="input" type="number" step="0.1" min="0" name="fuel_filled_litres" id="d-fuel-l" value="0" />
                        <div class="quick-chips">
                          ${[10, 20, 30].map((v) => `<button type="button" class="chip-btn" data-set-target="#d-fuel-l" data-set-val="${v}">${v} L</button>`).join('')}
                        </div>
                      </div>
                      <div class="form-row">
                        <label class="form-label">Diesel Cost (₹)</label>
                        <input class="input" type="number" step="1" min="0" name="fuel_cost_inr" id="d-fuel-c" value="0" />
                        <div class="quick-chips">
                          ${[1000, 2000, 3000].map((v) => `<button type="button" class="chip-btn" data-set-target="#d-fuel-c" data-set-val="${v}">₹${v}</button>`).join('')}
                        </div>
                      </div>
                    </div>`
                  : ''
              }

              <div class="form-row">
                <label class="check-card ${startReceiptConfirmed ? 'checked' : ''}" style="min-height:48px;cursor:pointer;">
                  <div style="display:flex;align-items:center;gap:10px;">
                    <input type="checkbox" id="d-start-receipt-chk" ${startReceiptConfirmed ? 'checked' : ''} style="width:20px;height:20px;" />
                    <span><strong>I confirm receipt of all ${startLoadedTotal} cylinders</strong> (14.2kg: ${startTrip.filled_out_14kg}, 19kg: ${startTrip.filled_out_19kg}, 5kg: ${startTrip.filled_out_5kg}) loaded by Godown</span>
                  </div>
                </label>
              </div>

              <div class="form-row">
                <label class="form-label">Select Delivery Locations / Pockets * (${startAreas.length} selected → Forwarded to Manager / Supervisor)</label>
                ${renderZonedPocketPillsHtml(
                  config.areas,
                  startAreas,
                  'data-sarea',
                  startVeh?.default_route_zone || (/4109/.test(startTrip.vehicle_reg_no || '') ? 'WEST' : 'EAST')
                )}
              </div>

              <div class="form-row">
                <label class="form-label">Share Start Odometer Photo * (Verified by Supervisor / Manager)</label>
                <div class="calm-row">
                  <label class="cam-capture-btn" for="d-start-odo-photo" style="flex:1;min-width:200px;">
                    ${icon('camera', 20)}
                    <span>${escapeHtml(startOdoPhotoDataUrl ? `Retake Start Odo (${startOdoPhotoSizeKb} KB)` : 'Capture / Upload Start Odo Photo')}</span>
                  </label>
                  <input style="display:none;" type="file" accept="image/*" capture="environment" id="d-start-odo-photo" />
                  ${
                    api.isDemoMode()
                      ? `<button type="button" class="btn btn-sm btn-outline driver-touch" id="btn-demo-start-odo">Use Sample Odo (Demo)</button>`
                      : ''
                  }
                </div>
                ${
                  startOdoPhotoDataUrl && sanitizeImageSrc(startOdoPhotoDataUrl)
                    ? `<img src="${escapeHtml(sanitizeImageSrc(startOdoPhotoDataUrl))}" class="photo-thumb" style="margin-top:6px;" alt="Start Odometer Photo" />`
                    : ''
                }
              </div>

              <button type="submit" class="btn btn-primary btn-lg btn-block driver-touch">${icon('check', 18)} <span>Confirm Load, Locations &amp; Request Gate Pass → Mgr/Sup</span></button>
            </form>
          `
          }
        </div>
      `
          : activeTab === 'close'
          ? `
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">${icon('check', 19)} <span>${escapeHtml(t('drv_close_h'))}</span></h2>
              <p class="card-subtitle">${escapeHtml(t('drv_close_sub'))}</p>
            </div>
          </div>

          ${
            !closeTrip
              ? `<p style="color:var(--slate-600);">No active started trips waiting to close today.</p>`
              : `
            ${
              toClose.length > 1
                ? `<div class="pill-group" style="margin-bottom:12px;">
                    ${toClose
                      .map(
                        (tr) => `<button type="button" class="tap-pill ${tr.trip_id === closeTrip.trip_id ? 'selected' : ''}" data-close-sel="${escapeHtml(tr.trip_id)}">${icon('truck', 15)} ${escapeHtml(tr.vehicle_reg_no)}</button>`
                      )
                      .join('')}
                  </div>`
                : ''
            }

            <div class="info-strip" style="margin-bottom:12px;">
              <span><strong>${escapeHtml(closeTrip.vehicle_reg_no)}</strong> · ${escapeHtml(t('drv_start_odo'))}: <strong>${closeTrip.start_odometer_km} KM</strong></span>
              <span><strong>${escapeHtml(t('drv_loaded_lbl'))}: ${closeTrip.driver_loaded_confirmed}</strong></span>
            </div>

            <div class="calm-step-bar no-print">
              <button type="button" class="calm-step-pill ${closeStep === 1 ? 'is-active' : ''}" data-drv-cstep="1">
                <span>1. End Odo &amp; Photo</span>
                <span>→</span>
              </button>
              <button type="button" class="calm-step-pill ${closeStep === 2 ? 'is-active' : ''}" data-drv-cstep="2">
                <span>2. Deliveries &amp; Return</span>
                <span>→</span>
              </button>
            </div>

            <form id="driver-close-form">
              <div style="${closeStep === 1 ? '' : 'display:none;'}">
              <div class="grid-2">
                <div class="form-row">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <label class="form-label">${escapeHtml(t('drv_end_odo'))} *</label>
                    <span class="badge badge-navy" id="d-trip-run">${escapeHtml(t('drv_trip_run'))}: 0 km</span>
                  </div>
                  <div class="num-stepper">
                    <button type="button" class="step-btn" data-step-target="#d-end-odo" data-step-delta="-5">−5</button>
                    <input class="input" type="number" min="${closeTrip.start_odometer_km}" name="end_odometer_km" id="d-end-odo" value="${closeTrip.start_odometer_km}" required />
                    <button type="button" class="step-btn" data-step-target="#d-end-odo" data-step-delta="5">+5</button>
                  </div>
                  <div class="quick-chips">
                    ${[15, 25, 35, 50]
                      .map((km) => `<button type="button" class="chip-btn" data-add-odo="${km}">+${km} km</button>`)
                      .join('')}
                  </div>
                </div>

                <div class="form-row">
                  <label class="form-label">${escapeHtml(t('drv_odo_photo_btn'))} ${config.antiFraud?.requireEodOdoPhoto ? '*' : ''}</label>
                  <div class="calm-row">
                    <label class="cam-capture-btn" for="d-odo-photo" style="flex:1;min-width:200px;">
                      ${icon('camera', 22)}
                      <span>${escapeHtml(eodPhotoDataUrl ? t('drv_photo_retake') : t('drv_odo_photo_btn'))}</span>
                    </label>
                    ${
                      api.isDemoMode()
                        ? `<button type="button" class="btn btn-sm btn-outline driver-touch" id="btn-demo-eod-odo">Sample EOD Odo (Demo)</button>`
                        : ''
                    }
                  </div>
                  <input style="display:none;" type="file" accept="image/*" capture="environment" id="d-odo-photo" />
                  ${
                    eodPhotoDataUrl && sanitizeImageSrc(eodPhotoDataUrl)
                      ? `<img src="${escapeHtml(sanitizeImageSrc(eodPhotoDataUrl))}" class="photo-thumb" alt="EOD Odo Watermarked" />
                         <span style="font-size:11px;color:var(--green-700);">Live Camera Watermarked (${eodPhotoSizeKb} KB)</span>`
                      : ''
                  }
                </div>
              </div>

              <details class="vitaran-details">
                <summary>Delivery Pockets Covered (${closeAreas.length} from morning) — Edit</summary>
                <div class="vitaran-details-body">
                  ${renderZonedPocketPillsHtml(
                    config.areas,
                    closeAreas,
                    'data-carea',
                    vehicles.find((v) => v.vehicle_reg_no === closeTrip.vehicle_reg_no)?.default_route_zone ||
                      (/4109/.test(closeTrip.vehicle_reg_no || '') ? 'WEST' : 'EAST')
                  )}
                </div>
              </details>

              <button type="button" class="btn btn-primary btn-block driver-touch" id="btn-drv-close-next" style="margin-bottom:12px;">
                <span>Continue to Deliveries &amp; Return →</span>
              </button>
              </div>

              <div style="${closeStep === 2 ? '' : 'display:none;'}">
              ${renderDriverLoaderVisualHtml({
                id: 'vk-drv-close-loader',
                vehicleReg: closeTrip.vehicle_reg_no,
                totalCyl: closeTrip.driver_loaded_confirmed,
                mode: 'close',
              })}
              <div style="margin-bottom:10px;">
                <button type="button" class="btn btn-sm btn-success" id="btn-drv-all-deliv">
                  ${icon('zap', 15)} <span>${escapeHtml(t('drv_all_deliv_btn', { n: closeTrip.driver_loaded_confirmed }))}</span>
                </button>
              </div>

              <div class="grid-3">
                <div class="form-row">
                  <label class="form-label">${escapeHtml(t('drv_deliv_lbl'))} *</label>
                  <div class="num-stepper">
                    <button type="button" class="step-btn" data-step-target="#d-deliv" data-step-delta="-1">${icon('minus', 18)}</button>
                    <input class="input" type="number" min="0" max="${closeTrip.driver_loaded_confirmed}" name="delivered_count" id="d-deliv" value="${closeTrip.driver_loaded_confirmed}" required />
                    <button type="button" class="step-btn" data-step-target="#d-deliv" data-step-delta="1">${icon('plus', 18)}</button>
                  </div>
                </div>
                <div class="form-row">
                  <label class="form-label">${escapeHtml(t('drv_undeliv_lbl'))}</label>
                  <input class="input" type="number" id="d-undeliv" value="0" readonly />
                </div>
                <div class="form-row">
                  <label class="form-label">${escapeHtml(t('drv_empty_lbl'))} *</label>
                  <div class="num-stepper">
                    <button type="button" class="step-btn" data-step-target="#d-empties" data-step-delta="-1">${icon('minus', 18)}</button>
                    <input class="input" type="number" min="0" name="driver_empty_returned" id="d-empties" value="${closeTrip.driver_loaded_confirmed}" required />
                    <button type="button" class="step-btn" data-step-target="#d-empties" data-step-delta="1">${icon('plus', 18)}</button>
                  </div>
                </div>
              </div>

              <div id="rej-panel" style="display:none;margin-bottom:12px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px;">
                  <strong style="font-size:13px;color:var(--slate-900);">${escapeHtml(t('drv_rej_h', { n: '' }))}</strong>
                  <span class="badge" id="rej-remaining-badge">${escapeHtml(t('drv_rem_badge', { n: 0 }))}</span>
                </div>
                ${config.rejectionReasons
                  .map(
                    (r) => `
                  <div class="stepper-row">
                    <span class="stepper-label">${escapeHtml(r.label)}</span>
                    <div class="stepper-controls">
                      <button type="button" class="step-btn" data-rstep="${escapeHtml(r.key)}" data-delta="-1">−</button>
                      <span class="step-val" id="rval-${escapeHtml(r.key)}">${rejCounts[r.key] || 0}</span>
                      <button type="button" class="step-btn" data-rstep="${escapeHtml(r.key)}" data-delta="1">+</button>
                    </div>
                  </div>
                `
                  )
                  .join('')}
              </div>

              <div id="drv-close-hint" style="display:none;font-size:12.5px;font-weight:700;color:var(--red-700);margin-bottom:8px;"></div>

              <details class="vitaran-details" ${config?.photoMandates?.mandate_driver_logbook_photo || logbookPhotoDataUrl ? 'open' : ''} id="drv-logbook-photo-box">
                <summary>Defective Cylinders &amp; Logbook Photo (${config?.photoMandates?.mandate_driver_logbook_photo ? 'Photo Required *' : 'Optional'})</summary>
                <div class="vitaran-details-body">
                  <div class="form-row" style="max-width:260px;">
                    <label class="form-label">${escapeHtml(t('drv_defect_lbl'))}</label>
                    <div class="num-stepper">
                      <button type="button" class="step-btn" data-step-target="#d-defective" data-step-delta="-1">${icon('minus', 18)}</button>
                      <input class="input" type="number" min="0" name="driver_defective_returned" id="d-defective" value="0" />
                      <button type="button" class="step-btn" data-step-target="#d-defective" data-step-delta="1">${icon('plus', 18)}</button>
                    </div>
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                    <label class="btn btn-sm btn-outline" for="d-logbook-photo" style="cursor:pointer;">
                      ${icon('camera', 15)} <span>${logbookPhotoDataUrl ? `Retake Logbook Photo (${logbookPhotoSizeKb} KB)` : 'Upload / Capture Trip Logbook Photo'}</span>
                    </label>
                    <input style="display:none;" type="file" accept="image/*" capture="environment" id="d-logbook-photo" />
                    ${
                      logbookPhotoDataUrl
                        ? `<button type="button" class="btn btn-sm btn-navy" id="btn-drv-run-ocr">
                            ${icon('zap', 14)} <span>Extract via Free OCR</span>
                          </button>`
                        : ''
                    }
                  </div>
                  ${
                    logbookPhotoDataUrl && sanitizeImageSrc(logbookPhotoDataUrl)
                      ? `<img src="${escapeHtml(sanitizeImageSrc(logbookPhotoDataUrl))}" class="photo-thumb" alt="Driver Trip Logbook" />`
                      : ''
                  }
                  ${
                    drvOcrSummary
                      ? `<div class="alert-banner INFO" style="margin-top:8px;padding:7px 10px;font-size:11.5px;"><div>${escapeHtml(drvOcrSummary)}</div></div>`
                      : ''
                  }
                </div>
              </details>

              <div class="form-row">
                <div class="info-strip" id="drv-return-tally-strip" style="margin-bottom:8px;">
                  <span>Morning Carried (Godown): <strong>${closeTrip.driver_loaded_confirmed}</strong> · Gate Pass: <strong>${closeTrip.gate_out_authorized_at ? `Verified (${escapeHtml(closeTrip.gate_out_authorized_name || 'Management')})` : 'Pending Management'}</strong></span>
                </div>
                <label class="check-card" style="min-height:48px;cursor:pointer;">
                  <div style="display:flex;align-items:center;gap:10px;">
                    <input type="checkbox" id="d-close-return-chk" style="width:20px;height:20px;" />
                    <span><strong>I confirm morning carried &amp; returned counts</strong> — report to Supervisor &amp; Manager</span>
                  </div>
                </label>
              </div>

              <div class="calm-row" style="gap:10px;">
                <button type="button" class="btn btn-outline btn-lg driver-touch" id="btn-drv-close-prev">← Back</button>
                <button type="submit" class="btn btn-success btn-lg driver-touch" style="flex:1;" id="btn-submit-close">
                  ${icon('check', 18)} <span>${escapeHtml(t('drv_close_btn'))}</span>
                </button>
              </div>
              </div>
            </form>
          `
          }
        </div>
      `
          : `
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">${icon('wrench', 19)} <span>${escapeHtml(t('drv_tab_repair'))}</span></h2>
              <p class="card-subtitle">Tap category & chips — zero typing needed.</p>
            </div>
          </div>

          <form id="driver-repair-form">
            <div class="form-row">
              <label class="form-label">Select Vehicle *</label>
              <div class="pill-group">
                ${vehicles
                  .map(
                    (v) => `<button type="button" class="tap-pill ${v.vehicle_reg_no === repairVeh ? 'selected' : ''}" data-rveh="${escapeHtml(v.vehicle_reg_no)}">${icon('truck', 15)} ${escapeHtml(v.vehicle_reg_no)}</button>`
                  )
                  .join('')}
              </div>
            </div>

            <div class="form-row">
              <label class="form-label">Repair Type *</label>
              <div class="pill-group">
                ${['Tyre/Puncture', 'Engine/Oil Service', 'Brakes/Electrical', 'Safety Gear/Arrestor', 'PUC/Insurance Renewal', 'Other']
                  .map(
                    (cat) => `<button type="button" class="tap-pill saffron ${cat === repairCat ? 'selected' : ''}" data-rcat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`
                  )
                  .join('')}
              </div>
            </div>

            <div class="grid-2">
              <div class="form-row"><label class="form-label">Repair Date</label><input class="input" type="date" name="repair_date" value="${today}" required /></div>
              <div class="form-row"><label class="form-label">Odometer KM *</label><input class="input" type="number" min="0" name="odometer_km" value="${vehicles.find((v) => v.vehicle_reg_no === repairVeh)?.last_odometer_km || 0}" required /></div>
            </div>
            <div class="form-row">
              <label class="form-label">Work Done *</label>
              <input class="input" name="description" id="rep-desc-input" value="${escapeHtml(repairDesc)}" required placeholder="Tap chip below or enter brief note" />
              <div class="quick-chips">
                ${config.repairPresets
                  .map((p) => `<button type="button" class="chip-btn" data-rpreset="${escapeHtml(p)}">${escapeHtml(p)}</button>`)
                  .join('')}
              </div>
            </div>
            <div class="grid-3">
              <div class="form-row">
                <label class="form-label">Workshop *</label>
                <input class="input" name="workshop_name" id="rep-shop-in" required placeholder="Shop name" />
                <div class="quick-chips">
                  <button type="button" class="chip-btn" data-set-target="#rep-shop-in" data-set-val="Roadside Puncture Shop">Puncture Shop</button>
                  <button type="button" class="chip-btn" data-set-target="#rep-shop-in" data-set-val="Central Hub Service Garage">Agency Garage</button>
                </div>
              </div>
              <div class="form-row">
                <label class="form-label">Bill No *</label>
                <input class="input" name="bill_no" id="rep-bill-in" required placeholder="Bill No." />
                <div class="quick-chips">
                  <button type="button" class="chip-btn" data-set-target="#rep-bill-in" data-set-val="NO-RECEIPT">UPI / No Receipt</button>
                </div>
              </div>
              <div class="form-row">
                <label class="form-label">Cost (₹) *</label>
                <input class="input" type="number" min="0" step="1" name="cost_inr" id="rep-cost-in" required value="0" />
                <div class="quick-chips">
                  ${[200, 500, 1000, 2000].map((v) => `<button type="button" class="chip-btn" data-set-target="#rep-cost-in" data-set-val="${v}">₹${v}</button>`).join('')}
                </div>
              </div>
            </div>
            <div class="form-row">
              <label class="cam-capture-btn" for="rep-photo-input">
                ${icon('camera', 20)} <span>${escapeHtml(t('drv_rep_photo_btn'))}</span>
              </label>
              <input style="display:none;" type="file" accept="image/*" capture="environment" id="rep-photo-input" />
              ${repairPhotoDataUrl && sanitizeImageSrc(repairPhotoDataUrl) ? `<img src="${escapeHtml(sanitizeImageSrc(repairPhotoDataUrl))}" class="photo-thumb" alt="Repair Bill Preview" />` : ''}
            </div>
            <button type="submit" class="btn btn-primary btn-lg btn-block driver-touch">${icon('check', 17)} <span>${escapeHtml(t('drv_rep_btn'))}</span></button>
          </form>
        </div>
      `
      }
    `;

    root.querySelectorAll('[data-drv-view-gp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gp = trips.find((x) => x.trip_id === btn.getAttribute('data-drv-view-gp'));
        if (!gp) return;
        const html = buildDriverGatePassPrintHtml(config, gp, null);
        openModal(
          `Active Gate Pass — ${gp.vehicle_reg_no}`,
          `<div style="max-height:72vh;overflow:auto;background:#fff;border:1px solid var(--slate-300);border-radius:8px;padding:8px;">${html}</div>`
        );
      });
    });

    root.querySelector('#btn-drv-add-vehicle')?.addEventListener('click', () => {
      openAddVehicleOnboardingModal(user, () => onNavigate('/driver'));
    });

    root.querySelector('#btn-drv-ed-go')?.addEventListener('click', () => {
      openAddVehicleOnboardingModal(user, () => onNavigate('/driver'));
    });

    bindFocusHub(root, {
      onBack: () => {
        viewMode = 'hub';
        sessionStorage.removeItem('vitaran_drv_tab');
        render();
      },
    });
    root.querySelectorAll('[data-dtab]').forEach((b) => {
      b.addEventListener('click', () => {
        activeTab = b.getAttribute('data-dtab');
        sessionStorage.setItem('vitaran_drv_tab', activeTab);
        render();
      });
    });

    root.querySelectorAll('[data-drv-sstep]').forEach((b) => {
      b.addEventListener('click', () => {
        startStep = Number(b.getAttribute('data-drv-sstep')) || 1;
        render();
      });
    });
    root.querySelector('#btn-drv-start-next')?.addEventListener('click', () => {
      startStep = 2;
      render();
    });
    root.querySelectorAll('[data-drv-cstep]').forEach((b) => {
      b.addEventListener('click', () => {
        closeStep = Number(b.getAttribute('data-drv-cstep')) || 1;
        render();
      });
    });
    root.querySelector('#btn-drv-close-next')?.addEventListener('click', () => {
      closeStep = 2;
      render();
    });
    root.querySelector('#btn-drv-close-prev')?.addEventListener('click', () => {
      closeStep = 1;
      render();
    });

    // Generic steppers & 1-tap preset chips
    root.querySelectorAll('[data-step-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const el = root.querySelector(btn.getAttribute('data-step-target'));
        if (!el) return;
        const delta = Number(btn.getAttribute('data-step-delta'));
        const min = el.hasAttribute('min') ? Number(el.getAttribute('min')) : 0;
        const max = el.hasAttribute('max') ? Number(el.getAttribute('max')) : 9999999;
        const nextVal = Math.min(max, Math.max(min, Number(el.value || 0) + delta));
        el.value = nextVal;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });

    root.querySelectorAll('[data-set-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const el = root.querySelector(btn.getAttribute('data-set-target'));
        if (!el) return;
        el.value = btn.getAttribute('data-set-val');
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });

    if (activeTab === 'start' && startTrip) {
      root.querySelectorAll('[data-start-sel]').forEach((b) => {
        b.addEventListener('click', () => {
          selectedStartId = b.getAttribute('data-start-sel');
          startAreas = [];
          startReceiptConfirmed = false;
          startOdoPhotoDataUrl = null;
          startOdoPhotoBlob = null;
          render();
        });
      });
      root.querySelectorAll('[data-sarea]').forEach((b) => {
        b.addEventListener('click', () => {
          const code = Number(b.getAttribute('data-sarea'));
          startAreas = startAreas.includes(code) ? startAreas.filter((x) => x !== code) : [...startAreas, code].sort((a, b) => a - b);
          render();
        });
      });
      root.querySelector('#d-start-loaded')?.addEventListener('input', (e) => {
        updateDriverLoaderVisual(root.querySelector('#vk-drv-start-loader'), e.target.value);
      });
      root.querySelector('#d-start-receipt-chk')?.addEventListener('change', (e) => {
        startReceiptConfirmed = Boolean(e.target.checked);
        render();
      });
      root.querySelector('#d-start-odo-photo')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const compressed = await compressCameraImage(file, `${startTrip.vehicle_reg_no}-START`);
          const safeUri = sanitizeImageSrc(compressed.dataUrl);
          if (!safeUri) throw new Error('Invalid odometer photo URI.');
          startOdoPhotoDataUrl = safeUri;
          startOdoPhotoBlob = compressed.blob;
          startOdoPhotoSizeKb = compressed.sizeKb;
          render();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
      root.querySelector('#btn-demo-start-odo')?.addEventListener('click', () => {
        const curOdo = root.querySelector('#d-start-odo')?.value || chainedStartOdo;
        startOdoPhotoDataUrl = makeDemoOdoSampleDataUrl(`${curOdo} KM (START)`);
        startOdoPhotoSizeKb = 12;
        showToast('Sample Start Odometer photo attached for verification.');
        render();
      });
      root.querySelectorAll('[data-chk-key]').forEach((card) => {
        card.addEventListener('click', () => {
          const k = card.getAttribute('data-chk-key');
          checkState[k] = !checkState[k];
          highlightMissing = false;
          render();
        });
      });
      root.querySelector('#btn-unlock-odo')?.addEventListener('click', () => {
        odoOverrideUnlocked = !odoOverrideUnlocked;
        render();
      });
      root.querySelector('#btn-toggle-fuel')?.addEventListener('click', () => {
        fuelExpanded = !fuelExpanded;
        render();
      });

      root.querySelector('#driver-start-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const firstMissing = config.preTripChecklist.find((c) => !checkState[c.key]);
        if (firstMissing) {
          highlightMissing = true;
          startStep = 1;
          render();
          root.querySelector(`[data-chk-key="${firstMissing.key}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          showToast('Tap all 10 check icons to PASS before starting.', 'err');
          return;
        }
        if (!startReceiptConfirmed) {
          showToast('Tick the checkbox confirming Godown morning cylinder load.', 'err');
          return;
        }
        if (!startAreas.length) {
          showToast('Select at least 1 Delivery Location / Pocket.', 'err');
          return;
        }
        if (!startOdoPhotoDataUrl) {
          showToast('Capture or share Start Odometer photo for Supervisor / Manager verification.', 'err');
          return;
        }
        const fd = new FormData(e.target);
        const startOdo = Number(fd.get('start_odometer_km'));
        const tol = Number(config.antiFraud?.odoGapToleranceKm || 2);
        const odoGap = Math.abs(startOdo - chainedStartOdo) > tol;

        try {
          let startPath = null;
          if (startOdoPhotoBlob || startOdoPhotoDataUrl) {
            const up = await api.uploadPrivateDoc('odo-photos', `odo-start-${startTrip.trip_id}.jpg`, startOdoPhotoBlob || startOdoPhotoDataUrl);
            startPath = up.path;
          }
          await api.submitDriverStartTrip(startTrip.trip_id, {
            pre_trip_checklist: checkState,
            pre_trip_passed: true,
            start_odometer_km: startOdo,
            area_codes: startAreas,
            driver_areas_covered: startAreas,
            driver_receipt_confirmed: true,
            start_odo_photo_data_url: startOdoPhotoDataUrl,
            start_odo_photo_path: startPath,
            odo_gap_flag: odoGap,
            odo_gap_reason: fd.get('odo_gap_reason') || null,
            fuel_filled_litres: fd.get('fuel_filled_litres') || 0,
            fuel_cost_inr: fd.get('fuel_cost_inr') || 0,
            driver_loaded_confirmed: fd.get('driver_loaded_confirmed'),
          });
          const fCost = Number(fd.get('fuel_cost_inr') || 0);
          showToast(
            fCost > 0
              ? `Start details & Odo photo forwarded for Gate Pass (${startTrip.vehicle_reg_no}); ₹${fCost} fuel bill routed to Accounts ✓`
              : `Start details & Odo photo forwarded to Manager/Supervisor for ${startTrip.vehicle_reg_no}!`
          );
          onNavigate('/driver');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    } else if (activeTab === 'close' && closeTrip) {
      root.querySelectorAll('[data-close-sel]').forEach((b) => {
        b.addEventListener('click', () => {
          selectedCloseId = b.getAttribute('data-close-sel');
          closeAreas = [];
          render();
        });
      });
      root.querySelectorAll('[data-carea]').forEach((b) => {
        b.addEventListener('click', () => {
          const c = Number(b.getAttribute('data-carea'));
          closeAreas = closeAreas.includes(c) ? closeAreas.filter((x) => x !== c) : [...closeAreas, c].sort((a, b) => a - b);
          render();
        });
      });

      const endOdoEl = root.querySelector('#d-end-odo');
      const tripRunEl = root.querySelector('#d-trip-run');
      const syncRun = () => {
        const diff = Math.max(0, Number(endOdoEl.value || 0) - Number(closeTrip.start_odometer_km || 0));
        tripRunEl.textContent = `${t('drv_trip_run')}: ${diff} km`;
      };
      endOdoEl.addEventListener('input', syncRun);
      root.querySelectorAll('[data-add-odo]').forEach((b) => {
        b.addEventListener('click', () => {
          endOdoEl.value = Number(closeTrip.start_odometer_km || 0) + Number(b.getAttribute('data-add-odo'));
          syncRun();
        });
      });
      syncRun();

      root.querySelector('#d-odo-photo')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const compressed = await compressCameraImage(file, `${closeTrip.vehicle_reg_no}-EOD`);
          const safeUri = sanitizeImageSrc(compressed.dataUrl);
          if (!safeUri) throw new Error('Invalid compressed image URI.');
          eodPhotoDataUrl = safeUri;
          eodPhotoBlob = compressed.blob;
          eodPhotoSizeKb = compressed.sizeKb;
          render();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
      root.querySelector('#btn-demo-eod-odo')?.addEventListener('click', () => {
        const curEnd = root.querySelector('#d-end-odo')?.value || closeTrip.start_odometer_km;
        eodPhotoDataUrl = makeDemoOdoSampleDataUrl(`${curEnd} KM (END)`);
        eodPhotoSizeKb = 12;
        showToast('Sample EOD Odometer photo attached.');
        render();
      });

      root.querySelector('#d-logbook-photo')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const compressed = await compressCameraImage(file, `${closeTrip.vehicle_reg_no}-LOGBOOK`);
          const safeUri = sanitizeImageSrc(compressed.dataUrl);
          if (!safeUri) throw new Error('Invalid compressed image URI.');
          logbookPhotoDataUrl = safeUri;
          logbookPhotoSizeKb = compressed.sizeKb;
          showToast(`Trip logbook page photo ready (${logbookPhotoSizeKb} KB).`);
          render();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      root.querySelector('#btn-drv-run-ocr')?.addEventListener('click', async () => {
        if (!logbookPhotoDataUrl) return;
        const btn = root.querySelector('#btn-drv-run-ocr');
        if (btn) btn.disabled = true;
        try {
          const ocr = await runFreeTierOcr(logbookPhotoDataUrl, 'DRIVER');
          if (!ocr.matched || !ocr.fields) {
            drvOcrSummary = ocr.rawText || 'No matching trip logbook figures detected — please enter values manually.';
            showToast(drvOcrSummary, 'info');
            render();
            return;
          }
          const f = ocr.fields;
          if (f.end_odometer_km !== null && f.end_odometer_km !== undefined && root.querySelector('#d-end-odo')) {
            root.querySelector('#d-end-odo').value = Math.max(closeTrip.start_odometer_km, Number(f.end_odometer_km));
            syncRun();
          }
          if (f.delivered_count !== null && f.delivered_count !== undefined && root.querySelector('#d-deliv')) {
            root.querySelector('#d-deliv').value = Math.min(closeTrip.driver_loaded_confirmed, Number(f.delivered_count));
          }
          if (f.driver_empty_returned !== null && f.driver_empty_returned !== undefined && root.querySelector('#d-empties')) {
            root.querySelector('#d-empties').value = Number(f.driver_empty_returned);
          }
          if (f.driver_defective_returned !== null && f.driver_defective_returned !== undefined && root.querySelector('#d-defective')) {
            root.querySelector('#d-defective').value = Number(f.driver_defective_returned);
          }
          syncRejectionMath(false);
          drvOcrSummary = `OCR [${ocr.source}]: End ODO=${f.end_odometer_km ?? '—'}, Delivered=${f.delivered_count ?? '—'}, Empty=${f.driver_empty_returned ?? '—'}. Verify before closing trip.`;
          showToast('OCR extracted trip logbook figures — verify before submitting!');
          render();
        } catch (err) {
          showToast(err.message, 'err');
        } finally {
          if (btn) btn.disabled = false;
        }
      });

      const delivInput = root.querySelector('#d-deliv');
      const undelivInput = root.querySelector('#d-undeliv');
      const emptiesInput = root.querySelector('#d-empties');
      const defectiveInput = root.querySelector('#d-defective');
      const rejPanel = root.querySelector('#rej-panel');
      const remBadge = root.querySelector('#rej-remaining-badge');
      const submitBtn = root.querySelector('#btn-submit-close');
      const hintEl = root.querySelector('#drv-close-hint');

      const syncRejectionMath = (autoSyncEmpties = false) => {
        const loaded = Number(closeTrip.driver_loaded_confirmed || 0);
        const deliv = Math.min(loaded, Math.max(0, Number(delivInput.value || 0)));
        updateDriverLoaderVisual(root.querySelector('#vk-drv-close-loader'), deliv);
        const undeliv = loaded - deliv;
        undelivInput.value = undeliv;
        if (autoSyncEmpties) emptiesInput.value = deliv;

        rejPanel.style.display = undeliv > 0 ? 'block' : 'none';
        const sum = Object.values(rejCounts).reduce((a, b) => a + b, 0);
        const rem = undeliv - sum;
        remBadge.textContent = rem === 0 ? 'Matched ✓' : t('drv_rem_badge', { n: rem });
        remBadge.className = `badge ${rem === 0 ? 'badge-green' : 'badge-red'}`;
        submitBtn.disabled = rem !== 0;
        if (rem !== 0) {
          hintEl.style.display = 'block';
          hintEl.textContent = t('drv_close_blocked', { n: Math.abs(rem) });
        } else {
          hintEl.style.display = 'none';
        }
      };

      root.querySelector('#btn-drv-all-deliv')?.addEventListener('click', () => {
        const loaded = Number(closeTrip.driver_loaded_confirmed || 0);
        delivInput.value = loaded;
        emptiesInput.value = loaded;
        defectiveInput.value = 0;
        Object.keys(rejCounts).forEach((k) => {
          rejCounts[k] = 0;
          const span = root.querySelector(`#rval-${k}`);
          if (span) span.textContent = '0';
        });
        syncRejectionMath(true);
      });

      delivInput.addEventListener('input', () => syncRejectionMath(true));
      root.querySelectorAll('[data-rstep]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const key = btn.getAttribute('data-rstep');
          const delta = Number(btn.getAttribute('data-delta'));
          rejCounts[key] = Math.max(0, (rejCounts[key] || 0) + delta);
          root.querySelector(`#rval-${key}`).textContent = rejCounts[key];
          syncRejectionMath(false);
        });
      });
      syncRejectionMath(false);

      root.querySelector('#driver-close-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!eodPhotoDataUrl) {
          showToast('Share EOD Odometer photo for Supervisor / Manager verification.', 'err');
          closeStep = 1;
          render();
          return;
        }
        const returnChk = root.querySelector('#d-close-return-chk')?.checked;
        if (!returnChk) {
          showToast('Tick the checkbox confirming morning carried & returned counts.', 'err');
          return;
        }
        if (config?.photoMandates?.mandate_driver_logbook_photo && !logbookPhotoDataUrl) {
          showToast('Manager Mandate Active: Upload or capture the Driver Trip Logbook Page photo before closing.', 'err');
          return;
        }
        const fd = new FormData(e.target);
        try {
          let path = null;
          if (eodPhotoBlob || eodPhotoDataUrl) {
            const up = await api.uploadPrivateDoc('odo-photos', `odo-${closeTrip.trip_id}.jpg`, eodPhotoBlob || eodPhotoDataUrl);
            path = up.path;
          }
          await api.submitDriverCloseTrip(closeTrip.trip_id, {
            end_odometer_km: fd.get('end_odometer_km'),
            eod_odo_photo_data_url: eodPhotoDataUrl,
            eod_odo_photo_path: path,
            logbook_photo_data_url: logbookPhotoDataUrl,
            driver_areas_covered: closeAreas,
            driver_return_confirmed: true,
            delivered_count: fd.get('delivered_count'),
            undelivered_count: undelivInput.value,
            ...rejCounts,
            driver_empty_returned: fd.get('driver_empty_returned'),
            driver_defective_returned: fd.get('driver_defective_returned'),
          });
          showToast(`Close Trip reported to Supervisor & Manager for ${closeTrip.vehicle_reg_no}!`);
          onNavigate('/driver');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    } else if (activeTab === 'repair') {
      root.querySelectorAll('[data-rveh]').forEach((b) => {
        b.addEventListener('click', () => {
          repairVeh = b.getAttribute('data-rveh');
          render();
        });
      });
      root.querySelectorAll('[data-rcat]').forEach((b) => {
        b.addEventListener('click', () => {
          repairCat = b.getAttribute('data-rcat');
          render();
        });
      });
      root.querySelectorAll('[data-rpreset]').forEach((b) => {
        b.addEventListener('click', () => {
          repairDesc = b.getAttribute('data-rpreset');
          root.querySelector('#rep-desc-input').value = repairDesc;
        });
      });
      root.querySelector('#rep-photo-input')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const compressed = await compressCameraImage(file, `REPAIR-${repairVeh}`);
          const safeUri = sanitizeImageSrc(compressed.dataUrl);
          if (!safeUri) throw new Error('Invalid compressed image URI.');
          repairPhotoDataUrl = safeUri;
          repairPhotoBlob = compressed.blob;
          showToast(`Bill photo compressed (${compressed.sizeKb} KB).`);
          render();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      root.querySelector('#driver-repair-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          let path = null;
          if (repairPhotoBlob || repairPhotoDataUrl) {
            const up = await api.uploadPrivateDoc('repair-bills', `bill-${Date.now()}.jpg`, repairPhotoBlob || repairPhotoDataUrl);
            path = up.path;
          }
          await api.addRepair({
            repair_date: fd.get('repair_date'),
            vehicle_reg_no: repairVeh,
            odometer_km: fd.get('odometer_km'),
            category: repairCat,
            description: fd.get('description'),
            workshop_name: fd.get('workshop_name'),
            bill_no: fd.get('bill_no'),
            cost_inr: fd.get('cost_inr'),
            bill_photo_data_url: repairPhotoDataUrl,
            bill_photo_path: path,
          });
          showToast('Vehicle repair logged & auto-routed to Accounts for cross-verification ✓');
          onNavigate('/driver');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    }
  };

  render();
}
