// ============================================================================
// SUPERVISOR AFTERNOON DOCUMENTATION DESK & 2-PAGE MAIL FOLDER
// Left Page:  MAIL FOLDER : <MON YY> (S No | Date | Letter No | File No (Own) & Subject | Sign of Supervisor | Sign of Mgr | Sign of Agency Head)
// Right Page: ACTION TAKEN — LAST MAIL (Ser No | Directions | Progress | Mgr)
// Plus: Head Office Mail Collection, Mail In/Out Register, Previous Day Brief,
//       PU to Manager -> Agency Head, Training Monitor, and SV/TV & Billing Closures.
// ============================================================================
import { api } from '../lib/api.js';
import { escapeHtml, formatIstDate, formatIstDateTime } from '../lib/crypto.js';
import { icon, vitaranPrintEmblemSvg } from './icons.js';
import { openModal, showToast, triggerPrint } from './layout.js';

function getMonthYearBadge(dateStr) {
  try {
    const d = new Date(`${String(dateStr || '').slice(0, 10)}T00:00:00+05:30`);
    const mon = d.toLocaleString('en-IN', { month: 'short', timeZone: 'Asia/Kolkata' }).toUpperCase();
    const yr = String(d.getFullYear()).slice(-2);
    return `${mon} ${yr}`;
  } catch {
    return 'MONTH';
  }
}

export function buildMailFolderTwoPagePrintHtml(config, afternoonState, today) {
  const agencyName = config?.agencyName || 'Vitaran LPG Agency';
  const sapCode = config?.sapCode || '000000';
  const monYr = getMonthYearBadge(today);
  const rows = [...(afternoonState?.docketRows || [])].reverse(); // chronological 1, 2, 3...
  const actionRows = rows
    .map((r, idx) => ({ ...r, serNo: idx + 1 }))
    .filter((r) => r.head_remarks || r.manager_remarks || r.prev_day_action_note);

  const minRows = Math.max(10, rows.length + 3);
  const leftRowsHtml = Array.from({ length: minRows }, (_, idx) => {
    const r = rows[idx];
    if (!r) {
      return `<tr><td style="text-align:center;">${idx + 1}</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
    return `<tr>
      <td style="text-align:center;font-weight:700;">${idx + 1}</td>
      <td style="white-space:nowrap;">${escapeHtml(formatIstDate(r.docket_date))}</td>
      <td><strong>${escapeHtml(r.letter_no)}</strong><div style="font-size:9px;color:#444;">${escapeHtml(r.direction || 'IN')}</div></td>
      <td><strong>${escapeHtml(r.file_no_own)}</strong>${r.subject ? `<div style="font-size:9.5px;">${escapeHtml(r.subject)}</div>` : ''}</td>
      <td style="font-size:9.5px;">${r.supervisor_signed_name ? `<strong>${escapeHtml(r.supervisor_signed_name)}</strong><br/><span>${escapeHtml(formatIstDateTime(r.supervisor_signed_at))}</span>` : ''}</td>
      <td style="font-size:9.5px;">${r.manager_signed_name ? `<strong>${escapeHtml(r.manager_signed_name)}</strong><br/><span>${escapeHtml(formatIstDateTime(r.manager_signed_at))}</span>` : ''}</td>
      <td style="font-size:9.5px;">${r.head_signed_name ? `<strong>${escapeHtml(r.head_signed_name)}</strong><br/><span>${escapeHtml(formatIstDateTime(r.head_signed_at))}</span>` : ''}</td>
    </tr>`;
  }).join('');

  const minActionRows = Math.max(8, actionRows.length + 3);
  const rightRowsHtml = Array.from({ length: minActionRows }, (_, idx) => {
    const r = actionRows[idx];
    if (!r) {
      return `<tr><td style="text-align:center;">&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>`;
    }
    const directions = [r.head_remarks ? `Agency Head: ${r.head_remarks}` : '', r.manager_remarks ? `Mgr: ${r.manager_remarks}` : ''].filter(Boolean).join(' | ');
    return `<tr>
      <td style="text-align:center;font-weight:700;">${r.serNo}</td>
      <td style="font-size:10px;">${escapeHtml(directions || '—')}</td>
      <td style="font-size:10px;">${escapeHtml(r.prev_day_action_note || afternoonState?.todayLog?.prev_day_brief_notes || 'Pending')}</td>
      <td style="font-size:9.5px;">${r.manager_signed_name ? `<strong>${escapeHtml(r.manager_signed_name)}</strong>` : ''}</td>
    </tr>`;
  }).join('');

  return `
    <div class="print-sheet" style="page-break-after:always;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;gap:8px;">
          ${vitaranPrintEmblemSvg(34)}
          <div>
            <div style="font-size:10px;font-weight:700;letter-spacing:0.06em;">${escapeHtml(agencyName)} · SAP ${escapeHtml(sapCode)}</div>
            <h2 style="margin:0;font-size:15px;text-decoration:underline;">MAIL FOLDER : ${escapeHtml(monYr)}</h2>
          </div>
        </div>
        <div style="text-align:right;font-size:10px;">
          <strong>PAGE 1 (LEFT) — MAIL DOCKET</strong><br/>
          Printed: ${escapeHtml(formatIstDateTime(new Date().toISOString()))}
        </div>
      </div>
      <table class="print-table" style="width:100%;border-collapse:collapse;font-size:10.5px;">
        <thead>
          <tr>
            <th style="width:5%;">S No</th>
            <th style="width:11%;">Date</th>
            <th style="width:17%;">Letter No</th>
            <th style="width:28%;">File No (Own) &amp; Subject</th>
            <th style="width:13%;">Sign of Supervisor</th>
            <th style="width:13%;">Sign of Mgr</th>
            <th style="width:13%;">Sign of Agency Head</th>
          </tr>
        </thead>
        <tbody>${leftRowsHtml}</tbody>
      </table>
    </div>
    <div class="print-sheet">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;gap:8px;">
          ${vitaranPrintEmblemSvg(34)}
          <div>
            <div style="font-size:10px;font-weight:700;letter-spacing:0.06em;">${escapeHtml(agencyName)} · SAP ${escapeHtml(sapCode)}</div>
            <h2 style="margin:0;font-size:15px;text-decoration:underline;">ACTION TAKEN — LAST MAIL (${escapeHtml(monYr)})</h2>
          </div>
        </div>
        <div style="text-align:right;font-size:10px;">
          <strong>PAGE 2 (RIGHT) — FOLLOW-UP &amp; PROGRESS</strong><br/>
          Date: ${escapeHtml(formatIstDate(today))}
        </div>
      </div>
      <table class="print-table" style="width:100%;border-collapse:collapse;font-size:10.5px;">
        <thead>
          <tr>
            <th style="width:9%;">Ser No</th>
            <th style="width:37%;">Directions (Agency Head / Mgr)</th>
            <th style="width:38%;">Progress / Action Taken</th>
            <th style="width:16%;">Mgr</th>
          </tr>
        </thead>
        <tbody>${rightRowsHtml}</tbody>
      </table>
      ${
        afternoonState?.todayLog?.prev_day_brief_notes
          ? `<div style="border:1px solid #000;padding:6px 8px;margin-top:10px;font-size:10.5px;">
              <strong>Daily Supervisor Brief on Previous Day Mail Comments (${escapeHtml(formatIstDate(today))}):</strong>
              ${escapeHtml(afternoonState.todayLog.prev_day_brief_notes)}
            </div>`
          : ''
      }
      <div class="sig-grid" style="grid-template-columns:repeat(3,1fr);margin-top:14px;">
        <div class="sig-box" style="min-height:66px;"><div><strong>Supervisor (PU)</strong><br/>${escapeHtml(afternoonState?.todayLog?.pu_submitted_by_name || '')}</div><div class="sig-line">Sign &amp; Date</div></div>
        <div class="sig-box" style="min-height:66px;"><div><strong>Manager</strong><br/>${escapeHtml(afternoonState?.todayLog?.manager_signed_by_name || '')}</div><div class="sig-line">Sign &amp; Date</div></div>
        <div class="sig-box" style="min-height:66px;"><div><strong>Agency Head (Agency Head)</strong><br/>${escapeHtml(afternoonState?.todayLog?.head_signed_by_name || '')}</div><div class="sig-line">Perused &amp; Sign</div></div>
      </div>
    </div>
  `;
}

export function renderSupervisorAfternoonDeskHtml({
  afternoonState,
  stTrainingState,
  today,
  user,
  config,
}) {
  const log = afternoonState?.todayLog || {};
  const prevLog = afternoonState?.prevDayLog || null;
  const docketRows = afternoonState?.docketRows || [];
  const chronological = [...docketRows].reverse();
  const monYr = getMonthYearBadge(today);

  const stepsDone = [
    Boolean(log.mail_collected_at),
    Boolean(log.mail_register_updated_at),
    docketRows.some((r) => r.docket_date === today),
    Boolean(log.prev_day_brief_at),
    Boolean(log.pu_submitted_at),
    Boolean(log.training_monitored_at) && Boolean(log.sv_tv_billing_checked_at),
  ].filter(Boolean).length;

  const activePrograms = stTrainingState?.programs || [];
  const totalEnrolled = activePrograms.reduce((sum, p) => sum + (p.summary?.enrolledCount || 0), 0);
  const pendingValidation = activePrograms.reduce((sum, p) => sum + (p.summary?.pendingSupervisorValidation || 0), 0);

  const actionRows = chronological
    .map((r, idx) => ({ ...r, serNo: idx + 1 }))
    .filter((r) => r.head_remarks || r.manager_remarks || r.prev_day_action_note);

  return `
    <div class="card" id="sup-afternoon-desk-card">
      <div class="card-header">
        <div>
          <h2 class="card-title">${icon('book', 18)} <span>Supervisor Afternoon — Documentation Time Workflow</span></h2>
          <p class="card-subtitle">Head Office Mail Collection → Mail In/Out Register → 2-Page Mail Folder Docket → Brief &amp; PU to Manager → Agency Head → Training &amp; SV/TV/Billing Closures.</p>
        </div>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <span class="badge ${stepsDone === 6 ? 'badge-green' : 'badge-amber'}">${stepsDone} / 6 Stations Done</span>
          <button type="button" class="btn btn-sm btn-outline" id="btn-sup-print-mail-folder">${icon('printer', 14)} <span>Print 2-Page Mail Folder (A4)</span></button>
        </div>
      </div>

      <!-- 1 & 2: Head Office Mail Collection + Mail In/Out Register -->
      <div class="grid-2" style="margin-bottom:14px;">
        <div class="info-strip" style="flex-direction:column;align-items:stretch;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong>1. Collect Mail from Mail Registrar (Head Office)</strong>
            <span class="badge ${log.mail_collected_at ? 'badge-green' : 'badge-amber'}">${log.mail_collected_at ? 'Collected ✓' : 'Pending'}</span>
          </div>
          <form id="sup-aft-collect-form" style="display:flex;gap:6px;flex-wrap:wrap;">
            <input class="input" name="mail_hq_notes" style="flex:1;min-width:160px;" value="${escapeHtml(log.mail_hq_notes || '')}" placeholder="e.g. Collected 3 letters from Head Office Mail Registrar" />
            <button type="submit" class="btn btn-sm ${log.mail_collected_at ? 'btn-outline' : 'btn-primary'}">${log.mail_collected_at ? 'Update ✓' : 'Mark Collected ✓'}</button>
          </form>
        </div>

        <div class="info-strip" style="flex-direction:column;align-items:stretch;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong>2. Mail In / Out Register Update</strong>
            <span class="badge ${log.mail_register_updated_at ? 'badge-green' : 'badge-amber'}">${log.mail_register_updated_at ? `IN ${log.mail_in_count || 0} / OUT ${log.mail_out_count || 0} ✓` : 'Pending'}</span>
          </div>
          <form id="sup-aft-register-form" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            <label style="font-size:12px;">IN: <input class="input" type="number" min="0" name="mail_in_count" value="${Number(log.mail_in_count || 0)}" style="width:64px;display:inline-block;padding:4px 6px;" /></label>
            <label style="font-size:12px;">OUT: <input class="input" type="number" min="0" name="mail_out_count" value="${Number(log.mail_out_count || 0)}" style="width:64px;display:inline-block;padding:4px 6px;" /></label>
            <button type="submit" class="btn btn-sm ${log.mail_register_updated_at ? 'btn-outline' : 'btn-primary'}">${log.mail_register_updated_at ? 'Update ✓' : 'Save Register ✓'}</button>
          </form>
        </div>
      </div>

      <!-- 3: 2-PAGE MAIL FOLDER SPREAD (LEFT: MAIL FOLDER DOCKET | RIGHT: ACTION TAKEN LAST MAIL) -->
      <div class="mail-folder-spread" id="sup-mail-folder-spread">
        <!-- LEFT PAGE -->
        <div class="mail-folder-page">
          <div class="mail-folder-page-head">
            <div>
              <span class="mail-page-tag">PAGE 1 · LEFT</span>
              <h3 style="margin:2px 0 0;font-size:14.5px;text-decoration:underline;">MAIL FOLDER : ${escapeHtml(monYr)}</h3>
            </div>
            <span class="badge badge-navy">${chronological.length} Entries</span>
          </div>

          <form id="sup-aft-docket-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:6px;margin-bottom:10px;padding:8px;background:var(--slate-50,#f8fafc);border:1px solid var(--slate-200,#e2e8f0);border-radius:8px;">
            <select class="input" name="direction" aria-label="Mail Direction">
              <option value="IN">IN (Received)</option>
              <option value="OUT">OUT (Dispatched)</option>
            </select>
            <input class="input" name="letter_no" required placeholder="Letter No *" />
            <input class="input" name="file_no_own" required placeholder="File No (Own) *" />
            <input class="input" name="subject" placeholder="Subject / Brief" />
            <input class="input" name="prev_day_action_note" placeholder="Progress / Action Taken (optional)" />
            <button type="submit" class="btn btn-sm btn-primary">${icon('plus', 13)} <span>Docket &amp; Sign</span></button>
          </form>

          <div class="table-wrap">
            <table class="table" style="font-size:12px;">
              <thead>
                <tr>
                  <th>S No</th>
                  <th>Date</th>
                  <th>Letter No</th>
                  <th>File No (Own) &amp; Subject</th>
                  <th>Sign of Supervisor</th>
                  <th>Sign of Mgr</th>
                  <th>Agency Head</th>
                </tr>
              </thead>
              <tbody>
                ${
                  chronological.length
                    ? chronological
                        .map(
                          (r, idx) => `
                        <tr>
                          <td class="mono" style="font-weight:700;">${idx + 1}</td>
                          <td style="white-space:nowrap;">${escapeHtml(formatIstDate(r.docket_date))}</td>
                          <td>
                            <strong>${escapeHtml(r.letter_no)}</strong>
                            <div><span class="badge ${r.direction === 'OUT' ? 'badge-navy' : 'badge-slate'}" style="font-size:10px;">${escapeHtml(r.direction || 'IN')}</span></div>
                          </td>
                          <td>
                            <strong>${escapeHtml(r.file_no_own)}</strong>
                            ${r.subject ? `<div class="calm-muted" style="font-size:11px;">${escapeHtml(r.subject)}</div>` : ''}
                          </td>
                          <td>${r.supervisor_signed_name ? `<span class="badge badge-green">✓ ${escapeHtml(r.supervisor_signed_name)}</span>` : '—'}</td>
                          <td>${r.manager_signed_name ? `<span class="badge badge-green">✓ ${escapeHtml(r.manager_signed_name)}</span>` : '<span class="badge badge-amber">Pending Mgr</span>'}</td>
                          <td>${r.head_signed_name ? `<span class="badge badge-green">✓ ${escapeHtml(r.head_signed_name)}</span>` : '<span class="badge badge-slate">Awaiting Agency Head</span>'}</td>
                        </tr>`
                        )
                        .join('')
                    : `<tr><td colspan="7" class="table-empty">No letters docketed yet. Add today's mail above.</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>

        <!-- RIGHT PAGE -->
        <div class="mail-folder-page">
          <div class="mail-folder-page-head">
            <div>
              <span class="mail-page-tag">PAGE 2 · RIGHT</span>
              <h3 style="margin:2px 0 0;font-size:14.5px;text-decoration:underline;">ACTION TAKEN — LAST MAIL</h3>
            </div>
            <span class="badge ${log.prev_day_brief_at ? 'badge-green' : 'badge-amber'}">${log.prev_day_brief_at ? 'Brief Logged ✓' : 'Brief Due'}</span>
          </div>

          ${
            prevLog?.head_remarks || prevLog?.manager_remarks
              ? `<div class="alert-banner INFO" style="margin-bottom:8px;font-size:12px;">
                  <div>
                    <strong>Previous Day Mail Comments (${escapeHtml(formatIstDate(prevLog.log_date))}):</strong>
                    ${prevLog.head_remarks ? `<div><strong>Agency Head:</strong> ${escapeHtml(prevLog.head_remarks)}</div>` : ''}
                    ${prevLog.manager_remarks ? `<div><strong>Mgr:</strong> ${escapeHtml(prevLog.manager_remarks)}</div>` : ''}
                  </div>
                </div>`
              : `<div class="calm-muted" style="font-size:12px;margin-bottom:8px;">No remarks recorded on previous day's Mail Folder.</div>`
          }

          <div class="table-wrap" style="margin-bottom:10px;">
            <table class="table" style="font-size:12px;">
              <thead>
                <tr>
                  <th>Ser No</th>
                  <th>Directions</th>
                  <th>Progress</th>
                  <th>Mgr</th>
                </tr>
              </thead>
              <tbody>
                ${
                  actionRows.length
                    ? actionRows
                        .map((r) => {
                          const dir = [r.head_remarks ? `Agency Head: ${r.head_remarks}` : '', r.manager_remarks ? `Mgr: ${r.manager_remarks}` : ''].filter(Boolean).join(' · ');
                          return `<tr>
                            <td class="mono" style="font-weight:700;">${r.serNo}</td>
                            <td>${escapeHtml(dir || '—')}</td>
                            <td>${escapeHtml(r.prev_day_action_note || log.prev_day_brief_notes || 'Pending update')}</td>
                            <td>${r.manager_signed_name ? `<span class="badge badge-green">✓ ${escapeHtml(r.manager_signed_name)}</span>` : '<span class="badge badge-amber">Pending</span>'}</td>
                          </tr>`;
                        })
                        .join('')
                    : `<tr><td colspan="4" class="table-empty">Directions from Manager / Agency Head will appear here linked by Ser No.</td></tr>`
                }
              </tbody>
            </table>
          </div>

          <form id="sup-aft-brief-form" style="display:flex;flex-direction:column;gap:6px;">
            <label class="form-label" style="margin:0;">4. Brief on Progress of Previous Day Mail Comments *</label>
            <textarea class="input" rows="2" name="prev_day_brief_notes" required placeholder="Summarize action taken on yesterday's Agency Head/Manager mail remarks...">${escapeHtml(log.prev_day_brief_notes || '')}</textarea>
            <div style="display:flex;justify-content:flex-end;">
              <button type="submit" class="btn btn-sm btn-primary">${icon('check', 13)} <span>Save Progress Brief ✓</span></button>
            </div>
          </form>
        </div>
      </div>

      <!-- 5: PU TO MANAGER -> Agency Head ROUTING BAR -->
      <div class="info-strip" style="margin-top:14px;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
        <div>
          <strong>5. Put Up (PU) Mail Folder: Supervisor → Manager → Agency Head</strong>
          <div class="calm-muted" style="font-size:12px;margin-top:2px;">
            1. Supervisor PU: <strong>${log.pu_submitted_at ? `✓ ${escapeHtml(log.pu_submitted_by_name)} (${escapeHtml(formatIstDateTime(log.pu_submitted_at))})` : 'Not Submitted'}</strong>
            · 2. Manager: <strong>${log.manager_signed_at ? `✓ ${escapeHtml(log.manager_signed_by_name)}` : 'Pending'}</strong>
            · 3. Agency Head: <strong>${log.head_signed_at ? `✓ ${escapeHtml(log.head_signed_by_name)}` : 'Pending'}</strong>
          </div>
        </div>
        <button type="button" class="btn btn-sm ${log.pu_submitted_at ? 'btn-outline' : 'btn-navy'}" id="btn-sup-aft-pu">
          ${icon('send', 14)} <span>${log.pu_submitted_at ? 'Re-confirm PU to Manager → Agency Head ✓' : 'PU Mail Folder to Manager → Agency Head →'}</span>
        </button>
      </div>

      <!-- 6: MONITOR TRAINING + SV / TV & BILLING CLOSURES -->
      <div class="grid-2">
        <div class="info-strip" style="flex-direction:column;align-items:stretch;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong>6A. Monitor Training</strong>
            <span class="badge ${log.training_monitored_at ? 'badge-green' : 'badge-amber'}">${log.training_monitored_at ? 'Monitored ✓' : 'Due'}</span>
          </div>
          <div class="calm-muted" style="font-size:12px;">
            Active Trainees: <strong>${totalEnrolled}</strong> · Pending Supervisor Demo Validation: <strong>${pendingValidation}</strong>
            <button type="button" class="btn btn-sm btn-outline" id="btn-sup-aft-open-training" style="margin-left:6px;">Open Training Desk →</button>
          </div>
          <form id="sup-aft-training-form" style="display:flex;gap:6px;flex-wrap:wrap;">
            <input class="input" name="training_monitor_notes" style="flex:1;min-width:150px;" value="${escapeHtml(log.training_monitor_notes || '')}" placeholder="Training progress / dummy-data demo status" />
            <button type="submit" class="btn btn-sm ${log.training_monitored_at ? 'btn-outline' : 'btn-primary'}">${log.training_monitored_at ? 'Update ✓' : 'Log Check ✓'}</button>
          </form>
        </div>

        <div class="info-strip" style="flex-direction:column;align-items:stretch;gap:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong>6B. Monitor SV, TV &amp; Billing Closures</strong>
            <span class="badge ${log.sv_tv_billing_checked_at ? 'badge-green' : 'badge-amber'}">${log.sv_tv_billing_checked_at ? `SV ${log.sv_closed_count || 0} · TV ${log.tv_closed_count || 0} ✓` : 'Due'}</span>
          </div>
          <form id="sup-aft-svtv-form" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            <label style="font-size:12px;">SV: <input class="input" type="number" min="0" name="sv_closed_count" value="${Number(log.sv_closed_count || 0)}" style="width:58px;display:inline-block;padding:4px 6px;" /></label>
            <label style="font-size:12px;">TV: <input class="input" type="number" min="0" name="tv_closed_count" value="${Number(log.tv_closed_count || 0)}" style="width:58px;display:inline-block;padding:4px 6px;" /></label>
            <input class="input" name="billing_closure_notes" style="flex:1;min-width:130px;" value="${escapeHtml(log.billing_closure_notes || '')}" placeholder="Billing closure remarks" />
            <button type="submit" class="btn btn-sm ${log.sv_tv_billing_checked_at ? 'btn-outline' : 'btn-primary'}">${log.sv_tv_billing_checked_at ? 'Update ✓' : 'Verify ✓'}</button>
          </form>
        </div>
      </div>
    </div>
  `;
}

export function bindSupervisorAfternoonDesk(root, { afternoonState, config, today, user, onRefresh, onNavigate }) {
  root.querySelector('#btn-sup-print-mail-folder')?.addEventListener('click', () => {
    const html = buildMailFolderTwoPagePrintHtml(config, afternoonState, today);
    openModal(
      `2-Page Mail Folder — ${getMonthYearBadge(today)}`,
      `<div style="display:flex;justify-content:flex-end;margin-bottom:8px;">
         <button type="button" class="btn btn-sm btn-primary" id="btn-mf-print-now">${icon('printer', 14)} <span>Print 2-Page Mail Folder (A4)</span></button>
       </div>
       <div style="max-height:70vh;overflow:auto;background:#fff;border:1px solid var(--slate-300);border-radius:8px;padding:10px;">${html}</div>`,
      (mBody) => {
        mBody.querySelector('#btn-mf-print-now')?.addEventListener('click', () =>
          triggerPrint(false, html, user, {
            doc_key: `MAIL_FOLDER:${today}`,
            doc_type: 'MAIL_FOLDER',
            doc_title: `Mail Folder & Action Taken (${getMonthYearBadge(today)})`,
            doc_date: today,
            folder_ref: 'Mail Folder — Head Office & Agency Correspondence',
          })
        );
      }
    );
  });

  root.querySelector('#sup-aft-collect-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api.saveSupervisorAfternoonStep('mail_collect', { log_date: today, mail_hq_notes: fd.get('mail_hq_notes') });
      showToast('Head Office mail collection recorded ✓');
      onRefresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  });

  root.querySelector('#sup-aft-register-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api.saveSupervisorAfternoonStep('mail_register', {
        log_date: today,
        mail_in_count: fd.get('mail_in_count'),
        mail_out_count: fd.get('mail_out_count'),
      });
      showToast('Mail In/Out Register updated ✓');
      onRefresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  });

  root.querySelector('#sup-aft-docket-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api.addMailFolderDocketEntry({
        docket_date: today,
        direction: fd.get('direction'),
        letter_no: fd.get('letter_no'),
        file_no_own: fd.get('file_no_own'),
        subject: fd.get('subject'),
        prev_day_action_note: fd.get('prev_day_action_note'),
      });
      showToast('Letter docketed & signed by Supervisor ✓');
      onRefresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  });

  root.querySelector('#sup-aft-brief-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api.saveSupervisorAfternoonStep('prev_day_brief', {
        log_date: today,
        prev_day_brief_notes: fd.get('prev_day_brief_notes'),
      });
      showToast('Brief on previous day mail comments saved ✓');
      onRefresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  });

  root.querySelector('#btn-sup-aft-pu')?.addEventListener('click', async () => {
    try {
      await api.saveSupervisorAfternoonStep('pu_to_manager', { log_date: today });
      showToast('Mail Folder Put Up (PU) to Manager → Agency Head ✓');
      onRefresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  });

  root.querySelector('#btn-sup-aft-open-training')?.addEventListener('click', () => {
    sessionStorage.setItem('vitaran_trn_tab', 'supervised');
    onNavigate('/training');
  });

  root.querySelector('#sup-aft-training-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api.saveSupervisorAfternoonStep('training_monitor', {
        log_date: today,
        training_monitor_notes: fd.get('training_monitor_notes'),
      });
      showToast('Training monitoring check logged ✓');
      onRefresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  });

  root.querySelector('#sup-aft-svtv-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api.saveSupervisorAfternoonStep('sv_tv_billing', {
        log_date: today,
        sv_closed_count: fd.get('sv_closed_count'),
        tv_closed_count: fd.get('tv_closed_count'),
        billing_closure_notes: fd.get('billing_closure_notes'),
      });
      showToast('SV, TV & Billing closures check logged ✓');
      onRefresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  });
}

// ============================================================================
// COMPACT MAIL FOLDER PU CARD FOR MANAGER & Agency Head SIGN-OFF
// ============================================================================
export function renderMailFolderPuSignoffCardHtml({ afternoonState, roleStage, today }) {
  if (!afternoonState) return '';
  const log = afternoonState.todayLog || {};
  const rows = [...(afternoonState.docketRows || [])].reverse();
  const isAgencyHead = roleStage === 'AGENCY_HEAD';
  const pendingRows = rows.filter((r) => (isAgencyHead ? !r.head_signed_at : !r.manager_signed_at));
  const needsPuSign = isAgencyHead ? Boolean(log.manager_signed_at && !log.head_signed_at) : Boolean(log.pu_submitted_at && !log.manager_signed_at);

  if (!pendingRows.length && !log.pu_submitted_at && !rows.length) return '';

  return `
    <div class="v-panel no-print" id="${isAgencyHead ? 'head' : 'mgr'}-mail-folder-pu-card" style="margin-bottom:14px;">
      <div class="v-between" style="margin-bottom:8px;flex-wrap:wrap;gap:8px;">
        <div>
          <h3 class="card-title">${icon('book', 17)} <span>Mail Folder PU — ${isAgencyHead ? 'Agency Head Perusal & Directions' : 'Manager Review → Forward to Agency Head'}</span></h3>
          <p class="card-subtitle">
            Mail In/Out: <strong>${log.mail_in_count || 0} IN / ${log.mail_out_count || 0} OUT</strong> ·
            SV/TV: <strong>${log.sv_closed_count || 0} SV / ${log.tv_closed_count || 0} TV</strong> ·
            PU: <strong>${log.pu_submitted_at ? `Supervisor (${escapeHtml(log.pu_submitted_by_name)})` : 'Not Yet Put Up'}</strong>
            ${log.manager_signed_at ? ` → Mgr ✓ (${escapeHtml(log.manager_signed_by_name)})` : ''}
            ${log.head_signed_at ? ` → Agency Head ✓ (${escapeHtml(log.head_signed_by_name)})` : ''}
          </p>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          <span class="badge ${needsPuSign || pendingRows.length ? 'badge-amber' : 'badge-green'}">${needsPuSign || pendingRows.length ? `${pendingRows.length} Unsigned` : 'Signed ✓'}</span>
          <button type="button" class="btn btn-sm btn-outline" data-mf-print-pu="1">${icon('printer', 13)} <span>Print 2-Page Folder</span></button>
        </div>
      </div>

      ${
        log.prev_day_brief_notes
          ? `<div class="info-strip" style="margin-bottom:8px;font-size:12.5px;">
              <div><strong>Supervisor Brief (Prev Day Mail Progress):</strong> ${escapeHtml(log.prev_day_brief_notes)}</div>
            </div>`
          : ''
      }

      ${
        rows.length
          ? `<div class="table-wrap" style="margin-bottom:10px;">
              <table class="table" style="font-size:12px;">
                <thead><tr><th>S No</th><th>Date</th><th>Letter No</th><th>File No (Own) &amp; Subject</th><th>Supervisor</th><th>Manager</th><th>Agency Head</th></tr></thead>
                <tbody>
                  ${rows
                    .slice(-8)
                    .map((r, i) => {
                      const sNo = rows.length - Math.min(8, rows.length) + i + 1;
                      return `<tr>
                        <td class="mono" style="font-weight:700;">${sNo}</td>
                        <td>${escapeHtml(formatIstDate(r.docket_date))}</td>
                        <td><strong>${escapeHtml(r.letter_no)}</strong></td>
                        <td><strong>${escapeHtml(r.file_no_own)}</strong>${r.subject ? `<div class="calm-muted" style="font-size:11px;">${escapeHtml(r.subject)}</div>` : ''}</td>
                        <td>${r.supervisor_signed_name ? `✓ ${escapeHtml(r.supervisor_signed_name)}` : '—'}</td>
                        <td>${
                          r.manager_signed_name
                            ? `<span class="badge badge-green">✓ ${escapeHtml(r.manager_signed_name)}</span>`
                            : !isAgencyHead
                            ? `<button type="button" class="btn btn-sm btn-primary" data-mf-sign-docket="${escapeHtml(r.docket_id)}" data-mf-stage="MANAGER">Sign Mgr ✓</button>`
                            : '<span class="badge badge-amber">Pending Mgr</span>'
                        }</td>
                        <td>${
                          r.head_signed_name
                            ? `<span class="badge badge-green">✓ ${escapeHtml(r.head_signed_name)}</span>`
                            : isAgencyHead
                            ? `<button type="button" class="btn btn-sm btn-navy" data-mf-sign-docket="${escapeHtml(r.docket_id)}" data-mf-stage="AGENCY_HEAD">Sign Agency Head ✓</button>`
                            : '<span class="badge badge-slate">Awaiting Agency Head</span>'
                        }</td>
                      </tr>`;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>`
          : ''
      }

      <form id="${isAgencyHead ? 'head' : 'mgr'}-mf-pu-form" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <input class="input" name="remarks" style="flex:1;min-width:220px;" value="${escapeHtml(isAgencyHead ? log.head_remarks || '' : log.manager_remarks || '')}" placeholder="${isAgencyHead ? 'Agency Head directions / comments (auto-shown to Supervisor tomorrow)...' : 'Manager remarks & forward to Agency Head...'}" />
        <button type="submit" class="btn btn-sm ${isAgencyHead ? 'btn-navy' : 'btn-primary'}">
          ${icon('check', 14)} <span>${isAgencyHead ? 'Sign Mail Folder & Record Agency Head Directions ✓' : 'Sign & Put Up Mail Folder to Agency Head →'}</span>
        </button>
      </form>
    </div>
  `;
}

export function bindMailFolderPuSignoffCard(root, { afternoonState, roleStage, config, today, user, onRefresh }) {
  const isAgencyHead = roleStage === 'AGENCY_HEAD';
  root.querySelector('[data-mf-print-pu]')?.addEventListener('click', () => {
    const html = buildMailFolderTwoPagePrintHtml(config, afternoonState, today);
    triggerPrint(false, html, user, {
      doc_key: `MAIL_FOLDER:${today}`,
      doc_type: 'MAIL_FOLDER',
      doc_title: `Mail Folder & Action Taken (${getMonthYearBadge(today)})`,
      doc_date: today,
      folder_ref: 'Mail Folder — Head Office & Agency Correspondence',
    });
  });

  root.querySelectorAll('[data-mf-sign-docket]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const docketId = btn.getAttribute('data-mf-sign-docket');
      const stage = btn.getAttribute('data-mf-stage') || roleStage;
      try {
        await api.signMailFolderDocket(docketId, { roleStage: stage });
        showToast(`Mail docket signed (${stage}) ✓`);
        onRefresh();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });
  });

  root.querySelector(`#${isAgencyHead ? 'head' : 'mgr'}-mf-pu-form`)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api.saveSupervisorAfternoonStep(isAgencyHead ? 'head_sign_pu' : 'manager_sign_pu', {
        log_date: today,
        remarks: fd.get('remarks'),
      });
      showToast(isAgencyHead ? 'Agency Head directions & Mail Folder sign-off saved ✓' : 'Mail Folder signed & Put Up to Agency Head ✓');
      onRefresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  });
}
