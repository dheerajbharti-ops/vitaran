// ============================================================================
// /accounts — ACCOUNTS MAKER-CHECKER VERIFICATION & DSS STAGE 2
// 100% Cashless (IOCL UPI + POS + Prepaid) + Critical App Match / RED Mismatch
// ============================================================================
import { api } from '../lib/api.js';
import { EXPENSE_CATEGORIES, HEAD_SANCTION_LIMIT_INR, canPrintOrDownload, formatExpenseFundingLabel } from '../data/areas.js';
import { daysUntil, escapeHtml, formatInr, formatIstDate, formatIstDateTime, getIstToday, sanitizeImageSrc, sanitizeSafeUrl } from '../lib/crypto.js';
import { compressCameraImage } from '../lib/imageCompress.js';
import { evaluateCashAdvanceCorroboration } from '../lib/corroboration.js';
import { t } from '../lib/i18n.js';
import { openModal, showToast } from '../components/layout.js';
import { icon } from '../components/icons.js';
import { bindFocusHub, renderDrilldownBar, renderMetricRow, renderPageHeader, renderRoleFocusHub, resolveFocusState } from '../components/flowKit.js';
import { renderSelfEssentialDataBannerHtml } from '../components/essentialDataTracker.js';
import {
  canCustomizePrintFormats,
  formatStudioBtnHtml,
  openAccountsFormatPreviewModal,
  openAgencyPrintFormatStudioModal,
  openExpenseSanctionPreviewModal,
} from '../components/reportModal.js';
import { renderAccountsVisualStripHtml } from '../components/visualKit.js';

export async function renderAccountsView(root, user, onNavigate) {
  const today = getIstToday();
  const [trips, dss, criticalMismatches, creditSales, allStockEntries, config, cashAdvanceState, padState, essentialState] = await Promise.all([
    api.listTrips({ fromDate: today, toDate: today }),
    api.getDss(today),
    api.listCriticalMismatches(),
    api.listCreditSales(),
    api.listStockEntries('ALL'),
    api.getConfig(),
    api.listCashAdvanceState(),
    api.getPadState().catch(() => null),
    api.listEssentialDataStatus().catch(() => null),
  ]);

  const plantCreditIntakes = (allStockEntries || []).filter(
    (s) => s.entry_type === 'PLANT_RECEIPT' && ['CREDIT', 'CLEARED'].includes(s.payment_status)
  );
  const labourEntries = (allStockEntries || []).filter(
    (s) => s.entry_type === 'PLANT_RECEIPT' && Number(s.labour_charges_inr || 0) > 0
  );
  const totalLabourInr = labourEntries.reduce((sum, s) => sum + Number(s.labour_charges_inr || 0), 0);

  const talliedTrips = trips.filter((tr) => tr.billing_in_at);
  const totUpi = talliedTrips.reduce((s, tr) => s + Number(tr.iocl_upi_inr || 0), 0);
  const totPos = talliedTrips.reduce((s, tr) => s + Number(tr.pos_machine_inr || 0), 0);
  const totPre = talliedTrips.reduce((s, tr) => s + Number(tr.prepaid_online_inr || 0), 0);
  const totVar = talliedTrips.reduce((s, tr) => s + Number(tr.payment_variance_inr || 0), 0);
  const defaultStlRef = `IOCL-BLR-STL-${today.replaceAll('-', '')}-01`;
  const acctMismatches = (criticalMismatches || []).filter((m) => m.domain === 'ACCOUNTS');

  const pendingCreditSales = creditSales.filter((c) => c.status === 'CREDIT_PENDING');
  const clearedCreditSales = creditSales.filter((c) => c.status !== 'CREDIT_PENDING');
  const pendingPlantCredit = plantCreditIntakes.filter((s) => s.payment_status === 'CREDIT');
  const clearedPlantCredit = plantCreditIntakes.filter((s) => s.payment_status !== 'CREDIT');
  const pendingCreditCount = pendingCreditSales.length + pendingPlantCredit.length;
  const overdueCreditCount =
    pendingCreditSales.filter((cs) => {
      const rem = daysUntil(cs.due_date);
      return rem !== null && rem < 0;
    }).length +
    pendingPlantCredit.filter((stk) => {
      const rem = stk.payment_due_date ? daysUntil(stk.payment_due_date) : null;
      return rem !== null && rem < 0;
    }).length;

  const expenses = cashAdvanceState?.expenses || [];
  const pendingAcctExp = expenses.filter((e) => e.status === 'PENDING_ACCOUNTS');
  const otherExp = expenses.filter((e) => e.status !== 'PENDING_ACCOUNTS');
  const stationFmt = config?.accountsExpenseFormat || null;
  const activeDrawal = cashAdvanceState?.activeDrawal || null;
  const reqs = cashAdvanceState?.requisitions || [];
  const pendingReqs = reqs.filter((r) => r.status === 'PENDING_ACCOUNTS');
  const pastReqs = reqs.filter((r) => r.status !== 'PENDING_ACCOUNTS');
  const corrob = evaluateCashAdvanceCorroboration(
    activeDrawal,
    cashAdvanceState?.expenses || [],
    cashAdvanceState?.stockEntries || allStockEntries || []
  );

  const smartAcctDefault = !padState?.initiated || padState?.isLow ? 'pad' : overdueCreditCount > 0 ? 'credits' : 'dss';
  const initialAcctFocus = resolveFocusState('vitaran_acct_tab', ['dss', 'credits', 'expenses', 'imprest', 'pad']);
  let viewMode = initialAcctFocus.mode; // 'hub' | 'drill'
  let activeTab = initialAcctFocus.activeTab || smartAcctDefault;

  const render = () => {
    const ACCT_HEAD_TITLES = {
      dss: 'Daily Sales (DSS Stage 2)',
      credits: 'Credit 5-Day SLA',
      expenses: 'Expense Verification',
      imprest: 'Imprest & Labour Ledger',
      pad: 'IOCL PAD Ledger',
    };

    const acctNowItems = [];
    if (padState && !padState.initiated) {
      acctNowItems.push({ id: 'acct-now-pad', severity: 'warn', label: "Initiate Today's IOCL PAD Balance", meta: 'Required so Godown plant receipts deduct accurately' });
    } else if (padState?.isLow) {
      acctNowItems.push({ id: 'acct-now-pad', severity: 'critical', label: `Low IOCL PAD Balance: ${formatInr(padState.currentBalanceInr)}`, meta: 'Below ₹3,00,000 minimum — record refill' });
    }
    if (overdueCreditCount > 0) {
      acctNowItems.push({ id: 'acct-now-cred', severity: 'critical', label: `${overdueCreditCount} Credit Sale(s) Overdue > 5 Days`, meta: 'Clear UTR payment on Credit SLA ledger' });
    }
    if (dss?.billing_prepared_at && !dss?.accounts_verified_at) {
      acctNowItems.push({ id: 'acct-now-dss', severity: 'warn', label: 'Verify DSS Stage 2 against Bank & SDMS', meta: formatInr(dss.gross_sales_inr) });
    }
    if (pendingAcctExp.length > 0) {
      acctNowItems.push({ id: 'acct-now-exp', severity: 'warn', label: `${pendingAcctExp.length} Expense Bill(s) Waiting Verification`, meta: 'Cross-verify vouchers before Manager forward' });
    }

    const acctVisualHtml = renderAccountsVisualStripHtml({
      upi: totUpi,
      pos: totPos,
      prepaid: totPre,
      padBalance: padState?.currentBalanceInr || 0,
      padMin: 300000,
      padInitiated: Boolean(padState?.initiated),
    });

    if (viewMode === 'hub') {
      root.innerHTML = renderRoleFocusHub({
        id: 'acct-focus-hub',
        roleTitle: 'Accounts Desk',
        meta: `${formatIstDate(today)} · PAD ${padState?.initiated ? formatInr(padState.currentBalanceInr) : 'Not Initiated'}`,
        scoresheetHtml: acctVisualHtml,
        doNowTitle: 'Needs Action Now',
        doNowItems: acctNowItems,
        emptyText: 'DSS, PAD ledger, credits, and expenses are all verified.',
        heads: [
          {
            key: 'dss',
            title: 'Daily Sales (DSS)',
            ico: 'calculator',
            badgeText: dss?.accounts_verified_at ? 'Verified' : dss?.billing_prepared_at ? 'Due' : 'Wait Billing',
            badgeClass: dss?.accounts_verified_at ? 'badge-green' : dss?.billing_prepared_at ? 'badge-amber' : 'badge-slate',
            meta: dss ? `${formatInr(dss.gross_sales_inr)} · Stage 2 bank check` : 'Stage 2 cashless verification',
          },
          {
            key: 'pad',
            title: 'IOCL PAD Ledger',
            ico: 'zap',
            badgeText: !padState?.initiated ? 'Init Due' : padState?.isLow ? '< ₹3L' : formatInr(padState.currentBalanceInr),
            badgeClass: padState?.isLow ? 'badge-red' : !padState?.initiated ? 'badge-amber' : 'badge-slate',
            meta: `Debits today: ${formatInr(padState?.totalDebitsTodayInr || 0)}`,
          },
          {
            key: 'credits',
            title: 'Credit 5-Day SLA',
            ico: 'clock',
            badgeText: pendingCreditCount ? `${pendingCreditCount} Pending` : 'Clear',
            badgeClass: overdueCreditCount ? 'badge-red' : pendingCreditCount ? 'badge-amber' : 'badge-slate',
            meta: overdueCreditCount ? `${overdueCreditCount} overdue >5d` : 'LGS & plant credit UTR settlement',
          },
          {
            key: 'expenses',
            title: 'Expenses',
            ico: 'receipt',
            badgeText: pendingAcctExp.length ? `${pendingAcctExp.length} Due` : 'Clear',
            badgeClass: pendingAcctExp.length ? 'badge-amber' : 'badge-slate',
            meta: 'Cross-verify bills & station formats',
          },
          {
            key: 'imprest',
            title: 'Imprest & Labour',
            ico: 'users',
            badgeText: pendingReqs.length ? `${pendingReqs.length} Req` : activeDrawal ? formatInr(corrob.corroboratedBalanceInr) : 'Open',
            badgeClass: pendingReqs.length ? 'badge-amber' : 'badge-slate',
            meta: '₹5,000 cash advance, cheques & labour ledger',
          },
        ],
      });

      bindFocusHub(root, {
        onNowClick: (id) => {
          viewMode = 'drill';
          if (id === 'acct-now-pad') activeTab = 'pad';
          else if (id === 'acct-now-cred') activeTab = 'credits';
          else if (id === 'acct-now-exp') activeTab = 'expenses';
          else activeTab = 'dss';
          sessionStorage.setItem('vitaran_acct_tab', activeTab);
          render();
        },
        onHeadClick: (headKey) => {
          viewMode = 'drill';
          activeTab = headKey;
          sessionStorage.setItem('vitaran_acct_tab', activeTab);
          render();
        },
      });
      return;
    }

    root.innerHTML = `
      ${renderDrilldownBar({
        backLabel: 'All Accounts Areas',
        activeTitle: ACCT_HEAD_TITLES[activeTab] || 'Accounts Desk',
      })}
      ${activeTab === 'dss' || activeTab === 'pad' ? acctVisualHtml : ''}

      ${
        activeTab === 'dss'
          ? `
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Daily Sales Summary (DSS) — Stage 2 Verification</h2>
              <p class="card-subtitle">Verify bank &amp; SDMS settlement figures against Billing Stage 1.</p>
            </div>
            ${
              dss?.is_locked
                ? `<span class="badge badge-green">LOCKED</span>`
                : dss?.accounts_verified_at
                ? `<span class="badge badge-navy">VERIFIED BY ACCOUNTS</span>`
                : dss?.billing_prepared_at
                ? `<span class="badge badge-amber">AWAITING ACCOUNTS</span>`
                : `<span class="badge badge-slate">AWAITING BILLING</span>`
            }
          </div>

          ${
            !dss?.billing_prepared_at
              ? `<p style="color:var(--slate-600);margin:0;">Billing Clerk must submit Stage 1 Daily Sales Summary on /billing first.</p>`
              : `
            ${renderMetricRow([
              { label: 'Cylinders (14.2/19/5)', value: `${dss.sold_14kg} / ${dss.sold_19kg} / ${dss.sold_5kg}`, note: `PR ${dss.pr_issued} · Hose ${dss.suraksha_hose_issued}` },
              { label: 'Billing Gross', value: formatInr(dss.gross_sales_inr), note: `By ${dss.billing_prepared_name}` },
              { label: 'UPI + POS', value: formatInr(Number(dss.iocl_upi_total_inr) + Number(dss.pos_total_inr)), note: `UPI ${formatInr(dss.iocl_upi_total_inr)} · POS ${formatInr(dss.pos_total_inr)}` },
              { label: 'Prepaid & Variance', value: formatInr(Number(dss.prepaid_total_inr || 0)), note: `Var ${formatInr(dss.net_variance_inr)}`, tone: Math.abs(Number(dss.net_variance_inr)) <= 1 ? 'ok' : 'danger' },
            ])}

            ${
              dss.accounts_verified_at
                ? `<div class="info-strip" style="margin-bottom:12px;">
                    <span>✓ <strong>Stage 2 Verified by ${escapeHtml(dss.accounts_verified_name)}</strong> at ${formatIstDateTime(dss.accounts_verified_at)}</span>
                    <span>Ref: <strong>${escapeHtml(dss.portal_settlement_ref)}</strong></span>
                  </div>`
                : `<form id="accounts-verify-dss-form">
                    <div class="grid-3">
                      <div class="form-row">
                        <label class="form-label" for="acct-bank-upi">Bank Verified IOCL UPI (₹) *</label>
                        <input class="input" type="number" step="0.01" min="0" id="acct-bank-upi" value="${Number(dss.iocl_upi_total_inr || 0)}" required />
                      </div>
                      <div class="form-row">
                        <label class="form-label" for="acct-bank-pos">Bank Verified POS Batch (₹) *</label>
                        <input class="input" type="number" step="0.01" min="0" id="acct-bank-pos" value="${Number(dss.pos_total_inr || 0)}" required />
                      </div>
                      <div class="form-row">
                        <label class="form-label" for="acct-bank-pre">SDMS Verified Prepaid (₹) *</label>
                        <input class="input" type="number" step="0.01" min="0" id="acct-bank-pre" value="${Number(dss.prepaid_total_inr || 0)}" required />
                      </div>
                    </div>

                    <div id="acct-record-match-box" style="margin-bottom:12px;"></div>

                    <div id="acct-mismatch-controls" style="display:none;margin-bottom:12px;">
                      <div class="form-row">
                        <label class="form-label" for="acct-mismatch-rem" style="color:var(--red-700);">Mandatory Accounts Mismatch Remarks (Manager Reason Required) *</label>
                        <input class="input" id="acct-mismatch-rem" placeholder="Explain exact bank/SDMS vs Billing discrepancy (>= 8 chars)..." />
                      </div>
                      <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;color:var(--red-700);cursor:pointer;margin-bottom:8px;">
                        <input type="checkbox" id="acct-mismatch-chk" />
                        <span>I confirm this critical Accounts settlement mismatch and raise RED alert to stakeholders &amp; Manager.</span>
                      </label>
                      <button type="button" class="btn btn-danger btn-block" id="btn-acct-log-mismatch">
                        ${icon('alert', 16)} <span>Confirm RED Accounts Mismatch &amp; Alert All</span>
                      </button>
                    </div>

                    <div class="grid-2">
                      <div class="form-row">
                        <label class="form-label">IOCL SDMS / Bank Settlement Ref No *</label>
                        <input class="input" name="portal_settlement_ref" id="acct-ref-in" value="${escapeHtml(defaultStlRef)}" required />
                      </div>
                      <div class="form-row">
                        <label class="form-label">Bank Settlement Recon Status *</label>
                        <select class="input" name="bank_settlement_status" id="acct-bank-status">
                          <option value="SETTLED" ${(dss.bank_settlement_status || 'UNSETTLED') === 'SETTLED' ? 'selected' : ''}>SETTLED — Bank Credit Verified</option>
                          <option value="UNSETTLED" ${(dss.bank_settlement_status || 'UNSETTLED') === 'UNSETTLED' ? 'selected' : ''}>UNSETTLED — Awaiting Bank Value Date</option>
                          <option value="DISCREPANCY" ${dss.bank_settlement_status === 'DISCREPANCY' ? 'selected' : ''}>DISCREPANCY — Flagged for Review</option>
                        </select>
                      </div>
                      <div class="form-row">
                        <label class="form-label">Bank Credit / UTR Ref</label>
                        <input class="input" name="bank_settlement_ref" value="${escapeHtml(dss.bank_settlement_ref || defaultStlRef)}" placeholder="NEFT / Batch Settlement ID" />
                      </div>
                      <div class="form-row">
                        <label class="form-label">Accounts Verification Notes</label>
                        <input class="input" name="remarks" id="acct-rem-in" value="Bank credit & POS batch matched" />
                        <div class="quick-chips">
                          <button type="button" class="chip-btn" data-acct-chip="Bank credit & POS batch matched">Bank &amp; POS Matched</button>
                          <button type="button" class="chip-btn" data-acct-chip="Verified against IOCL SDMS & UPI receipts">IOCL SDMS Tallied</button>
                        </div>
                      </div>
                    </div>
                    <label style="display:flex;align-items:flex-start;gap:8px;margin-bottom:12px;font-weight:600;font-size:13px;cursor:pointer;">
                      <input type="checkbox" id="acct-verify-chk" required />
                      <span>I independently verified POS summary, official UPI receipts, and prepaid online settlement (100% cashless).</span>
                    </label>
                    <button type="submit" class="btn btn-success btn-block" id="btn-acct-submit-stage2">${icon('check', 17)} <span>${escapeHtml(t('acct_verify_btn'))}</span></button>
                  </form>`
            }

            ${
              acctMismatches.length
                ? `<div style="margin-top:14px;">
                    <strong style="font-size:12.5px;color:var(--red-700);">Logged Accounts Critical Mismatches</strong>
                    <div class="table-wrap" style="margin-top:6px;">
                      <table class="table">
                        <thead><tr><th>Date &amp; Ref</th><th>DSS vs Bank Verified</th><th>Remarks</th><th>Manager Reason</th></tr></thead>
                        <tbody>
                          ${acctMismatches
                            .map(
                              (m) => `<tr>
                                <td><strong>${escapeHtml(m.report_date)}</strong> <span class="badge badge-red">${escapeHtml(m.variance_text)}</span></td>
                                <td>DSS: ${escapeHtml(m.expected_summary)}<br/>Bank: ${escapeHtml(m.entered_summary)}</td>
                                <td>${escapeHtml(m.staff_remarks)}</td>
                                <td>${m.resolved_at ? `<span class="badge badge-amber">${escapeHtml(m.manager_reason)}</span>` : `<span class="badge badge-red">Awaiting Manager Reason</span>`}</td>
                              </tr>`
                            )
                            .join('')}
                        </tbody>
                      </table>
                    </div>
                  </div>`
                : ''
            }
          `
          }
        </div>

        <details class="vitaran-details">
          <summary>Today's Tallied Trips Breakdown (${talliedTrips.length}) • Digital Total ${formatInr(totUpi + totPos + totPre)}</summary>
          <div class="vitaran-details-body">
            <div class="table-wrap">
              <table class="table">
                <thead>
                  <tr><th>Vehicle &amp; Driver</th><th>Billing</th><th>Ret.</th><th>UPI ₹</th><th>POS ₹</th><th>Prepaid ₹</th><th>Var ₹</th><th>Slip</th></tr>
                </thead>
                <tbody>
                  ${
                    talliedTrips.length
                      ? talliedTrips
                          .map(
                            (tr) => `<tr>
                              <td><strong>${escapeHtml(tr.vehicle_reg_no)}</strong><div style="font-size:11px;color:var(--slate-500);">${escapeHtml(tr.driver_name)}</div></td>
                              <td>${escapeHtml(tr.billing_in_name)}</td>
                              <td>${tr.billing_returned_invoices ?? 0}</td>
                              <td>${formatInr(tr.iocl_upi_inr)}</td>
                              <td>${formatInr(tr.pos_machine_inr)}</td>
                              <td>${formatInr(tr.prepaid_online_inr)}</td>
                              <td><span class="badge ${Math.abs(Number(tr.payment_variance_inr || 0)) <= 1 ? 'badge-green' : 'badge-red'}">${formatInr(tr.payment_variance_inr)}</span></td>
                              <td>${tr.pos_slip_photo_data_url || tr.pos_slip_photo_path ? `<button type="button" class="btn btn-sm btn-outline" data-view-slip="${escapeHtml(tr.trip_id)}">Slip</button>` : '—'}</td>
                            </tr>`
                          )
                          .join('')
                      : `<tr><td colspan="8" style="color:var(--slate-500);">No trips tallied by Billing Clerk yet today.</td></tr>`
                  }
                </tbody>
                ${
                  talliedTrips.length
                    ? `<tfoot><tr><td colspan="3">TOTAL (${talliedTrips.length})</td><td>${formatInr(totUpi)}</td><td>${formatInr(totPos)}</td><td>${formatInr(totPre)}</td><td>${formatInr(totVar)}</td><td>—</td></tr></tfoot>`
                    : ''
                }
              </table>
            </div>
          </div>
        </details>
      `
          : activeTab === 'credits'
          ? `
        <div class="card" id="acct-credit-settlement-card">
          <div class="card-header">
            <div>
              <h2 class="card-title">${icon('alert', 17)} <span>Pending LGS &amp; Plant Credit Settlement (Daily Follow-Up Till Bank Credit)</span></h2>
              <p class="card-subtitle">Forward daily payment due reminders to Manager &amp; Supervisor until payment is received and credited in bank.</p>
            </div>
            <span class="badge ${overdueCreditCount ? 'badge-red' : 'badge-navy'}">${pendingCreditCount} Pending</span>
          </div>
          <details class="vitaran-details" style="margin-bottom:12px;">
            <summary>+ Log LGS Truckload Credit (Payment Due Tracking)</summary>
            <div class="vitaran-details-body">
              <form id="acct-lgs-credit-form">
                <div class="grid-3">
                  <div class="form-row"><label class="form-label">LGS Unit / Party *</label><input class="input" name="party_name" value="LGS — Central Distribution Hub Bulk Truckload" required /></div>
                  <div class="form-row"><label class="form-label">Truck / Challan Ref</label><input class="input" name="vehicle_or_challan_ref" placeholder="Truck / Challan No" /></div>
                  <div class="form-row"><label class="form-label">Dispatch Date *</label><input class="input" type="date" name="sale_date" value="${today}" required /></div>
                  <div class="form-row"><label class="form-label">14.2 kg Qty</label><input class="input" type="number" min="0" name="cylinders_14kg" value="180" /></div>
                  <div class="form-row"><label class="form-label">19 kg Qty</label><input class="input" type="number" min="0" name="cylinders_19kg" value="0" /></div>
                  <div class="form-row"><label class="form-label">Amount Due (₹) *</label><input class="input" type="number" step="0.01" min="1" name="amount_inr" value="${(180 * Number(config?.rspRates?.kg14 || 853)).toFixed(2)}" required /></div>
                </div>
                <div class="form-row"><label class="form-label">Remarks</label><input class="input" name="remarks" placeholder="Credit truckload dispatch remarks" /></div>
                <button type="submit" class="btn btn-primary">${icon('check', 14)} <span>Log LGS Credit Truckload → Daily Reminder</span></button>
              </form>
            </div>
          </details>
          <div class="table-wrap" style="margin-bottom:12px;">
            <table class="table">
              <thead><tr><th>Type &amp; Party / Challan</th><th>Date &amp; Due</th><th>Amount ₹</th><th>Status &amp; Reminder</th><th>Actions</th></tr></thead>
              <tbody>
                ${
                  pendingCreditCount
                    ? [
                        ...pendingCreditSales.map((cs) => {
                          const rem = daysUntil(cs.due_date);
                          const isOv = rem !== null && rem < 0;
                          const remCnt = Number(cs.reminder_count || 0);
                          return `<tr>
                            <td>
                              ${cs.is_truckload ? `<span class="badge badge-navy">TRUCKLOAD</span> ` : ''}
                              <span class="badge badge-slate">${escapeHtml(cs.destination_type || 'LGS')}</span>
                              <strong>${escapeHtml(cs.party_name)}</strong>
                              ${cs.vehicle_or_challan_ref ? `<div class="calm-muted">Ref: ${escapeHtml(cs.vehicle_or_challan_ref)}</div>` : ''}
                              <div class="calm-muted">${escapeHtml(cs.remarks || '')}</div>
                            </td>
                            <td>Sent ${formatIstDate(cs.sale_date)}<br/><strong>Due ${formatIstDate(cs.due_date)}</strong></td>
                            <td><strong>${formatInr(cs.amount_inr)}</strong></td>
                            <td>
                              ${isOv ? `<span class="badge badge-red">OVERDUE &gt;5D (${Math.abs(rem)}d)</span>` : `<span class="badge badge-amber">${rem !== null ? `${rem}d left` : 'PENDING'}</span>`}
                              ${
                                cs.last_reminder_forwarded_at
                                  ? `<div style="margin-top:3px;"><span class="badge badge-navy">Forwarded Mgr &amp; Sup (${remCnt}×)</span></div>`
                                  : `<div class="calm-muted" style="margin-top:3px;">Pending daily reminder forward</div>`
                              }
                            </td>
                            <td>
                              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                                <button type="button" class="btn btn-sm btn-outline" data-acct-remind-cs="${escapeHtml(cs.credit_sale_id)}">Forward Daily Reminder → Mgr &amp; Sup</button>
                                <button type="button" class="btn btn-sm btn-primary" data-acct-modal-cs="${escapeHtml(cs.credit_sale_id)}">Bank Credited (UTR) ✓</button>
                              </div>
                            </td>
                          </tr>`;
                        }),
                        ...pendingPlantCredit.map((stk) => {
                          const rem = stk.payment_due_date ? daysUntil(stk.payment_due_date) : null;
                          const isOv = rem !== null && rem < 0;
                          return `<tr>
                            <td><span class="badge badge-navy">PLANT</span> <strong>${escapeHtml(stk.challan_no || stk.plant_truck_no)}</strong></td>
                            <td>Intake ${formatIstDate(stk.entry_date)}<br/><strong>Due ${stk.payment_due_date ? formatIstDate(stk.payment_due_date) : '—'}</strong></td>
                            <td><strong>${formatInr(stk.invoice_amount_inr)}</strong></td>
                            <td>${isOv ? `<span class="badge badge-red">OVERDUE &gt;5D (${Math.abs(rem)}d)</span>` : `<span class="badge badge-amber">${rem !== null ? `${rem}d left` : 'CREDIT'}</span>`}</td>
                            <td><button type="button" class="btn btn-sm btn-primary" data-acct-modal-stk="${escapeHtml(stk.entry_id)}">Record UTR →</button></td>
                          </tr>`;
                        }),
                      ].join('')
                    : `<tr><td colspan="5" style="color:var(--green-700);">All LGS credit sales and plant credit intakes are cleared ✓</td></tr>`
                }
              </tbody>
            </table>
          </div>

          ${
            clearedCreditSales.length + clearedPlantCredit.length > 0
              ? `<details class="vitaran-details" style="margin-bottom:0;">
                  <summary>Cleared Credit History (${clearedCreditSales.length + clearedPlantCredit.length})</summary>
                  <div class="vitaran-details-body">
                    <div class="table-wrap">
                      <table class="table">
                        <thead><tr><th>Party / Challan</th><th>Date</th><th>Amount ₹</th><th>UTR / Cleared</th></tr></thead>
                        <tbody>
                          ${[
                            ...clearedCreditSales.map((cs) => `<tr><td><strong>${escapeHtml(cs.party_name)}</strong></td><td>${formatIstDate(cs.sale_date)}</td><td>${formatInr(cs.amount_inr)}</td><td><span class="badge badge-green">UTR: ${escapeHtml(cs.payment_ref || 'Cleared')}</span></td></tr>`),
                            ...clearedPlantCredit.map((stk) => `<tr><td><strong>${escapeHtml(stk.challan_no || stk.plant_truck_no)}</strong></td><td>${formatIstDate(stk.entry_date)}</td><td>${formatInr(stk.invoice_amount_inr)}</td><td><span class="badge badge-green">Ref: ${escapeHtml(stk.payment_ref || 'Cleared')}</span></td></tr>`),
                          ].join('')}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </details>`
              : ''
          }
        </div>
      `
          : activeTab === 'expenses'
          ? `
        <div class="card" id="acct-expense-verify-card">
          <div class="card-header">
            <div>
              <h2 class="card-title">${icon('receipt', 17)} <span>Expense Cross-Verification Queue</span></h2>
              <p class="card-subtitle">Manager Initiates → Accounts Cross-Verifies &amp; Returns to Manager → Manager Forwards → Agency Head.</p>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              ${canCustomizePrintFormats(user) ? formatStudioBtnHtml('btn-acct-format-studio', 'SANCTION_UPTO_5000', 'Print / Share Format') : ''}
              <span class="badge ${pendingAcctExp.length ? 'badge-amber' : 'badge-green'}">${pendingAcctExp.length} Pending</span>
            </div>
          </div>

          ${
            stationFmt
              ? `<div class="info-strip" id="acct-station-format-box">
                  <span>✓ <strong>Station Expense Format on File:</strong> ${escapeHtml(stationFmt.name || 'Format')} (${escapeHtml(stationFmt.uploadedByName || 'Accounts')})
                    <span class="badge ${stationFmt.onboarding_status === 'PENDING_SUPERVISOR' ? 'badge-amber' : stationFmt.onboarding_status === 'PENDING_MANAGER' ? 'badge-navy' : stationFmt.onboarding_status === 'RETURNED' ? 'badge-red' : 'badge-green'}" style="margin-left:6px;">
                      ${stationFmt.onboarding_status === 'PENDING_SUPERVISOR' ? 'Pending Supervisor Vet' : stationFmt.onboarding_status === 'PENDING_MANAGER' ? 'Vetted · Pending Manager Auth' : stationFmt.onboarding_status === 'RETURNED' ? 'Returned' : 'Approved ✓'}
                    </span>
                  </span>
                  <div style="display:flex;gap:6px;align-items:center;">
                    <button type="button" class="btn btn-sm btn-outline" id="btn-acct-view-master-fmt">${icon('eye', 13)} <span>View</span></button>
                    <label class="btn btn-sm btn-outline" for="acct-master-exp-fmt-file" style="cursor:pointer;">Replace</label>
                    <input type="file" accept="image/*,application/pdf" id="acct-master-exp-fmt-file" style="display:none;" />
                  </div>
                </div>`
              : `<div class="alert-banner WARNING" id="acct-station-format-box" style="margin-bottom:12px;">
                  <div><strong>Station Expense Approval Format Required Once:</strong> Upload the agency approval template (JPEG/PNG/PDF) before cross-verifying expenses.</div>
                  <div style="display:flex;gap:8px;align-items:center;">
                    <label class="btn btn-sm btn-primary" for="acct-master-exp-fmt-file" style="cursor:pointer;">${icon('upload', 14)} <span>Upload Format (Once)</span></label>
                    <input type="file" accept="image/*,application/pdf" id="acct-master-exp-fmt-file" style="display:none;" />
                  </div>
                </div>`
          }

          <div class="table-wrap" style="margin-bottom:12px;">
            <table class="table">
              <thead><tr><th>Date &amp; Particulars</th><th>Initiated By</th><th>Amount &amp; Source</th><th>Cross-Verification Action</th></tr></thead>
              <tbody>
                ${
                  pendingAcctExp.length
                    ? pendingAcctExp
                        .map((ex) => {
                          const eid = escapeHtml(ex.expense_id);
                          const isOver5k = Number(ex.amount_inr || 0) > HEAD_SANCTION_LIMIT_INR;
                          return `<tr>
                            <td><strong>${formatIstDate(ex.expense_date)}</strong> • ${escapeHtml(EXPENSE_CATEGORIES[ex.category] || ex.category)}${ex.source_ref_type ? ` <span class="badge badge-navy">Auto-Routed: ${escapeHtml(ex.source_ref_type)}</span>` : ''}<div style="font-size:12px;">${escapeHtml(ex.description)}</div></td>
                            <td>${escapeHtml(ex.logged_by_name)}<div class="calm-muted">${formatIstDateTime(ex.created_at)}</div></td>
                            <td><strong>${formatInr(ex.amount_inr)}</strong><div class="calm-muted">${isOver5k ? '> ₹5k Recommend' : '≤ ₹5k Sanction'} · ${escapeHtml(formatExpenseFundingLabel(ex))}</div></td>
                            <td><button type="button" class="btn btn-sm btn-primary" data-acct-modal-exp="${eid}">Cross-Verify →</button></td>
                          </tr>`;
                        })
                        .join('')
                    : `<tr><td colspan="4" style="color:var(--green-700);">No expenses pending Accounts verification ✓</td></tr>`
                }
              </tbody>
            </table>
          </div>

          ${
            otherExp.length
              ? `<details class="vitaran-details" style="margin-bottom:0;">
                  <summary>Processed Expense History (${otherExp.length})</summary>
                  <div class="vitaran-details-body">
                    <div class="table-wrap">
                      <table class="table">
                        <thead><tr><th>Date &amp; Particulars</th><th>Amount</th><th>Status</th><th>Voucher</th></tr></thead>
                        <tbody>
                          ${otherExp
                            .map((ex) => {
                              const eid = escapeHtml(ex.expense_id);
                              const canPrint = ['SANCTIONED_HEAD', 'RECOMMENDED_BY_HEAD'].includes(ex.status);
                              return `<tr>
                                <td><strong>${formatIstDate(ex.expense_date)}</strong> · ${escapeHtml(ex.description)}${ex.source_ref_type ? ` <span class="badge badge-slate">Auto-Routed: ${escapeHtml(ex.source_ref_type)}</span>` : ''}</td>
                                <td><strong>${formatInr(ex.amount_inr)}</strong></td>
                                <td><span class="badge ${ex.status === 'SANCTIONED_HEAD' ? 'badge-green' : ex.status === 'REJECTED' ? 'badge-red' : 'badge-navy'}">${escapeHtml(ex.status === 'ACCOUNTS_VERIFIED' ? 'RETURNED TO MGR' : ex.status)}</span></td>
                                <td>${canPrint ? `<button type="button" class="btn btn-sm btn-outline" data-acct-print-exp="${eid}">${icon('eye', 13)} <span>Order</span></button>` : '—'}</td>
                              </tr>`;
                            })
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
          : activeTab === 'imprest'
          ? `
        <div class="card" id="acct-cash-advance-card">
          <div class="card-header">
            <div>
              <h2 class="card-title">${icon('calculator', 17)} <span>₹5,000 Cash Advance Imprest &amp; Cheque Approvals</span></h2>
              <p class="card-subtitle">App corroborates Drawal + Carry-Fwd − Tagged Labour − Tagged Petty Expenses.</p>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              ${canCustomizePrintFormats(user) ? formatStudioBtnHtml('btn-acct-adv-format-studio', 'CUSTOM_AGENCY_FORM', 'Share / Fresh Format') : ''}
              <span class="badge badge-navy">${pendingReqs.length} Request(s) Pending</span>
            </div>
          </div>

          ${
            activeDrawal
              ? renderMetricRow([
                  { label: 'Active Cheque', value: activeDrawal.cheque_no, note: activeDrawal.drawal_code },
                  { label: 'Advance Pool', value: formatInr(corrob.totalPoolInr), note: `Drawal ${formatInr(corrob.chequeAmountInr)} + Carry ${formatInr(corrob.openingCarryForwardInr)}` },
                  { label: 'Tagged Deductions', value: formatInr(corrob.totalTaggedSpentInr), note: `Lab ${formatInr(corrob.totalLabourInr)} · Petty ${formatInr(corrob.totalPettyInr)}` },
                  { label: 'App Balance', value: formatInr(corrob.corroboratedBalanceInr), note: activeDrawal.holder_name, tone: 'ok' },
                ])
              : `<form id="acct-issue-initial-adv-form" style="padding:14px 0;border-bottom:1px solid var(--border-hairline);margin-bottom:14px;">
                  <strong style="font-size:14px;">Issue Opening ₹5,000 Cash Advance Cheque Drawal</strong>
                  <div class="grid-4" style="margin-top:8px;">
                    <div class="form-row"><label class="form-label">Cheque No *</label><input class="input" name="cheque_no" placeholder="CHQ-441901" required /></div>
                    <div class="form-row"><label class="form-label">Amount (₹) *</label><input class="input" type="number" step="0.01" min="1" name="amount_inr" value="5000" required /></div>
                    <div class="form-row"><label class="form-label">Drawal Date</label><input class="input" type="date" name="drawal_date" value="${today}" required /></div>
                    <div class="form-row"><label class="form-label">Remarks</label><input class="input" name="remarks" value="Standing ₹5,000 Manager Imprest" /></div>
                  </div>
                  <button type="submit" class="btn btn-primary">${icon('check', 14)} <span>Issue Opening Cash Advance Drawal</span></button>
                </form>`
          }

          <strong style="font-size:13px;display:block;margin-bottom:6px;">Pending Cheque Requisitions (${pendingReqs.length})</strong>
          <div class="table-wrap" style="margin-bottom:12px;">
            <table class="table">
              <thead><tr><th>Req Date &amp; Manager</th><th>Requested &amp; Purpose</th><th>Declared vs System</th><th>Review</th></tr></thead>
              <tbody>
                ${
                  pendingReqs.length
                    ? pendingReqs
                        .map((r) => {
                          const rid = escapeHtml(r.requisition_id);
                          return `<tr>
                            <td><strong>${formatIstDate(r.req_date)}</strong><div class="calm-muted">${escapeHtml(r.requested_by_name)}</div></td>
                            <td><strong>${formatInr(r.requested_amount_inr)}</strong><div class="calm-muted">${escapeHtml(r.purpose_remarks)}</div></td>
                            <td>
                              Decl: <strong>${formatInr(r.manager_declared_balance_inr)}</strong> · Sys: <strong>${formatInr(r.system_corroborated_balance_inr)}</strong><br/>
                              <span class="badge ${r.corroboration_status === 'MATCHED' ? 'badge-green' : 'badge-red'}">${escapeHtml(r.corroboration_status)}</span>
                            </td>
                            <td><button type="button" class="btn btn-sm btn-primary" data-acct-modal-req="${rid}">Issue / Review →</button></td>
                          </tr>`;
                        })
                        .join('')
                    : `<tr><td colspan="4" style="color:var(--green-700);">No pending cheque requisitions ✓</td></tr>`
                }
              </tbody>
            </table>
          </div>

          ${
            pastReqs.length
              ? `<details class="vitaran-details">
                  <summary>Past Cheque Requisitions (${pastReqs.length})</summary>
                  <div class="vitaran-details-body">
                    <div class="table-wrap">
                      <table class="table">
                        <thead><tr><th>Date</th><th>Requested</th><th>Declared / Sys</th><th>Status &amp; Cheque</th></tr></thead>
                        <tbody>
                          ${pastReqs
                            .map(
                              (r) => `<tr>
                                <td>${formatIstDate(r.req_date)}</td>
                                <td>${formatInr(r.requested_amount_inr)}</td>
                                <td>${formatInr(r.manager_declared_balance_inr)} / ${formatInr(r.system_corroborated_balance_inr)}</td>
                                <td><span class="badge ${r.status === 'APPROVED_CHEQUE_ISSUED' ? 'badge-green' : 'badge-red'}">${escapeHtml(r.status)}</span> ${r.new_cheque_no ? `<strong>${escapeHtml(r.new_cheque_no)}</strong>` : ''}</td>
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

          <details class="vitaran-details" id="acct-labour-ledger-card" style="margin-bottom:0;">
            <summary>Plant Unloading Labour Ledger (${labourEntries.length} • ${formatInr(totalLabourInr)})</summary>
            <div class="vitaran-details-body">
              <div class="table-wrap">
                <table class="table">
                  <thead><tr><th>Receipt Date</th><th>Truck &amp; Challan</th><th>Labour ₹</th><th>Source &amp; Paid By</th></tr></thead>
                  <tbody>
                    ${
                      labourEntries.length
                        ? labourEntries
                            .map((s) => {
                              const payerRole = s.labour_logged_by_role === 'SHIFT_SUPERVISOR' ? 'Supervisor' : s.labour_logged_by_role === 'AGENCY_HEAD' ? 'AGENCY_HEAD' : 'Manager';
                              return `<tr>
                                <td><strong>${formatIstDate(s.entry_date)}</strong></td>
                                <td>${escapeHtml(s.plant_truck_no || '—')} · ${escapeHtml(s.challan_no || '')}</td>
                                <td><strong>${formatInr(s.labour_charges_inr)}</strong><div style="font-size:11px;color:var(--slate-500);">${escapeHtml(s.labour_remarks || '—')}</div></td>
                                <td><span class="badge ${s.labour_paid_from_advance ? 'badge-amber' : 'badge-navy'}">${s.labour_paid_from_advance ? '₹5k Advance' : 'Direct'}</span> · ${escapeHtml(s.labour_logged_by_name || payerRole)}</td>
                              </tr>`;
                            })
                            .join('')
                        : `<tr><td colspan="4" style="color:var(--slate-500);">No plant unloading labour charges recorded yet.</td></tr>`
                    }
                  </tbody>
                </table>
              </div>
            </div>
          </details>
        </div>
      `
          : activeTab === 'pad'
          ? `
        <div class="card" id="acct-pad-card">
          <div class="card-header">
            <div>
              <h2 class="card-title">${icon('zap', 17)} <span>IOCL PAD Balance &amp; Stock Ledger</span></h2>
              <p class="card-subtitle">Auto-deducts on plant receipts · &lt; ₹3L alerts Agency Head &amp; Manager.</p>
            </div>
            <span class="badge ${!padState?.initiated ? 'badge-amber' : padState?.isLow ? 'badge-red' : 'badge-green'}">
              ${!padState?.initiated ? 'NOT INITIATED' : padState?.isLow ? `LOW PAD: ${formatInr(padState.currentBalanceInr)}` : `OK: ${formatInr(padState.currentBalanceInr)}`}
            </span>
          </div>

          <details class="vitaran-details" style="margin-bottom:14px;" ${!padState?.initiated || padState?.isLow ? 'open' : ''}>
            <summary>${!padState?.initiated ? 'Initiate Today’s IOCL PAD Balance (Required)' : padState?.isLow ? 'Refill / Update IOCL PAD Balance (Low Balance Alert)' : '+ Update PAD Balance / Record Refill Deposit'}</summary>
            <div class="vitaran-details-body">
              <div class="grid-2">
                <form id="acct-pad-init-form" style="border:1px solid var(--border-hairline);border-radius:10px;padding:12px;">
                  <strong style="font-size:13.5px;display:block;margin-bottom:8px;">1. Initiate / Set Current PAD Balance Today</strong>
                  <div class="form-row">
                    <label class="form-label">Current IOCL PAD Balance (₹) *</label>
                    <input class="input" type="number" step="0.01" min="0" name="balance_inr" value="${padState?.initiated ? Number(padState.currentBalanceInr || 0) : 450000}" required />
                  </div>
                  <div class="grid-2">
                    <div class="form-row"><label class="form-label">Date</label><input class="input" type="date" name="as_of_date" value="${today}" required /></div>
                    <div class="form-row"><label class="form-label">IOCL Portal Ref</label><input class="input" name="reference_no" placeholder="PAD-OPEN-${today.replaceAll('-', '')}" /></div>
                  </div>
                  <div class="form-row"><label class="form-label">Remarks</label><input class="input" name="remarks" value="Current PAD balance initiated by Accounts" /></div>
                  <button type="submit" class="btn btn-primary btn-block">${icon('check', 15)} <span>Save / Initiate PAD Balance</span></button>
                </form>

                <form id="acct-pad-refill-form" style="border:1px solid var(--border-hairline);border-radius:10px;padding:12px;">
                  <strong style="font-size:13.5px;display:block;margin-bottom:8px;">2. Record IOCL PAD Refill / Deposit</strong>
                  <div class="form-row">
                    <label class="form-label">Refill Amount Deposited (₹) *</label>
                    <input class="input" type="number" step="0.01" min="1" name="amount_inr" value="200000" required />
                  </div>
                  <div class="grid-2">
                    <div class="form-row"><label class="form-label">Deposit Date</label><input class="input" type="date" name="txn_date" value="${today}" required /></div>
                    <div class="form-row"><label class="form-label">RTGS / UTR Ref *</label><input class="input" name="reference_no" placeholder="IOCL-PAD-RTGS-..." required /></div>
                  </div>
                  <div class="form-row"><label class="form-label">Remarks</label><input class="input" name="remarks" value="IOCL PAD Refill above ₹3,00,000 minimum" /></div>
                  <button type="submit" class="btn btn-success btn-block">${icon('plus', 15)} <span>Credit PAD Refill</span></button>
                </form>
              </div>
            </div>
          </details>

          <div class="table-wrap">
            <table class="table">
              <thead><tr><th>Date</th><th>Type</th><th>Amount ₹</th><th>PAD Balance After ₹</th><th>Ref &amp; Particulars</th><th>Logged By</th></tr></thead>
              <tbody>
                ${
                  (padState?.entries || []).length
                    ? (padState?.entries || [])
                        .map(
                          (tx) => `<tr>
                            <td><strong>${formatIstDate(tx.txn_date)}</strong></td>
                            <td><span class="badge ${tx.txn_type === 'STOCK_RECEIPT_DEBIT' ? 'badge-red' : tx.txn_type === 'REFILL_CREDIT' ? 'badge-green' : 'badge-navy'}">${escapeHtml(tx.txn_type)}</span></td>
                            <td>${tx.txn_type === 'STOCK_RECEIPT_DEBIT' ? `-${formatInr(tx.amount_inr)}` : `+${formatInr(tx.amount_inr)}`}</td>
                            <td><strong style="color:${Number(tx.balance_after_inr) < 300000 ? 'var(--red-700)' : 'inherit'};">${formatInr(tx.balance_after_inr)}</strong></td>
                            <td>${escapeHtml(tx.reference_no || '—')}<div class="calm-muted">${escapeHtml(tx.remarks || '')}</div></td>
                            <td>${escapeHtml(tx.created_by_name || '—')}</td>
                          </tr>`
                        )
                        .join('')
                    : `<tr><td colspan="6" style="color:var(--slate-500);">No PAD transactions recorded yet. Initiate current PAD balance above.</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      `
          : ''
      }
    `;

    bindFocusHub(root, {
      onBack: () => {
        viewMode = 'hub';
        sessionStorage.removeItem('vitaran_acct_tab');
        render();
      },
    });
    root.querySelectorAll('[data-atab]').forEach((b) => {
      b.addEventListener('click', () => {
        activeTab = b.getAttribute('data-atab');
        sessionStorage.setItem('vitaran_acct_tab', activeTab);
        render();
      });
    });

  root.querySelectorAll('[data-acct-chip]').forEach((b) => {
    b.addEventListener('click', () => {
      const inp = root.querySelector('#acct-rem-in');
      if (inp) inp.value = b.getAttribute('data-acct-chip');
    });
  });

  root.querySelectorAll('[data-view-slip]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const tr = talliedTrips.find((tItem) => tItem.trip_id === btn.getAttribute('data-view-slip'));
      const metaSummary = tr
        ? `<div class="kpi-box" style="margin-bottom:10px;"><div class="kpi-label">${escapeHtml(tr.vehicle_reg_no)} — ${escapeHtml(tr.driver_name)}</div><div style="font-size:13px;">POS: <strong>${formatInr(tr.pos_machine_inr)}</strong> | IOCL UPI: <strong>${formatInr(tr.iocl_upi_inr)}</strong></div></div>`
        : '';
      if (tr?.pos_slip_photo_data_url) {
        const safeImg = sanitizeImageSrc(tr.pos_slip_photo_data_url);
        openModal(
          'POS Settlement Slip',
          safeImg
            ? `${metaSummary}<img src="${escapeHtml(safeImg)}" style="max-width:100%;border-radius:10px;" alt="POS Slip" />`
            : `${metaSummary}<div class="alert-banner WARNING">POS slip image failed security validation.</div>`
        );
      } else if (tr?.pos_slip_photo_path) {
        try {
          const url = await api.getSignedDocUrl(tr.pos_slip_photo_path);
          const safeImg = sanitizeImageSrc(url);
          const safeHref = sanitizeSafeUrl(url);
          openModal(
            'POS Settlement Slip (60s Signed URL)',
            `${metaSummary}${
              safeImg ? `<img src="${escapeHtml(safeImg)}" style="max-width:100%;border-radius:10px;margin-bottom:8px;" alt="POS Slip" />` : ''
            }${
              canPrintOrDownload(user) && safeHref
                ? `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline">Open / Download Signed Slip</a>`
                : safeHref
                ? `<span class="badge badge-slate">Download restricted to Supervisor / Manager</span>`
                : `<div class="alert-banner WARNING">Signed slip URL is unavailable or blocked by URL safety filter.</div>`
            }`
          );
        } catch (err) {
          showToast(err.message, 'err');
        }
      }
    });
  });

  if (dss?.billing_prepared_at && !dss.accounts_verified_at) {
    const uIn = root.querySelector('#acct-bank-upi');
    const pIn = root.querySelector('#acct-bank-pos');
    const rIn = root.querySelector('#acct-bank-pre');
    const matchBox = root.querySelector('#acct-record-match-box');
    const mmWrap = root.querySelector('#acct-mismatch-controls');
    const mmRem = root.querySelector('#acct-mismatch-rem');
    const mmChk = root.querySelector('#acct-mismatch-chk');
    const btnStage2 = root.querySelector('#btn-acct-submit-stage2');

    const getBankDiff = () => {
      const totalVerified = Number(uIn?.value || 0) + Number(pIn?.value || 0) + Number(rIn?.value || 0);
      const expected = Number(dss.gross_sales_inr || 0);
      return { totalVerified, expected, diff: totalVerified - expected };
    };

    const syncAcctMatch = () => {
      if (!matchBox) return;
      const { totalVerified, expected, diff } = getBankDiff();
      if (Math.abs(diff) <= 1) {
        matchBox.innerHTML = `<div class="alert-banner INFO" style="background:var(--green-100);color:var(--green-700);border-color:var(--green-600);"><div><strong>AS PER RECORDS MATCH ✓</strong> Bank/SDMS Verified ${formatInr(totalVerified)} = Billing DSS Gross ${formatInr(expected)}</div></div>`;
        if (mmWrap) mmWrap.style.display = 'none';
        if (btnStage2) btnStage2.disabled = false;
      } else {
        matchBox.innerHTML = `<div class="alert-banner CRITICAL"><div><strong>ACCOUNTS MISMATCH — RED ALERT:</strong> Bank/SDMS Verified ${formatInr(totalVerified)} vs Billing DSS Gross ${formatInr(expected)} (Variance: ${formatInr(diff)})</div></div>`;
        if (mmWrap) mmWrap.style.display = 'block';
        if (btnStage2) btnStage2.disabled = true;
      }
    };
    [uIn, pIn, rIn].forEach((el) => el?.addEventListener('input', syncAcctMatch));
    syncAcctMatch();

    root.querySelector('#btn-acct-log-mismatch')?.addEventListener('click', async () => {
      const { totalVerified, expected, diff } = getBankDiff();
      if (!mmChk.checked) {
        showToast('Tick the Accounts mismatch confirmation checkbox first.', 'err');
        return;
      }
      try {
        await api.logCriticalMismatch({
          domain: 'ACCOUNTS',
          entityRef: `DSS ${dss.dss_ref_no} (${today})`,
          expectedSummary: formatInr(expected),
          enteredSummary: formatInr(totalVerified),
          varianceText: `${diff >= 0 ? '+' : ''}${formatInr(diff)}`,
          staffRemarks: mmRem.value,
        });
        showToast('RED Accounts Mismatch logged! Visible to all & Manager Reason required.', 'err');
        onNavigate('/accounts');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    root.querySelector('#accounts-verify-dss-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const { diff } = getBankDiff();
      if (Math.abs(diff) > 1) {
        showToast('Resolve or log the RED mismatch above before confirming Stage 2 match.', 'err');
        return;
      }
      const fd = new FormData(e.target);
      try {
        await api.verifyDssByAccounts(
          today,
          fd.get('portal_settlement_ref'),
          fd.get('remarks'),
          fd.get('bank_settlement_status') || 'SETTLED',
          fd.get('bank_settlement_ref') || ''
        );
        showToast('DSS Stage 2 Digitally Verified & forwarded to Manager!');
        onNavigate('/accounts');
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  }

  root.querySelectorAll('[data-go-pad-tab]').forEach((b) => {
    b.addEventListener('click', () => {
      activeTab = 'pad';
      sessionStorage.setItem('vitaran_acct_tab', 'pad');
      render();
    });
  });

  root.querySelector('#btn-acct-ed-go')?.addEventListener('click', () => {
    activeTab = !padState?.initiated ? 'pad' : 'expenses';
    sessionStorage.setItem('vitaran_acct_tab', activeTab);
    render();
  });

  root.querySelector('#acct-pad-init-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const row = await api.initiatePadBalance({
        balance_inr: Number(fd.get('balance_inr') || 0),
        as_of_date: fd.get('as_of_date') || today,
        reference_no: String(fd.get('reference_no') || ''),
        remarks: String(fd.get('remarks') || ''),
      });
      showToast(`PAD Balance initiated at ${formatInr(row.balance_after_inr)} ✓`);
      onNavigate('/accounts');
    } catch (err) {
      showToast(err.message, 'err');
    }
  });

  root.querySelector('#acct-pad-refill-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const row = await api.topUpPadBalance({
        amount_inr: Number(fd.get('amount_inr') || 0),
        txn_date: fd.get('txn_date') || today,
        reference_no: String(fd.get('reference_no') || ''),
        remarks: String(fd.get('remarks') || ''),
      });
      showToast(`PAD Refill credited! Updated balance: ${formatInr(row.balance_after_inr)} ✓`);
      onNavigate('/accounts');
    } catch (err) {
      showToast(err.message, 'err');
    }
  });

  root.querySelector('#acct-lgs-credit-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api.logCreditSale({
        sale_date: fd.get('sale_date') || today,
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
      showToast('LGS Truckload Credit logged! Forward daily reminder to Manager & Supervisor below.');
      onNavigate('/accounts');
    } catch (err) {
      showToast(err.message, 'err');
    }
  });

  root.querySelectorAll('[data-acct-remind-cs]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-acct-remind-cs');
      btn.disabled = true;
      try {
        await api.forwardCreditDailyReminder(id, 'Daily payment due reminder forwarded by Accounts');
        showToast('Daily LGS payment reminder forwarded to Manager & Supervisor ✓');
        onNavigate('/accounts');
      } catch (err) {
        btn.disabled = false;
        showToast(err.message, 'err');
      }
    });
  });

  root.querySelectorAll('[data-acct-modal-cs]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-acct-modal-cs');
      const cs = pendingCreditSales.find((x) => x.credit_sale_id === id);
      if (!cs) return;
      openModal(
        `Record Bank Credit UTR — ${cs.party_name}`,
        `
          <div class="info-strip" style="margin-bottom:12px;">
            <span>Amount: <strong>${formatInr(cs.amount_inr)}</strong></span>
            <span>Sent ${formatIstDate(cs.sale_date)} · Due ${formatIstDate(cs.due_date)}</span>
          </div>
          <div class="grid-2">
            <div class="form-row">
              <label class="form-label" for="modal-utr-cs">Bank NEFT / RTGS / UPI UTR Ref *</label>
              <input class="input" id="modal-utr-cs" placeholder="Enter Bank UTR Ref *" required />
            </div>
            <div class="form-row">
              <label class="form-label" for="modal-bankdt-cs">Bank Credited Date *</label>
              <input class="input" type="date" id="modal-bankdt-cs" value="${today}" max="${today}" required />
            </div>
          </div>
          <div class="calm-row" style="justify-content:flex-end;">
            <button type="button" class="btn btn-primary" id="btn-modal-clear-cs">Confirm Bank Credited ✓</button>
          </div>
        `,
        (mBody, close) => {
          mBody.querySelector('#btn-modal-clear-cs')?.addEventListener('click', async () => {
            const ref = mBody.querySelector('#modal-utr-cs')?.value?.trim() || '';
            const bdt = mBody.querySelector('#modal-bankdt-cs')?.value || today;
            try {
              await api.clearCreditSale(id, ref, 'Credited in bank', bdt);
              close();
              showToast('Payment marked Credited in Bank ✓ Daily Manager/Supervisor reminders cleared.');
              onNavigate('/accounts');
            } catch (err) {
              showToast(err.message, 'err');
            }
          });
        }
      );
    });
  });

  root.querySelectorAll('[data-acct-modal-stk]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-acct-modal-stk');
      const stk = pendingPlantCredit.find((x) => x.entry_id === id);
      if (!stk) return;
      openModal(
        `Record Plant Credit UTR — ${stk.challan_no || stk.plant_truck_no}`,
        `
          <div class="info-strip" style="margin-bottom:12px;">
            <span>Amount: <strong>${formatInr(stk.invoice_amount_inr)}</strong></span>
            <span>Intake ${formatIstDate(stk.entry_date)}</span>
          </div>
          <div class="form-row">
            <label class="form-label" for="modal-utr-stk">RTGS / IOCL Settlement Ref *</label>
            <input class="input" id="modal-utr-stk" placeholder="Enter RTGS / IOCL Ref *" required />
          </div>
          <div class="calm-row" style="justify-content:flex-end;">
            <button type="button" class="btn btn-primary" id="btn-modal-clear-stk">Confirm Plant Payment</button>
          </div>
        `,
        (mBody, close) => {
          mBody.querySelector('#btn-modal-clear-stk')?.addEventListener('click', async () => {
            const ref = mBody.querySelector('#modal-utr-stk')?.value?.trim() || '';
            try {
              await api.clearStockIntakePayment(id, ref);
              close();
              showToast('Stock intake credit payment cleared!');
              onNavigate('/accounts');
            } catch (err) {
              showToast(err.message, 'err');
            }
          });
        }
      );
    });
  });

  root.querySelector('#btn-acct-format-studio')?.addEventListener('click', () => {
    openAgencyPrintFormatStudioModal(config, cashAdvanceState?.printFormats, user, () => onNavigate('/accounts'), 'SANCTION_UPTO_5000');
  });

  root.querySelector('#btn-acct-adv-format-studio')?.addEventListener('click', () => {
    openAgencyPrintFormatStudioModal(config, cashAdvanceState?.printFormats, user, () => onNavigate('/accounts'), 'CUSTOM_AGENCY_FORM');
  });

  root.querySelector('#btn-acct-view-master-fmt')?.addEventListener('click', () => {
    const sf = config?.accountsExpenseFormat;
    if (!sf) return;
    openAccountsFormatPreviewModal(
      {
        expense_id: 'Station Expense Approval Format',
        accounts_approval_format_name: sf.name,
        accounts_approval_format_path: sf.path,
        accounts_approval_format_data_url: sf.dataUrl,
        accounts_verified_name: sf.uploadedByName,
      },
      user
    );
  });

  root.querySelector('#acct-master-exp-fmt-file')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const mime = String(file.type || '').toLowerCase();
      const isPdf = mime === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      let dataUrl = null;
      let storagePath = null;
      let compressedBlob = null;
      if (isPdf) {
        if (file.size > 350 * 1024) throw new Error('PDF format file must be <= 350 KB (or upload a JPEG/PNG photo).');
        dataUrl = await new Promise((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(String(fr.result || ''));
          fr.onerror = () => reject(new Error('Failed to read PDF file.'));
          fr.readAsDataURL(file);
        });
      } else {
        const compressed = await compressCameraImage(file, 'EXPENSE APPROVAL FORMAT');
        dataUrl = compressed.dataUrl;
        compressedBlob = compressed.blob;
      }
      if (!api.isDemoMode()) {
        const upRes = await api.uploadPrivateDoc('expense-formats', file.name, compressedBlob || file);
        storagePath = upRes?.path || null;
      }
      await api.saveAccountsExpenseFormat({
        name: file.name,
        path: storagePath,
        dataUrl: storagePath ? null : dataUrl,
      });
      showToast('Station Expense Approval Format uploaded — applied automatically to all verified expenses!');
      onNavigate('/accounts');
    } catch (err) {
      showToast(err.message, 'err');
    }
  });

  root.querySelectorAll('[data-acct-modal-exp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-acct-modal-exp');
      const ex = pendingAcctExp.find((x) => x.expense_id === id);
      if (!ex) return;
      const isOver5k = Number(ex.amount_inr || 0) > HEAD_SANCTION_LIMIT_INR;
      openModal(
        `Cross-Verify Expense — ${formatInr(ex.amount_inr)}`,
        `
          <div class="info-strip" style="margin-bottom:10px;">
            <span><strong>${formatIstDate(ex.expense_date)}</strong> · ${escapeHtml(EXPENSE_CATEGORIES[ex.category] || ex.category)}</span>
            <span class="badge ${isOver5k ? 'badge-amber' : 'badge-slate'}">${isOver5k ? '&gt; ₹5k Recommend' : '≤ ₹5k Sanction'}</span>
          </div>
          <p style="font-size:13px;margin:0 0 8px;">${escapeHtml(ex.description)}</p>
          <div class="calm-muted" style="margin-bottom:12px;">Initiated by ${escapeHtml(ex.logged_by_name)} · Funding: ${escapeHtml(formatExpenseFundingLabel(ex))}</div>
          ${!config?.accountsExpenseFormat?.path && !config?.accountsExpenseFormat?.dataUrl ? `<div class="alert-banner WARNING" style="margin-bottom:12px;">Upload the Station Expense Approval Format at the top of the Expenses tab before Cross-Verifying.</div>` : ''}
          <div class="form-row">
            <label class="form-label" for="modal-acct-exp-rem">Accounts Scrutiny / Bill Check Note</label>
            <input class="input" id="modal-acct-exp-rem" placeholder="Bill no / ledger check remarks" />
          </div>
          <div class="calm-row" style="justify-content:flex-end;">
            <button type="button" class="btn btn-sm btn-danger" id="btn-modal-exp-rej">Reject</button>
            <button type="button" class="btn btn-sm btn-success" id="btn-modal-exp-ver">${icon('check', 13)} <span>Cross-Verify → Manager</span></button>
          </div>
        `,
        (mBody, close) => {
          const runAct = async (act) => {
            const rem = mBody.querySelector('#modal-acct-exp-rem')?.value || '';
            if (act === 'VERIFY' && !config?.accountsExpenseFormat?.path && !config?.accountsExpenseFormat?.dataUrl) {
              showToast('Upload the Station Expense Approval Format once at the top of this queue before Cross-Verifying!', 'err');
              return;
            }
            try {
              await api.crossVerifyExpenseByAccounts(id, { action: act, remarks: rem });
              close();
              showToast(act === 'VERIFY' ? 'Expense cross-verified (Station format attached) & returned to Manager!' : 'Expense returned / rejected.');
              onNavigate('/accounts');
            } catch (err) {
              showToast(err.message, 'err');
            }
          };
          mBody.querySelector('#btn-modal-exp-ver')?.addEventListener('click', () => runAct('VERIFY'));
          mBody.querySelector('#btn-modal-exp-rej')?.addEventListener('click', () => runAct('REJECT'));
        }
      );
    });
  });

  root.querySelectorAll('[data-acct-print-exp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-acct-print-exp');
      const ex = (cashAdvanceState?.expenses || []).find((x) => x.expense_id === id);
      if (!ex) return;
      openExpenseSanctionPreviewModal(config, ex, cashAdvanceState?.printFormats);
    });
  });

  root.querySelector('#acct-issue-initial-adv-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api.issueCashAdvanceDrawal({
        cheque_no: fd.get('cheque_no'),
        amount_inr: Number(fd.get('amount_inr') || 0),
        drawal_date: fd.get('drawal_date'),
        remarks: fd.get('remarks') || '',
      });
      showToast('Cash Advance drawal issued & active!');
      onNavigate('/accounts');
    } catch (err) {
      showToast(err.message, 'err');
    }
  });

  root.querySelectorAll('[data-acct-modal-req]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-acct-modal-req');
      const r = pendingReqs.find((x) => x.requisition_id === id);
      if (!r) return;
      openModal(
        `Cash Advance Cheque Requisition — ${r.requested_by_name}`,
        `
          <div class="info-strip" style="margin-bottom:10px;">
            <span>Declared: <strong>${formatInr(r.manager_declared_balance_inr)}</strong> · System: <strong>${formatInr(r.system_corroborated_balance_inr)}</strong></span>
            <span class="badge ${r.corroboration_status === 'MATCHED' ? 'badge-green' : 'badge-red'}">${escapeHtml(r.corroboration_status)}</span>
          </div>
          <p class="calm-muted" style="margin:0 0 12px;">Purpose: ${escapeHtml(r.purpose_remarks || '—')}</p>
          <div class="grid-2">
            <div class="form-row">
              <label class="form-label" for="modal-acct-chq-no">New Cheque No *</label>
              <input class="input" id="modal-acct-chq-no" placeholder="CHQ-XXXXXX" />
            </div>
            <div class="form-row">
              <label class="form-label" for="modal-acct-chq-amt">Approved Amount (₹) *</label>
              <input class="input" type="number" step="0.01" id="modal-acct-chq-amt" value="${Number(r.requested_amount_inr)}" />
            </div>
          </div>
          <div class="form-row">
            <label class="form-label" for="modal-acct-chq-rem">Accounts Review Remarks</label>
            <input class="input" id="modal-acct-chq-rem" placeholder="Optional cheque issue note" />
          </div>
          <div class="calm-row" style="justify-content:flex-end;">
            <button type="button" class="btn btn-sm btn-danger" id="btn-modal-req-rej">Reject</button>
            <button type="button" class="btn btn-sm btn-success" id="btn-modal-req-ok">${icon('check', 13)} <span>Issue Cheque</span></button>
          </div>
        `,
        (mBody, close) => {
          const runReq = async (act) => {
            const chq = mBody.querySelector('#modal-acct-chq-no')?.value || '';
            const amt = mBody.querySelector('#modal-acct-chq-amt')?.value;
            const rem = mBody.querySelector('#modal-acct-chq-rem')?.value || '';
            try {
              await api.reviewCashAdvanceRequisition(id, {
                action: act,
                cheque_no: chq,
                approved_amount_inr: amt ? Number(amt) : null,
                review_remarks: rem,
              });
              close();
              showToast(act === 'APPROVE' ? 'Next Cash Advance Cheque issued & balance carried forward!' : 'Cheque requisition rejected.');
              onNavigate('/accounts');
            } catch (err) {
              showToast(err.message, 'err');
            }
          };
          mBody.querySelector('#btn-modal-req-ok')?.addEventListener('click', () => runReq('APPROVE'));
          mBody.querySelector('#btn-modal-req-rej')?.addEventListener('click', () => runReq('REJECT'));
        }
      );
    });
  });
  };

  render();
}
