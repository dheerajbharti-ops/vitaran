// ============================================================================
// SUPERVISED TRAINING WORKSPACE (UI)
// Council-corroborated playlists • Agency Head → Supervisor direct task card •
// Trainee sequential gated checklist (locked modules render NO links) •
// Supervisor line-item validation • Manager → Training Register authorisation •
// A4 Training Register Book print. Strict CSP: no inline handlers.
// ============================================================================
import { api } from '../lib/api.js';
import { ROLE_META, userHasRole } from '../data/areas.js';
import { escapeHtml, formatIstDate, formatIstDateTime, getIstToday } from '../lib/crypto.js';
import { buildWhatsappShareText, formatDurationMmSs, getPlaylistTotalMins, SUPERVISED_TRAINING_STATUSES } from '../data/trainingPlaylists.js';
import { openModal, showToast, triggerPrint } from './layout.js';
import { icon, vitaranPrintEmblemSvg } from './icons.js';
import { openStaffOnboardingModal } from './staffOnboarding.js';
import { READINESS_STAGE_LABELS } from '../lib/supervisedTrainingApi.js';
import { buildTrainingRecordPrintHtml } from './trainingRecordPrint.js';

let _timerHandle = null;

const STATUS_BADGE = {
  LOCKED: 'badge-slate',
  UNLOCKED: 'badge-navy',
  IN_PROGRESS: 'badge-amber',
  CLERK_CONFIRMED: 'badge-amber',
  SUPERVISOR_VALIDATED: 'badge-green',
  REPRACTICE_REQUIRED: 'badge-red',
};

const fmtClock = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function portalOrigin() {
  const o = typeof window !== 'undefined' ? window.location.origin : '';
  return o || '';
}

function linkList(mod) {
  return `<ul style="margin:4px 0 0;padding-left:18px;font-size:13px;">${mod.video_links
    .map((v) => `<li><a href="${escapeHtml(v.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(v.label)}</a></li>`)
    .join('')}</ul>`;
}

function checksList(mod) {
  return `<ul style="margin:4px 0 0;padding-left:18px;font-size:12.5px;color:var(--slate-700);">${mod.key_checks
    .map((k) => `<li>${escapeHtml(k)}</li>`)
    .join('')}</ul>`;
}

function progressBar(done, total) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return `<div style="height:8px;border-radius:6px;background:var(--slate-200);overflow:hidden;margin:6px 0;">
    <div style="height:100%;width:${pct}%;background:var(--green-600, #16a34a);"></div>
  </div>`;
}

export function buildTrainingRegisterBookHtml({ playlist, program, enrollments, agencyName = 'Vitaran LPG Agency (VITARAN) · Central Distribution Hub · IOCL INDANE SAP 000000' }) {
  const cv = playlist.council_verification || {};
  const mods = playlist.modules.slice().sort((a, b) => a.order - b.order);
  const cell = 'border:1px solid #000;padding:4px 5px;vertical-align:top;';
  const ledger = (enr) => `
    <div style="page-break-inside:avoid;margin-top:12px;">
      <h3 style="margin:0 0 4px;font-size:13px;">Trainee: ${escapeHtml(enr.full_name)} (${escapeHtml(ROLE_META[enr.role]?.label || enr.role)}) · Mobile ${escapeHtml(enr.mobile_no || '—')}
        · Enrolled ${escapeHtml(formatIstDate(String(enr.enrolled_at || '').slice(0, 10)))} by ${escapeHtml(enr.enrolled_by_name || '—')}${enr.is_new_onboarding ? ' · New onboarding' : ''}</h3>
      <table style="width:100%;border-collapse:collapse;font-size:10.5px;">
        <thead><tr style="background:#eee;">
          <th style="${cell}">#</th><th style="${cell}">Procedure</th><th style="${cell}">Started (IST)</th><th style="${cell}">Confirmed (IST)</th>
          <th style="${cell}">Time Taken</th><th style="${cell}">Dummy-Data Evidence</th><th style="${cell}">Outcome Met</th><th style="${cell}">Demo Seen &amp; Validated By</th>
        </tr></thead>
        <tbody>
          ${enr.modules
            .map((m) => {
              const it = m.item || {};
              const met = m.status === 'SUPERVISOR_VALIDATED';
              return `<tr>
                <td style="${cell}">${m.order}</td>
                <td style="${cell}">${escapeHtml(m.title)}</td>
                <td style="${cell}">${it.started_at ? escapeHtml(formatIstDateTime(it.started_at)) : '—'}</td>
                <td style="${cell}">${it.clerk_confirmed_at ? escapeHtml(formatIstDateTime(it.clerk_confirmed_at)) : '—'}</td>
                <td style="${cell}">${it.duration_seconds ? escapeHtml(formatDurationMmSs(it.duration_seconds)) : '—'}</td>
                <td style="${cell}">${escapeHtml(it.practice_notes || '—')}</td>
                <td style="${cell}">${met ? 'Y' : 'N'}</td>
                <td style="${cell}">${met ? `Demo seen ✓ ${escapeHtml(it.validated_by_name || '')} (${it.validation_basis === 'SECONDARY_MANAGER' ? 'Mgr, secondary' : 'Supervisor'}) · ${escapeHtml(formatIstDateTime(it.validated_at))}` : escapeHtml(SUPERVISED_TRAINING_STATUSES[m.status] || m.status)}</td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>
      <div style="font-size:10.5px;margin-top:4px;">Total recorded time: <strong>${escapeHtml(formatDurationMmSs(enr.totalDurationSeconds))}</strong> ·
        Manager authorisation: <strong>${enr.manager_auth_at ? `${escapeHtml(enr.manager_auth_name)} · ${escapeHtml(formatIstDateTime(enr.manager_auth_at))} · Register ID ${escapeHtml(enr.training_register_record_id || '—')}` : 'Pending'}</strong></div>
    </div>`;

  return `
    <div class="print-sheet" style="font-family:Arial,sans-serif;color:#000;">
      <div style="display:flex;align-items:center;gap:10px;border-bottom:2px solid #000;padding-bottom:6px;">
        ${vitaranPrintEmblemSvg(44)}
        <div>
          <div style="font-size:14px;font-weight:700;">${escapeHtml(agencyName)}</div>
          <div style="font-size:13px;font-weight:700;">Official Supervised Training Register &amp; Course Completion Book</div>
          <div style="font-size:11px;">Playlist: ${escapeHtml(playlist.title)} · ${mods.length} modules · ${getPlaylistTotalMins(playlist)} min · Printed ${escapeHtml(formatIstDate(getIstToday()))}</div>
        </div>
      </div>

      <div style="border:1.5px solid #000;padding:6px 8px;margin-top:8px;font-size:10.5px;">
        <strong>TRAINING COUNCIL CORROBORATION CERTIFICATE</strong> — Status: <strong>${escapeHtml(cv.status || '—')}</strong> · Verified ${escapeHtml(cv.verified_on || '—')} · ${escapeHtml(cv.panel || '')}
        ${cv.reverified_at ? `<br/>Agency Head re-verification: ${escapeHtml(cv.reverified_by_name)} · ${escapeHtml(formatIstDateTime(cv.reverified_at))} — ${escapeHtml(cv.reverify_notes || '')}` : ''}
        <br/>Official documents corroborated: ${(cv.official_docs || []).map((d) => escapeHtml(d)).join(' • ')}
        <br/>Guardrail: ${escapeHtml(playlist.guardrail || '')}
        ${cv.media_pinning_pending ? '<br/>Note: video links are vetted search/channel links; pinning to exact vetted videos is pending.' : ''}
      </div>

      ${
        program
          ? `<div style="font-size:10.5px;margin-top:6px;"><strong>Direct task:</strong> ${escapeHtml(program.title)} · Issued by ${escapeHtml(program.issued_by_name || '—')} (${escapeHtml(ROLE_META[program.issued_by_role]?.short || program.issued_by_role || 'AGENCY_HEAD')}) → Supervisor ${escapeHtml(program.assigned_to_name || '—')} · Due ${escapeHtml(formatIstDate(program.due_date))} · Playlist shared: ${program.playlist_shared_at ? `${escapeHtml(formatIstDateTime(program.playlist_shared_at))} via ${escapeHtml(program.playlist_share_channel || '')}` : 'No'}</div>`
          : ''
      }

      <h3 style="font-size:12px;margin:10px 0 4px;">Syllabus &amp; Measurable Outcomes</h3>
      <table style="width:100%;border-collapse:collapse;font-size:10.5px;">
        <thead><tr style="background:#eee;"><th style="${cell}">#</th><th style="${cell}">Module</th><th style="${cell}">Official Reference</th><th style="${cell}">Measurable Outcome (pass criterion)</th><th style="${cell}">Target</th></tr></thead>
        <tbody>${mods
          .map(
            (m) => `<tr><td style="${cell}">${m.order}</td><td style="${cell}">${escapeHtml(m.title)}</td><td style="${cell}">${escapeHtml(m.official_doc_ref)}</td><td style="${cell}">${escapeHtml(m.measurable_outcome)}</td><td style="${cell}">${m.est_mins} min</td></tr>`
          )
          .join('')}</tbody>
      </table>

      ${enrollments.length ? enrollments.map(ledger).join('') : '<p style="font-size:11px;margin-top:10px;">No trainees enrolled yet.</p>'}

      <table style="width:100%;border-collapse:collapse;font-size:10.5px;margin-top:16px;">
        <tr>
          <td style="${cell}height:56px;width:25%;">Supervisor (Validation)<br/><br/>Sign &amp; Date:</td>
          <td style="${cell}width:25%;">Manager (Authorisation &amp; Register Entry)<br/><br/>Sign &amp; Date:</td>
          <td style="${cell}width:25%;">Agency Head (Acknowledgement)<br/><br/>Sign &amp; Date:</td>
          <td style="${cell}width:25%;">IOCL Field Officer (Inspection)<br/><br/>Sign &amp; Date:</td>
        </tr>
      </table>
    </div>`;
}

export function renderSupervisedTrainingWorkspace({ root, user, state, staff = [], vehicles = [], readiness = null, onRefresh }) {
  if (_timerHandle) {
    clearInterval(_timerHandle);
    _timerHandle = null;
  }
  const refresh = typeof onRefresh === 'function' ? onRefresh : () => {};
  const isExec = userHasRole(user, ['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR']);
  const isLeader = userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']);
  const canSeeBoard = isLeader || isExec;
  const canValidate = userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER']);
  const canAuthorize = userHasRole(user, ['OPS_MANAGER']);
  const canIssue = userHasRole(user, ['AGENCY_HEAD', 'OPS_MANAGER', 'SUPERADMIN']);
  const isAgencyHead = userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN']);
  const myEnrs = state.myEnrollments || [];
  const myRoles = Array.from(new Set([user.role, ...(user.active_roles || [])]));

  const visiblePlaylists = canSeeBoard
    ? state.playlists
    : state.playlists.filter((p) => myEnrs.some((e) => e.playlist_id === p.playlist_id) || p.target_roles.some((r) => myRoles.includes(r)));

  let selected = sessionStorage.getItem('vitaran_st_playlist') || myEnrs[0]?.playlist_id || visiblePlaylists[0]?.playlist_id || 'BILLING_SDMS_ONBOARDING';
  if (!visiblePlaylists.some((p) => p.playlist_id === selected)) selected = visiblePlaylists[0]?.playlist_id || 'BILLING_SDMS_ONBOARDING';

  const render = () => {
    if (_timerHandle) {
      clearInterval(_timerHandle);
      _timerHandle = null;
    }
    const pl = state.playlists.find((p) => p.playlist_id === selected);
    if (!pl) {
      root.innerHTML = '<div class="calm-muted">No training playlists available for your role.</div>';
      return;
    }
    const programsForPl = state.programs.filter((p) => p.playlist_id === selected);
    const program = programsForPl.find((p) => p.status === 'ACTIVE') || programsForPl[0] || null;
    const myEnr = myEnrs.find((e) => e.playlist_id === selected) || null;
    const boardEnrs = program ? program.enrollments : state.enrollments.filter((e) => e.playlist_id === selected);
    let selTrainee = sessionStorage.getItem('vitaran_st_trainee') || '';
    if (!boardEnrs.some((e) => e.enrollment_id === selTrainee)) selTrainee = boardEnrs[0]?.enrollment_id || '';
    const traineeEnr = boardEnrs.find((e) => e.enrollment_id === selTrainee) || null;
    const cv = pl.council_verification || {};

    const playlistBar = `
      <div class="pill-group" style="margin-bottom:10px;flex-wrap:wrap;">
        ${visiblePlaylists
          .map((p) => {
            const active = state.programs.some((x) => x.playlist_id === p.playlist_id && x.status === 'ACTIVE');
            return `<button type="button" class="tap-pill ${p.playlist_id === selected ? 'selected' : ''}" data-st-pl="${escapeHtml(p.playlist_id)}">
              ${icon('book', 14)} ${escapeHtml(p.short_label)} (${p.modules.length})${active ? ' · Active Task' : ''}
            </button>`;
          })
          .join('')}
      </div>`;

    const councilCard = `
      <div class="drawer-card" style="margin-bottom:12px;border-left:4px solid var(--green-600, #16a34a);">
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;">
          <strong style="font-size:14px;">${escapeHtml(pl.title)}</strong>
          <span class="badge badge-green">✓ Council-Corroborated · ${escapeHtml(cv.verified_on || '')}</span>
        </div>
        <div class="calm-muted" style="font-size:12px;margin-top:4px;">${escapeHtml(cv.panel || '')}</div>
        <div style="font-size:12px;margin-top:4px;"><strong>Corroborated against:</strong> ${(cv.official_docs || []).map((d) => escapeHtml(d)).join(' • ')}</div>
        ${cv.reverified_at ? `<div style="font-size:12px;margin-top:4px;"><strong>Agency Head re-verification:</strong> ${escapeHtml(cv.reverified_by_name)} · ${escapeHtml(formatIstDateTime(cv.reverified_at))} — ${escapeHtml(cv.reverify_notes || '')}</div>` : ''}
        <div class="alert-banner WARNING" style="margin-top:8px;font-size:12px;"><div><strong>Dummy data only:</strong> ${escapeHtml(pl.guardrail)}</div></div>
        ${cv.media_pinning_pending ? '<div class="calm-muted" style="font-size:11.5px;margin-top:4px;">Video links are vetted YouTube search / channel links. Pinning to exact vetted videos is pending.</div>' : ''}
        <div style="font-size:12px;margin-top:6px;">Channels: ${(pl.channels || []).map((c) => `<a href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.label)}</a>`).join(' · ')} · ${pl.modules.length} modules · ${getPlaylistTotalMins(pl)} min</div>
        ${
          isAgencyHead
            ? `<form id="st-council-form" style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;">
                <input class="input" name="notes" placeholder="Council re-verification notes (e.g. re-checked against latest IOCL circular)" style="flex:1;min-width:220px;" />
                <button type="submit" class="btn btn-sm btn-outline">${icon('check', 14)} <span>Record Re-verification</span></button>
              </form>`
            : ''
        }
      </div>`;

    let programCard = '';
    if (program) {
      const s = program.summary;
      const enrollable = staff.filter(
        (st) =>
          st.is_active &&
          [st.role, ...(st.active_roles || [])].some((r) => pl.target_roles.includes(r)) &&
          !boardEnrs.some((e) => e.user_id === st.user_id)
      );
      programCard = `
        <div class="card" id="st-program-card" style="margin-bottom:12px;">
          <div class="card-header" style="flex-wrap:wrap;gap:8px;">
            <div>
              <h3 class="card-title">${icon('users', 17)} <span>${escapeHtml(program.title)}</span></h3>
              <p class="card-subtitle">Issued by ${escapeHtml(program.issued_by_name || '—')} (${escapeHtml(ROLE_META[program.issued_by_role]?.short || 'AGENCY_HEAD')}) → Supervisor ${escapeHtml(program.assigned_to_name || '—')} · Due ${escapeHtml(formatIstDate(program.due_date))}</p>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <span class="badge badge-navy">DIRECT TASK: ${escapeHtml(ROLE_META[program.issued_by_role]?.short || 'AGENCY_HEAD')} → SUPERVISOR</span>
              <span class="badge badge-slate">INFO / TRACKING → Agency Head &amp; MANAGER</span>
              <span class="badge ${program.status === 'COMPLETED' ? 'badge-green' : 'badge-amber'}">${escapeHtml(program.status)}</span>
            </div>
          </div>
          <p style="font-size:12.5px;margin:0 0 10px;color:var(--slate-700);">${escapeHtml(program.instructions || '')}</p>
          <div class="kpi-grid" style="margin-bottom:10px;">
            <div class="kpi-tile"><div class="kpi-label">Trainees</div><div class="kpi-value">${s.enrolledCount} / ${s.targetTrainees}</div><div class="kpi-sub">${s.onboardedNewCount} newly onboarded</div></div>
            <div class="kpi-tile"><div class="kpi-label">Playlist Shared</div><div class="kpi-value" style="font-size:15px;">${s.playlistShared ? 'Yes ✓' : 'No'}</div><div class="kpi-sub">${program.playlist_shared_at ? `${escapeHtml(formatIstDateTime(program.playlist_shared_at))} · ${escapeHtml(program.playlist_share_channel || '')}` : 'Share with trainees'}</div></div>
            <div class="kpi-tile"><div class="kpi-label">Practised (Trainee)</div><div class="kpi-value">${s.practisedItems} / ${s.totalLineItems}</div><div class="kpi-sub">line items confirmed</div></div>
            <div class="kpi-tile"><div class="kpi-label">Supervisor Validated</div><div class="kpi-value">${s.validatedItems} / ${s.totalLineItems}</div><div class="kpi-sub">${s.pendingValidationItems} awaiting validation</div></div>
            <div class="kpi-tile"><div class="kpi-label">Training Register</div><div class="kpi-value">${s.authorizedTrainees} / ${s.enrolledCount}</div><div class="kpi-sub">Manager authorised</div></div>
            <div class="kpi-tile"><div class="kpi-label">Avg Time / Module</div><div class="kpi-value" style="font-size:15px;">${s.avgDurationSeconds ? escapeHtml(formatDurationMmSs(s.avgDurationSeconds)) : '—'}</div><div class="kpi-sub">recorded</div></div>
          </div>
          ${
            isLeader
              ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                  ${program.status === 'ACTIVE' ? `<button type="button" class="btn btn-sm btn-primary" id="st-onboard-btn">${icon('plus', 14)} <span>Onboard New ${escapeHtml(ROLE_META[pl.target_roles[0]]?.short || 'Trainee')}</span></button>` : ''}
                  ${
                    program.status === 'ACTIVE' && enrollable.length
                      ? `<select class="input" id="st-enroll-sel" style="max-width:220px;min-height:34px;">
                          ${enrollable.map((st) => `<option value="${escapeHtml(st.user_id)}">${escapeHtml(st.full_name)} (${escapeHtml(ROLE_META[st.role]?.short || st.role)})</option>`).join('')}
                        </select>
                        <button type="button" class="btn btn-sm btn-outline" id="st-enroll-btn">Enrol Existing</button>`
                      : ''
                  }
                  <button type="button" class="btn btn-sm btn-navy" id="st-share-btn">${icon('mail', 14)} <span>Share Playlist</span></button>
                  ${pl.pdf_url ? `<a class="btn btn-sm btn-outline" href="${escapeHtml(pl.pdf_url)}" target="_blank" rel="noopener noreferrer">${icon('download', 14)} <span>Shareable PDF</span></a>` : ''}
                  <button type="button" class="btn btn-sm btn-outline" id="st-print-book-btn">${icon('printer', 14)} <span>Training Register Book (A4)</span></button>
                </div>`
              : isExec
              ? '<span class="badge badge-slate">Executive read-only view</span>'
              : ''
          }
        </div>`;
    } else if (canIssue && !isExec) {
      const sups = staff.filter((st) => st.is_active && [st.role, ...(st.active_roles || [])].includes('SHIFT_SUPERVISOR'));
      programCard = `
        <div class="card" style="margin-bottom:12px;">
          <div class="card-header"><div>
            <h3 class="card-title">${icon('plus', 17)} <span>Issue Direct Training Task to Supervisor</span></h3>
            <p class="card-subtitle">Supervisor receives the task; Agency Head &amp; Manager get info / tracking alerts.</p>
          </div></div>
          <form id="st-issue-form" class="grid-2">
            <div class="form-row"><label class="form-label">Supervisor (Supervisor IC)</label>
              <select class="input" name="assigned_to">${sups.map((st) => `<option value="${escapeHtml(st.user_id)}">${escapeHtml(st.full_name)}</option>`).join('')}</select></div>
            <div class="form-row"><label class="form-label">Number of trainees</label><input class="input" name="target" type="number" min="1" max="20" value="2" /></div>
            <div class="form-row"><label class="form-label">Due date</label><input class="input" name="due" type="date" value="${escapeHtml(getIstToday())}" /></div>
            <div class="form-row" style="grid-column:1 / -1;"><label class="form-label">Instructions (optional)</label><textarea class="input" name="instructions" rows="2"></textarea></div>
            <div style="grid-column:1 / -1;"><button type="submit" class="btn btn-primary">${icon('check', 15)} <span>Issue Task to Supervisor</span></button></div>
          </form>
        </div>`;
    } else {
      programCard = '<div class="calm-muted" style="margin-bottom:12px;">No active training task for this playlist yet.</div>';
    }

    let traineePanel = '';
    if (myEnr) {
      traineePanel = `
        <div class="card" id="st-trainee-panel" style="margin-bottom:12px;">
          <div class="card-header" style="flex-wrap:wrap;gap:8px;">
            <div>
              <h3 class="card-title">${icon('checkSquare', 17)} <span>My Sequential Checklist — ${escapeHtml(pl.short_label)}</span></h3>
              <p class="card-subtitle">${myEnr.confirmedCount} / ${myEnr.totalModules} practised &amp; learnt · Total recorded time ${escapeHtml(formatDurationMmSs(myEnr.totalDurationSeconds))}</p>
            </div>
            <span class="badge ${myEnr.managerAuthorized ? 'badge-green' : 'badge-amber'}">${escapeHtml(myEnr.statusLabel)}</span>
          </div>
          ${progressBar(myEnr.confirmedCount, myEnr.totalModules)}
          <div class="alert-banner INFO" style="margin:8px 0 12px;font-size:12.5px;"><div>Watch each video, practise <strong>with DUMMY DATA only</strong>, then confirm below. <strong>The next video link unlocks only after you confirm the current module.</strong> Your time is recorded.</div></div>
          <div style="display:flex;flex-direction:column;gap:10px;">
            ${myEnr.modules
              .map((m) => {
                const it = m.item || {};
                const head = `<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;">
                    <strong style="font-size:14px;">Module ${m.order}. ${escapeHtml(m.title)}</strong>
                    <span class="badge ${STATUS_BADGE[m.status] || 'badge-slate'}">${escapeHtml(SUPERVISED_TRAINING_STATUSES[m.status] || m.status)}</span>
                  </div>`;
                if (m.status === 'LOCKED') {
                  return `<div class="drawer-card" style="opacity:0.55;">${head}
                    <div style="font-size:12.5px;margin-top:4px;">${icon('lock', 13)} Locked — confirm Module ${m.order - 1} first to activate this video link.</div></div>`;
                }
                const drill = `<div style="font-size:12.5px;margin-top:6px;"><strong>Dummy-data drill:</strong> ${escapeHtml(m.dummy_data_drill)}</div>
                  <div style="font-size:12.5px;margin-top:4px;"><strong>Pass criterion:</strong> ${escapeHtml(m.measurable_outcome)} · Target ${m.est_mins} min</div>
                  <details style="margin-top:4px;"><summary style="font-size:12.5px;cursor:pointer;">Key checks &amp; official reference</summary>${checksList(m)}<div class="calm-muted" style="font-size:12px;margin-top:4px;">${escapeHtml(m.official_doc_ref)}</div></details>`;
                if (m.status === 'UNLOCKED' || (m.status === 'REPRACTICE_REQUIRED' && !it.started_at)) {
                  return `<div class="drawer-card" style="border-left:4px solid var(--navy-700, #1e3a8a);">${head}
                    ${m.status === 'REPRACTICE_REQUIRED' ? `<div class="alert-banner CRITICAL" style="margin-top:6px;font-size:12.5px;"><div><strong>Supervisor feedback (${escapeHtml(it.validated_by_name || '')}):</strong> ${escapeHtml(it.supervisor_remarks || '')}</div></div>` : ''}
                    ${drill}
                    <button type="button" class="btn btn-primary" style="margin-top:8px;" data-st-start="${escapeHtml(m.module_key)}" data-st-url="${escapeHtml(m.video_links[0]?.url || '')}">
                      ${icon('eye', 15)} <span>${m.status === 'REPRACTICE_REQUIRED' ? 'Restart Practice & Watch Video' : 'Start Module & Watch Video'}</span>
                    </button></div>`;
                }
                if (m.status === 'IN_PROGRESS') {
                  return `<div class="drawer-card" style="border-left:4px solid var(--amber-600, #d97706);">${head}
                    <div style="font-size:13px;margin-top:4px;">${icon('clock', 13)} Elapsed: <strong data-st-timer="${escapeHtml(it.started_at || '')}" data-st-prior="${Number(it.prior_duration_seconds || 0)}">00:00</strong></div>
                    ${linkList(m)}
                    ${drill}
                    <form data-st-confirm="${escapeHtml(m.module_key)}" style="margin-top:8px;">
                      <label style="display:flex;gap:6px;align-items:flex-start;font-size:13px;margin-bottom:4px;"><input type="checkbox" name="watched" /> I watched the module video(s).</label>
                      <label style="display:flex;gap:6px;align-items:flex-start;font-size:13px;margin-bottom:6px;"><input type="checkbox" name="practised" /> I practised the drill using DUMMY DATA only (no live consumer data).</label>
                      <textarea class="input" name="notes" rows="2" placeholder="What I practised on dummy data (e.g. mock batch Area 1 + 8, 0 duplicate prints)"></textarea>
                      <button type="submit" class="btn btn-primary btn-block" style="margin-top:6px;">${icon('check', 15)} <span>Confirm Practised &amp; Learnt (Unlock Next Link)</span></button>
                    </form></div>`;
                }
                return `<div class="drawer-card" style="border-left:4px solid var(--green-600, #16a34a);">${head}
                  ${linkList(m)}
                  <div style="font-size:12.5px;margin-top:6px;">Started ${escapeHtml(formatIstDateTime(it.started_at))} · Confirmed ${escapeHtml(formatIstDateTime(it.clerk_confirmed_at))} · <strong>Time taken ${escapeHtml(formatDurationMmSs(it.duration_seconds))}</strong></div>
                  <div style="font-size:12.5px;margin-top:4px;"><strong>My dummy-data evidence:</strong> ${escapeHtml(it.practice_notes || '')}</div>
                  ${m.status === 'SUPERVISOR_VALIDATED' ? `<div style="font-size:12.5px;margin-top:4px;color:var(--green-700);">Validated by ${escapeHtml(it.validated_by_name || '')} · ${escapeHtml(formatIstDateTime(it.validated_at))}${it.supervisor_remarks ? ` — ${escapeHtml(it.supervisor_remarks)}` : ''}</div>` : ''}
                </div>`;
              })
              .join('')}
          </div>
        </div>`;
    } else if (!canSeeBoard) {
      traineePanel = '<div class="calm-muted">You are not enrolled in this playlist yet. Your Supervisor will enrol you.</div>';
    }

    let board = '';
    if (canSeeBoard) {
      board = `
        <div class="card" id="st-board">
          <div class="card-header"><div>
            <h3 class="card-title">${icon('shield', 17)} <span>Supervisor Validation &amp; Manager Authorisation Board</span></h3>
            <p class="card-subtitle">Supervisor (primary) or Manager (secondary) validates each confirmed line item by attesting "Yes, I have seen the demo undertaken". Only the Manager authorises into the Official Training Register.</p>
          </div></div>
          ${
            boardEnrs.length
              ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;margin-bottom:12px;">
                  ${boardEnrs
                    .map(
                      (e, idx) => `<button type="button" class="drawer-card" data-st-trainee="${escapeHtml(e.enrollment_id)}" style="text-align:left;cursor:pointer;${e.enrollment_id === selTrainee ? 'outline:2px solid var(--navy-700, #1e3a8a);' : ''}">
                        <strong>Trainee ${idx + 1}: ${escapeHtml(e.full_name)}</strong>
                        <div class="calm-muted" style="font-size:12px;">${escapeHtml(ROLE_META[e.role]?.short || e.role)}${e.is_new_onboarding ? ' · New onboarding' : ''}</div>
                        ${progressBar(e.validatedCount, e.totalModules)}
                        <div style="font-size:12px;">Practised ${e.confirmedCount}/${e.totalModules} · Validated ${e.validatedCount}/${e.totalModules} · ${escapeHtml(formatDurationMmSs(e.totalDurationSeconds))}</div>
                        <span class="badge ${e.managerAuthorized ? 'badge-green' : e.allValidated ? 'badge-navy' : 'badge-amber'}" style="margin-top:4px;">${escapeHtml(e.statusLabel)}</span>
                      </button>`
                    )
                    .join('')}
                </div>`
              : '<div class="calm-muted" style="margin-bottom:10px;">No trainees enrolled yet. Onboard or enrol trainees above.</div>'
          }
          ${
            traineeEnr
              ? `<div class="table-wrap"><table class="table">
                  <thead><tr><th># &amp; Procedure</th><th>Video Link</th><th>Status &amp; Time Recorded</th><th>Dummy-Data Evidence</th><th>Supervisor Action</th></tr></thead>
                  <tbody>${traineeEnr.modules
                    .map((m) => {
                      const it = m.item || {};
                      let action = '—';
                      if (m.status === 'CLERK_CONFIRMED' && canValidate && traineeEnr.user_id !== user.user_id && !traineeEnr.managerAuthorized) {
                        action = `<label style="display:flex;gap:6px;align-items:flex-start;font-size:12.5px;margin-bottom:4px;"><input type="checkbox" data-st-attest="${escapeHtml(m.module_key)}" /> <span><strong>Yes, I have seen the demo undertaken</strong> (on dummy data)</span></label>
                          <input class="input" data-st-rem="${escapeHtml(m.module_key)}" placeholder="Remarks / feedback" style="min-height:32px;margin-bottom:4px;" />
                          <div style="display:flex;gap:4px;flex-wrap:wrap;">
                            <button type="button" class="btn btn-sm btn-primary" data-st-validate="${escapeHtml(m.module_key)}">✓ Validate</button>
                            <button type="button" class="btn btn-sm btn-outline" data-st-return="${escapeHtml(m.module_key)}">↩ Re-practice</button>
                          </div>`;
                      } else if (m.status === 'SUPERVISOR_VALIDATED') {
                        action = `<span class="badge badge-green">Demo Seen &amp; Validated ✓</span><div class="calm-muted" style="font-size:11.5px;">${escapeHtml(it.validated_by_name || '')} (${it.validation_basis === 'SECONDARY_MANAGER' ? 'Manager — secondary' : 'Supervisor'}) · ${escapeHtml(formatIstDateTime(it.validated_at))}</div>`;
                      } else if (m.status === 'REPRACTICE_REQUIRED') {
                        action = `<span class="badge badge-red">Returned</span><div class="calm-muted" style="font-size:11.5px;">${escapeHtml(it.supervisor_remarks || '')}</div>`;
                      }
                      return `<tr>
                        <td><strong>${m.order}. ${escapeHtml(m.title)}</strong><div class="calm-muted" style="font-size:11.5px;">${escapeHtml(m.measurable_outcome)}</div></td>
                        <td>${
                          isLeader
                            ? `<button type="button" class="btn btn-sm btn-outline" data-st-copy="${escapeHtml(m.video_links[0]?.url || '')}">Copy Link</button>`
                            : '—'
                        }</td>
                        <td><span class="badge ${STATUS_BADGE[m.status] || 'badge-slate'}">${escapeHtml(SUPERVISED_TRAINING_STATUSES[m.status] || m.status)}</span>
                          ${it.started_at || it.clerk_confirmed_at ? `<div style="font-size:11.5px;">${it.started_at ? `Start ${escapeHtml(formatIstDateTime(it.started_at))}` : ''}${it.clerk_confirmed_at ? `<br/>Confirm ${escapeHtml(formatIstDateTime(it.clerk_confirmed_at))}` : ''}</div>` : ''}
                          ${it.duration_seconds ? `<div style="font-size:12px;"><strong>${escapeHtml(formatDurationMmSs(it.duration_seconds))}</strong></div>` : ''}</td>
                        <td style="font-size:12px;">${escapeHtml(it.practice_notes || '—')}</td>
                        <td>${action}</td>
                      </tr>`;
                    })
                    .join('')}</tbody>
                </table></div>
                ${
                  traineeEnr.managerAuthorized
                    ? `<div class="alert-banner INFO" style="margin-top:10px;"><div><strong>Authorised by ${escapeHtml(traineeEnr.manager_auth_name)} · ${escapeHtml(formatIstDateTime(traineeEnr.manager_auth_at))}</strong> — logged in the Official Training Register (ID ${escapeHtml(traineeEnr.training_register_record_id || '—')}). Ready for IOCL field inspection &amp; Executive View. Total time ${escapeHtml(formatDurationMmSs(traineeEnr.totalDurationSeconds))}.</div></div>`
                    : traineeEnr.allValidated
                    ? canAuthorize
                      ? `<div class="drawer-card" style="margin-top:10px;border-left:4px solid var(--navy-700, #1e3a8a);">
                          <strong>All ${traineeEnr.totalModules} modules validated with "demo seen" attestation.</strong> Total recorded time ${escapeHtml(formatDurationMmSs(traineeEnr.totalDurationSeconds))}.
                          <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap;">
                            <input class="input" id="st-auth-rem" placeholder="Manager remarks (optional)" style="flex:1;min-width:200px;" />
                            <button type="button" class="btn btn-primary" id="st-authorize-btn">${icon('check', 15)} <span>Authorise &amp; Log in Training Register</span></button>
                          </div></div>`
                      : '<div class="alert-banner WARNING" style="margin-top:10px;"><div>All modules validated — awaiting Manager authorisation into the Training Register.</div></div>'
                    : ''
                }`
              : ''
          }
        </div>`;
    }

    root.innerHTML = `
      ${state.installed === false ? `<div class="alert-banner WARNING" style="margin-bottom:12px;"><div><strong>Live setup pending:</strong> ${escapeHtml(state.notInstalledMessage || '')}</div></div>` : ''}
      ${playlistBar}
      ${councilCard}
      ${programCard}
      ${traineePanel}
      ${canSeeBoard && readiness ? renderStaffReadinessMatrixHtml(readiness, { title: 'Essential Training Path — Every Employee' }) : ''}
      ${board}
    `;
    bind({ pl, program, myEnr, traineeEnr, boardEnrs });
  };

  const run = async (fn, okMsg) => {
    try {
      await fn();
      if (okMsg) showToast(okMsg);
      await refresh();
    } catch (err) {
      showToast(err?.message || String(err), 'err');
    }
  };

  const bind = ({ pl, program, myEnr, traineeEnr, boardEnrs }) => {
    root.querySelectorAll('[data-st-pl]').forEach((b) =>
      b.addEventListener('click', () => {
        selected = b.getAttribute('data-st-pl');
        sessionStorage.setItem('vitaran_st_playlist', selected);
        render();
      })
    );
    root.querySelectorAll('[data-st-trainee]').forEach((b) =>
      b.addEventListener('click', () => {
        sessionStorage.setItem('vitaran_st_trainee', b.getAttribute('data-st-trainee'));
        render();
      })
    );

    root.querySelector('#st-council-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const notes = new FormData(e.target).get('notes');
      run(() => api.recordPlaylistCouncilReverification({ playlistId: pl.playlist_id, notes }), 'Council re-verification recorded ✓');
    });

    root.querySelector('#st-issue-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      run(
        () =>
          api.issueSupervisedTrainingProgram({
            playlistId: pl.playlist_id,
            targetTraineeCount: fd.get('target'),
            dueDate: fd.get('due'),
            instructions: fd.get('instructions'),
            assignedToUserId: fd.get('assigned_to'),
          }),
        'Direct training task issued to Supervisor ✓'
      );
    });

    root.querySelector('#st-onboard-btn')?.addEventListener('click', () => {
      openStaffOnboardingModal(user, vehicles, null, () => refresh(), { defaultRole: pl.target_roles[0] });
    });

    root.querySelector('#st-enroll-btn')?.addEventListener('click', () => {
      const uid = root.querySelector('#st-enroll-sel')?.value;
      if (!uid || !program) return;
      run(() => api.enrollStaffInPlaylist({ programId: program.program_id, userId: uid }), 'Trainee enrolled ✓');
    });

    root.querySelector('#st-share-btn')?.addEventListener('click', () => {
      const text = buildWhatsappShareText(pl, portalOrigin());
      openModal(
        `Share Playlist — ${pl.short_label}`,
        `<div style="display:flex;flex-direction:column;gap:10px;">
          <textarea class="input" id="st-share-text" rows="12" readonly style="font-size:12px;">${escapeHtml(text)}</textarea>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-outline" id="st-copy-share">Copy Message</button>
            <a class="btn btn-outline" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer">Open WhatsApp</a>
            ${pl.pdf_url ? `<a class="btn btn-outline" href="${escapeHtml(pl.pdf_url)}" target="_blank" rel="noopener noreferrer">Open PDF Guide</a>` : ''}
            ${program ? `<button type="button" class="btn btn-primary" id="st-mark-shared">Mark Playlist Shared ✓</button>` : ''}
          </div>
        </div>`,
        (mBody, close) => {
          mBody.querySelector('#st-copy-share')?.addEventListener('click', async () => {
            const ta = mBody.querySelector('#st-share-text');
            try {
              await navigator.clipboard.writeText(text);
              showToast('Playlist message copied.');
            } catch {
              ta?.select();
              showToast('Select the text and copy manually.', 'info');
            }
          });
          mBody.querySelector('#st-mark-shared')?.addEventListener('click', () => {
            close?.();
            run(() => api.markTrainingPlaylistShared({ programId: program.program_id, channel: 'WHATSAPP' }), 'Playlist marked as shared ✓');
          });
        }
      );
    });

    root.querySelector('#st-print-book-btn')?.addEventListener('click', async () => {
      const empTrainings = await api.listEmployeeTrainingRecords().catch(() => []);
      const html = buildTrainingRecordPrintHtml({
        enrollments: state.enrollments || boardEnrs,
        empTrainings,
        staff,
      });
      triggerPrint(true, html, user, {
        doc_key: `TRAINING_RECORD:${getIstToday()}`,
        doc_type: 'EMPLOYEE_TRAINING_REGISTER',
        doc_title: `Training Record (${getIstToday()})`,
        doc_date: getIstToday(),
        folder_ref: 'Personnel & Training File',
      });
    });

    root.querySelectorAll('[data-st-copy]').forEach((b) =>
      b.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(b.getAttribute('data-st-copy'));
          showToast('Video link copied.');
        } catch {
          showToast('Copy failed — long-press the link instead.', 'err');
        }
      })
    );

    root.querySelectorAll('[data-st-start]').forEach((b) =>
      b.addEventListener('click', () => {
        const url = b.getAttribute('data-st-url');
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
        run(() => api.startTrainingModule({ enrollmentId: myEnr.enrollment_id, moduleKey: b.getAttribute('data-st-start') }), 'Module started — timer running.');
      })
    );

    root.querySelectorAll('[data-st-confirm]').forEach((f) =>
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(f);
        run(
          () =>
            api.confirmTrainingModule({
              enrollmentId: myEnr.enrollment_id,
              moduleKey: f.getAttribute('data-st-confirm'),
              watchedVideo: fd.get('watched') === 'on',
              practisedDummyData: fd.get('practised') === 'on',
              practiceNotes: fd.get('notes'),
            }),
          'Confirmed ✓ — next module unlocked and sent for Supervisor validation.'
        );
      })
    );

    const remFor = (key) => root.querySelector(`[data-st-rem="${CSS.escape(key)}"]`)?.value || '';
    const attestFor = (key) => Boolean(root.querySelector(`[data-st-attest="${CSS.escape(key)}"]`)?.checked);
    root.querySelectorAll('[data-st-validate]').forEach((b) =>
      b.addEventListener('click', () => {
        const key = b.getAttribute('data-st-validate');
        run(
          () => api.validateTrainingModuleSupervisor({ enrollmentId: traineeEnr.enrollment_id, moduleKey: key, action: 'VALIDATE', remarks: remFor(key), attestDemoSeen: attestFor(key) }),
          'Demo seen — line item validated ✓'
        );
      })
    );
    root.querySelectorAll('[data-st-return]').forEach((b) =>
      b.addEventListener('click', () => {
        const key = b.getAttribute('data-st-return');
        run(() => api.validateTrainingModuleSupervisor({ enrollmentId: traineeEnr.enrollment_id, moduleKey: key, action: 'RETURN', remarks: remFor(key) }), 'Returned for re-practice.');
      })
    );

    root.querySelector('#st-authorize-btn')?.addEventListener('click', () => {
      const rem = root.querySelector('#st-auth-rem')?.value || '';
      run(() => api.authorizeTrainingToRegisterManager({ enrollmentId: traineeEnr.enrollment_id, remarks: rem }), 'Authorised & logged in the Official Training Register ✓');
    });

    const timers = Array.from(root.querySelectorAll('[data-st-timer]'));
    if (timers.length) {
      const tick = () => {
        if (!document.body.contains(timers[0])) {
          clearInterval(_timerHandle);
          _timerHandle = null;
          return;
        }
        timers.forEach((el) => {
          const start = Date.parse(el.getAttribute('data-st-timer'));
          const prior = Number(el.getAttribute('data-st-prior') || 0);
          if (!Number.isNaN(start)) el.textContent = fmtClock(prior + (Date.now() - start) / 1000);
        });
      };
      tick();
      _timerHandle = setInterval(tick, 1000);
    }
  };

  render();
}

// Compact card for Supervisor's home (/godown) and banners elsewhere.
export function renderTrainingTaskSummaryHtml(state, user, { compact = true } = {}) {
  if (!state?.installed) return '';
  const progs = (state.programs || []).filter((p) => p.status === 'ACTIVE' && p.playlist && (!p.assigned_to_user_id || p.assigned_to_user_id === user.user_id || userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])));
  if (!progs.length) return '';
  return progs
    .map((p) => {
      const s = p.summary;
      return `<div class="alert-banner ${s.supervisorTaskComplete ? 'INFO' : 'WARNING'} no-print" style="margin-bottom:12px;" id="st-task-banner-${escapeHtml(p.program_id)}">
        <div class="alert-banner-main">${icon('book', 17)}<div>
          <strong>Agency Head DIRECT TASK — ${escapeHtml(p.playlist.short_label)}:</strong> ${escapeHtml(p.title)}
          <div style="font-size:12px;margin-top:2px;">Trainees ${s.enrolledCount}/${s.targetTrainees} (${s.onboardedNewCount} new) · Shared ${s.playlistShared ? 'Yes' : 'No'} · Practised ${s.practisedItems}/${s.totalLineItems} · Validated ${s.validatedItems}/${s.totalLineItems} · Register ${s.authorizedTrainees}/${s.enrolledCount} · Due ${escapeHtml(formatIstDate(p.due_date))}</div>
        </div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${!compact ? '' : `<button type="button" class="btn btn-sm btn-outline" data-st-quick-onboard="${escapeHtml(p.playlist.target_roles[0])}">+ Onboard ${escapeHtml(ROLE_META[p.playlist.target_roles[0]]?.short || 'Trainee')}</button>`}
          <button type="button" class="btn btn-sm btn-primary" data-st-open-checklist="${escapeHtml(p.playlist_id)}">Open Validation Checklist →</button>
        </div>
      </div>`;
    })
    .join('');
}

// All-staff essential training path matrix (Agency Head / Manager / Supervisor / Executive read-only).
export function renderStaffReadinessMatrixHtml(readiness, { title = 'Essential Training Path — Every Employee', id = 'st-readiness-matrix' } = {}) {
  if (!readiness) return '';
  const { rows = [], summary = {} } = readiness;
  const stageBadge = {
    NOT_ENROLLED: 'badge-red',
    ENROLLED: 'badge-slate',
    IN_PROGRESS: 'badge-amber',
    AWAITING_VALIDATION: 'badge-amber',
    AWAITING_MANAGER_AUTH: 'badge-navy',
    REGISTERED: 'badge-green',
  };
  return `<div class="card" id="${escapeHtml(id)}" style="margin-bottom:12px;">
    <div class="card-header" style="flex-wrap:wrap;gap:8px;">
      <div>
        <h3 class="card-title">${icon('users', 17)} <span>${escapeHtml(title)}</span></h3>
        <p class="card-subtitle">Per-employee progress on the council-corroborated playlist for their role. % = modules with demo seen &amp; validated.</p>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <span class="badge badge-navy">Overall ${summary.overallPercent || 0}%</span>
        <span class="badge badge-green">${summary.registered || 0} in Register</span>
        <span class="badge badge-amber">${summary.inProgress || 0} in progress</span>
        <span class="badge badge-red">${summary.notEnrolled || 0} not enrolled</span>
      </div>
    </div>
    ${
      rows.length
        ? `<div class="table-wrap"><table class="table">
            <thead><tr><th>Employee</th><th>Role</th><th>Essential Playlist</th><th>Practised</th><th>Validated</th><th>Progress</th><th>Time</th><th>Stage</th></tr></thead>
            <tbody>${rows
              .map(
                (r) => `<tr>
                  <td><strong>${escapeHtml(r.full_name)}</strong><div class="calm-muted" style="font-size:11px;">${escapeHtml(r.mobile_no || '')}</div></td>
                  <td>${escapeHtml(ROLE_META[r.role]?.short || r.role)}</td>
                  <td>${escapeHtml(r.playlist_label)}</td>
                  <td>${r.practised}/${r.total}</td>
                  <td>${r.validated}/${r.total}</td>
                  <td style="min-width:110px;">${progressBar(r.validated, r.total)}<span style="font-size:11.5px;">${r.percent}%</span></td>
                  <td>${r.totalDurationSeconds ? escapeHtml(formatDurationMmSs(r.totalDurationSeconds)) : '—'}</td>
                  <td><span class="badge ${stageBadge[r.stage] || 'badge-slate'}">${escapeHtml(READINESS_STAGE_LABELS[r.stage] || r.stage)}</span>${r.manager_auth_at ? `<div class="calm-muted" style="font-size:11px;">${escapeHtml(formatIstDate(String(r.manager_auth_at).slice(0, 10)))}</div>` : ''}</td>
                </tr>`
              )
              .join('')}</tbody>
          </table></div>`
        : '<div class="calm-muted">No active employees with an essential training path yet.</div>'
    }
  </div>`;
}
