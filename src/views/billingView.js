// ============================================================================
// /billing — BILLING DESK MODULE (MORNING INVOICE + EVENING TALLY & DSS STAGE 1)
// Tab preserved across saves; 1-tap presets & Evening Auto-Fill
// ============================================================================
import { api } from '../lib/api.js';
import { getActiveViewRole, userHasRole } from '../data/areas.js';
import { daysUntil, escapeHtml, formatInr, formatIstDate, formatIstDateTime, getIstToday, sanitizeImageSrc } from '../lib/crypto.js';
import { compressCameraImage } from '../lib/imageCompress.js';
import { t } from '../lib/i18n.js';
import { showToast } from '../components/layout.js';
import { icon } from '../components/icons.js';
import { bindFocusHub, renderDisclosure, renderDrilldownBar, renderMetricRow, renderPageHeader, renderRoleFocusHub, resolveFocusState } from '../components/flowKit.js';
import { renderSelfEssentialDataBannerHtml } from '../components/essentialDataTracker.js';
import { openAreasEditorModal, renderZonedPocketPillsHtml } from '../components/reportModal.js';
import { renderBillingPadVisualHtml } from '../components/visualKit.js';

export async function renderBillingView(root, user, onNavigate) {
  const [vehicles, staff, trips, config, dss, creditSales, stockEntries, essentialState, stTrainingState] = await Promise.all([
    api.listVehicles(),
    api.listStaff(),
    api.listTrips({ fromDate: getIstToday(), toDate: getIstToday() }),
    api.getConfig(),
    api.getDss(getIstToday()),
    api.listCreditSales(),
    api.listStockEntries('ALL').catch(() => []),
    api.listEssentialDataStatus().catch(() => null),
    api.getSupervisedTrainingState().catch(() => null),
  ]);

  const recentPlantNotices = (stockEntries || [])
    .filter((s) => s.entry_type === 'PLANT_RECEIPT' && !s.billing_acknowledged_at && daysUntil(s.entry_date) >= -2)
    .slice(0, 4);

  const drivers = staff.filter((s) => s.is_active && s.role === 'DRIVER');
  const coDrivers = staff.filter((s) => s.is_active && s.role === 'CO_DRIVER');
  const pendingTallyTrips = trips.filter((tr) => tr.driver_submitted_at && !tr.billing_in_at);
  const pendingCreditSales = creditSales.filter((cs) => cs.status === 'CREDIT_PENDING');
  const clearedCreditSales = creditSales.filter((cs) => cs.status !== 'CREDIT_PENDING');

  const viewRole = getActiveViewRole(user);
  const isBillingClerk = viewRole === 'BILLING_CLERK';
  const isManagerOverride = viewRole === 'OPS_MANAGER';
  const canExecuteBilling = isBillingClerk || isManagerOverride;
  const awaitingBillingCaption = !canExecuteBilling
    ? `<div class="role-gate-note">Awaiting Billing Clerk</div>`
    : isManagerOverride
    ? `<div class="role-gate-note">Billing Clerk primary · Override will be stamped "Recorded by Manager"</div>`
    : '';
  const pendingBillingBadge = !canExecuteBilling
    ? `<span class="badge badge-amber">Pending at Billing Desk</span>`
    : isManagerOverride
    ? `<span class="badge badge-navy">Manager Override Available</span>`
    : '';

  const smartDefaultTab = pendingTallyTrips.length > 0 ? 'evening' : 'morning';
  const initialBillFocus = resolveFocusState('vitaran_bill_tab', ['morning', 'evening', 'credit']);
  let viewMode = initialBillFocus.mode; // 'hub' | 'drill'
  let activeTab = initialBillFocus.activeTab || smartDefaultTab;

  let selectedVeh = vehicles[0]?.vehicle_reg_no || '';
  let selectedAreas = [1, 2];
  let qty14 = 40;
  let qty19 = 0;
  let qty5 = 0;
  let selectedTallyTripId = trips.find((tItem) => tItem.driver_submitted_at && !tItem.billing_in_at)?.trip_id || trips[0]?.trip_id || '';
  let eveningStep = pendingTallyTrips.length > 0 ? 1 : 2;
  let posSlipDataUrl = null;
  let posSlipBlob = null;

  const render = () => {
    const vehObj = vehicles.find((v) => v.vehicle_reg_no === selectedVeh) || vehicles[0];
    const defDriver = drivers.find((d) => d.user_id === vehObj?.default_driver_id) || drivers[0];
    const defCoDriver = coDrivers.find((c) => c.user_id === vehObj?.default_codriver_id) || coDrivers[0];

    const autoSold14 = trips.reduce((s, tr) => s + Math.max(0, Number(tr.filled_out_14kg || 0) - Number(tr.undelivered_count || 0)), 0);
    const autoSold19 = trips.reduce((s, tr) => s + Number(tr.filled_out_19kg || 0), 0);
    const autoSold5 = trips.reduce((s, tr) => s + Number(tr.filled_out_5kg || 0), 0);
    const autoUpi = trips.reduce((s, tr) => s + Number(tr.iocl_upi_inr || 0), 0);
    const autoPos = trips.reduce((s, tr) => s + Number(tr.pos_machine_inr || 0), 0);
    const autoPrepaid = trips.reduce((s, tr) => s + Number(tr.prepaid_online_inr || 0), 0);

    const BILL_HEAD_TITLES = {
      morning: 'Morning SDMS Cash Memos (14.2 kg)',
      evening: t('bill_tab_eve'),
      credit: 'LGS Credit Sales',
    };

    const billNowItems = [];
    if (recentPlantNotices.length) {
      billNowItems.push({
        id: 'bill-now-plant',
        severity: 'warn',
        label: `${recentPlantNotices.length} incoming plant stock notice(s) to acknowledge`,
        meta: isBillingClerk ? 'Align Billing memos & Accounts PAD tallies' : 'Pending at Billing Desk · Awaiting Billing Clerk',
      });
    }
    if (pendingTallyTrips.length) {
      billNowItems.push({
        id: 'bill-now-tally',
        severity: 'warn',
        label: `${pendingTallyTrips.length} returned trip(s) waiting Evening Cashless Tally`,
        meta: isBillingClerk ? 'Verify UPI + POS + Online and submit DSS Stage 1' : 'Pending at Billing Desk · Awaiting Billing Clerk',
      });
    }
    if (!billNowItems.length && !dss?.billing_prepared_at) {
      billNowItems.push({
        id: 'bill-now-morn',
        severity: 'warn',
        label: isBillingClerk ? 'Log Morning SDMS Cash Memos (14.2 kg)' : 'Morning SDMS Cash Memos — Pending at Billing Desk',
        meta: `${trips.length} route(s) logged today · 14.2 kg RSP ₹${config.rspRates.kg14}`,
      });
    }

    if (viewMode === 'hub') {
      root.innerHTML = renderRoleFocusHub({
        id: 'bill-focus-hub',
        roleTitle: 'Billing Desk',
        meta: `${!isBillingClerk ? 'Read-Only Oversight · ' : ''}14.2 kg Domestic RSP ₹${config.rspRates.kg14} · 5 kg ₹${config.rspRates.kg5}`,
        doNowTitle: isBillingClerk ? 'Active Now' : 'Billing Desk Status',
        doNowItems: billNowItems,
        emptyText: 'Morning SDMS cash memos, evening tally, and DSS Stage 1 are up to date.',
        heads: [
          {
            key: 'morning',
            title: 'Morning SDMS Memos',
            ico: 'receipt',
            badgeText: trips.length ? `${trips.length} Logged` : 'Pending',
            badgeClass: trips.length ? 'badge-slate' : 'badge-amber',
            meta: '14.2 kg domestic cash memos printed per route',
          },
          {
            key: 'evening',
            title: 'Evening Tally & DSS',
            ico: 'calculator',
            badgeText: pendingTallyTrips.length ? `${pendingTallyTrips.length} Due` : dss?.billing_prepared_at ? 'Sent' : 'Pending',
            badgeClass: pendingTallyTrips.length || !dss?.billing_prepared_at ? 'badge-amber' : 'badge-green',
            meta: 'Cashless UPI/POS reconciliation & Stage 1 DSS',
          },
          {
            key: 'credit',
            title: 'LGS Credit Sales',
            ico: 'clock',
            badgeText: pendingCreditSales.length ? `${pendingCreditSales.length} Pending` : 'Clear',
            badgeClass: pendingCreditSales.length ? 'badge-amber' : 'badge-slate',
            meta: '5-day credit settlement SLA tracker',
          },
        ],
      });

      bindFocusHub(root, {
        onNowClick: (id) => {
          viewMode = 'drill';
          activeTab = id === 'bill-now-tally' ? 'evening' : 'morning';
          sessionStorage.setItem('vitaran_bill_tab', activeTab);
          render();
        },
        onHeadClick: (headKey) => {
          viewMode = 'drill';
          activeTab = headKey;
          sessionStorage.setItem('vitaran_bill_tab', activeTab);
          render();
        },
      });
      return;
    }

    root.innerHTML = `
      ${renderDrilldownBar({
        backLabel: 'All Billing Areas',
        activeTitle: BILL_HEAD_TITLES[activeTab] || 'Billing Desk',
      })}

      ${
        activeTab === 'morning' && recentPlantNotices.length
          ? renderDisclosure({
              id: 'billing-plant-stock-notice',
              summary: `Incoming Stock Notice from Godown (${recentPlantNotices.length} Unacknowledged)`,
              count: `${recentPlantNotices.length} New`,
              badgeClass: 'badge-amber',
              open: false,
              bodyHtml: `
                <p class="calm-muted" style="margin:0 0 8px;">Godown logged Plant Truck receipt(s) today — acknowledge Stock In so Billing dispatch &amp; Accounts PAD tallies align.</p>
                <div class="table-wrap">
                  <table class="table">
                    <thead><tr><th>Date &amp; Truck / Challan</th><th>Filled Stock Added</th><th>Payment Mode</th><th>Action</th></tr></thead>
                    <tbody>
                      ${recentPlantNotices
                        .map(
                          (s) => `<tr>
                            <td><strong>${formatIstDate(s.entry_date)}</strong> · ${escapeHtml(s.plant_truck_no || 'Plant Truck')}<div class="calm-muted">${escapeHtml(s.challan_no || '—')} · by ${escapeHtml(s.entered_by_name || 'Godown')}</div></td>
                            <td><strong>+${Number(s.filled_14kg || 0)}</strong>×14.2kg${Number(s.filled_5kg || 0) > 0 ? ` · +${Number(s.filled_5kg)}×5kg` : ''}</td>
                            <td><span class="badge ${s.payment_status === 'PAID_PAD' ? 'badge-navy' : 'badge-slate'}">${escapeHtml(s.payment_status || 'PAID')}</span>${Number(s.invoice_amount_inr || 0) > 0 ? ` · ${formatInr(s.invoice_amount_inr)}` : ''}</td>
                            <td>
                              <button type="button" class="btn btn-sm btn-primary" data-ack-plant-stk="${escapeHtml(s.entry_id)}" ${!canExecuteBilling ? 'disabled' : ''}>${isManagerOverride ? 'Acknowledge (Recorded by Manager) ✓' : 'Acknowledge Stock In ✓'}</button>
                              ${awaitingBillingCaption}
                            </td>
                          </tr>`
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
              `,
            })
          : ''
      }

      ${
        activeTab === 'morning'
          ? `
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">${icon('receipt', 17)} <span>Morning SDMS Cash Memos (14.2 kg)</span></h2>
              <p class="card-subtitle">Select 3-wheeler &amp; cylinder count.</p>
            </div>
            <div class="calm-row">
              ${pendingBillingBadge}
              <span class="badge badge-navy">14.2 kg RSP: ₹${config.rspRates.kg14}</span>
            </div>
          </div>

          <form id="billing-morning-form">
            ${renderBillingPadVisualHtml({
              id: 'vk-bill-morn-pad',
              mode: 'morning',
              qty14,
              qty5,
              rsp14: config.rspRates.kg14,
              rsp5: config.rspRates.kg5,
            })}
            <div class="form-row">
              <label class="form-label">1. Delivery Vehicle *</label>
              <div class="pill-group">
                ${vehicles
                  .map(
                    (v) => `
                  <button type="button" class="tap-pill ${v.vehicle_reg_no === selectedVeh ? 'selected' : ''}" data-bveh="${escapeHtml(v.vehicle_reg_no)}" ${!canExecuteBilling ? 'disabled' : ''}>
                    ${icon('truck', 15)} ${escapeHtml(v.vehicle_reg_no)} (${escapeHtml(v.default_pos_id || 'POS')})
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>

            <details class="vitaran-details">
              <summary>Crew &amp; POS (Auto-filled): ${escapeHtml(defDriver?.full_name || '—')} · ${escapeHtml(defCoDriver?.full_name || '—')} · ${escapeHtml(vehObj?.default_pos_id || 'POS-01')} — Edit</summary>
              <div class="vitaran-details-body">
                <div class="grid-3">
                  <div class="form-row" style="margin-bottom:0;">
                    <label class="form-label">Driver</label>
                    <select class="input" name="driver_id" ${!canExecuteBilling ? 'disabled' : ''}>
                      ${drivers
                        .map(
                          (d) => `<option value="${escapeHtml(d.user_id)}" ${d.user_id === defDriver?.user_id ? 'selected' : ''}>${escapeHtml(d.full_name)}</option>`
                        )
                        .join('')}
                    </select>
                  </div>
                  <div class="form-row" style="margin-bottom:0;">
                    <label class="form-label">Co-Driver</label>
                    <select class="input" name="co_driver_id" ${!canExecuteBilling ? 'disabled' : ''}>
                      ${coDrivers
                        .map(
                          (c) => `<option value="${escapeHtml(c.user_id)}" ${c.user_id === defCoDriver?.user_id ? 'selected' : ''}>${escapeHtml(c.full_name)}</option>`
                        )
                        .join('')}
                    </select>
                  </div>
                  <div class="form-row" style="margin-bottom:0;">
                    <label class="form-label">POS Terminal ID *</label>
                    <input class="input" name="pos_terminal_id" required value="${escapeHtml(vehObj?.default_pos_id || 'POS-01')}" ${!canExecuteBilling ? 'disabled' : ''} />
                  </div>
                </div>
              </div>
            </details>

            <div class="form-row">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                <label class="form-label" style="margin:0;">2. Delivery Pockets (East / West)</label>
                ${
                  getActiveViewRole(user) !== 'SUPERADMIN' && userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'])
                    ? `<button type="button" class="btn btn-sm btn-outline" id="btn-bill-edit-pockets">${icon('settings', 13)} <span>Edit Pockets</span></button>`
                    : ''
                }
              </div>
              ${renderZonedPocketPillsHtml(config.areas, selectedAreas, 'data-barea', vehObj?.default_route_zone || (/4109/.test(vehObj?.vehicle_reg_no || '') ? 'WEST' : 'EAST'))}
            </div>

            <div class="form-row">
              <label class="form-label">3. SDMS Cash Memos Printed — 14.2 kg Domestic *</label>
              <input class="input" type="number" min="0" name="invoice_issued_14kg" id="b-qty-14" value="${qty14}" ${!canExecuteBilling ? 'disabled' : ''} />
              <div class="quick-chips">
                ${[0, 20, 30, 40, 50].map((n) => `<button type="button" class="chip-btn" data-qset14="${n}" ${!canExecuteBilling ? 'disabled' : ''}>${n}</button>`).join('')}
              </div>
            </div>

            <input type="hidden" name="invoice_issued_19kg" id="b-qty-19" value="0" />

            <details class="vitaran-details" ${qty5 > 0 ? 'open' : ''}>
              <summary>Optional 5 kg Counter Sales (Usually 0${qty5 > 0 ? ` · ${qty5}` : ''})</summary>
              <div class="vitaran-details-body">
                <div class="form-row" style="margin-bottom:0;">
                  <label class="form-label">5 kg FTL Counter Sales (RSP ₹${config.rspRates.kg5})</label>
                  <input class="input" type="number" min="0" name="invoice_issued_5kg" id="b-qty-5" value="${qty5}" ${!canExecuteBilling ? 'disabled' : ''} />
                </div>
              </div>
            </details>

            <div class="info-strip" style="margin-bottom:12px;">
              <span>Expected Memo Value (at Agency Head RSP)</span>
              <strong id="b-expected-val" style="font-size:16px;">—</strong>
            </div>

            <button type="submit" class="btn btn-primary btn-block" ${!canExecuteBilling ? 'disabled' : ''}>${icon('check', 17)} <span>${!canExecuteBilling ? 'Pending at Billing Desk — Log SDMS Cash Memos' : isManagerOverride ? 'Log SDMS Cash Memos (Recorded by Manager)' : 'Log SDMS Cash Memos for Route'}</span></button>
            ${awaitingBillingCaption}
          </form>
        </div>

        <details class="vitaran-details" ${trips.length > 0 && trips.every((tr) => tr.godown_out_at) ? '' : 'open'}>
          <summary>Morning SDMS Cash Memos Logged Today (${trips.length})</summary>
          <div class="vitaran-details-body">
            <div class="table-wrap">
              <table class="table">
                <thead><tr><th>Vehicle &amp; POS</th><th>Driver</th><th>14.2 kg Memos</th><th>Expected ₹</th><th>Status</th></tr></thead>
                <tbody>
                  ${
                    trips.length
                      ? trips
                          .map(
                            (tr) => `
                        <tr>
                          <td><strong>${escapeHtml(tr.vehicle_reg_no)}</strong><div style="font-size:11px;color:var(--slate-500);">${escapeHtml(tr.pos_terminal_id || 'POS')}</div></td>
                          <td>${escapeHtml(tr.driver_name)}</td>
                          <td><strong>${tr.invoice_issued_14kg}</strong>${Number(tr.invoice_issued_5kg || 0) > 0 ? ` + ${tr.invoice_issued_5kg} (5kg)` : ''}</td>
                          <td>${formatInr(tr.expected_invoice_value_inr)}</td>
                          <td>${tr.godown_out_at ? `<span class="badge badge-green">Godown Loaded</span>` : `<span class="badge badge-amber">Awaiting Godown</span>`}</td>
                        </tr>
                      `
                          )
                          .join('')
                      : `<tr><td colspan="5" style="color:var(--slate-500);">No morning invoices issued yet today.</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>
        </details>
      `
          : activeTab === 'evening'
          ? `
        <div class="calm-step-bar no-print">
          <button type="button" class="calm-step-pill ${eveningStep === 1 ? 'is-active' : pendingTallyTrips.length === 0 && trips.length > 0 ? 'is-done' : ''}" data-bill-estep="1">
            <span>Step 1: Vehicle Payment Tally (${trips.length - pendingTallyTrips.length}/${trips.length})</span>
            <span>${pendingTallyTrips.length === 0 && trips.length > 0 ? '✓' : '→'}</span>
          </button>
          <button type="button" class="calm-step-pill ${eveningStep === 2 ? 'is-active' : dss?.billing_prepared_at ? 'is-done' : ''}" data-bill-estep="2">
            <span>Step 2: DSS Stage 1 → Accounts</span>
            <span>${dss?.billing_prepared_at ? '✓' : '→'}</span>
          </button>
        </div>

        ${renderBillingPadVisualHtml({
          id: 'vk-bill-eve-pad',
          mode: 'evening',
          upi: autoUpi,
          pos: autoPos,
          prepaid: autoPrepaid,
        })}

        <div class="card" style="${eveningStep === 1 ? '' : 'display:none;'}">
          <div class="card-header">
            <div>
              <h2 class="card-title">${icon('calculator', 17)} <span>Step 1: Evening Vehicle Payment Tally</span></h2>
              <p class="card-subtitle">UPI / POS / Prepaid tally · ₹0 Cash.</p>
            </div>
            <div class="calm-row">
              <span class="badge badge-navy">100% Cashless</span>
              <button type="button" class="btn btn-sm btn-outline" data-bill-estep="2">Go to Step 2: DSS →</button>
            </div>
          </div>

          <div class="form-row">
            <div class="pill-group">
              ${trips
                .map(
                  (tr) => `
                <button type="button" class="tap-pill ${tr.trip_id === selectedTallyTripId ? 'selected' : ''}" data-btrip="${escapeHtml(tr.trip_id)}">
                  ${icon('truck', 14)} ${escapeHtml(tr.vehicle_reg_no)} • ${tr.billing_in_at ? 'TALLIED ✓' : 'PENDING'}
                </button>
              `
                )
                .join('')}
            </div>
          </div>

          ${(() => {
            const tr = trips.find((tItem) => tItem.trip_id === selectedTallyTripId);
            if (!tr) return '<p style="color:var(--slate-500);margin:0;">No trips found for today.</p>';
            return `
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
                <button type="button" class="btn btn-sm btn-success" id="btn-bill-autofill">
                  ${icon('zap', 15)} <span>${escapeHtml(t('bill_autofill_btn'))}</span>
                </button>
                <button type="button" class="btn btn-sm btn-outline" id="btn-bill-fill-digital">
                  ${icon('calculator', 15)} <span>${escapeHtml(t('bill_fill_digital'))}</span>
                </button>
              </div>
              <div class="info-strip" style="margin-bottom:12px;">
                <span>Godown Undelivered: <strong>${tr.godown_undelivered_filled_returned ?? 'Pending'}</strong> · Driver Undelivered: <strong>${tr.undelivered_count ?? 'Pending'}</strong></span>
                <span>Issued Gross: <strong>${formatInr(tr.expected_invoice_value_inr)}</strong></span>
              </div>
              <form id="billing-tally-form">
                <div class="grid-3">
                  <div class="form-row">
                    <label class="form-label">Returned Invoices *</label>
                    <input class="input" type="number" min="0" name="billing_returned_invoices" id="bt-ret" value="${tr.billing_returned_invoices ?? tr.undelivered_count ?? 0}" required />
                  </div>
                  <div class="form-row">
                    <label class="form-label">Agency UPI (₹) *</label>
                    <input class="input" type="number" step="0.01" min="0" name="iocl_upi_inr" id="bt-upi" value="${tr.iocl_upi_inr || 0}" required />
                  </div>
                  <div class="form-row">
                    <label class="form-label">POS Machine (₹) *</label>
                    <input class="input" type="number" step="0.01" min="0" name="pos_machine_inr" id="bt-pos" value="${tr.pos_machine_inr || 0}" required />
                  </div>
                  <div class="form-row">
                    <label class="form-label">Prepaid / SDMS Online (₹)</label>
                    <input class="input" type="number" step="0.01" min="0" name="prepaid_online_inr" id="bt-pre" value="${tr.prepaid_online_inr || 0}" />
                  </div>
                  <div class="form-row">
                    <label class="form-label">POS Slip Photo (Optional)</label>
                    <label class="cam-capture-btn" style="min-height:44px;" for="bt-pos-photo">
                      ${icon('camera', 17)} <span>Snap POS Batch Slip</span>
                    </label>
                    <input style="display:none;" type="file" accept="image/*" capture="environment" id="bt-pos-photo" />
                    ${posSlipDataUrl && sanitizeImageSrc(posSlipDataUrl) ? `<img src="${escapeHtml(sanitizeImageSrc(posSlipDataUrl))}" class="photo-thumb" alt="POS Batch" />` : ''}
                  </div>
                </div>
                <div class="kpi-box" style="margin-bottom:12px;" id="bt-variance-box"></div>
                <button type="submit" class="btn btn-navy btn-block" ${!canExecuteBilling ? 'disabled' : ''}>${icon('check', 17)} <span>${!canExecuteBilling ? 'Pending at Billing Desk — Save Evening Tally' : isManagerOverride ? 'Save Evening Tally (Recorded by Manager)' : escapeHtml(t('bill_tally_btn'))}</span></button>
                ${awaitingBillingCaption}
              </form>
            `;
          })()}
        </div>

        <div class="card" style="${eveningStep === 2 ? '' : 'display:none;'}">
          <div class="card-header">
            <div>
              <h3 class="card-title">Step 2: Daily Sales Summary (DSS) — Stage 1</h3>
              <p class="card-subtitle">Auto-pulls tallied trips; authenticate to route to Accounts.</p>
            </div>
            <div class="calm-row">
              <button type="button" class="btn btn-sm btn-outline" data-bill-estep="1">← Step 1: Tally</button>
              ${!dss?.is_locked ? `<button type="button" class="btn btn-sm btn-outline" id="btn-pull-dss">${icon('refresh', 14)} Pull Latest Trips</button>` : ''}
              ${
                dss?.is_locked
                  ? `<span class="badge badge-green">LOCKED</span>`
                  : dss?.accounts_verified_at
                  ? `<span class="badge badge-navy">VERIFIED BY ACCTS</span>`
                  : dss?.billing_prepared_at
                  ? `<span class="badge badge-amber">SENT TO ACCTS</span>`
                  : `<span class="badge badge-slate">DRAFT</span>`
              }
            </div>
          </div>

          <form id="dss-stage1-form">
            <input type="hidden" name="sold_19kg" id="dss-19" value="0" />
            <div class="grid-3">
              <div class="form-row"><label class="form-label">14.2 kg Sold</label><input class="input" type="number" name="sold_14kg" id="dss-14" value="${dss?.sold_14kg ?? autoSold14}" ${dss?.is_locked || !canExecuteBilling ? 'disabled' : ''} /></div>
              <div class="form-row"><label class="form-label">5 kg Sold (Usually 0)</label><input class="input" type="number" name="sold_5kg" id="dss-5" value="${dss?.sold_5kg ?? autoSold5}" ${dss?.is_locked || !canExecuteBilling ? 'disabled' : ''} /></div>
              <div class="form-row"><label class="form-label">Gross Sales ₹</label><input class="input" type="number" step="0.01" name="gross_sales_inr" id="dss-gross" value="${dss?.gross_sales_inr ?? 0}" ${dss?.is_locked || !canExecuteBilling ? 'disabled' : ''} /></div>
              <div class="form-row"><label class="form-label">Total IOCL UPI ₹</label><input class="input" type="number" step="0.01" name="iocl_upi_total_inr" id="dss-upi" value="${dss?.iocl_upi_total_inr ?? autoUpi}" ${dss?.is_locked || !canExecuteBilling ? 'disabled' : ''} /></div>
              <div class="form-row"><label class="form-label">Total POS ₹</label><input class="input" type="number" step="0.01" name="pos_total_inr" id="dss-pos" value="${dss?.pos_total_inr ?? autoPos}" ${dss?.is_locked || !canExecuteBilling ? 'disabled' : ''} /></div>
            </div>
            <details class="vitaran-details" ${dss?.unmatched_txn_count > 0 ? 'open' : ''}>
              <summary>Accessories, Prepaid &amp; POS Batch Recon Details (Optional)</summary>
              <div class="vitaran-details-body">
                <div class="grid-3">
                  <div class="form-row"><label class="form-label">Prepaid Online ₹</label><input class="input" type="number" step="0.01" name="prepaid_total_inr" id="dss-pre" value="${dss?.prepaid_total_inr ?? autoPrepaid}" ${dss?.is_locked ? 'disabled' : ''} /></div>
                  <div class="form-row"><label class="form-label">PR Issued</label><input class="input" type="number" name="pr_issued" id="dss-pr" value="${dss?.pr_issued ?? 0}" ${dss?.is_locked ? 'disabled' : ''} /></div>
                  <div class="form-row"><label class="form-label">Suraksha Hoses</label><input class="input" type="number" name="suraksha_hose_issued" id="dss-hose" value="${dss?.suraksha_hose_issued ?? 0}" ${dss?.is_locked ? 'disabled' : ''} /></div>
                  <div class="form-row"><label class="form-label">Website Online Sales (₹)</label><input class="input" type="number" step="0.01" min="0" name="website_sales_inr" id="dss-web" value="${dss?.website_sales_inr ?? autoPrepaid + autoUpi}" ${dss?.is_locked ? 'disabled' : ''} /></div>
                  <div class="form-row"><label class="form-label">Counter POS Only Sales (₹)</label><input class="input" type="number" step="0.01" min="0" name="counter_pos_sales_inr" id="dss-ctr-pos" value="${dss?.counter_pos_sales_inr ?? autoPos}" ${dss?.is_locked ? 'disabled' : ''} /></div>
                  <div class="form-row"><label class="form-label">POS Batch Ref No</label><input class="input" name="pos_batch_ref" value="${escapeHtml(dss?.pos_batch_ref || '')}" placeholder="e.g. BATCH-001" ${dss?.is_locked ? 'disabled' : ''} /></div>
                  <div class="form-row">
                    <label class="form-label">Payment Recon Status</label>
                    <select class="input" name="payment_recon_status" ${dss?.is_locked ? 'disabled' : ''}>
                      <option value="PAID_CONFIRMED" ${(dss?.payment_recon_status || 'PAID_CONFIRMED') === 'PAID_CONFIRMED' ? 'selected' : ''}>PAID_CONFIRMED</option>
                      <option value="PENDING_SETTLEMENT" ${dss?.payment_recon_status === 'PENDING_SETTLEMENT' ? 'selected' : ''}>PENDING_SETTLEMENT</option>
                      <option value="FAILED_REVERSED_FLAGGED" ${dss?.payment_recon_status === 'FAILED_REVERSED_FLAGGED' ? 'selected' : ''}>FAILED / REVERSED</option>
                    </select>
                  </div>
                  <div class="form-row"><label class="form-label">Unmatched Txns</label><input class="input" type="number" min="0" name="unmatched_txn_count" value="${dss?.unmatched_txn_count ?? 0}" ${dss?.is_locked ? 'disabled' : ''} /></div>
                  <div class="form-row"><label class="form-label">Billing Notes</label><input class="input" name="remarks" value="${escapeHtml(dss?.remarks || '')}" ${dss?.is_locked ? 'disabled' : ''} placeholder="Batch notes" /></div>
                </div>
              </div>
            </details>
            <div class="kpi-box" style="margin-bottom:12px;" id="dss-var-preview"></div>
            <button type="submit" class="btn btn-primary btn-block" ${dss?.is_locked || !canExecuteBilling ? 'disabled' : ''}>
              ${icon('check', 17)} <span>${!canExecuteBilling ? 'Pending at Billing Desk — Submit DSS Stage 1' : isManagerOverride ? 'Submit DSS Stage 1 (Recorded by Manager)' : escapeHtml(t('bill_dss_btn'))}</span>
            </button>
            ${awaitingBillingCaption}
          </form>
          ${dss?.billing_prepared_at ? `<div style="margin-top:8px;font-size:12px;">Stage 1: <strong>${escapeHtml(dss.billing_prepared_name)}</strong> at ${formatIstDateTime(dss.billing_prepared_at)}</div>` : ''}
        </div>
      `
          : `
        <div class="card" id="credit-sale-lgs-card">
          <div class="card-header">
            <div>
              <h3 class="card-title">${icon('alert', 17)} <span>LGS Institutional Credit Sales (5-Day Settlement SLA)</span></h3>
              <p class="card-subtitle">Dispatches to LGS / Mess / Canteen must be cleared by Accounts within 5 days.</p>
            </div>
            <span class="badge ${pendingCreditSales.length ? 'badge-amber' : 'badge-green'}">${pendingCreditSales.length} Pending</span>
          </div>
          ${renderDisclosure({
            id: 'bill-new-credit-disclosure',
            summary: '+ Log New LGS Institutional Credit / Truckload (5-Day SLA)',
            open: false,
            bodyHtml: `<form id="credit-sale-form">
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;align-items:center;">
                <button type="button" class="chip-btn" id="btn-bill-lgs-truckload">1-Tap Preset: Full Truckload to LGS (180 × 14.2kg)</button>
                <label style="display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;cursor:pointer;">
                  <input type="checkbox" name="is_truckload" id="cs-is-truckload" /> Full Truckload Dispatch
                </label>
              </div>
              <div class="grid-3">
                <div class="form-row"><label class="form-label">Buyer / LGS Unit *</label><input class="input" name="party_name" id="cs-party" placeholder="e.g. Hostel Mess & Canteen" required /></div>
                <div class="form-row">
                  <label class="form-label">Category</label>
                  <select class="input" name="destination_type" id="cs-dest">
                    <option value="LGS">LGS</option>
                    <option value="MESS">Mess</option>
                    <option value="CANTEEN">Canteen</option>
                    <option value="INSTITUTIONAL">Institutional</option>
                  </select>
                </div>
                <div class="form-row"><label class="form-label">Dispatch Date *</label><input class="input" type="date" name="sale_date" value="${getIstToday()}" required /></div>
                <div class="form-row"><label class="form-label">14.2 kg Qty</label><input class="input" type="number" min="0" name="cylinders_14kg" id="cs-14" value="10" ${!canExecuteBilling ? 'disabled' : ''} /></div>
                <input type="hidden" name="cylinders_19kg" id="cs-19" value="0" />
                <div class="form-row"><label class="form-label">5 kg Qty (Usually 0)</label><input class="input" type="number" min="0" name="cylinders_5kg" id="cs-5" value="0" ${!canExecuteBilling ? 'disabled' : ''} /></div>
                <div class="form-row"><label class="form-label">Invoice Amount (₹) *</label><input class="input" type="number" step="0.01" min="1" name="amount_inr" id="cs-amt" value="${(10 * config.rspRates.kg14).toFixed(2)}" required ${!canExecuteBilling ? 'disabled' : ''} /></div>
                <div class="form-row"><label class="form-label">Truck / Challan Ref</label><input class="input" name="vehicle_or_challan_ref" id="cs-veh-ref" placeholder="Truck No / Challan Ref" ${!canExecuteBilling ? 'disabled' : ''} /></div>
                <div class="form-row"><label class="form-label">Credit Remarks</label><input class="input" name="remarks" placeholder="Challan reference / clearing schedule" ${!canExecuteBilling ? 'disabled' : ''} /></div>
              </div>
              <button type="submit" class="btn btn-primary" ${!canExecuteBilling ? 'disabled' : ''}>${icon('check', 15)} <span>${!canExecuteBilling ? 'Pending at Billing Desk — Log Credit Sale' : isManagerOverride ? 'Log Credit Sale (Recorded by Manager)' : 'Log LGS Credit Sale (Daily Reminder Starts)'}</span></button>
              ${awaitingBillingCaption}
            </form>`,
          })}
          <div class="table-wrap" style="margin-bottom:10px;">
            <table class="table">
              <thead><tr><th>Date &amp; Party</th><th>Qty (14.2/19/5)</th><th>Amount ₹</th><th>5-Day Due Date</th></tr></thead>
              <tbody>
                ${
                  pendingCreditSales.length
                    ? pendingCreditSales
                        .map((cs) => {
                          const rem = daysUntil(cs.due_date);
                          const isOv = rem !== null && rem < 0;
                          return `<tr>
                            <td><strong>${escapeHtml(cs.party_name)}</strong> (${escapeHtml(cs.destination_type)})<div style="font-size:11px;color:var(--slate-500);">${formatIstDate(cs.sale_date)}</div></td>
                            <td>${cs.cylinders_14kg} / ${cs.cylinders_19kg} / ${cs.cylinders_5kg}</td>
                            <td><strong>${formatInr(cs.amount_inr)}</strong></td>
                            <td>${isOv ? `<span class="badge badge-red">OVERDUE &gt;5D (${Math.abs(rem)}d)</span>` : `<span class="badge badge-amber">Due ${formatIstDate(cs.due_date)}${rem !== null ? ` (${rem}d left)` : ''}</span>`}</td>
                          </tr>`;
                        })
                        .join('')
                    : `<tr><td colspan="4" style="color:var(--green-700);">No pending LGS credit sales ✓</td></tr>`
                }
              </tbody>
            </table>
          </div>
          ${
            clearedCreditSales.length
              ? `<details class="vitaran-details" style="margin-bottom:0;">
                  <summary>Cleared LGS Credit Sales (${clearedCreditSales.length})</summary>
                  <div class="vitaran-details-body">
                    <div class="table-wrap">
                      <table class="table">
                        <thead><tr><th>Date &amp; Party</th><th>Qty</th><th>Amount ₹</th><th>Cleared</th></tr></thead>
                        <tbody>
                          ${clearedCreditSales
                            .map(
                              (cs) => `<tr>
                                <td><strong>${escapeHtml(cs.party_name)}</strong> (${formatIstDate(cs.sale_date)})</td>
                                <td>${cs.cylinders_14kg}/${cs.cylinders_19kg}/${cs.cylinders_5kg}</td>
                                <td>${formatInr(cs.amount_inr)}</td>
                                <td><span class="badge badge-green">CLEARED (${escapeHtml(cs.payment_ref || 'UTR')})</span></td>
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
        </div>
      `
      }
    `;

    root.querySelectorAll('[data-bill-estep]').forEach((b) => {
      b.addEventListener('click', () => {
        eveningStep = Number(b.getAttribute('data-bill-estep')) || 1;
        render();
      });
    });

    root.querySelector('#btn-bill-open-training')?.addEventListener('click', () => {
      sessionStorage.setItem('vitaran_trn_tab', 'supervised');
      onNavigate('/training');
    });

    bindFocusHub(root, {
      onBack: () => {
        viewMode = 'hub';
        sessionStorage.removeItem('vitaran_bill_tab');
        render();
      },
    });
    root.querySelectorAll('[data-btab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-btab');
        sessionStorage.setItem('vitaran_bill_tab', activeTab);
        render();
      });
    });

    if (activeTab === 'morning') {
      const q14 = root.querySelector('#b-qty-14');
      const q19 = root.querySelector('#b-qty-19');
      const q5 = root.querySelector('#b-qty-5');
      const valBox = root.querySelector('#b-expected-val');

      const updateVal = () => {
        qty14 = Number(q14.value || 0);
        qty19 = Number(q19.value || 0);
        qty5 = Number(q5.value || 0);
        const totalAmt = formatInr(qty14 * config.rspRates.kg14 + qty19 * config.rspRates.kg19 + qty5 * config.rspRates.kg5);
        valBox.textContent = totalAmt;
        const pad = root.querySelector('#vk-bill-morn-pad');
        if (pad) {
          const tEl = pad.querySelector('[data-vk-bill-total]');
          const q14El = pad.querySelector('[data-vk-bill-q14]');
          const q5El = pad.querySelector('[data-vk-bill-q5]');
          if (tEl) tEl.textContent = totalAmt;
          if (q14El) q14El.textContent = `14.2 kg × ${qty14}`;
          if (q5El) q5El.textContent = `5 kg × ${qty5}`;
        }
      };
      [q14, q19, q5].forEach((el) => el.addEventListener('input', updateVal));
      updateVal();

      root.querySelectorAll('[data-qset14]').forEach((b) => {
        b.addEventListener('click', () => {
          q14.value = b.getAttribute('data-qset14');
          updateVal();
        });
      });
      root.querySelectorAll('[data-qset19]').forEach((b) => {
        b.addEventListener('click', () => {
          q19.value = b.getAttribute('data-qset19');
          updateVal();
        });
      });
      root.querySelectorAll('[data-bveh]').forEach((b) => {
        b.addEventListener('click', () => {
          selectedVeh = b.getAttribute('data-bveh');
          const vObj = vehicles.find((v) => v.vehicle_reg_no === selectedVeh);
          const vZone = vObj?.default_route_zone || (/4109/.test(selectedVeh) ? 'WEST' : 'EAST');
          const zoneCodes = (config.areas || []).filter((a) => (a.zone || 'EAST') === vZone).map((a) => a.code);
          if (zoneCodes.length) selectedAreas = zoneCodes.slice(0, 3);
          render();
        });
      });

      root.querySelector('#btn-bill-edit-pockets')?.addEventListener('click', () => {
        openAreasEditorModal(config, () => onNavigate('/billing'), user);
      });
      root.querySelectorAll('[data-barea]').forEach((b) => {
        b.addEventListener('click', () => {
          const code = Number(b.getAttribute('data-barea'));
          selectedAreas = selectedAreas.includes(code) ? selectedAreas.filter((x) => x !== code) : [...selectedAreas, code].sort((a, b) => a - b);
          render();
        });
      });

      root.querySelector('#billing-morning-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!canExecuteBilling) return;
        const fd = new FormData(e.target);
        const drv = drivers.find((d) => d.user_id === fd.get('driver_id'));
        const codrv = coDrivers.find((c) => c.user_id === fd.get('co_driver_id'));
        try {
          await api.issueBillingTrip({
            vehicle_reg_no: selectedVeh,
            driver_id: drv?.user_id,
            driver_name: drv?.full_name,
            driver_mobile: drv?.mobile_no,
            driver_dl_no: drv?.dl_number,
            driver_dl_valid_upto: drv?.dl_valid_upto,
            co_driver_id: codrv?.user_id,
            co_driver_name: codrv?.full_name,
            pos_terminal_id: fd.get('pos_terminal_id'),
            area_codes: selectedAreas,
            invoice_issued_14kg: fd.get('invoice_issued_14kg'),
            invoice_issued_19kg: fd.get('invoice_issued_19kg'),
            invoice_issued_5kg: fd.get('invoice_issued_5kg'),
            recorded_by_manager_override: isManagerOverride,
            recorded_by_label: isManagerOverride ? 'Recorded by Manager' : '',
          });
          showToast(
            isManagerOverride
              ? `SDMS memos logged for ${selectedVeh} (Recorded by Manager).`
              : `SDMS memos logged for ${selectedVeh}. Sent to Godown Gate Out.`
          );
          onNavigate('/billing');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    } else {
      root.querySelectorAll('[data-btrip]').forEach((b) => {
        b.addEventListener('click', () => {
          selectedTallyTripId = b.getAttribute('data-btrip');
          posSlipDataUrl = null;
          posSlipBlob = null;
          render();
        });
      });

      const tr = trips.find((tItem) => tItem.trip_id === selectedTallyTripId);
      const varBox = root.querySelector('#bt-variance-box');
      if (tr && varBox) {
        const calcExpectedNet = () => {
          const ret = Number(root.querySelector('#bt-ret').value || 0);
          return Math.max(0, Number(tr.expected_invoice_value_inr || 0) - ret * config.rspRates.kg14);
        };
        const calcVar = () => {
          const upi = Number(root.querySelector('#bt-upi').value || 0);
          const pos = Number(root.querySelector('#bt-pos').value || 0);
          const pre = Number(root.querySelector('#bt-pre').value || 0);
          const expectedNet = calcExpectedNet();
          const collected = upi + pos + pre;
          const diff = collected - expectedNet;
          varBox.innerHTML = `
            <div class="kpi-label">Expected Net Sales: <strong>${formatInr(expectedNet)}</strong> | Digital Collected: <strong>${formatInr(collected)}</strong></div>
            <div class="kpi-val" style="color:${Math.abs(diff) <= 1 ? 'var(--green-700)' : 'var(--red-700)'};">
              ${Math.abs(diff) <= 1 ? 'TALLIED (₹0.00 Variance)' : `VARIANCE: ${formatInr(diff)}`}
            </div>
          `;
        };
        ['#bt-ret', '#bt-upi', '#bt-pos', '#bt-pre'].forEach((s) => root.querySelector(s)?.addEventListener('input', calcVar));
        calcVar();

        root.querySelector('#btn-bill-autofill')?.addEventListener('click', () => {
          root.querySelector('#bt-ret').value = tr.godown_undelivered_filled_returned ?? tr.undelivered_count ?? 0;
          calcVar();
          showToast('Returned invoice count synced from Driver/Godown!', 'info');
        });
        root.querySelector('#btn-bill-fill-digital')?.addEventListener('click', () => {
          const expectedNet = calcExpectedNet();
          const pos = Number(root.querySelector('#bt-pos').value || 0);
          const pre = Number(root.querySelector('#bt-pre').value || 0);
          root.querySelector('#bt-upi').value = Math.max(0, expectedNet - pos - pre).toFixed(2);
          calcVar();
        });
      }

      root.querySelector('#bt-pos-photo')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const compressed = await compressCameraImage(file, `POS-SLIP-${tr?.vehicle_reg_no || ''}`);
          const safeUri = sanitizeImageSrc(compressed.dataUrl);
          if (!safeUri) throw new Error('Invalid compressed image URI.');
          posSlipDataUrl = safeUri;
          posSlipBlob = compressed.blob;
          showToast(`POS slip compressed (${compressed.sizeKb} KB).`);
          render();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      root.querySelector('#billing-tally-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!canExecuteBilling) return;
        const fd = new FormData(e.target);
        try {
          let path = null;
          if (posSlipBlob || posSlipDataUrl) {
            const up = await api.uploadPrivateDoc('pos-slips', `pos-${selectedTallyTripId}.jpg`, posSlipBlob || posSlipDataUrl);
            path = up.path;
          }
          await api.submitBillingSalesTally(selectedTallyTripId, {
            billing_returned_invoices: fd.get('billing_returned_invoices'),
            iocl_upi_inr: fd.get('iocl_upi_inr'),
            pos_machine_inr: fd.get('pos_machine_inr'),
            cash_collected_inr: 0,
            prepaid_online_inr: fd.get('prepaid_online_inr'),
            pos_slip_photo_data_url: posSlipDataUrl,
            pos_slip_photo_path: path,
          });
          showToast('Evening Sales Tally saved!');
          onNavigate('/billing');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      const recalcDssGross = () => {
        const d14 = Number(root.querySelector('#dss-14')?.value || 0);
        const d19 = Number(root.querySelector('#dss-19')?.value || 0);
        const d5 = Number(root.querySelector('#dss-5')?.value || 0);
        const pr = Number(root.querySelector('#dss-pr')?.value || 0);
        const hose = Number(root.querySelector('#dss-hose')?.value || 0);
        const grossEl = root.querySelector('#dss-gross');
        if (grossEl && !grossEl.disabled) {
          grossEl.value = (
            d14 * config.rspRates.kg14 +
            d19 * config.rspRates.kg19 +
            d5 * config.rspRates.kg5 +
            pr * config.rspRates.pr +
            hose * config.rspRates.hose
          ).toFixed(2);
        }
        const totalRecv =
          Number(root.querySelector('#dss-upi')?.value || 0) +
          Number(root.querySelector('#dss-pos')?.value || 0) +
          Number(root.querySelector('#dss-pre')?.value || 0);
        const gross = Number(grossEl?.value || 0);
        const diff = totalRecv - gross;
        const preview = root.querySelector('#dss-var-preview');
        if (preview) {
          preview.innerHTML = `<div class="kpi-label">DSS Gross: ${formatInr(gross)} | Digital Collection: ${formatInr(totalRecv)}</div><div class="kpi-val" style="color:${Math.abs(diff) <= 1 ? 'var(--green-700)' : 'var(--red-700)'};">${Math.abs(diff) <= 1 ? 'BALANCED ✓' : `Variance: ${formatInr(diff)}`}</div>`;
        }
      };
      ['#dss-14', '#dss-19', '#dss-5', '#dss-pr', '#dss-hose', '#dss-upi', '#dss-pos', '#dss-pre', '#dss-gross'].forEach((s) =>
        root.querySelector(s)?.addEventListener('input', recalcDssGross)
      );
      if (!dss) recalcDssGross();

      root.querySelector('#btn-pull-dss')?.addEventListener('click', () => {
        root.querySelector('#dss-14').value = autoSold14;
        root.querySelector('#dss-19').value = autoSold19;
        root.querySelector('#dss-5').value = autoSold5;
        root.querySelector('#dss-upi').value = autoUpi;
        root.querySelector('#dss-pos').value = autoPos;
        root.querySelector('#dss-pre').value = autoPrepaid;
        recalcDssGross();
        showToast('DSS numbers refreshed from tallied trips.', 'info');
      });

      root.querySelector('#dss-stage1-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!canExecuteBilling) return;
        const fd = new FormData(e.target);
        try {
          const baseRemarks = String(fd.get('remarks') || '').trim();
          const finalRemarks = isManagerOverride
            ? `[Recorded by Manager]${baseRemarks ? ` ${baseRemarks}` : ''}`
            : baseRemarks;
          await api.saveBillingDss({
            sales_date: getIstToday(),
            sold_14kg: Number(fd.get('sold_14kg')),
            sold_19kg: Number(fd.get('sold_19kg')),
            sold_5kg: Number(fd.get('sold_5kg')),
            pr_issued: Number(fd.get('pr_issued')),
            suraksha_hose_issued: Number(fd.get('suraksha_hose_issued')),
            gross_sales_inr: Number(fd.get('gross_sales_inr')),
            iocl_upi_total_inr: Number(fd.get('iocl_upi_total_inr')),
            pos_total_inr: Number(fd.get('pos_total_inr')),
            cash_total_inr: 0,
            prepaid_total_inr: Number(fd.get('prepaid_total_inr')),
            website_sales_inr: Number(fd.get('website_sales_inr') || 0),
            counter_pos_sales_inr: Number(fd.get('counter_pos_sales_inr') || 0),
            pos_batch_ref: String(fd.get('pos_batch_ref') || ''),
            payment_recon_status: String(fd.get('payment_recon_status') || 'PAID_CONFIRMED'),
            unmatched_txn_count: Number(fd.get('unmatched_txn_count') || 0),
            remarks: finalRemarks,
          });
          showToast(
            isManagerOverride
              ? 'Stage 1 DSS authenticated (Recorded by Manager) & sent to Accounts!'
              : 'Stage 1 DSS Digitally Authenticated & sent to Accounts!'
          );
          onNavigate('/billing');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      const recalcCsAmt = () => {
        const c14 = Number(root.querySelector('#cs-14')?.value || 0);
        const c19 = Number(root.querySelector('#cs-19')?.value || 0);
        const c5 = Number(root.querySelector('#cs-5')?.value || 0);
        const amtEl = root.querySelector('#cs-amt');
        if (amtEl) {
          amtEl.value = (c14 * config.rspRates.kg14 + c19 * config.rspRates.kg19 + c5 * config.rspRates.kg5).toFixed(2);
        }
      };
      ['#cs-14', '#cs-19', '#cs-5'].forEach((id) => root.querySelector(id)?.addEventListener('input', recalcCsAmt));

      root.querySelector('#btn-bill-confirm-ed')?.addEventListener('click', async () => {
        try {
          await api.confirmBillingEssentialBaseline();
          showToast('Billing Desk essential baseline confirmed ✓');
          onNavigate('/billing');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      root.querySelectorAll('[data-ack-plant-stk]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const eid = btn.getAttribute('data-ack-plant-stk');
          try {
            await api.acknowledgePlantStockBilling(eid);
            showToast('Plant Stock-In acknowledged on Billing Desk ✓');
            onNavigate('/billing');
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      root.querySelector('#btn-bill-lgs-truckload')?.addEventListener('click', () => {
        const partyEl = root.querySelector('#cs-party');
        const destEl = root.querySelector('#cs-dest');
        const q14El = root.querySelector('#cs-14');
        const q19El = root.querySelector('#cs-19');
        const q5El = root.querySelector('#cs-5');
        const chkEl = root.querySelector('#cs-is-truckload');
        if (partyEl) partyEl.value = 'LGS — Central Distribution Hub Bulk Truckload';
        if (destEl) destEl.value = 'LGS';
        if (q14El) q14El.value = 180;
        if (q19El) q19El.value = 0;
        if (q5El) q5El.value = 0;
        if (chkEl) chkEl.checked = true;
        recalcCsAmt();
        showToast('Pre-filled Full Truckload to LGS — verify Qty/Challan & submit.', 'info');
      });

      root.querySelector('#credit-sale-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!canExecuteBilling) return;
        const fd = new FormData(e.target);
        try {
          const baseRem = String(fd.get('remarks') || '').trim();
          await api.logCreditSale({
            sale_date: fd.get('sale_date'),
            party_name: fd.get('party_name'),
            destination_type: fd.get('destination_type'),
            cylinders_14kg: Number(fd.get('cylinders_14kg') || 0),
            cylinders_19kg: Number(fd.get('cylinders_19kg') || 0),
            cylinders_5kg: Number(fd.get('cylinders_5kg') || 0),
            amount_inr: Number(fd.get('amount_inr') || 0),
            is_truckload: fd.get('is_truckload') === 'on',
            vehicle_or_challan_ref: String(fd.get('vehicle_or_challan_ref') || ''),
            remarks: isManagerOverride ? `[Recorded by Manager]${baseRem ? ` ${baseRem}` : ''}` : baseRem,
          });
          showToast(
            isManagerOverride
              ? 'LGS Credit / Truckload logged (Recorded by Manager).'
              : 'LGS Credit / Truckload logged — visible to Accounts for daily reminders to Manager & Supervisor!'
          );
          onNavigate('/billing');
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    }
  };

  render();
}
