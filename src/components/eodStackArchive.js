// ============================================================================
// EOD DOCUMENT STACK PREVIEW, PC ARCHIVE, EMAIL DISPATCH (.EML / MAILTO) &
// WEEKLY EXTERNAL HDD BACKUP MONITORING (Supervisor Confirm -> Manager Verify)
// Strict CSP safe: zero inline event handlers, full escapeHtml, UTF-8 MIME Base64
// ============================================================================
import { api } from '../lib/api.js';
import { ROLE_META, canPrintOrDownload, canSendToSupervisorPrint, userHasRole } from '../data/areas.js';
import { evaluateTripCorroboration } from '../lib/corroboration.js';
import { escapeHtml, formatInr, formatIstDate, formatIstDateTime, getIstToday, sha256Hex } from '../lib/crypto.js';
import { openModal, printBtnLabel, showToast, triggerPrint } from './layout.js';
import { icon, vitaranPrintEmblemSvg } from './icons.js';

function utf8ToWrappedBase64(str) {
  const bytes = new TextEncoder().encode(String(str || ''));
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const b64 = btoa(binary);
  return b64.match(/.{1,76}/g)?.join('\r\n') || b64;
}

export function triggerBrowserFileDownload(filename, content, mimeType = 'text/plain;charset=utf-8') {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return false;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 4000);
  return true;
}

export function buildEodDocumentsStackData(bundle = {}) {
  const today = String(bundle.date || getIstToday()).slice(0, 10);
  const config = bundle.config || {};
  const trips = bundle.trips || [];
  const stockEntries = bundle.stockEntries || [];
  const dss = bundle.dss || null;
  const eodSignoff = bundle.eodSignoff || null;
  const checklists = bundle.checklists || [];
  const surpriseChecks = bundle.surpriseChecks || [];
  const directives = bundle.directives || [];
  const tasks = bundle.tasks || [];
  const outcampusRec = bundle.outcampusRec || null;

  const openingTotal = stockEntries
    .filter((s) => s.entry_type === 'OPENING_STOCK' || s.entry_type === 'OPENING')
    .reduce((a, s) => a + Number(s.filled_14kg || 0) + Number(s.filled_19kg || 0) + Number(s.filled_5kg || 0), 0);
  const plantTotal = stockEntries
    .filter((s) => s.entry_type === 'PLANT_RECEIPT')
    .reduce((a, s) => a + Number(s.filled_14kg || 0) + Number(s.filled_19kg || 0) + Number(s.filled_5kg || 0), 0);
  const netDeliveredTotal = trips.reduce((a, t) => {
    if (t.delivered_count !== null && t.delivered_count !== undefined) return a + Number(t.delivered_count);
    const out = Number(t.filled_out_14kg || 0) + Number(t.filled_out_19kg || 0) + Number(t.filled_out_5kg || 0);
    return a + Math.max(0, out - Number(t.godown_undelivered_filled_returned || 0));
  }, 0);
  const netClosingStock = openingTotal + plantTotal - netDeliveredTotal;
  const corrobDoneCount = trips.filter((t) => t.forwarded_to_head).length;
  const todayChecklists = checklists.filter((c) => c.check_date === today);
  const lockedChecklistsCount = todayChecklists.filter((c) => c.mgr_authenticated_at).length;

  const docStatusList = [
    {
      num: 1,
      title: '4-Way Corroborated Trips',
      ready: trips.length === 0 || corrobDoneCount === trips.length,
      summary: `${corrobDoneCount}/${trips.length} sent · ${netDeliveredTotal} cyl del`,
    },
    {
      num: 2,
      title: 'EOD Physical Stock Cert',
      ready: Boolean(eodSignoff?.is_locked),
      summary: eodSignoff ? `Closing ${eodSignoff.net_closing_stock} / Phys ${eodSignoff.physical_counted_total}` : `Closing ${netClosingStock} (Pending lock)`,
    },
    {
      num: 3,
      title: '2-Page Cashless DSS',
      ready: Boolean(dss?.is_locked),
      summary: dss ? `${formatInr(dss.gross_sales_inr)} (${dss.is_locked ? 'Locked' : dss.accounts_verified_at ? 'Accts OK' : 'Stage 1'})` : 'Pending',
    },
    {
      num: 4,
      title: 'Godown Checklists & Surprise',
      ready: todayChecklists.length > 0 && lockedChecklistsCount === todayChecklists.length,
      summary: `${lockedChecklistsCount}/${todayChecklists.length} locked`,
    },
    {
      num: 5,
      title: 'Directives & Tasks EOD',
      ready: directives.some((d) => d.status === 'REPORTED_TO_HEAD') || tasks.some((t) => ['MANAGER_OK_FOR_EOD', 'REPORTED_TO_HEAD'].includes(t.status)),
      summary: `${tasks.filter((t) => ['MANAGER_OK_FOR_EOD', 'REPORTED_TO_HEAD'].includes(t.status)).length} tasks`,
    },
    {
      num: 6,
      title: 'Out-of-Campus Pending Bands',
      ready: Boolean(outcampusRec),
      summary: outcampusRec ? `0-6d:${outcampusRec.band_0_6_count} | 7-9d:${outcampusRec.band_7_9_count} | >9d:${outcampusRec.band_gt_9_count}` : 'Pending',
    },
  ];
  const docsReadyCount = docStatusList.filter((d) => d.ready).length;

  return {
    today,
    config,
    trips,
    stockEntries,
    dss,
    eodSignoff,
    checklists,
    surpriseChecks,
    directives,
    tasks,
    outcampusRec,
    openingTotal,
    plantTotal,
    netDeliveredTotal,
    netClosingStock,
    corrobDoneCount,
    todayChecklists,
    docStatusList,
    docsReadyCount,
  };
}

export function buildEodDocumentsStackPrintHtml(bundle = {}, archiveRecord = null, actorUser = null) {
  const {
    today,
    config,
    trips,
    dss,
    eodSignoff,
    checklists,
    surpriseChecks,
    directives,
    tasks,
    outcampusRec,
    netClosingStock,
    corrobDoneCount,
    docsReadyCount,
  } = buildEodDocumentsStackData(bundle);
  const supRecPrint = (surpriseChecks || []).find((r) => r.check_date === today && r.target_domain === 'SUPERVISOR');
  const mgrName = actorUser?.full_name || 'Agency Manager';

  return `
    <div class="print-sheet">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:8px;margin-bottom:10px;">
        <div style="display:flex;align-items:center;gap:10px;">
          ${vitaranPrintEmblemSvg(40)}
          <div>
            <h2 style="margin:0;font-size:16px;">${escapeHtml(config.agencyName || 'Vitaran LPG Agency (VITARAN)')} — END-OF-DAY DOCUMENTS STACK</h2>
            <div style="font-size:11px;">Complete 6-Doc Daily Accountability Pack (${docsReadyCount}/6 Ready · ${corrobDoneCount}/${trips.length} Trips Forwarded) → Agency Head</div>
          </div>
        </div>
        <div style="text-align:right;font-size:11px;">
          <strong>Date:</strong> ${formatIstDate(today)}<br/>
          <strong>SAP Code:</strong> ${escapeHtml(config.sapCode || '000000')}
        </div>
      </div>

      <h4 style="margin:8px 0 4px;font-size:12px;">Document 1: 4-Way Corroborated Trips Summary (100% Cashless)</h4>
      <table class="print-table">
        <thead><tr><th>Vehicle &amp; Driver</th><th>Billing / Godown / Driver</th><th>Delivered / Undel</th><th>Digital UPI + POS + Prepaid</th><th>Status</th></tr></thead>
        <tbody>
          ${
            trips.length
              ? trips
                  .map((t) => {
                    const ev = evaluateTripCorroboration(t);
                    return `<tr>
                      <td>${escapeHtml(t.vehicle_reg_no)} — ${escapeHtml(t.driver_name)}</td>
                      <td>${ev.billingIssuedTotal} / ${ev.godownFilledOut} / ${ev.driverLoaded ?? '—'}</td>
                      <td>${t.delivered_count ?? '—'} / ${t.undelivered_count ?? '—'}</td>
                      <td>${formatInr(Number(t.iocl_upi_inr || 0) + Number(t.pos_machine_inr || 0) + Number(t.prepaid_online_inr || 0))}</td>
                      <td>${escapeHtml(t.forwarded_to_head ? `${t.corroboration_status} (Sent)` : ev.computedStatus)}</td>
                    </tr>`;
                  })
                  .join('')
              : `<tr><td colspan="5">No trips dispatched yet for ${escapeHtml(today)}.</td></tr>`
          }
        </tbody>
      </table>

      <h4 style="margin:10px 0 4px;font-size:12px;">Document 2: End-of-Day Physical Stock Position</h4>
      ${
        eodSignoff
          ? `<table class="print-table">
              <thead><tr><th>Opening</th><th>(+) Plant Receipts</th><th>(−) Net Delivered</th><th>System Closing</th><th>Physical Verified</th><th>Hash</th></tr></thead>
              <tbody><tr>
                <td>${eodSignoff.opening_filled_total}</td><td>+${eodSignoff.plant_receipts_total}</td><td>−${eodSignoff.net_delivered_total}</td>
                <td><strong>${eodSignoff.net_closing_stock}</strong></td><td><strong>${eodSignoff.physical_counted_total}</strong> (Var ${eodSignoff.physical_variance})</td>
                <td style="font-family:monospace;font-size:9px;">${escapeHtml(String(eodSignoff.verification_hash || '').slice(0, 18))}…</td>
              </tr></tbody>
            </table>`
          : `<p style="font-size:11px;">EOD Stock Certificate not yet locked (System Closing: ${netClosingStock} cylinders).</p>`
      }

      <h4 style="margin:10px 0 4px;font-size:12px;">Document 3: Daily Sales Summary (DSS) Status</h4>
      ${
        dss
          ? `<table class="print-table">
              <thead><tr><th>DSS Ref</th><th>Gross Sales</th><th>Digital UPI</th><th>POS</th><th>Prepaid Online</th><th>Digital Auth Chain</th></tr></thead>
              <tbody><tr>
                <td>${escapeHtml(dss.dss_ref_no)}</td><td>${formatInr(dss.gross_sales_inr)}</td>
                <td>${formatInr(dss.iocl_upi_total_inr)}</td><td>${formatInr(dss.pos_total_inr)}</td><td>${formatInr(dss.prepaid_total_inr || 0)}</td>
                <td>Billing: ${escapeHtml(dss.billing_prepared_name || '—')} | Accounts: ${escapeHtml(dss.accounts_verified_name || 'Pending')} | Manager: ${escapeHtml(dss.manager_countersigned_name || 'Pending')}</td>
              </tr></tbody>
            </table>`
          : `<p style="font-size:11px;">DSS not prepared yet for ${escapeHtml(today)}.</p>`
      }

      <h4 style="margin:10px 0 4px;font-size:12px;">Document 4: Staggered Godown Safety Checklists (Godown Incharge → Manager)</h4>
      <table class="print-table">
        <thead><tr><th>Cadence &amp; Date</th><th>Godown Incharge</th><th>Manager Direct Check &amp; Lock</th></tr></thead>
        <tbody>
          ${
            checklists.length
              ? checklists
                  .slice(0, 4)
                  .map(
                    (c) => `<tr>
                      <td>${escapeHtml(c.cadence)} (${formatIstDate(c.check_date)})</td>
                      <td>${escapeHtml(c.godown_ic_name)} (${escapeHtml(c.overall_status)})</td>
                      <td>${escapeHtml(c.mgr_authenticated_name ? `${c.mgr_authenticated_name} (Locked)` : 'Pending')}</td>
                    </tr>`
                  )
                  .join('')
              : `<tr><td colspan="3">No staggered Godown Safety Checklists recorded yet.</td></tr>`
          }
        </tbody>
      </table>

      <h4 style="margin:10px 0 4px;font-size:12px;">Document 4B: Supervisor Daily IT Security, CCTV Upkeep &amp; Surprise Task (Manager Authenticated)</h4>
      ${
        supRecPrint
          ? `<table class="print-table">
              <thead><tr><th>Assigned Task (Agency Head → Supervisor)</th><th>Supervisor EOD Report</th><th>Manager Authentication</th></tr></thead>
              <tbody><tr>
                <td><strong>${escapeHtml(supRecPrint.selected_check_title)}</strong></td>
                <td>${supRecPrint.submitted_at ? `${escapeHtml(supRecPrint.outcome)} (${supRecPrint.items_checked_count ?? 0} checked, ${supRecPrint.defects_found_count ?? 0} defects) — ${escapeHtml(supRecPrint.findings_remarks || '')}` : 'Pending Supervisor EOD'}</td>
                <td>${supRecPrint.manager_authenticated_at ? `Authenticated by ${escapeHtml(supRecPrint.manager_authenticated_name)} at ${formatIstDateTime(supRecPrint.manager_authenticated_at)}` : 'Pending Manager Auth'}</td>
              </tr></tbody>
            </table>`
          : `<p style="font-size:11px;">No Supervisor daily IT/CCTV/Surprise check recorded for ${escapeHtml(today)}.</p>`
      }

      <h4 style="margin:10px 0 4px;font-size:12px;">Document 5: Consolidated Command Directives &amp; Tasks Report (Sent at EOD Only)</h4>
      <table class="print-table">
        <thead><tr><th>Item / Directive</th><th>Type / Assignee</th><th>Completion &amp; Manager Remarks</th><th>Status</th></tr></thead>
        <tbody>
          ${directives
            .filter((d) => d.directive_type === 'TASK')
            .map(
              (d) => `<tr>
                <td>${escapeHtml(d.title)}</td><td>Agency Head Directive</td>
                <td>${escapeHtml(d.manager_completion_remarks || d.discussion_notes || '—')}</td>
                <td>${escapeHtml(d.status)}</td>
              </tr>`
            )
            .join('')}
          ${tasks
            .filter((tItem) => ['MANAGER_OK_FOR_EOD', 'REPORTED_TO_HEAD'].includes(tItem.status))
            .map(
              (tItem) => `<tr>
                <td>${escapeHtml(tItem.title)}</td><td>Sub-Task: ${escapeHtml(tItem.assigned_to_name)}</td>
                <td>Supervisor: ${escapeHtml(tItem.sup_auth_name || '—')} | Remarks: ${escapeHtml(tItem.manager_ok_remarks || '—')}</td>
                <td>${escapeHtml(tItem.status)}</td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table>

      <h4 style="margin:10px 0 4px;font-size:12px;">Document 6: Evening Out-of-Campus Pending Deliveries Ageing Report</h4>
      ${
        outcampusRec
          ? `<table class="print-table">
              <thead><tr><th>0–6 Days Pending</th><th>7–9 Days Pending (+ Exact Reason)</th><th>&gt; 9 Days Pending (+ Exact Reason)</th></tr></thead>
              <tbody>
                <tr>
                  <td><strong>${outcampusRec.band_0_6_count}</strong></td>
                  <td><strong>${outcampusRec.band_7_9_count}</strong>${outcampusRec.reason_7_9 ? `<br/>Reason: ${escapeHtml(outcampusRec.reason_7_9)}` : ''}</td>
                  <td><strong>${outcampusRec.band_gt_9_count}</strong>${outcampusRec.reason_gt_9 ? `<br/>Reason: ${escapeHtml(outcampusRec.reason_gt_9)}` : ''}</td>
                </tr>
              </tbody>
            </table>`
          : `<p style="font-size:11px;">Out-of-Campus Pending evening update not logged yet for ${escapeHtml(today)}.</p>`
      }

      <h4 style="margin:10px 0 4px;font-size:12px;">Section 7: Daily PC Archive, Email Dispatch &amp; Weekly External HDD Backup Certification</h4>
      <table class="print-table">
        <thead><tr><th>PC Archive Status</th><th>Email Dispatch</th><th>Weekly External HDD Backup</th><th>Manager Verification</th></tr></thead>
        <tbody>
          <tr>
            <td>${archiveRecord?.saved_to_pc ? `SAVED TO PC ✓<br/><code>${escapeHtml(archiveRecord.pc_folder_path || 'D:\\VITARAN_EOD_Archives')}</code>` : 'Pending Supervisor Confirmation'}</td>
            <td>${archiveRecord?.email_sent ? `SENT ✓ (${escapeHtml(archiveRecord.email_method)})<br/>${escapeHtml(archiveRecord.email_recipients || '')}` : 'Pending Email'}</td>
            <td>${archiveRecord?.weekly_hdd_synced ? `SYNCED ✓ (${escapeHtml(archiveRecord.hdd_week_key || '')})<br/>${escapeHtml(archiveRecord.hdd_drive_label || '')}` : 'Daily PC only (Weekly sync tracked)'}</td>
            <td>${archiveRecord?.manager_verified_at ? `${escapeHtml(archiveRecord.manager_status)} by ${escapeHtml(archiveRecord.manager_verified_name || mgrName)}<br/>${escapeHtml(archiveRecord.manager_remarks || '')}` : archiveRecord?.confirmed_at ? `Confirmed by ${escapeHtml(archiveRecord.confirmed_by_name)} (Pending Manager Verify)` : 'Pending'}</td>
          </tr>
        </tbody>
      </table>

      <div class="sig-grid" style="grid-template-columns:repeat(3,1fr);">
        <div class="sig-box">
          <div><strong>Saved &amp; Emailed By (Supervisor)</strong><br/>${escapeHtml(archiveRecord?.confirmed_by_name || 'Pending')}</div>
          <div class="sig-line">Supervisor Signature &amp; PC Backup</div>
        </div>
        <div class="sig-box">
          <div><strong>Authenticated By (Manager)</strong><br/>${escapeHtml(archiveRecord?.manager_verified_name || mgrName)}</div>
          <div class="sig-line">Manager Signature &amp; Monitoring</div>
        </div>
        <div class="sig-box">
          <div><strong>Noted By (Agency Head)</strong><br/>Agency Head</div>
          <div class="sig-line">Agency Head Seal</div>
        </div>
      </div>
    </div>
  `;
}

export function buildStandaloneArchiveHtml(innerHtml, { date = getIstToday(), agencyName = 'Vitaran LPG Agency (VITARAN)' } = {}) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(agencyName)} — EOD Stack Archive (${escapeHtml(date)})</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    body { font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff; margin: 0; padding: 16px; font-size: 11.5px; line-height: 1.4; }
    .print-sheet { max-width: 960px; margin: 0 auto; border: 1.5px solid #000; padding: 14px; }
    .print-table { width: 100%; border-collapse: collapse; margin: 4px 0 10px; font-size: 10.5px; }
    .print-table th, .print-table td { border: 1px solid #000; padding: 4px 6px; text-align: left; vertical-align: top; }
    .print-table th { background: #f1f5f9; font-weight: 700; }
    .sig-grid { display: grid; gap: 12px; margin-top: 16px; }
    .sig-box { border: 1px solid #000; padding: 8px; font-size: 10.5px; min-height: 62px; display: flex; flex-direction: column; justify-content: space-between; }
    .sig-line { border-top: 1px dashed #333; margin-top: 18px; padding-top: 4px; font-weight: 700; font-size: 10px; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; }
    @media print { body { padding: 0; } .print-sheet { border: none; max-width: none; padding: 0; } }
  </style>
</head>
<body>
${innerHtml}
</body>
</html>`;
}

export function buildEodStackPlainTextSummary(bundle = {}, opts = {}) {
  const data = buildEodDocumentsStackData(bundle);
  const {
    today,
    config,
    trips,
    dss,
    eodSignoff,
    checklists,
    directives,
    tasks,
    outcampusRec,
    netDeliveredTotal,
    netClosingStock,
    corrobDoneCount,
    docsReadyCount,
  } = data;

  const lines = [
    `${config.agencyName || 'Vitaran LPG Agency (VITARAN)'} — END-OF-DAY DOCUMENTS STACK (${today})`,
    `IOCL SAP Code: ${config.sapCode || '000000'} | Readiness: ${docsReadyCount}/6 Docs`,
    `------------------------------------------------------------------------`,
    `DOC 1 — Trips (4-Way Corroborated): ${corrobDoneCount}/${trips.length} sent to Agency Head | Net Delivered: ${netDeliveredTotal} cyl`,
    ...trips.slice(0, 8).map((t) => {
      const amt = Number(t.iocl_upi_inr || 0) + Number(t.pos_machine_inr || 0) + Number(t.prepaid_online_inr || 0);
      return `  - ${t.vehicle_reg_no} (${t.driver_name}): Del ${t.delivered_count ?? '-'} / Undel ${t.undelivered_count ?? '-'} | Digital ${formatInr(amt)} | ${t.forwarded_to_head ? 'Sent to Agency Head' : t.corroboration_status}`;
    }),
    `DOC 2 — EOD Physical Stock: ${
      eodSignoff
        ? `LOCKED (System ${eodSignoff.net_closing_stock} / Physical ${eodSignoff.physical_counted_total} / Var ${eodSignoff.physical_variance})`
        : `Open (System Closing: ${netClosingStock} cyl)`
    }`,
    `DOC 3 — 2-Page Cashless DSS: ${
      dss
        ? `${dss.dss_ref_no} | Gross ${formatInr(dss.gross_sales_inr)} | UPI ${formatInr(dss.iocl_upi_total_inr)} | POS ${formatInr(dss.pos_total_inr)} | ${dss.is_locked ? 'LOCKED' : 'OPEN'}`
        : 'Pending'
    }`,
    `DOC 4 — Godown Safety Checklists: ${checklists.filter((c) => c.check_date === today).length} today (${checklists.filter((c) => c.mgr_authenticated_at).length} locked total)`,
    `DOC 5 — Directives & Tasks: ${directives.filter((d) => d.directive_type === 'TASK').length} directives | ${tasks.filter((t) => ['MANAGER_OK_FOR_EOD', 'REPORTED_TO_HEAD'].includes(t.status)).length} tasks EOD-ready`,
    `DOC 6 — Out-of-Campus Pending: ${
      outcampusRec
        ? `0-6d: ${outcampusRec.band_0_6_count} | 7-9d: ${outcampusRec.band_7_9_count} | >9d: ${outcampusRec.band_gt_9_count}`
        : 'Pending'
    }`,
    `------------------------------------------------------------------------`,
    `PC Archive Folder: ${opts.pcFolderPath || `${config.eodArchiveFolder || 'D:\\VITARAN_EOD_Archives'}\\${today.slice(0, 7)}\\VITARAN_EOD_Stack_${today}.html`}`,
    `External HDD Label: ${opts.hddDriveLabel || config.externalHddLabel || 'VITARAN-EXT-HDD-01 (WD 1TB)'}`,
  ];
  return lines.join('\n');
}

export function buildEodStackEmlContent({
  to = '',
  cc = '',
  subject = 'VITARAN End-of-Day Documents Stack',
  plainBody = '',
  attachmentFilename = 'VITARAN_EOD_Stack.html',
  attachmentHtml = '',
} = {}) {
  const boundary = `----=_VITARAN_EOD_${Date.now()}`;
  const cleanTo = String(to || '').replace(/[\r\n]/g, '').trim();
  const cleanCc = String(cc || '').replace(/[\r\n]/g, '').trim();
  const cleanSubj = String(subject || 'VITARAN End-of-Day Documents Stack').replace(/[\r\n]/g, '').trim();
  const cleanFile = String(attachmentFilename || 'VITARAN_EOD_Stack.html').replace(/["\r\n]/g, '');

  const headers = [
    `MIME-Version: 1.0`,
    `To: ${cleanTo}`,
    ...(cleanCc ? [`Cc: ${cleanCc}`] : []),
    `Subject: ${cleanSubj}`,
    `X-Unsent: 1`,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
  ];

  const textPart = [
    `--${boundary}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `Content-Transfer-Encoding: base64`,
    ``,
    utf8ToWrappedBase64(plainBody),
  ];

  const htmlAttachmentPart = [
    `--${boundary}`,
    `Content-Type: text/html; charset="UTF-8"; name="${cleanFile}"`,
    `Content-Transfer-Encoding: base64`,
    `Content-Disposition: attachment; filename="${cleanFile}"`,
    ``,
    utf8ToWrappedBase64(attachmentHtml),
    `--${boundary}--`,
  ];

  return [...headers, '', ...textPart, ...htmlAttachmentPart].join('\r\n');
}

export function openEodStackPreviewAndArchiveModal({ date = getIstToday(), user, viewRole, bundle, archiveStatus, onSaved }) {
  const cleanDate = String(date || bundle?.date || getIstToday()).slice(0, 10);
  const config = bundle?.config || {};
  const existing = (archiveStatus?.records || []).find((r) => String(r.archive_date).slice(0, 10) === cleanDate) || null;
  const previewedAt = new Date().toISOString();
  const stackData = buildEodDocumentsStackData(bundle);
  const innerStackHtml = buildEodDocumentsStackPrintHtml(bundle, existing, user);
  const standaloneHtml = buildStandaloneArchiveHtml(innerStackHtml, {
    date: cleanDate,
    agencyName: config.agencyName || 'Vitaran LPG Agency (VITARAN)',
  });

  const defaultFile = `VITARAN_EOD_Stack_${cleanDate}.html`;
  const defaultPcPath =
    existing?.pc_folder_path ||
    `${config.eodArchiveFolder || 'D:\\VITARAN_EOD_Archives'}\\${cleanDate.slice(0, 7)}\\${defaultFile}`;
  const defaultTo = existing?.email_recipients || config.eodArchiveEmail || '';
  const defaultCc = config.eodArchiveCcEmail || '';
  const defaultHdd = existing?.hdd_drive_label || archiveStatus?.lastHddDriveLabel || config.externalHddLabel || 'VITARAN-EXT-HDD-01 (WD 1TB)';
  const weekKey = archiveStatus?.currentWeekKey || `${cleanDate.slice(0, 4)}-W01`;
  const canConfirm = ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'SUPERADMIN'].includes(viewRole) && userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'SUPERADMIN']);

  let chosenEmailMethod = existing?.email_method || 'NONE';

  const modalHtml = `
    <div style="display:flex;flex-direction:column;gap:12px;">
      <div class="alert-banner INFO" style="margin:0;">
        ${icon('eye', 16)}
        <div style="font-size:12.5px;">
          <strong>Step 1 — Full 6-Doc EOD Stack Previewed ✓</strong> (${formatIstDate(cleanDate)} at ${formatIstDateTime(previewedAt)}).
          <span class="badge ${stackData.docsReadyCount === 6 ? 'badge-green' : 'badge-amber'}" style="margin-left:6px;">${stackData.docsReadyCount}/6 Docs Ready</span>
          ${archiveStatus?.weeklyHddOverdue ? `<span class="badge badge-red" style="margin-left:4px;">Weekly External HDD Overdue</span>` : `<span class="badge badge-green" style="margin-left:4px;">HDD Week: ${escapeHtml(weekKey)}</span>`}
        </div>
      </div>

      <div id="eod-stack-preview-box" style="max-height:40vh;overflow:auto;border:1px solid var(--border-hairline);border-radius:8px;padding:12px;background:#fff;color:#000;">
        ${innerStackHtml}
      </div>

      <div class="card" style="margin:0;padding:12px;background:var(--surface-raised, #f8fafc);">
        <div style="font-weight:700;font-size:13px;margin-bottom:8px;">Step 2 — Save Entire Stack onto PC &amp; Dispatch by Email</div>
        <div class="grid-3">
          <div class="form-row">
            <label class="form-label" for="eod-arch-to">To Email (Agency / Archive)</label>
            <input class="input" id="eod-arch-to" value="${escapeHtml(defaultTo)}" placeholder="archive@your-agency.com" />
          </div>
          <div class="form-row">
            <label class="form-label" for="eod-arch-cc">CC Email (Optional)</label>
            <input class="input" id="eod-arch-cc" value="${escapeHtml(defaultCc)}" placeholder="head / manager email" />
          </div>
          <div class="form-row">
            <label class="form-label" for="eod-arch-pcpath">Agency PC Save Path *</label>
            <input class="input" id="eod-arch-pcpath" value="${escapeHtml(defaultPcPath)}" />
          </div>
        </div>
        <div class="calm-row" style="gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm btn-primary" id="btn-eod-dl-html">${icon('download', 14)} <span>Download Full EOD Stack (.html to PC)</span></button>
          <button type="button" class="btn btn-sm btn-outline" id="btn-eod-print-pdf">${icon('printer', 14)} <span>${escapeHtml(printBtnLabel(user, 'Print / Save A4 PDF', 'Queue A4 Print'))}</span></button>
          <button type="button" class="btn btn-sm btn-navy" id="btn-eod-dl-eml">${icon('mail', 14)} <span>Send Entire Stack via Email (.eml)</span></button>
          <a class="btn btn-sm btn-outline" id="btn-eod-mailto" href="#">Open Email App (mailto:)</a>
          <button type="button" class="btn btn-sm btn-outline" id="btn-eod-copy-email">Copy Summary (Webmail)</button>
        </div>
        <div id="eod-dispatch-hint" class="calm-muted" style="margin-top:6px;">
          Tip: "Send Entire Stack via Email (.eml)" downloads a ready-to-send email draft with <code>${escapeHtml(defaultFile)}</code> attached; double-clicking opens it directly in your mail client.
        </div>
      </div>

      ${
        canConfirm
          ? `<form id="eod-archive-confirm-form" class="card" style="margin:0;padding:12px;">
              <div style="font-weight:700;font-size:13px;margin-bottom:8px;">Step 3 — Supervisor Confirmation (PC Daily + Weekly External HDD)</div>
              <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:10px;">
                <label style="display:flex;align-items:flex-start;gap:8px;font-size:13px;cursor:pointer;">
                  <input type="checkbox" id="eod-chk-pc-saved" ${existing?.saved_to_pc ? 'checked' : ''} required />
                  <span><strong>Confirm Daily EOD Stack saved onto Agency PC *</strong> (Full 6-Doc HTML/PDF stored in folder above)</span>
                </label>
                <label style="display:flex;align-items:flex-start;gap:8px;font-size:13px;cursor:pointer;">
                  <input type="checkbox" id="eod-chk-email-sent" ${existing?.email_sent ? 'checked' : ''} />
                  <span><strong>Confirm Entire EOD Stack sent by Email</strong> (Method: <code id="eod-email-method-lbl">${escapeHtml(chosenEmailMethod)}</code>)</span>
                </label>
                <label style="display:flex;align-items:flex-start;gap:8px;font-size:13px;cursor:pointer;">
                  <input type="checkbox" id="eod-chk-hdd-synced" ${existing?.weekly_hdd_synced ? 'checked' : ''} />
                  <span><strong>Confirm Weekly External HDD Backup copied today</strong> (Week <code>${escapeHtml(weekKey)}</code> — ${
                    archiveStatus?.weeklyHddOverdue
                      ? '<span style="color:var(--red-700);font-weight:700;">OVERDUE (&gt;7d)</span>'
                      : archiveStatus?.lastHddSync
                      ? `Last synced ${archiveStatus.daysSinceLastHddSync}d ago on ${formatIstDate(archiveStatus.lastHddSync.archive_date)}`
                      : 'First sync'
                  })</span>
                </label>
              </div>
              <div class="grid-2">
                <div class="form-row">
                  <label class="form-label" for="eod-arch-hdd-label">External HDD Drive Label / Serial</label>
                  <input class="input" id="eod-arch-hdd-label" value="${escapeHtml(defaultHdd)}" placeholder="VITARAN-EXT-HDD-01 (WD 1TB)" />
                </div>
                <div class="form-row">
                  <label class="form-label" for="eod-arch-remarks">Supervisor Archive Remarks</label>
                  <input class="input" id="eod-arch-remarks" value="${escapeHtml(existing?.supervisor_remarks || '')}" placeholder="e.g. Saved to D:\\VITARAN_EOD_Archives & emailed" />
                </div>
              </div>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
                <button type="submit" class="btn btn-primary" id="btn-eod-confirm-submit">${icon('check', 15)} <span>Confirm EOD Stack Saved &amp; Log for Manager Monitoring ✓</span></button>
              </div>
            </form>`
          : `<div class="alert-banner INFO" style="margin:0;font-size:12.5px;">
              <div><strong>Read-Only View:</strong> Daily PC save and Weekly External HDD confirmations are submitted by Supervisor (<code>SHIFT_SUPERVISOR</code>) and verified by Manager (<code>OPS_MANAGER</code>).</div>
            </div>`
      }
    </div>
  `;

  openModal(`Preview, Email & Confirm EOD Stack — ${formatIstDate(cleanDate)}`, modalHtml, (mBody, close) => {
    const toEl = mBody.querySelector('#eod-arch-to');
    const ccEl = mBody.querySelector('#eod-arch-cc');
    const pcPathEl = mBody.querySelector('#eod-arch-pcpath');
    const hddLabelEl = mBody.querySelector('#eod-arch-hdd-label');
    const pcChk = mBody.querySelector('#eod-chk-pc-saved');
    const emailChk = mBody.querySelector('#eod-chk-email-sent');
    const hddChk = mBody.querySelector('#eod-chk-hdd-synced');
    const methodLbl = mBody.querySelector('#eod-email-method-lbl');
    const mailtoEl = mBody.querySelector('#btn-eod-mailto');

    const getFields = () => ({
      to: String(toEl?.value || '').trim(),
      cc: String(ccEl?.value || '').trim(),
      pcFolderPath: String(pcPathEl?.value || '').trim(),
      hddDriveLabel: String(hddLabelEl?.value || '').trim(),
    });

    const syncEmailMethod = (m) => {
      chosenEmailMethod = m;
      if (methodLbl) methodLbl.textContent = m;
      if (emailChk) emailChk.checked = true;
    };

    const syncMailtoHref = () => {
      if (!mailtoEl) return;
      const f = getFields();
      const subj = `VITARAN Complete 6-Doc EOD Stack — ${cleanDate} (SAP ${config.sapCode || '000000'})`;
      const summary = buildEodStackPlainTextSummary(bundle, f);
      const bodyWithNote = `${summary}\n\n[Note: Attach downloaded file ${defaultFile} from ${f.pcFolderPath} before sending.]`.slice(0, 1650);
      const params = [
        ...(f.cc ? [`cc=${encodeURIComponent(f.cc)}`] : []),
        `subject=${encodeURIComponent(subj)}`,
        `body=${encodeURIComponent(bodyWithNote)}`,
      ].join('&');
      mailtoEl.href = `mailto:${encodeURIComponent(f.to)}?${params}`;
    };

    [toEl, ccEl, pcPathEl, hddLabelEl].forEach((el) => el?.addEventListener('input', syncMailtoHref));
    syncMailtoHref();

    mBody.querySelector('#btn-eod-dl-html')?.addEventListener('click', () => {
      const ok = triggerBrowserFileDownload(defaultFile, standaloneHtml, 'text/html;charset=utf-8');
      if (pcChk) pcChk.checked = true;
      showToast(ok ? `Downloaded ${defaultFile} — confirm PC folder path & submit ✓` : 'File prepared for PC archive ✓');
    });

    mBody.querySelector('#btn-eod-print-pdf')?.addEventListener('click', () => {
      const canDirect = canPrintOrDownload(user);
      if (canDirect && pcChk) pcChk.checked = true;
      triggerPrint(false, innerStackHtml, user, {
        directPrint: canDirect,
        skipPreviewModal: true,
        doc_key: `EOD_STACK:${cleanDate}`,
        doc_type: 'EOD_STACK',
        doc_title: `Complete 6-Doc EOD Stack (${cleanDate})`,
        doc_date: cleanDate,
        folder_ref: 'Folder 8 — Closing Stock & EOD Stack',
      });
    });

    mBody.querySelector('#btn-eod-dl-eml')?.addEventListener('click', () => {
      const f = getFields();
      const plainBody = buildEodStackPlainTextSummary(bundle, f);
      const eml = buildEodStackEmlContent({
        to: f.to || config.eodArchiveEmail || '',
        cc: f.cc,
        subject: `VITARAN Complete 6-Doc EOD Stack — ${cleanDate} (SAP ${config.sapCode || '000000'})`,
        plainBody,
        attachmentFilename: defaultFile,
        attachmentHtml: standaloneHtml,
      });
      triggerBrowserFileDownload(`VITARAN_EOD_Stack_${cleanDate}.eml`, eml, 'message/rfc822');
      syncEmailMethod('EML_ATTACHMENT');
      showToast('Email draft (.eml with full 6-Doc EOD HTML stack attached) downloaded ✓');
    });

    mailtoEl?.addEventListener('click', () => {
      syncMailtoHref();
      syncEmailMethod('MAILTO_APP');
      showToast('Opened default email app with EOD Stack summary ✓');
    });

    mBody.querySelector('#btn-eod-copy-email')?.addEventListener('click', async () => {
      const f = getFields();
      const plainBody = buildEodStackPlainTextSummary(bundle, f);
      try {
        if (navigator?.clipboard?.writeText) {
          await navigator.clipboard.writeText(plainBody);
        }
        syncEmailMethod('WEBMAIL_COPY');
        showToast('EOD Stack summary copied for Gmail/Webmail ✓');
      } catch {
        syncEmailMethod('WEBMAIL_COPY');
        showToast('Summary prepared for Webmail ✓');
      }
    });

    mBody.querySelector('#eod-archive-confirm-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = getFields();
      const emailSent = Boolean(emailChk?.checked);
      const hddSynced = Boolean(hddChk?.checked);
      try {
        const snapshotHash = (await sha256Hex(standaloneHtml)).slice(0, 32);
        await api.confirmEodStackArchive({
          archive_date: cleanDate,
          previewed_at: previewedAt,
          saved_to_pc: Boolean(pcChk?.checked),
          pc_folder_path: f.pcFolderPath,
          email_sent: emailSent,
          email_recipients: f.to + (f.cc ? `; ${f.cc}` : ''),
          email_method: emailSent ? (chosenEmailMethod === 'NONE' ? 'EML_ATTACHMENT' : chosenEmailMethod) : 'NONE',
          docs_ready_count: stackData.docsReadyCount,
          stack_snapshot_hash: snapshotHash,
          weekly_hdd_synced: hddSynced,
          hdd_drive_label: hddSynced ? f.hddDriveLabel : '',
          supervisor_remarks: mBody.querySelector('#eod-arch-remarks')?.value || '',
        });
        showToast('EOD Stack PC Save & Backup confirmed → sent for Manager Monitoring ✓');
        close();
        if (onSaved) onSaved();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });
}

export function renderEodArchiveMonitorCardHtml({ status, user, viewRole, mode = 'manager' } = {}) {
  if (!status) return '';
  const today = status.today || getIstToday();
  const tr = status.todayRecord;
  const canConfirm = ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'SUPERADMIN'].includes(viewRole) && userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'SUPERADMIN']);
  const canReview = ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'].includes(viewRole) && userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']);

  const pcTileTone = status.todayPcSaved
    ? tr?.manager_status === 'VERIFIED'
      ? 'badge-green'
      : tr?.manager_status === 'FLAGGED'
      ? 'badge-red'
      : 'badge-navy'
    : 'badge-amber';
  const hddTileTone = status.weeklyHddOverdue ? 'badge-red' : status.weeklyHddDueSoon ? 'badge-amber' : 'badge-green';

  const recentRows = (status.records || []).slice(0, 7);

  return `
    <div class="card no-print" id="eod-archive-monitor-card" style="margin-top:14px;">
      <div class="card-header">
        <div>
          <h2 class="card-title">${icon('folderCheck', 17)} <span>Daily EOD Stack Archive — PC Save, Email &amp; Weekly External HDD</span></h2>
          <p class="card-subtitle">
            ${
              mode === 'supervisor'
                ? 'Preview the entire 6-Doc EOD Stack, save onto Agency PC, dispatch via Email (.eml / mailto), and confirm Weekly External HDD backup.'
                : 'Manager monitoring ledger for daily PC archive compliance, full-stack email dispatch, and 7-day External HDD backup.'
            }
          </p>
        </div>
        <div class="calm-row" style="gap:8px;flex-wrap:wrap;">
          ${status.weeklyHddOverdue ? `<span class="badge badge-red">External HDD Overdue (&gt;7d)</span>` : `<span class="badge badge-green">HDD Week: ${escapeHtml(status.currentWeekKey)}</span>`}
          <button type="button" class="btn btn-sm btn-primary" id="btn-open-eod-preview-archive">
            ${icon('eye', 14)} <span>${canConfirm ? 'Preview, Email & Confirm EOD Stack' : 'Preview Full 6-Doc EOD Stack'}</span>
          </button>
        </div>
      </div>

      ${
        status.weeklyHddOverdue || status.flaggedCount > 0
          ? `<div class="alert-banner CRITICAL" style="margin-bottom:12px;">
              ${icon('alert', 16)}
              <div>
                <strong>ACTION REQUIRED:</strong>
                ${status.weeklyHddOverdue ? `Weekly External HDD backup overdue (${status.lastHddSync ? `${status.daysSinceLastHddSync}d since last copy` : 'no External HDD sync logged yet'}).` : ''}
                ${status.weeklyHddOverdue && status.flaggedCount > 0 ? ' · ' : ''}
                ${status.flaggedCount > 0 ? `${status.flaggedCount} day(s) flagged by Manager — re-save and re-confirm.` : ''}
              </div>
            </div>`
          : ''
      }

      <div class="grid-3" style="margin-bottom:12px;">
        <div class="card" style="margin:0;padding:10px 12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <span class="calm-muted" style="font-weight:600;">Today's PC Save (${formatIstDate(today)})</span>
            <span class="badge ${pcTileTone}">${
              status.todayPcSaved
                ? tr?.manager_status === 'VERIFIED'
                  ? 'Saved & Verified ✓'
                  : tr?.manager_status === 'FLAGGED'
                  ? 'Flagged'
                  : 'Saved (Pending Verify)'
                : 'Pending Supervisor'
            }</span>
          </div>
          <div style="font-size:12px;margin-top:6px;word-break:break-all;">
            ${
              tr?.saved_to_pc
                ? `<code>${escapeHtml(tr.pc_folder_path)}</code><div class="calm-muted">By ${escapeHtml(tr.confirmed_by_name)} at ${formatIstDateTime(tr.confirmed_at)}</div>`
                : `<span class="calm-muted">Supervisor must preview &amp; save today's 6-Doc EOD Stack onto Agency PC.</span>`
            }
          </div>
        </div>

        <div class="card" style="margin:0;padding:10px 12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <span class="calm-muted" style="font-weight:600;">Full-Stack Email Dispatch</span>
            <span class="badge ${status.todayEmailSent ? 'badge-green' : 'badge-amber'}">${status.todayEmailSent ? 'Emailed ✓' : 'Not Sent Today'}</span>
          </div>
          <div style="font-size:12px;margin-top:6px;">
            ${
              tr?.email_sent
                ? `<strong>${escapeHtml(tr.email_recipients)}</strong><div class="calm-muted">Method: ${escapeHtml(tr.email_method)} · ${tr.docs_ready_count}/6 docs</div>`
                : `<span class="calm-muted">Send entire EOD Stack via <code>.eml</code> attachment or Email App after preview.</span>`
            }
          </div>
        </div>

        <div class="card" style="margin:0;padding:10px 12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <span class="calm-muted" style="font-weight:600;">Weekly External HDD Backup</span>
            <span class="badge ${hddTileTone}">${
              status.weeklyHddOverdue
                ? 'OVERDUE (&gt;7d)'
                : status.weeklyHddDueSoon
                ? `Due (${status.daysSinceLastHddSync}d ago)`
                : `Current (${status.daysSinceLastHddSync}d ago) ✓`
            }</span>
          </div>
          <div style="font-size:12px;margin-top:6px;">
            ${
              status.lastHddSync
                ? `<strong>${escapeHtml(status.lastHddSync.hdd_drive_label || 'External HDD')}</strong><div class="calm-muted">Last sync: ${formatIstDate(status.lastHddSync.archive_date)} (${escapeHtml(status.lastHddSync.hdd_week_key)})</div>`
                : `<span class="calm-muted">No External HDD backup logged yet. Weekly sync required.</span>`
            }
          </div>
        </div>
      </div>

      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Date</th>
              <th>PC Save &amp; Folder Path</th>
              <th>Email Stack</th>
              <th>Weekly External HDD</th>
              <th>Supervisor Confirmed</th>
              <th>Manager Monitor</th>
            </tr>
          </thead>
          <tbody>
            ${
              recentRows.length
                ? recentRows
                    .map((r) => {
                      const mgrBadge =
                        r.manager_status === 'VERIFIED'
                          ? `<span class="badge badge-green">Verified ✓</span><div class="calm-muted">${escapeHtml(r.manager_verified_name || '')}</div>`
                          : r.manager_status === 'FLAGGED'
                          ? `<span class="badge badge-red">Flagged</span><div class="calm-muted">${escapeHtml(r.manager_remarks || '')}</div>`
                          : `<span class="badge badge-amber">Pending Review</span>`;
                      return `<tr>
                        <td><strong>${formatIstDate(r.archive_date)}</strong><div class="calm-muted">${r.docs_ready_count}/6 Docs</div></td>
                        <td style="font-size:12px;">
                          ${r.saved_to_pc ? `<span class="badge badge-green">PC Saved ✓</span>` : `<span class="badge badge-red">Missing</span>`}
                          <div class="calm-muted" style="word-break:break-all;max-width:230px;">${escapeHtml(r.pc_folder_path)}</div>
                        </td>
                        <td style="font-size:12px;">
                          ${r.email_sent ? `<span class="badge badge-green">${escapeHtml(r.email_method)}</span><div class="calm-muted">${escapeHtml(r.email_recipients)}</div>` : `<span class="badge badge-slate">No Email</span>`}
                        </td>
                        <td style="font-size:12px;">
                          ${
                            r.weekly_hdd_synced
                              ? `<span class="badge badge-green">HDD ✓ (${escapeHtml(r.hdd_week_key)})</span><div class="calm-muted">${escapeHtml(r.hdd_drive_label)}</div>`
                              : `<span class="calm-muted">Daily PC only</span>`
                          }
                        </td>
                        <td style="font-size:12px;">
                          ${escapeHtml(r.confirmed_by_name)} <span class="badge badge-slate">${escapeHtml(ROLE_META[r.confirmed_by_role]?.short || r.confirmed_by_role)}</span>
                          <div class="calm-muted">${formatIstDateTime(r.confirmed_at)}</div>
                        </td>
                        <td style="font-size:12px;">
                          ${mgrBadge}
                          ${
                            canReview && r.manager_status !== 'VERIFIED'
                              ? `<div class="calm-row" style="margin-top:4px;gap:4px;">
                                  <button type="button" class="btn btn-sm btn-primary" data-eod-verify="${escapeHtml(r.archive_id)}">Verify ✓</button>
                                  <button type="button" class="btn btn-sm btn-outline" data-eod-flag="${escapeHtml(r.archive_id)}">Flag</button>
                                </div>`
                              : ''
                          }
                        </td>
                      </tr>`;
                    })
                    .join('')
                : `<tr><td colspan="6" class="calm-muted">No EOD archive confirmations logged yet.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

export function bindEodArchiveMonitorCard(container, { status, user, viewRole, onRefresh } = {}) {
  if (!container) return;
  const targetDate = status?.today || getIstToday();

  container.querySelector('#btn-open-eod-preview-archive')?.addEventListener('click', async () => {
    try {
      const bundle = await api.getEodStackBundle(targetDate);
      openEodStackPreviewAndArchiveModal({
        date: targetDate,
        user,
        viewRole,
        bundle,
        archiveStatus: status,
        onSaved: onRefresh,
      });
    } catch (err) {
      showToast(err.message, 'err');
    }
  });

  container.querySelectorAll('[data-eod-verify]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api.reviewEodStackArchive(btn.getAttribute('data-eod-verify'), {
          action: 'VERIFY',
          remarks: 'Verified EOD Stack PC archive & backup compliance.',
        });
        showToast('EOD Archive confirmed & verified by Manager ✓');
        if (onRefresh) onRefresh();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });

  container.querySelectorAll('[data-eod-flag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const archiveId = btn.getAttribute('data-eod-flag');
      openModal(
        'Flag EOD Stack Archive / Backup Issue',
        `<form id="eod-flag-form" style="display:flex;flex-direction:column;gap:10px;">
          <div class="form-row">
            <label class="form-label" for="eod-flag-remarks">Reason for Flagging (sent back to Supervisor) *</label>
            <input class="input" id="eod-flag-remarks" required minlength="4" placeholder="e.g. Folder missing Doc 6 or External HDD not connected" />
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="submit" class="btn btn-danger">Flag Archive Issue</button>
          </div>
        </form>`,
        (mBody, close) => {
          mBody.querySelector('#eod-flag-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const rem = mBody.querySelector('#eod-flag-remarks')?.value || '';
            try {
              await api.reviewEodStackArchive(archiveId, { action: 'FLAG', remarks: rem });
              showToast('EOD Archive flagged → returned to Supervisor.');
              close();
              if (onRefresh) onRefresh();
            } catch (err) {
              showToast(err.message, 'err');
            }
          });
        }
      );
    });
  });
}
