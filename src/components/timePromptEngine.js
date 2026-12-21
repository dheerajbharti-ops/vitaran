// ============================================================================
// TIME-RELEVANT DATA PROMPT & UPSTREAM DEPENDENCY GATE ENGINE
// Shows a calm, time-windowed prompt for the active role:
//  - READY: Upstream dependent steps are complete -> asks user for their inputs
//  - WAITING: Upstream step is missing -> "Awaiting [Step] by [Role/Person].
//             Please follow up to get the inputs for your step."
// Never collides with the "How does this work?" tour or any open modal.
// ============================================================================
import { api } from '../lib/api.js';
import { ROLE_META, getActiveViewRole } from '../data/areas.js';
import { escapeHtml, getIstToday } from '../lib/crypto.js';
import { deepLinkTo } from './flowKit.js';
import { isGuidedTourActive } from './guidedTour.js';
import { icon } from './icons.js';
import { openModal } from './layout.js';

const SNOOZE_PREFIX = 'vitaran_tp_snooze_v1:';
const DISMISS_PREFIX = 'vitaran_tp_dismiss_v1:';

function getIstHour() {
  try {
    return Number(
      new Date().toLocaleString('en-GB', {
        hour: '2-digit',
        hour12: false,
        timeZone: 'Asia/Kolkata',
      })
    );
  } catch {
    return 10;
  }
}

function getPromptKey(user, role, today, promptId) {
  return `${user?.user_id || 'anon'}:${role}:${today}:${promptId}`;
}

function isSnoozedOrDismissed(key) {
  try {
    if (localStorage.getItem(DISMISS_PREFIX + key) === '1') return true;
    const until = Number(sessionStorage.getItem(SNOOZE_PREFIX + key) || 0);
    if (until > Date.now()) return true;
  } catch {
    // ignore storage errors
  }
  return false;
}

function snoozePrompt(key, mins = 30) {
  try {
    sessionStorage.setItem(SNOOZE_PREFIX + key, String(Date.now() + mins * 60 * 1000));
  } catch {
    // ignore
  }
}

function dismissPromptForToday(key) {
  try {
    localStorage.setItem(DISMISS_PREFIX + key, '1');
  } catch {
    // ignore
  }
}

function staffNameForRole(staff, roleCode) {
  const person = (staff || []).find((s) => s.is_active && (s.role === roleCode || s.pay_role === roleCode));
  const label = ROLE_META[roleCode]?.short || ROLE_META[roleCode]?.label || roleCode;
  return person?.full_name ? `${label} (${person.full_name})` : label;
}

async function evaluatePromptForRole(user, viewRole) {
  const today = getIstToday();
  const hr = getIstHour();
  const isMorning = hr < 13;
  const [todayYr, todayMo, todayDy] = today.split('-').map(Number);
  const daysInCurMonth = new Date(todayYr, todayMo, 0).getDate();
  const isMonthEndWindow = todayDy >= daysInCurMonth - 2;

  const [staff, trips, dss, eodSignoff, attendanceData, managerReports, monthlySignoffs] = await Promise.all([
    api.listStaff().catch(() => []),
    api.listTrips().catch(() => []),
    api.getDss(today).catch(() => null),
    api.getEodSignoff(today).catch(() => null),
    api.listAttendance(today.slice(0, 7), today).catch(() => null),
    api.listManagerReports().catch(() => []),
    isMonthEndWindow && viewRole === 'AGENCY_HEAD' ? api.listMonthlyAttendanceSignoffs().catch(() => []) : Promise.resolve([]),
  ]);

  const todayTrips = (trips || []).filter((tr) => tr.trip_date === today);
  const attSummary = attendanceData?.monthlySummary || [];
  const anyAttMarked = attSummary.some((r) => Boolean(r.statusOnDate));
  const todayReps = (managerReports || []).filter((r) => r.report_date === today);
  const morningRepDone = todayReps.some((r) => r.report_type === 'MORNING');
  const eveningRepDone = todayReps.some((r) => r.report_type === 'EVENING');

  const billingOwner = staffNameForRole(staff, 'BILLING_CLERK');
  const godownOwner = staffNameForRole(staff, 'GODOWN_KEEPER');
  const supervisorOwner = staffNameForRole(staff, 'SHIFT_SUPERVISOR');
  const accountsOwner = staffNameForRole(staff, 'ACCOUNTS');
  const managerOwner = staffNameForRole(staff, 'OPS_MANAGER');
  const activeDriverName =
    todayTrips.find((tr) => tr.driver_started_at && !tr.driver_submitted_at)?.driver_name ||
    todayTrips[0]?.driver_name ||
    '';
  const driverOwner = activeDriverName ? `Driver (${activeDriverName})` : staffNameForRole(staff, 'DRIVER');

  // --------------------------------------------------------------------------
  // MORNING WINDOW (00:00 – 12:59 IST)
  // --------------------------------------------------------------------------
  if (isMorning) {
    if (viewRole === 'SHIFT_SUPERVISOR' && !anyAttMarked) {
      return {
        id: 'morn-sup-att',
        mode: 'ready',
        windowLabel: 'Morning Window',
        title: 'Daily Attendance Muster Due',
        message: 'Please mark today’s staff attendance (Present / Late / Absent) so Manager can submit the 10:30 AM Morning Report.',
        ctaLabel: 'Open Attendance Muster →',
        dest: { path: '/forms', tabKey: 'vitaran_forms_tab', tab: 'office', subKey: 'vitaran_forms_osub', sub: 'attendance' },
      };
    }

    if (viewRole === 'BILLING_CLERK' && todayTrips.length === 0) {
      return {
        id: 'morn-bill-sdms',
        mode: 'ready',
        windowLabel: 'Morning Dispatch Window',
        title: 'Morning SDMS Cash Memos (14.2 kg) Needed',
        message: 'Please log today’s Morning SDMS Cash Memos per delivery route so Godown Gate Out loading can begin.',
        ctaLabel: 'Log Morning SDMS Memos →',
        dest: { path: '/billing', tabKey: 'vitaran_bill_tab', tab: 'morning' },
      };
    }

    if (viewRole === 'GODOWN_KEEPER') {
      if (todayTrips.length === 0) {
        return {
          id: 'morn-gdn-wait-bill',
          mode: 'waiting',
          windowLabel: 'Morning Gate Out',
          title: 'Waiting for Upstream Input',
          awaitingStep: 'Morning SDMS Cash Memos (14.2 kg)',
          awaitingBy: billingOwner,
          message: `Awaiting Morning SDMS Cash Memos by ${billingOwner}. Please follow up to get the inputs for your step.`,
          ctaLabel: 'Open Godown Desk Anyway',
          dest: { path: '/godown', tabKey: 'vitaran_gdn_tab', tab: 'out' },
        };
      }
      if (todayTrips.some((tr) => !tr.godown_out_at)) {
        return {
          id: 'morn-gdn-out-ready',
          mode: 'ready',
          windowLabel: 'Morning Gate Out',
          title: 'Gate Out Cylinder Loading Ready',
          message: 'Morning SDMS Cash Memos are logged by Billing. Please record 14.2 kg cylinder loading for departing vehicles.',
          ctaLabel: 'Open Gate Out →',
          dest: { path: '/godown', tabKey: 'vitaran_gdn_tab', tab: 'out' },
        };
      }
    }

    if (['DRIVER', 'CO_DRIVER'].includes(viewRole)) {
      const hasLoadedTrip = todayTrips.some((tr) => Boolean(tr.godown_out_at));
      if (!hasLoadedTrip) {
        return {
          id: 'morn-drv-wait-gdn',
          mode: 'waiting',
          windowLabel: 'Morning Trip Start',
          title: 'Waiting for Upstream Input',
          awaitingStep: 'Gate Out Cylinder Loading',
          awaitingBy: godownOwner,
          message: `Awaiting Gate Out cylinder loading by ${godownOwner}. Please follow up to get the inputs for your step.`,
          ctaLabel: 'Open Driver Desk',
          dest: { path: '/driver', tabKey: 'vitaran_drv_tab', tab: 'start' },
        };
      }
      if (todayTrips.some((tr) => tr.godown_out_at && !tr.driver_started_at)) {
        return {
          id: 'morn-drv-start-ready',
          mode: 'ready',
          windowLabel: 'Morning Trip Start',
          title: 'Start Trip & Snap Odometer Ready',
          message: 'Godown Gate Out loading is recorded. Please confirm your loaded 14.2 kg cylinders and snap the Start Odometer photo.',
          ctaLabel: 'Start Trip →',
          dest: { path: '/driver', tabKey: 'vitaran_drv_tab', tab: 'start' },
        };
      }
    }

    if (viewRole === 'ACCOUNTS') {
      return {
        id: 'morn-acct-inactive',
        mode: 'waiting',
        windowLabel: 'Morning Window · Currently Inactive',
        title: 'Current Workflow Pending Upstream',
        awaitingStep: 'Morning Dispatch & Evening DSS Stage 1',
        awaitingBy: billingOwner,
        message: `DSS Stage 2 verification is currently inactive — pending Morning Dispatch & Evening DSS Stage 1 by ${billingOwner}. Please follow up later in the afternoon to get the inputs for your step.`,
        ctaLabel: 'Open Accounts Desk Anyway',
        dest: { path: '/accounts', tabKey: 'vitaran_acct_tab', tab: 'pad' },
      };
    }

    if (viewRole === 'OPS_MANAGER' && !morningRepDone) {
      if (!anyAttMarked) {
        return {
          id: 'morn-mgr-wait-sup',
          mode: 'waiting',
          windowLabel: '10:30 AM Morning Report',
          title: 'Waiting for Upstream Input',
          awaitingStep: 'Daily Staff Attendance Muster',
          awaitingBy: supervisorOwner,
          message: `Awaiting Daily Attendance Muster by ${supervisorOwner}. Please follow up to get the inputs for your step (or override directly as Manager).`,
          ctaLabel: 'Open Attendance / Override →',
          dest: { path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'team', subKey: 'vitaran_mgr_tsub', sub: 'attendance' },
        };
      }
      return {
        id: 'morn-mgr-rep-ready',
        mode: 'ready',
        windowLabel: '10:30 AM Morning Report',
        title: 'Morning Readiness Report Ready',
        message: 'Attendance is recorded. Please review today’s readiness and submit the Morning Report to Agency Head.',
        ctaLabel: 'Open Reports & Checks →',
        dest: { path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'stack', subKey: 'vitaran_mgr_ssub', sub: 'reports' },
      };
    }
  }

  // --------------------------------------------------------------------------
  // AFTERNOON / EVENING EOD WINDOW (13:00 – 23:59 IST)
  // --------------------------------------------------------------------------
  if (!isMorning) {
    if (['DRIVER', 'CO_DRIVER'].includes(viewRole)) {
      const openTrip = todayTrips.find((tr) => tr.driver_started_at && !tr.driver_submitted_at);
      if (openTrip) {
        return {
          id: 'eve-drv-close-ready',
          mode: 'ready',
          windowLabel: 'Evening Trip Close',
          title: 'Close Trip & Return Odometer Due',
          message: `Vehicle ${openTrip.vehicle_reg_no} is currently marked Out. Please log delivered cylinders, returned empties, and End Odometer photo.`,
          ctaLabel: 'Close Trip →',
          dest: { path: '/driver', tabKey: 'vitaran_drv_tab', tab: 'close' },
        };
      }
    }

    if (viewRole === 'GODOWN_KEEPER' && todayTrips.length > 0) {
      const pendingDriverReturn = todayTrips.some((tr) => !tr.driver_submitted_at);
      const pendingGateIn = todayTrips.some((tr) => tr.driver_submitted_at && !tr.godown_in_at);
      if (pendingDriverReturn && !pendingGateIn) {
        return {
          id: 'eve-gdn-wait-drv',
          mode: 'waiting',
          windowLabel: 'Evening Gate In & EOD Stock',
          title: 'Waiting for Upstream Input',
          awaitingStep: 'Driver Trip Close & Return Count',
          awaitingBy: driverOwner,
          message: `Awaiting Trip Close by ${driverOwner}. Please follow up to get the inputs for your step.`,
          ctaLabel: 'Open Gate In Desk',
          dest: { path: '/godown', tabKey: 'vitaran_gdn_tab', tab: 'in' },
        };
      }
      if (pendingGateIn) {
        return {
          id: 'eve-gdn-in-ready',
          mode: 'ready',
          windowLabel: 'Evening Gate In & EOD Stock',
          title: 'Gate In Empty/Undelivered Return Ready',
          message: 'Driver has submitted trip close. Please verify returned empties & undelivered cylinders at Gate In.',
          ctaLabel: 'Record Gate In →',
          dest: { path: '/godown', tabKey: 'vitaran_gdn_tab', tab: 'in' },
        };
      }
    }

    if (viewRole === 'BILLING_CLERK' && todayTrips.length > 0 && !dss?.billing_prepared_at) {
      const allReturned = todayTrips.every((tr) => Boolean(tr.godown_in_at || tr.driver_submitted_at));
      if (!allReturned) {
        return {
          id: 'eve-bill-wait-gdn',
          mode: 'waiting',
          windowLabel: 'Evening Tally & DSS Stage 1',
          title: 'Waiting for Upstream Input',
          awaitingStep: 'Gate In & Driver Return Counts',
          awaitingBy: `${godownOwner} & ${driverOwner}`,
          message: `Awaiting Gate In / Trip Return by ${godownOwner} & ${driverOwner}. Please follow up to get the inputs for your step.`,
          ctaLabel: 'Open Evening Desk',
          dest: { path: '/billing', tabKey: 'vitaran_bill_tab', tab: 'evening' },
        };
      }
      return {
        id: 'eve-bill-dss-ready',
        mode: 'ready',
        windowLabel: 'Evening Tally & DSS Stage 1',
        title: 'Evening Payment Tally & DSS Stage 1 Ready',
        message: 'Vehicles have checked in. Please complete UPI/POS payment tally and submit Stage 1 DSS to Accounts.',
        ctaLabel: 'Open Evening Tally →',
        dest: { path: '/billing', tabKey: 'vitaran_bill_tab', tab: 'evening' },
      };
    }

    if (viewRole === 'ACCOUNTS' && !dss?.accounts_verified_at) {
      if (!dss?.billing_prepared_at) {
        return {
          id: 'eve-acct-wait-bill',
          mode: 'waiting',
          windowLabel: 'Evening DSS Stage 2',
          title: 'Waiting for Upstream Input',
          awaitingStep: 'Daily Sales Summary (DSS) Stage 1',
          awaitingBy: billingOwner,
          message: `Awaiting DSS Stage 1 by ${billingOwner}. Please follow up to get the inputs for your step.`,
          ctaLabel: 'Open Accounts Desk',
          dest: { path: '/accounts', tabKey: 'vitaran_acct_tab', tab: 'dss' },
        };
      }
      return {
        id: 'eve-acct-dss-ready',
        mode: 'ready',
        windowLabel: 'Evening DSS Stage 2',
        title: 'DSS Stage 2 Bank Verification Ready',
        message: 'Billing Clerk has submitted DSS Stage 1. Please cross-verify UPI, POS & Prepaid bank settlement.',
        ctaLabel: 'Verify DSS Stage 2 →',
        dest: { path: '/accounts', tabKey: 'vitaran_acct_tab', tab: 'dss' },
      };
    }

    if (viewRole === 'AGENCY_HEAD') {
      return {
        id: 'head-daily-status',
        mode: 'waiting',
        windowLabel: isMorning ? 'Morning Oversight Window' : 'Afternoon / EOD Oversight Window',
        title: 'Current Workflow Status',
        awaitingStep: !morningRepDone
          ? 'Morning Readiness Report (10:30 AM)'
          : !eveningRepDone
          ? 'Evening Operations Report (17:30 HR)'
          : 'Month-End Sign-Off Window (Inactive till Month-End)',
        awaitingBy: managerOwner,
        message: !morningRepDone
          ? `Awaiting Morning Readiness Report by ${managerOwner}. Please follow up if overdue.`
          : !eveningRepDone
          ? `Morning Report received. Currently awaiting Evening EOD Stack & Report by ${managerOwner}.`
          : `Today's daily reports are in. Month-End Agency Head Countersignature is currently inactive until the end of the month after ${managerOwner} signs.`,
        ctaLabel: 'Open Agency Head Approvals →',
        dest: { path: '/head', tabKey: 'vitaran_head_tab', tab: 'today' },
      };
    }

    if (viewRole === 'SHIFT_SUPERVISOR' && !isMorning) {
      return {
        id: 'eve-sup-workflow',
        mode: 'ready',
        windowLabel: 'Afternoon / EOD Window',
        title: 'Supervisor Print Queue & Office Pre-Auth',
        message: 'Please clear any pending A4 Print Queue items and complete Supervisor Daily Office Pre-Auth before Manager submits the 17:30 HR Evening Report.',
        ctaLabel: 'Open Print & Office Desk →',
        dest: { path: '/forms', tabKey: 'vitaran_forms_tab', tab: 'queue' },
      };
    }

    if (viewRole === 'OPS_MANAGER' && (!eodSignoff?.is_locked || !dss?.is_locked || !eveningRepDone)) {
      if (!dss?.accounts_verified_at) {
        return {
          id: 'eve-mgr-wait-acct',
          mode: 'waiting',
          windowLabel: '17:30 HR EOD Closing',
          title: 'Waiting for Upstream Input',
          awaitingStep: 'DSS Stage 2 Bank Verification',
          awaitingBy: accountsOwner,
          message: `Awaiting DSS Stage 2 Verification by ${accountsOwner}. Please follow up to get the inputs for your step.`,
          ctaLabel: 'Open Stock & DSS →',
          dest: { path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'eod_dss' },
        };
      }
      return {
        id: 'eve-mgr-eod-ready',
        mode: 'ready',
        windowLabel: '17:30 HR EOD Closing',
        title: 'EOD Stock Lock, DSS Countersign & Evening Report Ready',
        message: 'Accounts has verified DSS Stage 2. Please complete Manager EOD authentication and submit the Evening Report.',
        ctaLabel: 'Complete EOD Sign-Off →',
        dest: { path: '/manager', tabKey: 'vitaran_mgr_tab', tab: 'eod_dss' },
      };
    }
  }

  // --------------------------------------------------------------------------
  // MONTH-END WINDOW (Last 3 days of month) — Agency Head
  // --------------------------------------------------------------------------
  if (viewRole === 'AGENCY_HEAD' && isMonthEndWindow) {
    const curMonthSignoff = (monthlySignoffs || []).find((m) => m.month_key === attendanceData?.monthKey) || null;
    const managerSigned = Boolean(
      curMonthSignoff?.manager_signed_at || curMonthSignoff?.manager_authenticated_at || attendanceData?.managerFinalized
    );
    if (!curMonthSignoff?.head_countersigned_at) {
      if (!managerSigned) {
        return {
          id: 'me-head-wait-mgr',
          mode: 'waiting',
          windowLabel: 'Month-End Window',
          title: 'Waiting for Upstream Sign-Off',
          awaitingStep: 'Month-End Attendance & EOD Preparation',
          awaitingBy: managerOwner,
          message: `Awaiting Month-End Sign-Off by ${managerOwner}. Please follow up to get the inputs for your step.`,
          ctaLabel: 'View Monthly Sign-Off',
          dest: { path: '/head', tabKey: 'vitaran_head_tab', tab: 'monthend' },
        };
      }
      return {
        id: 'me-head-ready',
        mode: 'ready',
        windowLabel: 'Month-End Window',
        title: 'Month-End Agency Head Countersignature Ready',
        message: 'Manager has authenticated this month’s registers. Your Month-End Agency Head countersignature is now unlocked.',
        ctaLabel: 'Open Month-End Sign-Off →',
        dest: { path: '/head', tabKey: 'vitaran_head_tab', tab: 'monthend' },
      };
    }
  }

  return null;
}

let _checking = false;

export async function maybeShowTimeRelevantPrompt(user, onNavigate) {
  if (!user || _checking) return false;
  if (typeof document === 'undefined') return false;
  if (isGuidedTourActive()) return false;
  if (document.getElementById('vitaran-modal-backdrop') || document.querySelector('.modal-backdrop')) return false;

  const viewRole = getActiveViewRole(user);
  if (['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(viewRole)) return false;

  _checking = true;
  try {
    const prompt = await evaluatePromptForRole(user, viewRole);
    if (!prompt) return false;

    const today = getIstToday();
    const key = getPromptKey(user, viewRole, today, prompt.id);
    if (isSnoozedOrDismissed(key)) return false;
    if (isGuidedTourActive() || document.getElementById('vitaran-modal-backdrop') || document.querySelector('.modal-backdrop')) return false;

    const isWaiting = prompt.mode === 'waiting';
    openModal(
      `${prompt.windowLabel} — ${prompt.title}`,
      `
        <div class="v-time-prompt-card" id="vitaran-time-prompt-modal">
          <div class="v-time-prompt-banner ${isWaiting ? 'is-waiting' : 'is-ready'}">
            <span style="flex-shrink:0;margin-top:2px;">${icon(isWaiting ? 'clock' : 'zap', 18)}</span>
            <div>
              ${
                isWaiting
                  ? `<div style="font-weight:700;margin-bottom:4px;">Awaiting: ${escapeHtml(prompt.awaitingStep || 'Previous Step')}</div>
                     <div style="font-size:13px;line-height:1.45;">${escapeHtml(prompt.message)}</div>`
                  : `<div style="font-weight:700;margin-bottom:4px;">${escapeHtml(prompt.title)}</div>
                     <div style="font-size:13px;line-height:1.45;">${escapeHtml(prompt.message)}</div>`
              }
            </div>
          </div>
          <div class="v-time-prompt-actions">
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm btn-outline" id="v-tp-snooze">Remind in 30m</button>
              <button type="button" class="btn btn-sm btn-outline" id="v-tp-dismiss">Dismiss Today</button>
            </div>
            <button type="button" class="btn btn-sm ${isWaiting ? 'btn-outline' : 'btn-primary'}" id="v-tp-go">
              ${escapeHtml(prompt.ctaLabel || 'Open Desk')}
            </button>
          </div>
        </div>
      `,
      (mBody, close) => {
        mBody.querySelector('#v-tp-snooze')?.addEventListener('click', () => {
          snoozePrompt(key, 30);
          close();
        });
        mBody.querySelector('#v-tp-dismiss')?.addEventListener('click', () => {
          dismissPromptForToday(key);
          close();
        });
        mBody.querySelector('#v-tp-go')?.addEventListener('click', () => {
          snoozePrompt(key, 30);
          close();
          if (prompt.dest && typeof onNavigate === 'function') {
            deepLinkTo(onNavigate, prompt.dest);
          }
        });
      }
    );
    return true;
  } catch {
    return false;
  } finally {
    _checking = false;
  }
}
