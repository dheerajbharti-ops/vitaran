// ============================================================================
// Agency Head REPORT REMINDER BUZZ (IN-APP + WHATSAPP / COPY-PASTE)
// & VISUAL EXPECTED REPORT FLOW (MANAGER + SUPERVISOR)
// ============================================================================
import { api } from '../lib/api.js';
import { ROLE_META } from '../data/areas.js';
import { escapeHtml, formatIstDateTime } from '../lib/crypto.js';
import { openModal, showToast } from './layout.js';
import { icon } from './icons.js';

function cleanMobile10(raw) {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length > 10) return digits.slice(-10);
  return digits.length === 10 && /^[6-9]/.test(digits) ? digits : '';
}

function resolvePortalBaseUrl(explicitUrl = '') {
  if (explicitUrl) return String(explicitUrl).replace(/\/+$/, '');
  const rawOrigin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  if (rawOrigin && !/localhost|127\.0\.0\.1/i.test(rawOrigin)) return rawOrigin.replace(/\/+$/, '');
  return rawOrigin ? rawOrigin.replace(/\/+$/, '') : '';
}

export function buildOicReportBuzzMessage({
  reportType = 'MORNING',
  agencyName = 'Vitaran',
  managerName = '',
  portalUrl = '',
  customNote = '',
  lang = 'en',
} = {}) {
  const isEvening = String(reportType || '').toUpperCase() === 'EVENING';
  const baseUrl = resolvePortalBaseUrl(portalUrl);
  const flowLink = `${baseUrl}/manager?flow=${isEvening ? 'evening' : 'morning'}`;
  const mgr = String(managerName || '').trim();
  const note = String(customNote || '').trim();
  const appLabel = agencyName ? `${agencyName} (Vitaran Platform)` : 'Vitaran Platform';

  if (lang === 'hi') {
    const hiTitle = isEvening ? 'इवनिंग क्लोजर रिपोर्ट (17:30 PM)' : 'मॉर्निंग रिपोर्ट (10:30 AM)';
    const hiSteps = isEvening
      ? [
          '1. आज की ड्यूटी हाज़िरी और स्टाफ अपडेट जांचें',
          '2. सुनिश्चित करें सभी 6 विभाग कवर हैं (गैरहाजिर होने पर Handover / Secondary Cover)',
          '3. सभी ट्रिप्स क्लोज़, गोडाउन क्लोजिंग स्टॉक व कैश मिलान करें',
          '4. Vitaran पर इवनिंग रिपोर्ट Agency Head को सबमिट करें',
        ]
      : [
          '1. आज की हाज़िरी (Attendance) मार्क और अप्रूव करें',
          '2. सुनिश्चित करें सभी 6 विभाग कवर हैं (गैरहाजिर होने पर Handover / Secondary Cover)',
          '3. ओपनिंग स्टॉक व वाहन रेडीनेस चेक करें',
          '4. Vitaran पर मॉर्निंग रिपोर्ट Agency Head को सबमिट करें',
        ];
    return [
      `जय हिंद${mgr ? ' ' + mgr : ''},`,
      `${appLabel} पर आज की *${hiTitle}* की प्रतीक्षा है।`,
      '',
      `👉 रिपोर्ट फ्लो खोलें:`,
      flowLink,
      '',
      'जरूरी स्टेप्स:',
      ...hiSteps.map((s) => `• ${s}`),
      ...(note ? ['', `Agency Head संदेश: ${note}`] : []),
    ].join('\n');
  }

  const enTitle = isEvening ? 'Evening Closure Report (17:30 PM cutoff)' : 'Morning Report (10:30 AM cutoff)';
  const enSteps = isEvening
    ? [
        '1. Confirm today’s Attendance & shift updates',
        '2. Confirm all 6 Departments covered (Handover / Secondary Cover if anyone is absent)',
        '3. Close Delivery Trips, verify Closing Stock & Cash/UPI settlement',
        '4. Submit Evening Report to Agency Head',
      ]
    : [
        '1. Mark & approve today’s Attendance',
        '2. Confirm all 6 Departments covered (Handover / Secondary Cover if anyone is absent)',
        '3. Verify Opening Stock & Fleet readiness',
        '4. Submit Morning Report to Agency Head',
      ];
  return [
    `Hello${mgr ? ' ' + mgr : ''},`,
    `${enTitle} on ${appLabel} is awaited.`,
    '',
    `Open ${isEvening ? 'Evening' : 'Morning'} Report Flow:`,
    `👉 ${flowLink}`,
    '',
    'Expected steps:',
    ...enSteps.map((s) => `• ${s}`),
    ...(note ? ['', `Agency Head Note: ${note}`] : []),
  ].join('\n');
}

export function openOicReportReminderModal({
  reportType = 'MORNING',
  staff = [],
  config = null,
  onSent = null,
} = {}) {
  const isEvening = String(reportType || '').toUpperCase() === 'EVENING';
  const typeNorm = isEvening ? 'EVENING' : 'MORNING';
  const activeOps = (staff || []).filter((s) => s && s.is_active !== false);
  const manager = activeOps.find((s) => s.role === 'OPS_MANAGER') || null;
  const supervisor = activeOps.find((s) => s.role === 'SHIFT_SUPERVISOR') || null;
  const mgr10 = cleanMobile10(manager?.mobile_no);
  const sup10 = cleanMobile10(supervisor?.mobile_no);
  const agencyName = config?.agencyName || 'Vitaran';

  let currentLang = 'en';
  let customNote = '';
  const buildMsg = (lang) =>
    buildOicReportBuzzMessage({
      reportType: typeNorm,
      agencyName,
      managerName: manager?.full_name || 'Manager',
      customNote,
      lang,
    });
  const initialMsg = buildMsg(currentLang);
  const buildWaUrl = (phone10, txt) =>
    phone10 ? `https://wa.me/91${phone10}?text=${encodeURIComponent(txt)}` : `https://wa.me/?text=${encodeURIComponent(txt)}`;

  const copyWithFallback = async (txt, inputEl, okMsg) => {
    try {
      await navigator.clipboard?.writeText(txt);
      showToast(okMsg);
    } catch {
      if (inputEl) {
        inputEl.focus?.();
        inputEl.select?.();
        try {
          document.execCommand?.('copy');
          showToast(okMsg);
          return;
        } catch {
          // ignore
        }
      }
      showToast('Select the text and copy manually.', 'info');
    }
  };

  const bodyHtml = `
    <div style="display:flex;flex-direction:column;gap:12px;">
      <div class="info-strip">
        <div>
          <strong>In-App + WhatsApp Reminder → Manager &amp; Supervisor:</strong>
          Sending this buzz posts an urgent in-app alert on <strong>Manager (${escapeHtml(manager?.full_name || 'Manager')})</strong> &amp; <strong>Supervisor (${escapeHtml(supervisor?.full_name || 'Supervisor')})</strong> screens showing the visual 4-step ${isEvening ? 'Evening' : 'Morning'} Report flow.
        </div>
      </div>

      <div class="form-row" style="margin:0;">
        <label class="form-label" for="head-buzz-note">Optional Short Agency Head Note (Appended to Alert &amp; Message)</label>
        <input type="text" class="input" id="head-buzz-note" maxlength="200" placeholder="e.g., Confirm East delivery cash variance before sending." />
      </div>

      <div style="background:var(--slate-100);border:1px solid var(--slate-200);border-radius:10px;padding:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <label class="form-label" for="head-buzz-msg" style="margin:0;">Editable Reminder Message (with Direct Flow Link)</label>
          <div style="display:flex;gap:4px;">
            <button type="button" class="btn btn-sm btn-primary" data-buzz-lang="en">English</button>
            <button type="button" class="btn btn-sm btn-outline" data-buzz-lang="hi">हिन्दी</button>
          </div>
        </div>
        <textarea class="input" id="head-buzz-msg" rows="12" style="font-size:12.5px;line-height:1.45;resize:vertical;">${escapeHtml(initialMsg)}</textarea>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
          <a id="btn-buzz-send-wa" href="${escapeHtml(buildWaUrl(mgr10, initialMsg))}" target="_blank" rel="noopener noreferrer" class="btn btn-primary" style="flex:1;min-width:190px;text-align:center;">
            ${mgr10 ? `Buzz In-App &amp; WhatsApp → Manager (${escapeHtml(mgr10)})` : 'Buzz In-App &amp; Open WhatsApp'}
          </a>
          <button type="button" class="btn btn-outline" id="btn-buzz-send-copy" style="flex:1;min-width:170px;">
            Buzz In-App &amp; Copy Message
          </button>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center;justify-content:space-between;">
          <button type="button" class="btn btn-sm btn-outline" id="btn-buzz-inapp-only">Send In-App Buzz Only</button>
          ${
            sup10
              ? `<a id="btn-buzz-sup-wa" href="${escapeHtml(buildWaUrl(sup10, initialMsg))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline">Also WhatsApp Supervisor (${escapeHtml(sup10)})</a>`
              : ''
          }
        </div>
      </div>
    </div>
  `;

  openModal(
    `Remind Manager & Supervisor — ${isEvening ? 'Evening Report (17:30)' : 'Morning Report (10:30)'}`,
    bodyHtml,
    (body, close) => {
      const noteEl = body.querySelector('#head-buzz-note');
      const msgEl = body.querySelector('#head-buzz-msg');
      const waMgrEl = body.querySelector('#btn-buzz-send-wa');
      const waSupEl = body.querySelector('#btn-buzz-sup-wa');
      let messageEditedManually = false;

      const syncLinks = () => {
        const cur = msgEl?.value || '';
        if (waMgrEl) waMgrEl.setAttribute('href', buildWaUrl(mgr10, cur));
        if (waSupEl) waSupEl.setAttribute('href', buildWaUrl(sup10, cur));
      };

      noteEl?.addEventListener('input', () => {
        customNote = noteEl.value || '';
        if (!messageEditedManually && msgEl) {
          msgEl.value = buildMsg(currentLang);
          syncLinks();
        }
      });

      msgEl?.addEventListener('input', () => {
        messageEditedManually = true;
        syncLinks();
      });

      body.querySelectorAll('[data-buzz-lang]').forEach((btn) => {
        btn.addEventListener('click', () => {
          currentLang = btn.getAttribute('data-buzz-lang') === 'hi' ? 'hi' : 'en';
          messageEditedManually = false;
          body.querySelectorAll('[data-buzz-lang]').forEach((b) => {
            const active = b.getAttribute('data-buzz-lang') === currentLang;
            b.className = `btn btn-sm ${active ? 'btn-primary' : 'btn-outline'}`;
          });
          if (msgEl) {
            msgEl.value = buildMsg(currentLang);
            syncLinks();
          }
        });
      });

      const dispatchInApp = async () => {
        const res = await api.sendHeadReportReminderBuzz({
          reportType: typeNorm,
          customNote: noteEl?.value || '',
        });
        if (typeof onSent === 'function') onSent(res);
        return res;
      };

      waMgrEl?.addEventListener('click', () => {
        syncLinks();
        dispatchInApp()
          .then(() => showToast('In-app buzz posted to Manager + Supervisor & WhatsApp opened!'))
          .catch((err) => showToast(err.message, 'err'));
      });

      waSupEl?.addEventListener('click', () => {
        syncLinks();
        dispatchInApp().catch(() => {});
      });

      body.querySelector('#btn-buzz-send-copy')?.addEventListener('click', async () => {
        try {
          await dispatchInApp();
          await copyWithFallback(msgEl?.value || initialMsg, msgEl, 'Buzz sent in-app to Manager + Supervisor & message copied!');
          close();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });

      body.querySelector('#btn-buzz-inapp-only')?.addEventListener('click', async () => {
        try {
          await dispatchInApp();
          showToast('In-app Reminder Buzz sent to Manager & Supervisor!');
          close();
        } catch (err) {
          showToast(err.message, 'err');
        }
      });
    }
  );
}

export function renderVisualReportFlowCardHtml({
  reportType = 'MORNING',
  viewerRole = 'OPS_MANAGER',
  buzzAlert = null,
  attendanceState = null,
  deptEval = null,
  vehicles = [],
  tripsToday = [],
  stockAvail14 = null,
  reportSubmitted = false,
  id = 'vitaran-visual-report-flow',
} = {}) {
  const isEvening = String(reportType || '').toUpperCase() === 'EVENING';
  const isSup = viewerRole === 'SHIFT_SUPERVISOR';
  const summaryRows = attendanceState?.monthlySummary || [];
  const attTotal = summaryRows.length;
  const attMarked = summaryRows.filter((r) => Boolean(r.statusOnDate)).length;
  const attPendingMgr = Number(attendanceState?.pendingManagerApprovalCount || 0);
  const attDone = attTotal > 0 && attMarked === attTotal && attPendingMgr === 0;

  const totalDepts = deptEval?.totalDepts ?? (isSup ? 5 : 6);
  const coveredDepts = deptEval?.coveredCount ?? totalDepts;
  const vacantDepts = deptEval?.vacantDepartments || [];
  const deptBlocked = vacantDepts.length > 0;

  const tripsClosed = (tripsToday || []).filter((t) => Boolean(t.driver_submitted_at || t.forwarded_to_head)).length;
  const opsDone = isEvening ? (tripsToday.length === 0 || tripsClosed === tripsToday.length) : stockAvail14 !== null;

  const stepClass = (ok, blocked = false) => (blocked ? 'is-blocked' : ok ? 'is-done' : 'is-warn');

  const steps = [
    {
      num: '1',
      title: 'Daily Attendance',
      statusText: attTotal === 0 ? 'No ops staff' : `${attMarked}/${attTotal} Marked${attPendingMgr ? ` · ${attPendingMgr} Pend Mgr` : ''}`,
      cls: stepClass(attDone),
      actionAttr: 'data-flow-jump="attendance"',
      actionLabel: isSup ? 'Mark Muster →' : attPendingMgr ? 'Approve Muster →' : 'View Muster →',
    },
    {
      num: '2',
      title: `${totalDepts}-Dept Zero Vacancy`,
      statusText: deptBlocked
        ? `${vacantDepts.length} Vacant (${vacantDepts.map((d) => d.short).join(', ')})`
        : `${coveredDepts}/${totalDepts} Covered ✓`,
      cls: stepClass(!deptBlocked, deptBlocked),
      actionAttr: 'data-flow-jump="coverage"',
      actionLabel: deptBlocked ? 'Assign Cover / Onboard →' : 'Inspect Cover →',
    },
    {
      num: '3',
      title: isEvening ? 'Trips, Stock & Cash' : 'Stock & Fleet Ready',
      statusText: isEvening
        ? `${tripsClosed}/${tripsToday.length} Trips Settled`
        : `${stockAvail14 !== null ? `${stockAvail14}×14kg` : 'Stock Check'} · ${(vehicles || []).length} Vehicles`,
      cls: stepClass(opsDone),
      actionAttr: 'data-flow-jump="ops"',
      actionLabel: isEvening ? 'Check Closure →' : 'Check Stock/Trips →',
    },
    {
      num: '4',
      title: isEvening ? 'Evening Report → Agency Head' : 'Morning Report → Agency Head',
      statusText: reportSubmitted
        ? 'Submitted to Agency Head ✓'
        : isSup
        ? 'Supervisor prepares Steps 1–2 → Manager submits'
        : deptBlocked
        ? 'Locked until all depts covered'
        : 'Ready to file',
      cls: stepClass(reportSubmitted, !reportSubmitted && deptBlocked),
      actionAttr: isSup ? '' : 'data-flow-jump="open-report"',
      actionLabel: isSup ? '' : reportSubmitted ? 'Submitted ✓' : `Open ${isEvening ? 'Morning' : 'Evening'} Report`.replace(
        isEvening ? 'Morning' : 'Evening',
        isEvening ? 'Evening' : 'Morning'
      ),
    },
  ];

  const buzzHeaderHtml = buzzAlert
    ? `
      <div class="vk-flow-buzz-banner" role="status">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="badge badge-red">${icon('bell', 12)} Agency Head REMINDER BUZZ</span>
          <strong>${escapeHtml(isEvening ? 'Evening Closure Report (17:30 PM) awaited by Agency Head' : 'Morning Report (10:30 AM) awaited by Agency Head')}</strong>
          <span class="calm-muted">(${formatIstDateTime(buzzAlert.created_at)})</span>
        </div>
        <button type="button" class="btn btn-sm btn-outline" data-flow-dismiss="1">Dismiss Banner</button>
      </div>
    `
    : `
      <div class="vk-flow-head-row">
        <div>
          <strong style="font-size:13.5px;">${icon('fileText', 15)} Expected ${isEvening ? 'Evening (17:30 PM)' : 'Morning (10:30 AM)'} Report Flow</strong>
          <div class="calm-muted">${isSup ? 'Supervisor clears Steps 1–2 (Attendance & 5 Operational Depts) so Manager can submit Report to Agency Head.' : 'Visual step-by-step pipeline required before filing formal report to Agency Head.'}</div>
        </div>
        <button type="button" class="btn btn-sm btn-outline" data-flow-dismiss="1">Hide Guide</button>
      </div>
    `;

  return `
    <section class="v-panel vk-flow-card no-print" id="${escapeHtml(id)}" aria-label="Expected Report Flow">
      ${buzzHeaderHtml}
      <div class="vk-flow-steps">
        ${steps
          .map(
            (st, idx) => `
              <div class="vk-flow-step ${st.cls}">
                <div class="vk-flow-step-top">
                  <span class="vk-flow-num">${st.num}</span>
                  <strong class="vk-flow-step-title">${escapeHtml(st.title)}</strong>
                </div>
                <div class="vk-flow-step-stat">${escapeHtml(st.statusText)}</div>
                ${
                  st.actionAttr && st.actionLabel
                    ? `<button type="button" class="btn btn-sm ${st.cls === 'is-blocked' ? 'btn-danger' : st.cls === 'is-done' ? 'btn-outline' : 'btn-primary'}" ${st.actionAttr} ${st.num === '4' && deptBlocked ? 'disabled title="Assign Secondary Cover or Onboard vacant department first"' : ''}>${escapeHtml(st.actionLabel)}</button>`
                    : ''
                }
              </div>
              ${idx < steps.length - 1 ? `<div class="vk-flow-arrow" aria-hidden="true">${icon('chevronRight', 18)}</div>` : ''}
            `
          )
          .join('')}
      </div>
    </section>
  `;
}

export function bindVisualReportFlowCard(
  root,
  { onJumpAttendance, onJumpCoverage, onJumpOps, onOpenReport, onDismiss } = {}
) {
  if (!root) return;
  const host = root.querySelector('#vitaran-visual-report-flow');
  if (!host) return;
  host.querySelectorAll('[data-flow-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-flow-jump');
      if (target === 'attendance' && typeof onJumpAttendance === 'function') onJumpAttendance();
      else if (target === 'coverage' && typeof onJumpCoverage === 'function') onJumpCoverage();
      else if (target === 'ops' && typeof onJumpOps === 'function') onJumpOps();
      else if (target === 'open-report' && typeof onOpenReport === 'function') onOpenReport();
    });
  });
  host.querySelector('[data-flow-dismiss="1"]')?.addEventListener('click', () => {
    if (typeof onDismiss === 'function') onDismiss();
  });
}
