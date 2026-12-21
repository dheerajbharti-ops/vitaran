// ============================================================================
// IOCL REFILL DEMAND / PLANT INDENT MODAL & PRINTABLE A4 SLIP
// Triggered automatically in red Alert / Summary Bar when stock < 200 cyl,
// or proactively from Plant Receipts / Stock Oversight.
// ============================================================================
import { api } from '../lib/api.js';
import { LOW_STOCK_REORDER_THRESHOLD } from '../data/areas.js';
import { escapeHtml, formatIstDate, formatIstDateTime, getIstDateOffset } from '../lib/crypto.js';
import { openModal, showToast, triggerPrint } from './layout.js';
import { icon, vitaranPrintEmblemSvg } from './icons.js';

export function buildIoclDemandPrintHtml({ config, demand, currentStock = {} }) {
  return `
    <div class="print-sheet">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
        <div style="display:flex;align-items:center;gap:10px;">
          ${vitaranPrintEmblemSvg(40)}
          <div>
            <h2 style="margin:0;font-size:15px;">${escapeHtml(config?.agencyName || 'Vitaran LPG Agency')} — IOCL REFILL DEMAND SLIP</h2>
            <div style="font-size:11px;">Indane Distributorship · Central Distribution Hub · Bottling Plant Replenishment Indent</div>
          </div>
        </div>
        <div style="text-align:right;font-size:11px;">
          <strong>Indent Ref:</strong> ${escapeHtml(demand.indent_ref)}<br/>
          <strong>Date:</strong> ${formatIstDate(demand.demand_date)}<br/>
          <strong>Priority:</strong> ${demand.priority === 'URGENT_LOW_STOCK' ? 'URGENT (LOW STOCK)' : 'ROUTINE'}
        </div>
      </div>

      <table class="print-table" style="margin-bottom:10px;">
        <tbody>
          <tr>
            <th>Supplying Bottling Plant</th>
            <td>${escapeHtml(demand.bottling_plant)}</td>
            <th>Expected Delivery</th>
            <td>${formatIstDate(demand.expected_delivery_date)}</td>
          </tr>
          <tr>
            <th>Agency Stock at Request</th>
            <td>${Number(demand.current_stock_at_demand || 0)} filled cyl (14.2kg: ${Number(currentStock.s14 ?? 0)} · 19kg: ${Number(currentStock.s19 ?? 0)} · 5kg: ${Number(currentStock.s5 ?? 0)})</td>
            <th>Empties Ready for Return</th>
            <td>${Number(demand.empties_ready || 0)} cylinders</td>
          </tr>
        </tbody>
      </table>

      <table class="print-table" style="margin-bottom:10px;">
        <thead>
          <tr><th>Cylinder Category</th><th>Requested Refill Quantity</th><th>Truck Load Notes</th></tr>
        </thead>
        <tbody>
          <tr><td><strong>14.2 kg Domestic Filled</strong></td><td style="text-align:right;"><strong>${Number(demand.qty_14kg || 0)}</strong></td><td>Standard Domestic Supply</td></tr>
          <tr><td><strong>19 kg Commercial Filled</strong></td><td style="text-align:right;"><strong>${Number(demand.qty_19kg || 0)}</strong></td><td>Commercial Establishments</td></tr>
          <tr><td><strong>5 kg FTL / Mini Filled</strong></td><td style="text-align:right;"><strong>${Number(demand.qty_5kg || 0)}</strong></td><td>FTL &amp; Compact Connections</td></tr>
          <tr><th>Total Cylinders Demanded</th><th style="text-align:right;">${Number(demand.total_qty || 0)} Cylinders</th><th>${escapeHtml(demand.remarks || 'Regular Plant Dispatch')}</th></tr>
        </tbody>
      </table>

      <div class="sig-grid" style="grid-template-columns:repeat(2,1fr);margin-top:16px;">
        <div class="sig-box" style="min-height:70px;">
          <div><strong>Raised By</strong><br/>${escapeHtml(demand.requested_by_name || 'Manager')} (${formatIstDateTime(demand.created_at)})</div>
          <div class="sig-line">Manager / Authorized Signatory</div>
        </div>
        <div class="sig-box" style="min-height:70px;">
          <div><strong>Plant Dispatch Acknowledgement</strong><br/>${escapeHtml(demand.bottling_plant)}</div>
          <div class="sig-line">IOCL Plant Stamp &amp; Truck Challan No.</div>
        </div>
      </div>
    </div>
  `;
}

export function openIoclDemandModal({
  config = {},
  user,
  currentStock = { s14: 0, s19: 0, s5: 0, total: 0 },
  emptyRetToday = 0,
  today,
  existingDemands = [],
  onCreated,
}) {
  const threshold = Number(config?.lowStockThreshold || LOW_STOCK_REORDER_THRESHOLD);
  const totalAvail = Number(currentStock.total || 0);
  const isLow = totalAvail < threshold;
  const defPlant = config?.bottlingPlantName || 'IOCL Regional Bottling Plant Bottling Plant';
  const defExpDate = getIstDateOffset(1);
  const latestToday = (existingDemands || []).find((d) => d.demand_date === today) || null;

  openModal(
    'Process New Demand to IOCL Bottling Plant',
    `
      <div class="alert-banner ${isLow ? 'CRITICAL' : 'INFO'}" style="margin-bottom:12px;">
        <div>
          <strong>Current Godown Stock: ${totalAvail} cylinders</strong>
          (14.2kg: ${Number(currentStock.s14 || 0)} · 19kg: ${Number(currentStock.s19 || 0)} · 5kg: ${Number(currentStock.s5 || 0)})
          ${
            isLow
              ? `<br/>Below ${threshold}-cylinder threshold — raise an urgent truckload demand to IOCL now.`
              : `<br/>Threshold limit: ${threshold} cylinders. You can submit an advance plant demand below.`
          }
        </div>
      </div>

      ${
        latestToday
          ? `<div class="info-strip" style="margin-bottom:12px;">
              <span>Last demand raised today: <strong>${escapeHtml(latestToday.indent_ref)}</strong> (${latestToday.total_qty} cyl)</span>
              <span class="badge badge-green">Submitted</span>
            </div>`
          : ''
      }

      <form id="iocl-demand-form">
        <div class="grid-2">
          <div class="form-row">
            <label class="form-label" for="dem-plant">IOCL Bottling Plant *</label>
            <input class="input" id="dem-plant" name="bottling_plant" value="${escapeHtml(defPlant)}" required maxlength="120" />
          </div>
          <div class="form-row">
            <label class="form-label" for="dem-exp-date">Expected Plant Delivery Date *</label>
            <input class="input" id="dem-exp-date" type="date" name="expected_delivery_date" value="${escapeHtml(defExpDate)}" min="${escapeHtml(today)}" required />
          </div>
        </div>

        <div class="grid-3">
          <div class="form-row">
            <label class="form-label" for="dem-q14">14.2 kg Filled (Nos.) *</label>
            <input class="input dem-qty-in" id="dem-q14" type="number" min="0" max="5000" name="qty_14kg" value="250" required />
          </div>
          <div class="form-row">
            <label class="form-label" for="dem-q19">19 kg Commercial (Nos.) *</label>
            <input class="input dem-qty-in" id="dem-q19" type="number" min="0" max="5000" name="qty_19kg" value="40" required />
          </div>
          <div class="form-row">
            <label class="form-label" for="dem-q5">5 kg Mini (Nos.) *</label>
            <input class="input dem-qty-in" id="dem-q5" type="number" min="0" max="5000" name="qty_5kg" value="16" required />
          </div>
        </div>

        <div class="grid-2">
          <div class="form-row">
            <label class="form-label" for="dem-empties">Empties Ready for Return</label>
            <input class="input" id="dem-empties" type="number" min="0" max="5000" name="empties_ready" value="${Math.max(0, Number(emptyRetToday || 0))}" />
          </div>
          <div class="form-row">
            <label class="form-label" for="dem-prio">Priority</label>
            <select class="input" id="dem-prio" name="priority">
              <option value="URGENT_LOW_STOCK" ${isLow ? 'selected' : ''}>Urgent (Stock Below ${threshold})</option>
              <option value="ROUTINE" ${isLow ? '' : 'selected'}>Routine Replenishment</option>
            </select>
          </div>
        </div>

        <div class="form-row">
          <label class="form-label" for="dem-rem">Dispatch / Plant Instructions</label>
          <input class="input" id="dem-rem" name="remarks" maxlength="300" placeholder="e.g. Arrange early morning filled truck dispatch with empties return" value="${isLow ? `Urgent refill demand: stock fell to ${totalAvail} cylinders (< ${threshold}).` : ''}" />
        </div>

        <div class="info-strip" style="margin-bottom:12px;">
          <span>Total Demand Quantity</span>
          <strong class="mono" id="dem-total-lbl" style="font-size:16px;">306 cylinders</strong>
        </div>

        <button type="submit" class="btn ${isLow ? 'btn-danger' : 'btn-primary'} btn-block" id="btn-submit-iocl-demand">
          ${icon('truck', 16)} <span>Submit Demand to IOCL &amp; Generate Slip</span>
        </button>
      </form>
    `,
    (mBody, close) => {
      const updateSum = () => {
        const q14 = Number(mBody.querySelector('#dem-q14')?.value || 0);
        const q19 = Number(mBody.querySelector('#dem-q19')?.value || 0);
        const q5 = Number(mBody.querySelector('#dem-q5')?.value || 0);
        const lbl = mBody.querySelector('#dem-total-lbl');
        if (lbl) lbl.textContent = `${q14 + q19 + q5} cylinders`;
      };
      mBody.querySelectorAll('.dem-qty-in').forEach((inp) => inp.addEventListener('input', updateSum));

      mBody.querySelector('#iocl-demand-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          const created = await api.createIoclDemand({
            demand_date: today,
            bottling_plant: fd.get('bottling_plant'),
            qty_14kg: Number(fd.get('qty_14kg') || 0),
            qty_19kg: Number(fd.get('qty_19kg') || 0),
            qty_5kg: Number(fd.get('qty_5kg') || 0),
            empties_ready: Number(fd.get('empties_ready') || 0),
            priority: fd.get('priority'),
            expected_delivery_date: fd.get('expected_delivery_date'),
            current_stock_total: totalAvail,
            remarks: fd.get('remarks'),
          });
          showToast(`IOCL Demand ${created.indent_ref} raised (${created.total_qty} cyl)!`);
          close();
          if (typeof onCreated === 'function') await Promise.resolve(onCreated(created));
          const printHtml = buildIoclDemandPrintHtml({ config, demand: created, currentStock });
          triggerPrint(false, printHtml, user, {
            doc_key: `IOCL_DEMAND:${created.indent_ref}`,
            doc_type: 'IOCL_REFILL_DEMAND',
            doc_title: `IOCL Refill Demand ${created.indent_ref}`,
            doc_date: today,
            folder_ref: 'Folder 3 — IOCL Plant Indents',
          });
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    }
  );
}
