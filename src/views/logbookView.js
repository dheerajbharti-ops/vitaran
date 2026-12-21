// ============================================================================
// /logbook — DIGITAL DRIVER & VEHICLE LOGBOOK + DATE-RANGE / AS-ON A4 LANDSCAPE PDF
// All 7 Sections + Private PUC/Insurance Upload & 60s Signed URL Viewer
// ============================================================================
import { api } from '../lib/api.js';
import { canPrintOrDownload, canSendToSupervisorPrint, getActiveViewRole } from '../data/areas.js';
import { daysUntil, escapeHtml, formatInr, formatIstDate, getIstDateOffset, getIstToday, sanitizeImageSrc, sanitizeSafeUrl, validateDocUpload } from '../lib/crypto.js';
import { compressUploadIfImage } from '../lib/imageCompress.js';
import { openModal, printBtnLabel, showToast, triggerPrint } from '../components/layout.js';
import { renderFleetAnalyticsDashboard, setTopbarTitle } from '../components/flowKit.js';
import { renderSelfEssentialDataBannerHtml } from '../components/essentialDataTracker.js';
import { canCustomizePrintFormats, formatStudioBtnHtml, openAgencyPrintFormatStudioModal } from '../components/reportModal.js';
import { openAddVehicleOnboardingModal } from '../components/firstRunOnboarding.js';
import { renderSideBookPreviewHtml } from '../components/visualKit.js';

export async function renderLogbookView(root, user, onNavigate) {
  const viewRole = getActiveViewRole(user);
  const today = getIstToday();
  const [vehicles, allTrips, allRepairs, config, essentialState] = await Promise.all([
    api.listVehicles(),
    api.listTrips(),
    api.listRepairs(),
    api.getConfig(),
    api.listEssentialDataStatus().catch(() => null),
  ]);

  let activeLbTab = 'logbook'; // 'logbook' | 'analytics'
  let selectedVeh = vehicles[0]?.vehicle_reg_no || '';
  let filterMode = 'RANGE'; // 'RANGE' | 'AS_ON'
  let asOnDate = today;
  let fromDate = getIstDateOffset(-7);
  let toDate = today;

  const render = () => {
    setTopbarTitle(
      activeLbTab === 'analytics'
        ? 'Fleet & Cost Analytics'
        : 'Vehicle Logbook PDF'
    );
    const veh = vehicles.find((v) => v.vehicle_reg_no === selectedVeh) || vehicles[0];
    const effFrom = filterMode === 'AS_ON' ? `${asOnDate.slice(0, 7)}-01` : fromDate;
    const effTo = filterMode === 'AS_ON' ? asOnDate : toDate;

    const tripsInPeriod = allTrips.filter((t) => t.trip_date >= effFrom && t.trip_date <= effTo);
    const repairsInPeriod = allRepairs.filter((r) => r.repair_date >= effFrom && r.repair_date <= effTo);

    const trips = tripsInPeriod
      .filter((t) => t.vehicle_reg_no === selectedVeh)
      .sort((a, b) => a.trip_date.localeCompare(b.trip_date));

    const repairs = repairsInPeriod
      .filter((r) => r.vehicle_reg_no === selectedVeh)
      .sort((a, b) => a.repair_date.localeCompare(b.repair_date));

    const areasList = Array.isArray(config.areas) ? config.areas : [];
    const eastPockets = areasList.filter((a) => String(a.wing || a.side || '').toUpperCase() === 'EAST' || Number(a.code) <= Math.ceil(areasList.length / 2));
    const westPockets = areasList.filter((a) => !eastPockets.some((e) => e.code === a.code));

    const pucDays = daysUntil(veh?.puc_valid_upto);
    const insDays = daysUntil(veh?.insurance_valid_upto);
    const fireDays = daysUntil(veh?.fire_extinguisher_due);

    const totalKms = trips.reduce(
      (s, t) => s + (t.end_odometer_km && t.start_odometer_km ? t.end_odometer_km - t.start_odometer_km : 0),
      0
    );
    const totalFuelL = trips.reduce((s, t) => s + Number(t.fuel_filled_litres || 0), 0);
    const totalFuelInr = trips.reduce((s, t) => s + Number(t.fuel_cost_inr || 0), 0);
    const totalAttempted = trips.reduce(
      (s, t) => s + Number(t.filled_out_14kg || 0) + Number(t.filled_out_19kg || 0) + Number(t.filled_out_5kg || 0),
      0
    );
    const totalDelivered = trips.reduce((s, t) => s + Number(t.delivered_count || 0), 0);
    const totalFailed = trips.reduce((s, t) => s + Number(t.undelivered_count || 0), 0);
    const totalRepairCost = repairs.reduce((s, r) => s + Number(r.cost_inr || 0), 0);

    const driverKmMap = {};
    trips.forEach((t) => {
      const k = t.driver_name || 'Unknown';
      const dist = t.end_odometer_km && t.start_odometer_km ? t.end_odometer_km - t.start_odometer_km : 0;
      driverKmMap[k] = (driverKmMap[k] || 0) + dist;
    });

    root.innerHTML = `
      ${renderSelfEssentialDataBannerHtml({
        state: essentialState,
        user,
        viewRole,
        actionLabel: veh ? 'Update PUC / Insurance →' : 'Add Vehicle & PUC →',
        actionId: 'btn-lb-ed-go',
      })}
      <div class="tabs no-print">
        <button type="button" class="tab-btn ${activeLbTab === 'logbook' ? 'active' : ''}" data-lbtab="logbook">1. Vehicle Logbook &amp; Day Sheet</button>
        <button type="button" class="tab-btn ${activeLbTab === 'analytics' ? 'active' : ''}" data-lbtab="analytics">2. Fleet Cost, Fuel &amp; Maintenance Analytics</button>
      </div>

      <div class="card no-print">
        <div class="card-header">
          <div>
            <h2 class="card-title">Vehicle Logbook &amp; Day Sheet</h2>
            <p class="card-subtitle">${escapeHtml(veh?.vehicle_reg_no || 'Fleet')} · East/West pockets synced</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${canCustomizePrintFormats(user) ? formatStudioBtnHtml('lb-format-studio', 'DRIVER_GATE_PASS', 'Share / Fresh Format') : ''}
            ${['DRIVER', 'CO_DRIVER', 'SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'].includes(viewRole) ? `<button type="button" class="btn btn-sm btn-outline" id="lb-add-vehicle">+ Add Vehicle &amp; Docs</button>` : ''}
            ${['DRIVER', 'CO_DRIVER', 'OPS_MANAGER', 'AGENCY_HEAD'].includes(viewRole) && veh ? `<button type="button" class="btn btn-sm btn-outline" id="lb-upload-docs">Upload PUC / Insurance Copy</button>` : ''}
            ${
              canSendToSupervisorPrint(user)
                ? `<button type="button" class="btn btn-outline" id="lb-day-sheet-pdf">🖨 ${escapeHtml(printBtnLabel(user, 'Day Sheet for Godown & Driver (A4 PDF)', 'Send Day Sheet to Supervisor Print'))}</button>
                   <button type="button" class="btn btn-primary" id="lb-print-pdf">🖨 ${escapeHtml(printBtnLabel(user, 'Export Vehicle Logbook PDF', 'Send Logbook to Supervisor Print'))}</button>`
                : `<span class="badge badge-slate">Print / PDF: Operational Staff Only</span>`
            }
          </div>
        </div>

        <div class="grid-4" style="align-items:end;">
          <div class="form-row">
            <label class="form-label">Select Vehicle Reg No</label>
            <select class="input" id="lb-veh-sel">
              ${vehicles.map((v) => `<option value="${escapeHtml(v.vehicle_reg_no)}" ${v.vehicle_reg_no === selectedVeh ? 'selected' : ''}>${escapeHtml(v.vehicle_reg_no)} (${escapeHtml(v.vehicle_type)})</option>`).join('')}
            </select>
          </div>
          <div class="form-row">
            <label class="form-label">Filter Mode</label>
            <select class="input" id="lb-mode-sel">
              <option value="RANGE" ${filterMode === 'RANGE' ? 'selected' : ''}>Date Range (From – To)</option>
              <option value="AS_ON" ${filterMode === 'AS_ON' ? 'selected' : ''}>As On Date (MTD Snapshot)</option>
            </select>
          </div>
          ${
            filterMode === 'AS_ON'
              ? `<div class="form-row"><label class="form-label">As On Date (MTD)</label><input class="input" type="date" id="lb-ason" value="${asOnDate}" /></div><div></div>`
              : `<div class="form-row"><label class="form-label">From Date</label><input class="input" type="date" id="lb-from" value="${fromDate}" /></div>
                 <div class="form-row"><label class="form-label">To Date</label><input class="input" type="date" id="lb-to" value="${toDate}" /></div>`
          }
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
          ${veh?.puc_doc_path ? `<button type="button" class="btn btn-sm btn-outline" id="btn-view-puc">📄 View PUC Copy (60s Signed URL)</button>` : ''}
          ${veh?.insurance_doc_path ? `<button type="button" class="btn btn-sm btn-outline" id="btn-view-ins">📄 View Insurance Copy (60s Signed URL)</button>` : ''}
        </div>
      </div>

      ${
        activeLbTab === 'analytics'
          ? `${renderFleetAnalyticsDashboard({
              vehicles,
              trips: tripsInPeriod,
              repairs: repairsInPeriod,
              periodLabel: `Filtered Period: ${formatIstDate(effFrom)} to ${formatIstDate(effTo)}`,
            })}`
          : ''
      }

      <!-- 7-SECTION A4 LANDSCAPE PRINT-TO-PDF LOGBOOK + SIDE BOOK VISUAL -->
      <div class="${activeLbTab === 'logbook' ? 'vk-book-layout' : ''}">
      <div class="print-sheet ${activeLbTab === 'analytics' ? 'no-print' : ''}" style="${activeLbTab === 'analytics' ? 'display:none;' : ''}">
        <!-- SECTION 1: HEADER & STATUTORY COMPLIANCE BANNER -->
        <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:8px;">
          <div>
            <h2 style="margin:0;font-size:16px;">${escapeHtml(config.agencyName)} — DIGITAL DRIVER & VEHICLE LOGBOOK</h2>
            <div style="font-size:11px;">${escapeHtml(config.distributorType)} • Doc Ref: VITARAN/LOG/${escapeHtml(veh?.vehicle_reg_no || '')} • OISD-150 & CMVR 129/137</div>
          </div>
          <div style="text-align:right;font-size:11px;">
            <strong>Vehicle Reg No:</strong> ${escapeHtml(veh?.vehicle_reg_no)}<br/>
            <strong>Period:</strong> ${formatIstDate(effFrom)} to ${formatIstDate(effTo)} (${filterMode === 'AS_ON' ? 'MTD Snapshot' : 'Date Range'})
          </div>
        </div>

        <table class="print-table avoid-break">
          <thead>
            <tr>
              <th>Section 1: Statutory Compliance</th>
              <th>Certificate / Policy No</th>
              <th>Insurer / Authority</th>
              <th>Valid Upto</th>
              <th>Status / Vault Copy Ref</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>PUC Certificate</strong></td>
              <td>${escapeHtml(veh?.puc_cert_no)}</td>
              <td>Authorized Emission Center</td>
              <td>${formatIstDate(veh?.puc_valid_upto)}</td>
              <td>${
                pucDays === null
                  ? 'DATE UNSET'
                  : pucDays < 0
                  ? `<strong>⚠ EXPIRED (${Math.abs(pucDays)}d ago)</strong>`
                  : pucDays < 15
                  ? `<strong>⚠ EXPIRING IN ${pucDays} DAYS</strong>`
                  : `VALID (${pucDays}d)`
              } | Ref: ${escapeHtml(veh?.puc_doc_path || 'None')}</td>
            </tr>
            <tr>
              <td><strong>Motor Vehicle Insurance</strong></td>
              <td>${escapeHtml(veh?.insurance_policy_no)}</td>
              <td>${escapeHtml(veh?.insurer_name)}</td>
              <td>${formatIstDate(veh?.insurance_valid_upto)}</td>
              <td>${
                insDays === null
                  ? 'DATE UNSET'
                  : insDays < 0
                  ? `<strong>⚠ EXPIRED (${Math.abs(insDays)}d ago)</strong>`
                  : insDays < 15
                  ? `<strong>⚠ EXPIRING IN ${insDays} DAYS</strong>`
                  : `VALID (${insDays}d)`
              } | Ref: ${escapeHtml(veh?.insurance_doc_path || 'None')}</td>
            </tr>
            <tr>
              <td><strong>DCP Fire Extinguisher & Fitness</strong></td>
              <td>2kg/5kg Delivery Vehicle Extinguisher</td>
              <td>PESO / RTO Fitness (${formatIstDate(veh?.fitness_valid_upto)})</td>
              <td>${formatIstDate(veh?.fire_extinguisher_due)}</td>
              <td>${
                fireDays === null
                  ? 'DATE UNSET'
                  : fireDays < 0
                  ? `<strong>⚠ OVERDUE (${Math.abs(fireDays)}d ago)</strong>`
                  : fireDays < 15
                  ? `<strong>⚠ DUE IN ${fireDays} DAYS</strong>`
                  : `VALID (${fireDays}d)`
              }</td>
            </tr>
          </tbody>
        </table>

        <!-- SECTION 2, 3, 4, 5 UNIFIED OPERATIONAL REGISTER -->
        <h4 style="margin:8px 0 4px;font-size:12px;">Sections 2–5: Drivers, Godown Attribution, Odometer/Fuel, Live Pockets (${areasList.length}) &amp; Delivery Outcomes</h4>
        <table class="print-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Driver (Mobile & DL / Val.) & Co-Driver</th>
              <th>Pre-Trip</th>
              <th>Godown Keeper (Out / In)</th>
              <th>Start → End KM (Dist)</th>
              <th>Fuel (L / ₹ / KM/L)</th>
              <th>Delivery Pockets</th>
              <th>Att. / Del. / Fail (%)</th>
              <th>Fail Breakdown (Home/Ph/Oth)</th>
              <th>Emp / Def Ret.</th>
            </tr>
          </thead>
          <tbody>
            ${
              trips.length
                ? trips
                    .map((t) => {
                      const dist = t.end_odometer_km && t.start_odometer_km ? t.end_odometer_km - t.start_odometer_km : 0;
                      const avg = t.fuel_filled_litres > 0 && dist > 0 ? (dist / Number(t.fuel_filled_litres)).toFixed(1) : '—';
                      const att = Number(t.filled_out_14kg || 0) + Number(t.filled_out_19kg || 0) + Number(t.filled_out_5kg || 0);
                      const del = Number(t.delivered_count || 0);
                      const fail = Number(t.undelivered_count || 0);
                      const pct = att > 0 ? ((del / att) * 100).toFixed(0) : '0';
                      const oth = Number(t.rej_door_locked || 0) + Number(t.rej_payment_issue || 0) + Number(t.rej_other_address || 0);
                      return `<tr>
                        <td>${formatIstDate(t.trip_date)}</td>
                        <td><strong>${escapeHtml(t.driver_name)}</strong> (${escapeHtml(t.driver_mobile || '')})<br/>DL: ${escapeHtml(t.driver_dl_no || '—')} (${formatIstDate(t.driver_dl_valid_upto)})<br/>Co: ${escapeHtml(t.co_driver_name || '—')}</td>
                        <td>${t.pre_trip_passed ? 'PASS' : 'PEND'}</td>
                        <td>Out: ${escapeHtml(t.godown_out_name || '—')}<br/>In: ${escapeHtml(t.godown_in_name || '—')}</td>
                        <td>${t.start_odometer_km ?? '—'} → ${t.end_odometer_km ?? '—'}<br/><strong>(${dist} km)</strong></td>
                        <td>${t.fuel_filled_litres || 0}L / ₹${t.fuel_cost_inr || 0}<br/>(${avg} km/L)</td>
                        <td>${(t.driver_areas_covered?.length ? t.driver_areas_covered : t.area_codes || []).join(', ') || '—'}</td>
                        <td>${att} / ${del} / ${fail}<br/><strong>(${pct}%)</strong></td>
                        <td>H:${t.rej_not_at_home || 0} P:${t.rej_no_phone_response || 0} O:${oth}</td>
                        <td>${t.godown_empty_returned ?? t.driver_empty_returned ?? '—'}E / ${t.godown_defective_returned ?? t.driver_defective_returned ?? 0}D</td>
                      </tr>`;
                    })
                    .join('')
                : `<tr><td colspan="10" style="text-align:center;">No trips recorded in selected period.</td></tr>`
            }
          </tbody>
        </table>

        <!-- SECTION 4 LEGEND BOX (LIVE EAST / WEST POCKETS) -->
        <div class="avoid-break" style="border:1px solid #000;padding:6px;margin:6px 0;font-size:10px;">
          <strong>Section 4 — Live Delivery Pockets (${areasList.length} Synced Areas):</strong><br/>
          <strong>East Wing:</strong> ${eastPockets.map((a) => `<strong>${a.code}:</strong> ${escapeHtml(a.name)}`).join(' • ') || '—'}<br/>
          <strong>West Wing:</strong> ${westPockets.map((a) => `<strong>${a.code}:</strong> ${escapeHtml(a.name)}`).join(' • ') || '—'}
        </div>

        <!-- SECTION 6: REPAIRS & RENEWALS -->
        <h4 style="margin:8px 0 4px;font-size:12px;">Section 6: Record of Repairs, Servicing & Renewals in Period</h4>
        <table class="print-table avoid-break">
          <thead><tr><th>Date</th><th>Odometer KM</th><th>Category</th><th>Description</th><th>Workshop & Bill No</th><th>Cost (₹)</th><th>Manager Verification</th></tr></thead>
          <tbody>
            ${
              repairs.length
                ? repairs
                    .map(
                      (r) => `<tr>
                        <td>${formatIstDate(r.repair_date)}</td><td>${r.odometer_km}</td><td>${escapeHtml(r.category)}</td>
                        <td>${escapeHtml(r.description)}</td><td>${escapeHtml(r.workshop_name)} / ${escapeHtml(r.bill_no)}</td>
                        <td>${formatInr(r.cost_inr)}</td><td>${r.verified_by_name ? `Verified (${escapeHtml(r.verified_by_name)})` : 'Pending'}</td>
                      </tr>`
                    )
                    .join('')
                : `<tr><td colspan="7" style="text-align:center;">No repairs logged in selected period.</td></tr>`
            }
          </tbody>
        </table>

        <!-- SECTION 7: CUMULATIVE SUMMARY & 4-PARTY SIGN-OFF -->
        <div class="avoid-break" style="border:1px solid #000;padding:8px;margin-top:8px;font-size:11px;">
          <strong>Section 7 — Cumulative Period Summary:</strong>
          Days Operated: <strong>${new Set(trips.map((t) => t.trip_date)).size}</strong> |
          Total KMs: <strong>${totalKms} km</strong> |
          Total Fuel: <strong>${totalFuelL.toFixed(1)} L (${formatInr(totalFuelInr)})</strong> |
          Cylinders Attempted / Delivered / Failed: <strong>${totalAttempted} / ${totalDelivered} / ${totalFailed}</strong> |
          Total Repair Cost: <strong>${formatInr(totalRepairCost)}</strong><br/>
          <strong>Driver-Wise KM Breakup:</strong> ${
            Object.entries(driverKmMap)
              .map(([n, km]) => `${escapeHtml(n)}: ${km} km`)
              .join(' • ') || '—'
          }
        </div>

        <div class="sig-grid-4">
          <div class="sig-box"><div><strong>Driver Sign</strong></div><div class="sig-line">Driver Signature</div></div>
          <div class="sig-box"><div><strong>Godown Keeper Sign</strong></div><div class="sig-line">Godown Keeper</div></div>
          <div class="sig-box"><div><strong>Manager</strong></div><div class="sig-line">Authenticated By</div></div>
          <div class="sig-box"><div><strong>Agency Head</strong></div><div class="sig-line">Agency Head</div></div>
        </div>
      </div>
      ${
        activeLbTab === 'logbook'
          ? renderSideBookPreviewHtml({
              title: 'Logbook Register',
              subtitle: veh?.vehicle_reg_no || 'Fleet',
              rows: trips.map((tr) => ({
                label: `${formatIstDate(tr.trip_date)} · ${tr.driver_name || '—'}`,
                val: `${tr.delivered_count || 0} cyl`,
              })),
            })
          : ''
      }
      </div>
    `;

    root.querySelectorAll('[data-lbtab]').forEach((b) => {
      b.addEventListener('click', () => {
        activeLbTab = b.getAttribute('data-lbtab');
        render();
      });
    });

    root.querySelector('#lb-veh-sel').addEventListener('change', (e) => {
      selectedVeh = e.target.value;
      render();
    });
    root.querySelector('#lb-mode-sel').addEventListener('change', (e) => {
      filterMode = e.target.value;
      render();
    });
    root.querySelector('#lb-ason')?.addEventListener('change', (e) => {
      asOnDate = e.target.value;
      render();
    });
    root.querySelector('#lb-from')?.addEventListener('change', (e) => {
      fromDate = e.target.value;
      render();
    });
    root.querySelector('#lb-to')?.addEventListener('change', (e) => {
      toDate = e.target.value;
      render();
    });

    root.querySelector('#lb-day-sheet-pdf')?.addEventListener('click', () => {
      const sheetRows = Array.from({ length: 8 }, (_, i) => i + 1);
      const daySheetHtml = `
        <div class="print-sheet">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:8px;">
            <div>
              <h2 style="margin:0;font-size:16px;">${escapeHtml(config.agencyName)} — DAY SHEET FOR GODOWN &amp; DRIVER</h2>
              <div style="font-size:11px;">Synced to Live Delivery Pockets (${areasList.length} Areas) • Vehicle: <strong>${escapeHtml(veh?.vehicle_reg_no || 'ALL')}</strong> • Date: <strong>${formatIstDate(today)}</strong></div>
            </div>
            <div style="text-align:right;font-size:11px;">
              <strong>IOCL Indane Operations</strong><br/>SAP Code: ${escapeHtml(config.sapCode || '')}
            </div>
          </div>
          <div style="border:1px solid #000;padding:6px;margin-bottom:8px;font-size:10px;line-height:1.45;">
            <div><strong>EAST WING POCKETS:</strong> ${eastPockets.map((a) => `<strong>[${a.code}]</strong> ${escapeHtml(a.name)}`).join(' · ') || 'None'}</div>
            <div style="margin-top:3px;"><strong>WEST WING POCKETS:</strong> ${westPockets.map((a) => `<strong>[${a.code}]</strong> ${escapeHtml(a.name)}`).join(' · ') || 'None'}</div>
          </div>
          <table class="print-table">
            <thead>
              <tr>
                <th>Trip / Slot</th>
                <th>Driver &amp; Co-Driver</th>
                <th>Godown Load (14.2 / 19 / 5 kg)</th>
                <th>Driver Receipt Tick &amp; Gate Pass Auth</th>
                <th>Driver Delivery Pockets (East / West)</th>
                <th>Start → End Odo (KM) &amp; Fuel (L/₹)</th>
                <th>Delivered / Undel. Reasons</th>
                <th>Returned Empty / Def. + Godown Gate-In Sign</th>
              </tr>
            </thead>
            <tbody>
              ${sheetRows
                .map(
                  (n) => `<tr style="height:36px;">
                    <td>#${n}</td>
                    <td></td>
                    <td>14.2:__ 19:__ 5:__</td>
                    <td>[ ] Rx OK · Mgmt:__</td>
                    <td>[ ] East / [ ] West (__ )</td>
                    <td>____ → ____ (Fuel: __L / ₹__)</td>
                    <td>Del:__ Undel:__ (H/P/D)</td>
                    <td>E:__ D:__ · In:__</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
          <div class="sig-grid-4" style="margin-top:14px;">
            <div class="sig-box"><div><strong>Godown Keeper (Load / In)</strong></div><div class="sig-line">Sign &amp; Time</div></div>
            <div class="sig-box"><div><strong>Driver (Receipt &amp; Delivery)</strong></div><div class="sig-line">Sign &amp; Odo Verify</div></div>
            <div class="sig-box"><div><strong>Supervisor (Gate Pass / EOD)</strong></div><div class="sig-line">Authorize Out &amp; Verify</div></div>
            <div class="sig-box"><div><strong>Manager (EOD Auth)</strong></div><div class="sig-line">Countersign</div></div>
          </div>
        </div>`;
      triggerPrint(true, daySheetHtml, user, {
        doc_key: `DAY_SHEET_GDN_DRV:${selectedVeh}:${today}`,
        doc_type: 'DAY_SHEET_GODOWN_DRIVER',
        doc_title: `Day Sheet for Godown & Driver (${selectedVeh}: ${today})`,
        doc_date: today,
        folder_ref: 'Daily Godown & Driver Day Sheet',
      });
    });

    root.querySelector('#lb-print-pdf')?.addEventListener('click', () =>
      triggerPrint(true, null, user, {
        doc_key: `VEHICLE_LOGBOOK:${selectedVeh}:${effFrom}_${effTo}`,
        doc_type: 'VEHICLE_LOGBOOK',
        doc_title: `Vehicle Logbook (${selectedVeh}: ${effFrom} to ${effTo})`,
        doc_date: effTo || today,
        folder_ref: 'Vehicle Statutory Logbook File',
      })
    );
    root.querySelector('#lb-format-studio')?.addEventListener('click', async () => {
      try {
        const formats = await api.listAgencyPrintFormats(user);
        openAgencyPrintFormatStudioModal(config, formats, user, () => onNavigate('/logbook'), 'DRIVER_GATE_PASS');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    const openSignedDocModal = async (title, docPath) => {
      try {
        const url = await api.getSignedDocUrl(docPath);
        const safeImg = sanitizeImageSrc(url);
        const safeHref = sanitizeSafeUrl(url);
        openModal(
          title,
          `${
            safeImg ? `<img src="${escapeHtml(safeImg)}" style="max-width:100%;border-radius:10px;margin-bottom:8px;" alt="${escapeHtml(title)}" />` : ''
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
    };

    root.querySelector('#btn-view-puc')?.addEventListener('click', () => {
      openSignedDocModal(`PUC Copy — ${veh.vehicle_reg_no} (60s Signed URL)`, veh.puc_doc_path);
    });
    root.querySelector('#btn-view-ins')?.addEventListener('click', () => {
      openSignedDocModal(`Insurance Copy — ${veh.vehicle_reg_no} (60s Signed URL)`, veh.insurance_doc_path);
    });

    root.querySelector('#lb-add-vehicle')?.addEventListener('click', () => {
      openAddVehicleOnboardingModal(user, () => onNavigate('/logbook'));
    });

    root.querySelector('#btn-lb-ed-go')?.addEventListener('click', () => {
      if (veh) {
        root.querySelector('#lb-upload-docs')?.click();
      } else {
        openAddVehicleOnboardingModal(user, () => onNavigate('/logbook'));
      }
    });

    root.querySelector('#lb-upload-docs')?.addEventListener('click', () => {
      openModal(
        `Update Compliance & Private Docs — ${veh.vehicle_reg_no}`,
        `
        <form id="veh-doc-form">
          <div class="grid-2">
            <div class="form-row"><label class="form-label">PUC Cert No *</label><input class="input" name="puc_cert_no" value="${escapeHtml(veh.puc_cert_no || '')}" required /></div>
            <div class="form-row"><label class="form-label">PUC Valid Upto *</label><input class="input" type="date" name="puc_valid_upto" value="${escapeHtml(veh.puc_valid_upto || '')}" required /></div>
            <div class="form-row"><label class="form-label">Insurance Policy No</label><input class="input" name="insurance_policy_no" value="${escapeHtml(veh.insurance_policy_no)}" required /></div>
            <div class="form-row"><label class="form-label">Insurance Valid Upto</label><input class="input" type="date" name="insurance_valid_upto" value="${escapeHtml(veh.insurance_valid_upto)}" required /></div>
            <div class="form-row"><label class="form-label">Upload New PUC PDF/Img (<= 5 MB)</label><input class="input" type="file" id="up-puc" accept=".pdf,image/jpeg,image/png,image/webp" /></div>
            <div class="form-row"><label class="form-label">Upload New Insurance PDF/Img (<= 5 MB)</label><input class="input" type="file" id="up-ins" accept=".pdf,image/jpeg,image/png,image/webp" /></div>
          </div>
          <button type="submit" class="btn btn-primary btn-block">Save Compliance & Upload to Private Bucket</button>
        </form>
      `,
        (mBody, close) => {
          mBody.querySelector('#veh-doc-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
              const fd = new FormData(e.target);
              const patch = {
                puc_cert_no: fd.get('puc_cert_no'),
                puc_valid_upto: fd.get('puc_valid_upto'),
                insurance_policy_no: fd.get('insurance_policy_no'),
                insurance_valid_upto: fd.get('insurance_valid_upto'),
              };
              const fPuc = mBody.querySelector('#up-puc').files?.[0];
              const fIns = mBody.querySelector('#up-ins').files?.[0];
              if (fPuc) {
                validateDocUpload(fPuc);
                const cPuc = await compressUploadIfImage(fPuc, `PUC-${veh.vehicle_reg_no}`);
                patch.puc_doc_path = (await api.uploadPrivateDoc('puc', cPuc.file.name || fPuc.name, cPuc.file)).path;
              }
              if (fIns) {
                validateDocUpload(fIns);
                const cIns = await compressUploadIfImage(fIns, `INS-${veh.vehicle_reg_no}`);
                patch.insurance_doc_path = (await api.uploadPrivateDoc('insurance', cIns.file.name || fIns.name, cIns.file)).path;
              }
              await api.updateVehicleCompliance(veh.vehicle_reg_no, patch);
              showToast(
                ['DRIVER', 'CO_DRIVER'].includes(viewRole)
                  ? 'PUC & Insurance updated and sent to Supervisor for vetting → Manager approval!'
                  : 'Vehicle compliance updated in private bucket!'
              );
              close();
              onNavigate('/logbook');
            } catch (err) {
              showToast(err.message, 'err');
            }
          });
        }
      );
    });
  };

  render();
}
