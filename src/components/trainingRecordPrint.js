// ============================================================================
// OFFICIAL A4 LANDSCAPE "TRAINING RECORD" PRINTABLE TEMPLATE
// Matches VITARAN physical clipboard register layout:
//   S.No | Date | Details (Role | Mode [Online/Offline] | Topic [<video titles> / Certificate]) |
//   Name of Trainee | Supervisor Sign | Manager Sign
// Followed by:
//   END OF QUARTER SUMMARY FOR QE <Quarter End>
//     Total No. of hours trg: ________
//     Total No. of trainees (unique): ________
// ============================================================================
import { ROLE_META } from '../data/areas.js';
import { escapeHtml, formatIstDate, getIstToday } from '../lib/crypto.js';
import { formatDurationMmSs } from '../data/trainingPlaylists.js';
import { vitaranPrintEmblemSvg } from './icons.js';

export function getQuarterWindow(refDateStr = getIstToday()) {
  const clean = String(refDateStr || getIstToday()).slice(0, 10);
  const [yStr, mStr] = clean.split('-');
  const yr = Number(yStr) || new Date().getFullYear();
  const mo = Number(mStr) || 1;
  if (mo <= 3) return { start: `${yr}-01-01`, end: `${yr}-03-31`, label: `31 Mar ${yr}` };
  if (mo <= 6) return { start: `${yr}-04-01`, end: `${yr}-06-30`, label: `30 Jun ${yr}` };
  if (mo <= 9) return { start: `${yr}-07-01`, end: `${yr}-09-30`, label: `30 Sep ${yr}` };
  return { start: `${yr}-10-01`, end: `${yr}-12-31`, label: `31 Dec ${yr}` };
}

function inWindow(dateStr, win) {
  const d = String(dateStr || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= win.start && d <= win.end;
}

export function buildTrainingRecordPrintHtml({
  agencyName = 'Vitaran LPG Agency (VITARAN) · Central Distribution Hub · IOCL INDANE SAP 000000',
  enrollments = [],
  empTrainings = [],
  staff = [],
  refDate = getIstToday(),
  minBlankRows = 3,
} = {}) {
  const qWin = getQuarterWindow(refDate);
  const staffMap = new Map((staff || []).map((s) => [s.user_id, s]));
  const linkedRegisterIds = new Set();

  const rows = [];

  // 1. ONLINE rows — Supervised Video Playlists (one row per trainee enrolment with progress/validation)
  (enrollments || []).forEach((enr) => {
    if (enr.training_register_record_id) linkedRegisterIds.add(enr.training_register_record_id);
    const doneMods = (enr.modules || []).filter((m) => ['CLERK_CONFIRMED', 'SUPERVISOR_VALIDATED'].includes(m.status));
    const validatedMods = (enr.modules || []).filter((m) => m.status === 'SUPERVISOR_VALIDATED');
    const latestTs =
      enr.manager_auth_at ||
      enr.supervisor_completed_at ||
      doneMods.map((m) => m.item?.clerk_confirmed_at).filter(Boolean).sort().slice(-1)[0] ||
      enr.enrolled_at ||
      refDate;
    const rowDate = String(latestTs).slice(0, 10);
    const roleLabel = ROLE_META[enr.role]?.short || enr.role || '—';
    const durSec = Number(enr.totalDurationSeconds || 0);
    const durMins = durSec > 0 ? Math.max(1, Math.round(durSec / 60)) : 0;

    const topicLines = doneMods.length
      ? doneMods.map(
          (m) =>
            `<div>• &lt;${escapeHtml(m.title)}&gt;${m.item?.duration_seconds ? ` <span style="color:#444;">(${escapeHtml(formatDurationMmSs(m.item.duration_seconds))})</span>` : ''}${m.status === 'SUPERVISOR_VALIDATED' ? ' ✓' : ''}</div>`
        )
      : [`<div>• &lt;${escapeHtml(enr.playlist?.title || enr.playlist_id)} — Enrolled (${(enr.modules || []).length} modules)&gt;</div>`];

    const supNames = Array.from(new Set(validatedMods.map((m) => m.item?.validated_by_name).filter(Boolean)));
    const supCell = validatedMods.length
      ? `<div><strong>${escapeHtml(supNames.join(', ') || 'Supervisor')}</strong></div><div style="font-size:9.5px;">Demo seen (${validatedMods.length}/${enr.totalModules || (enr.modules || []).length}) ✓</div><div style="margin-top:10px;border-top:1px dotted #666;font-size:9px;">Sign</div>`
      : `<div style="font-size:9.5px;color:#555;">Pending</div><div style="margin-top:14px;border-top:1px dotted #666;font-size:9px;">Sign</div>`;

    const mgrCell = enr.manager_auth_at
      ? `<div><strong>${escapeHtml(enr.manager_auth_name || 'Manager')}</strong></div><div style="font-size:9.5px;">Authorised · ${escapeHtml(formatIstDate(String(enr.manager_auth_at).slice(0, 10)))}</div><div style="margin-top:10px;border-top:1px dotted #666;font-size:9px;">Sign</div>`
      : `<div style="font-size:9.5px;color:#555;">Pending Auth</div><div style="margin-top:14px;border-top:1px dotted #666;font-size:9px;">Sign</div>`;

    rows.push({
      date: rowDate,
      role: roleLabel,
      mode: 'Online',
      topicHtml: `<div style="font-weight:700;margin-bottom:2px;">${escapeHtml(enr.playlist?.short_label || enr.playlist_id)}${durSec > 0 ? ` (${escapeHtml(formatDurationMmSs(durSec))})` : ''}</div>${topicLines.join('')}`,
      traineeName: enr.full_name || '—',
      traineeKeys: [enr.user_id || enr.full_name],
      durationMins: durMins,
      supHtml: supCell,
      mgrHtml: mgrCell,
    });
  });

  // 2. OFFLINE rows — Employee Training Register entries (classroom, safety drills, HSSC / certificates)
  (empTrainings || [])
    .filter((rec) => !linkedRegisterIds.has(rec.record_id))
    .forEach((rec) => {
      const ids = Array.isArray(rec.attendee_ids) ? rec.attendee_ids : [];
      const names = Array.isArray(rec.attendee_names) ? rec.attendee_names : [];
      const roles = Array.from(
        new Set(
          ids
            .map((id) => staffMap.get(id)?.role)
            .filter(Boolean)
            .map((r) => ROLE_META[r]?.short || r)
        )
      );
      const isCert = /hssc|rpl|cert/i.test(`${rec.training_type || ''} ${rec.training_topic || ''}`);
      const durMins = Number(rec.duration_mins || 0);
      const traineeKeys = ids.length ? ids : names;

      rows.push({
        date: String(rec.training_date || '').slice(0, 10),
        role: roles.length ? roles.join(', ') : 'Ops Staff',
        mode: 'Offline',
        topicHtml: `<div><strong>${isCert ? 'Certificate — ' : ''}${escapeHtml(rec.training_topic || '—')}</strong>${durMins ? ` <span style="color:#444;">(${durMins}m)</span>` : ''}</div>${rec.remarks ? `<div style="font-size:9.5px;color:#333;margin-top:2px;">${escapeHtml(rec.remarks)}</div>` : ''}`,
        traineeName: names.length ? names.join(', ') : '—',
        traineeKeys: traineeKeys.length ? traineeKeys : ['—'],
        durationMins: durMins * Math.max(1, traineeKeys.length),
        supHtml: `<div style="font-size:9.5px;">${escapeHtml(rec.trainer_name || '—')}</div><div style="margin-top:12px;border-top:1px dotted #666;font-size:9px;">Sign</div>`,
        mgrHtml: `<div><strong>${escapeHtml(rec.reported_by_name || 'Manager')}</strong></div>${rec.head_acknowledged_at ? `<div style="font-size:9.5px;">Agency Head Ack ✓</div>` : ''}<div style="margin-top:10px;border-top:1px dotted #666;font-size:9px;">Sign</div>`,
      });
    });

  // Sort chronologically (oldest first like a physical register)
  rows.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

  // Compute End of Quarter Summary (for current quarter QE; if no rows in current quarter, summarize all displayed rows)
  const qRows = rows.filter((r) => inWindow(r.date, qWin));
  const sumRows = qRows.length ? qRows : rows;
  const totalMins = sumRows.reduce((s, r) => s + Number(r.durationMins || 0), 0);
  const totalHoursText = totalMins > 0 ? `${(totalMins / 60).toFixed(1)} hrs (${totalMins} mins)` : '0.0 hrs';
  const uniqueTrainees = new Set();
  sumRows.forEach((r) => (r.traineeKeys || []).forEach((k) => { if (k && k !== '—') uniqueTrainees.add(String(k)); }));

  const blankCount = Math.max(minBlankRows, rows.length < 5 ? 5 - rows.length : 2);
  const blankRowsHtml = Array.from({ length: blankCount }, (_, i) => {
    const sno = rows.length + i + 1;
    return `<tr style="height:40px;">
      <td class="tr-c" style="text-align:center;">${sno}.</td>
      <td class="tr-c"></td>
      <td class="tr-c"></td>
      <td class="tr-c"></td>
      <td class="tr-c"></td>
      <td class="tr-c"></td>
      <td class="tr-c"></td>
      <td class="tr-c"></td>
    </tr>`;
  }).join('');

  return `
    <div class="print-sheet" style="font-family:Arial,Helvetica,sans-serif;color:#000;background:#fff;">
      <style>
        .tr-tbl { width:100%; border-collapse:collapse; font-size:10.5px; }
        .tr-tbl th, .tr-tbl td, .tr-c { border:1.25px solid #000; padding:5px 6px; vertical-align:top; }
        .tr-tbl thead th { background:#f1f5f9; font-weight:700; text-align:center; }
        .tr-summary { width:100%; border-collapse:collapse; margin-top:10px; font-size:11px; }
        .tr-summary td { border:1.25px solid #000; padding:6px 10px; }
      </style>

      <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;gap:10px;">
          ${vitaranPrintEmblemSvg(40)}
          <div>
            <div style="font-size:13px;font-weight:800;letter-spacing:0.3px;">${escapeHtml(agencyName)}</div>
            <div style="font-size:10.5px;color:#222;">IOCL Field Inspection &amp; Agency Personnel Training Register · Printed ${escapeHtml(formatIstDate(refDate))}</div>
          </div>
        </div>
        <div style="text-align:right;font-size:10.5px;">
          <div><strong>Quarter Ending (QE):</strong> ${escapeHtml(qWin.label)}</div>
          <div><strong>Format:</strong> VITARAN/TRG-REG-01 (A4 Landscape)</div>
        </div>
      </div>

      <div style="text-align:center;margin:6px 0 8px;">
        <span style="font-size:15px;font-weight:800;letter-spacing:1.2px;border-bottom:2px solid #000;padding-bottom:2px;">TRAINING RECORD</span>
      </div>

      <table class="tr-tbl">
        <thead>
          <tr>
            <th rowspan="2" style="width:4%;">S.No</th>
            <th rowspan="2" style="width:9%;">Date</th>
            <th colspan="3" style="width:49%;">Details</th>
            <th rowspan="2" style="width:16%;">Name of Trainee</th>
            <th rowspan="2" style="width:11%;">Supervisor Sign</th>
            <th rowspan="2" style="width:11%;">Manager Sign</th>
          </tr>
          <tr>
            <th style="width:11%;">Role</th>
            <th style="width:8%;">Mode</th>
            <th style="width:30%;">Topic</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (r, idx) => `<tr>
                <td style="text-align:center;font-weight:700;">${idx + 1}.</td>
                <td style="white-space:nowrap;">${r.date ? escapeHtml(formatIstDate(r.date)) : '—'}</td>
                <td>${escapeHtml(r.role)}</td>
                <td style="text-align:center;font-weight:700;">${escapeHtml(r.mode)}</td>
                <td>${r.topicHtml}</td>
                <td><strong>${escapeHtml(r.traineeName)}</strong></td>
                <td>${r.supHtml}</td>
                <td>${r.mgrHtml}</td>
              </tr>`
            )
            .join('')}
          ${blankRowsHtml}
        </tbody>
      </table>

      <table class="tr-summary">
        <tr>
          <td colspan="2" style="text-align:center;font-weight:800;background:#f1f5f9;letter-spacing:0.6px;">
            END OF QUARTER SUMMARY FOR QE <u>&nbsp;${escapeHtml(qWin.label)}&nbsp;</u>
          </td>
        </tr>
        <tr>
          <td style="width:55%;font-weight:700;">Total No. of hours trg</td>
          <td style="width:45%;font-weight:700;">${escapeHtml(totalHoursText)}</td>
        </tr>
        <tr>
          <td style="font-weight:700;">Total No. of trainees (unique)</td>
          <td style="font-weight:700;">${uniqueTrainees.size}</td>
        </tr>
      </table>

      <table style="width:100%;border-collapse:collapse;font-size:10px;margin-top:10px;">
        <tr>
          <td style="border:1px solid #000;padding:5px 8px;width:33%;height:42px;vertical-align:top;"><strong>Supervisor (Supervisor IC):</strong></td>
          <td style="border:1px solid #000;padding:5px 8px;width:33%;vertical-align:top;"><strong>Manager (Auth):</strong></td>
          <td style="border:1px solid #000;padding:5px 8px;width:34%;vertical-align:top;"><strong>Agency Head / IOCL Field Officer:</strong></td>
        </tr>
      </table>
    </div>`;
}
