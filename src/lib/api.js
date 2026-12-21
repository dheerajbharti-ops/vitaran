// ============================================================================
// UNIFIED API LAYER (LIVE SUPABASE + ZERO-TRUST DEMO SANDBOX)
// Every call verifies active status, disabled roles, login gates,
// Maker-Checker controls, strict schema allowlists, and role rank symmetrically.
// ============================================================================
import { ENV_CONFIG_ERROR, IS_DEMO_MODE, supabase } from './supabase.js';
import {
  loadDb,
  saveDb,
  getDemoSessionUser,
  getDemoSessionMeta,
  setDemoSessionMeta,
  revokeDemoSession,
  appendDemoAudit,
  runDemoFraudSync,
  sanitizeStaffRecord,
  syncSha256Hex,
  generateDemoSalt,
  SESSION_KEY,
  resetDemoDb,
} from './demoStore.js';
import * as areasMod from '../data/areas.js';
import { ROLE_TRAINING_MODULES } from '../data/roleTraining.js';
import * as cryptoMod from './crypto.js';
import { getRoleIconPresets } from '../components/roleIcons.js';
import { detectTripFraudFlags } from './fraudChecks.js';
import { evaluateCashAdvanceCorroboration, evaluateTripCorroboration } from './corroboration.js';
import { extractTemplateFromSamplePhoto } from './ocrHelper.js';
import { buildSupervisedTrainingApi } from './supervisedTrainingApi.js';
import { buildSupervisorAfternoonApi } from './supervisorAfternoonApi.js';

const {
  DEFAULT_AGENCY_CONFIG,
  DEFAULT_AGENCY_TEMPLATES,
  DEFAULT_AGENCY_PRINT_FORMATS,
  DEFAULT_HEAD_CAPABILITIES,
  DEFAULT_RESET_PASSWORD,
  HEAD_SANCTION_LIMIT_INR,
  ROLE_META,
  FORMAT_APPROVAL_EXPIRY_MS,
  canApprovePrintFormats,
  canPrintOrDownload,
  canSendToSupervisorPrint,
  getActiveViewRole,
  getUserActiveRoles,
  getUserAssignedRoles,
  getUserPayRole,
  userHasRole,
  requiresSecurityPass,
  IOCL_RECEIPT_GODOWN_CHECKS,
  IOCL_RECEIPT_MANAGER_CHECKS,
  SURPRISE_CHECK_CATALOG,
  generateDailySurpriseCandidates,
  EMPLOYEE_TRAINING_TYPES,
  IT_SECURITY_LOG_TYPES,
} = areasMod;

const VALID_LOGO_IDS = areasMod.VALID_LOGO_IDS || ['concept-1', 'concept-2', 'concept-3'];
const VALID_IDEA_CATEGORIES = areasMod.VALID_IDEA_CATEGORIES || [
  'Workflow / Speed',
  'Mobile UX',
  'Reports / PDF',
  'Safety / IOCL Compliance',
  'Other',
];

const {
  daysUntil,
  getDeviceId,
  getIstDateOffset,
  getIstToday,
  sanitizePrintableHtml,
  sha256Hex,
  validateStrongPassword,
} = cryptoMod;

const SUP_SUBORDINATE_ROLES = ['GODOWN_KEEPER', 'BILLING_CLERK', 'ACCOUNTS', 'DRIVER', 'CO_DRIVER', 'MECHANIC'];
const ALLOWED_UPLOAD_FOLDERS = ['puc', 'insurance', 'odo-photos', 'pos-slips', 'repair-bills', 'compliance-docs', 'expense-formats'];

function applyFormatExpiryToRecord(rec, nowMs = Date.now()) {
  if (!rec || !['PENDING_MANAGER_APPROVAL', 'DRAFT'].includes(rec.approval_status)) {
    return { record: rec, newlyExpired: false };
  }
  const expMs = rec.expires_at
    ? Date.parse(rec.expires_at)
    : rec.submitted_at
    ? Date.parse(rec.submitted_at) + FORMAT_APPROVAL_EXPIRY_MS
    : null;
  if (!expMs || Number.isNaN(expMs) || nowMs < expMs) {
    return { record: rec, newlyExpired: false };
  }
  const expIso = new Date(expMs).toISOString();
  const hist = Array.isArray(rec.approval_history) ? [...rec.approval_history] : [];
  const alreadyLogged = hist.some((h) => h.action === 'EXPIRED' && h.at === expIso);
  if (!alreadyLogged) {
    hist.push({
      version: Number(rec.template_version ?? 1),
      action: 'EXPIRED',
      by_name: 'System Auto-Expiry (2 Days)',
      by_role: 'SYSTEM',
      at: expIso,
      remarks: 'Unapproved format request expired automatically after 2 days.',
    });
  }
  return {
    newlyExpired: true,
    record: {
      ...rec,
      approval_status: 'EXPIRED',
      draft_payload: null,
      expires_at: expIso,
      approval_history: hist.slice(-15),
    },
  };
}
const ALLOWED_UPLOAD_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const UTR_REGEX = /^[A-Za-z0-9/_-]{6,40}$/;
const MAX_CYLINDER_QTY = 100000;
const MAX_INR_AMOUNT = 100000000;
const MAX_ODO_KM = 9999999;
function getIstWeekKey(dateStr = getIstToday()) {
  const clean = String(dateStr || getIstToday()).slice(0, 10);
  const dt = new Date(`${clean}T00:00:00+05:30`);
  if (Number.isNaN(dt.getTime())) return `${getIstToday().slice(0, 4)}-W01`;
  const yr = dt.getFullYear();
  const startOfYear = new Date(`${yr}-01-01T00:00:00+05:30`);
  const wk = Math.ceil(((dt - startOfYear) / 86400000 + startOfYear.getDay() + 1) / 7);
  return `${yr}-W${String(wk).padStart(2, '0')}`;
}

const ALLOWED_CLIENT_AUDIT_ACTIONS = [
  'GODOWN_STOCK_MATCH_CONFIRMED',
  'RESET_DEMO_DB',
  'UPDATE_AGENCY_CONFIG',
  'RESET_TEMPLATE_DEFAULT',
  'UPDATE_TEMPLATE',
  'ARCHIVE_STAFF_CONFIRMED',
  'RESET_STAFF_PASSWORD',
  'RESET_STAFF_DEFAULT_PW',
  'LOCK_EOD_STOCK',
  'LOCK_EOD_DSS',
  'ASSIGN_GODOWN_INCHARGE',
  'CRITICAL_CONFIG_CHANGE',
];

// ---------------------------------------------------------------------------
// CRYPTO, DATE, NUMERIC & SANITIZATION HELPERS
// ---------------------------------------------------------------------------
function cryptoRandomDigits(len = 6) {
  if (typeof cryptoMod.randomDigits === 'function') {
    return cryptoMod.randomDigits(len);
  }
  const out = [];
  const limit = Math.floor(0x100000000 / 10) * 10;
  const buf = new Uint32Array(1);
  while (out.length < len) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) out.push(String(buf[0] % 10));
  }
  return out.join('');
}

function cryptoRandomTokenHex(byteLen = 16) {
  if (typeof cryptoMod.randomTokenHex === 'function') {
    return cryptoMod.randomTokenHex(byteLen);
  }
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function safeImageSrc(src) {
  if (!src) return null;
  if (typeof cryptoMod.sanitizeImageSrc === 'function') {
    return cryptoMod.sanitizeImageSrc(src);
  }
  const s = String(src).trim();
  if (!s) return null;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s;
  if (/^(puc|insurance|odo-photos|pos-slips|repair-bills|compliance-docs|expense-formats|demo)\/[A-Za-z0-9._/-]+$/i.test(s) && !s.includes('..')) {
    return s;
  }
  return null;
}

function safeUrl(url) {
  if (!url) return null;
  if (typeof cryptoMod.sanitizeSafeUrl === 'function') {
    return cryptoMod.sanitizeSafeUrl(url);
  }
  const s = String(url).trim();
  if (/^https:\/\//i.test(s) || /^data:text\/plain;charset=utf-8,/i.test(s)) return s;
  return null;
}

function assertStrictIsoDate(val, label = 'Date') {
  const clean = String(val || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    throw new Error(`${label} must be in YYYY-MM-DD format.`);
  }
  if (typeof cryptoMod.parseIsoDateStrict === 'function') {
    const parsed = cryptoMod.parseIsoDateStrict(clean);
    if (!parsed) throw new Error(`${label} (${clean}) is not a valid calendar date.`);
  }
  const [y, m, d] = clean.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
    throw new Error(`${label} (${clean}) is not a valid calendar date.`);
  }
  return clean;
}

function getMonthRangeDates(monthKey) {
  const mk = String(monthKey || '').trim().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(mk)) {
    throw new Error('Invalid month key (expected YYYY-MM).');
  }
  if (typeof cryptoMod.getIstMonthRange === 'function') {
    const r = cryptoMod.getIstMonthRange(mk);
    if (Array.isArray(r) && r.length >= 2) return { start: r[0], end: r[1] };
    if (r && typeof r === 'object') {
      const start = r.start || r.startDate || r.from || r.fromDate;
      const end = r.end || r.endDate || r.to || r.toDate;
      if (start && end) return { start, end };
    }
  }
  const [y, m] = mk.split('-').map(Number);
  if (m < 1 || m > 12) throw new Error('Invalid month number.');
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: `${mk}-01`,
    end: `${mk}-${String(lastDay).padStart(2, '0')}`,
  };
}

function toNonNegInt(val, label = 'Quantity', max = MAX_CYLINDER_QTY) {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > max) {
    throw new Error(`${label} must be a valid non-negative integer (max ${max}).`);
  }
  return n;
}

function toNonNegNum(val, label = 'Amount', max = MAX_INR_AMOUNT) {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n) || n < 0 || n > max) {
    throw new Error(`${label} must be a valid non-negative number (max ${max}).`);
  }
  return n;
}

function toPosNum(val, label = 'Amount', max = MAX_INR_AMOUNT) {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n) || n <= 0 || n > max) {
    throw new Error(`${label} must be a valid positive number (max ${max}).`);
  }
  return n;
}

function assertNoConfigError() {
  if (ENV_CONFIG_ERROR) {
    throw new Error('Configuration Error: Live backend environment variables are missing.');
  }
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MANAGER_ASSIGNABLE_ROLES = ['SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'BILLING_CLERK', 'ACCOUNTS', 'DRIVER', 'CO_DRIVER', 'MECHANIC'];
const HEAD_ASSIGNABLE_ROLES = ['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', ...MANAGER_ASSIGNABLE_ROLES];

function isHeadManageableStaff(target) {
  if (!target || target.is_app_owner) return false;
  const allRoles = [
    target.role,
    ...(Array.isArray(target.assigned_roles) ? target.assigned_roles : []),
    ...(Array.isArray(target.active_roles) ? target.active_roles : []),
  ].filter(Boolean);
  return allRoles.length > 0 && allRoles.every((r) => HEAD_ASSIGNABLE_ROLES.includes(r));
}

function generateCsprngTempPassword(length = 10) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const specials = '!@#$';
  const all = upper + lower + digits + specials;
  const pick = (pool) => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return pool[arr[0] % pool.length];
  };
  const chars = [pick(upper), pick(lower), pick(digits), pick(specials)];
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

function normalizeMultiRoles(assignedIn, activeIn, payRoleIn, fallbackRole) {
  const assigned = Array.from(
    new Set((Array.isArray(assignedIn) && assignedIn.length ? assignedIn : [fallbackRole]).map((r) => String(r || '').trim()).filter(Boolean))
  );
  const activeRaw = Array.isArray(activeIn) && activeIn.length ? activeIn : [assigned[0] || fallbackRole];
  const active = Array.from(new Set(activeRaw.map((r) => String(r || '').trim()).filter(Boolean)));
  const payRole = String(payRoleIn || active[0] || assigned[0] || fallbackRole || '').trim();
  const primary = active[0] || assigned[0] || fallbackRole;
  const hasSuper = active.includes('SUPERADMIN');
  const hasExec = !hasSuper && active.some((r) => r === 'EXECUTIVE_DIRECTOR' || r === 'BOARD_CHAIR');
  const rank = hasSuper || hasExec ? 0 : Math.min(...active.map((r) => ROLE_META[r]?.rank ?? 99));
  return { assigned, active, payRole, primary, rank };
}

function isSuperadmin(user) {
  return userHasRole(user, ['SUPERADMIN']);
}

function isExecViewer(user) {
  return userHasRole(user, ['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR']) && !userHasRole(user, ['SUPERADMIN']);
}

function oicHasCap(cfg, user, capKey) {
  if (isSuperadmin(user)) return true;
  if (isExecViewer(user)) return false;
  if (!userHasRole(user, ['AGENCY_HEAD'])) return false;
  const caps = cfg?.headCapabilities || DEFAULT_HEAD_CAPABILITIES;
  return caps[capKey] !== false;
}

function assertActive(user) {
  if (!user || !user.is_active || user.account_locked_at) {
    throw new Error('ACCESS REVOKED: Your account is inactive, locked, or archived. Contact Manager or Agency Head.');
  }
}

function assertPasswordChanged(user) {
  assertActive(user);
  if (user.must_change_password) {
    throw new Error('SECURITY GATE: Complete mandatory first-login password change before continuing.');
  }
}

async function assertOperationalReady(user, cfgOpt = null) {
  assertPasswordChanged(user);
  if (userHasRole(user, ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']) && !user.staff_roster_verified) {
    if (userHasRole(user, ['AGENCY_HEAD']) && !isSuperadmin(user)) {
      throw new Error('ONBOARDING GATE: Complete First-Login Manager & Supervisor Setup before accessing station command.');
    }
    const cfg = cfgOpt || (await api.getConfig());
    const isSupOnly = !userHasRole(user, ['AGENCY_HEAD', 'OPS_MANAGER', 'SUPERADMIN']) && userHasRole(user, ['SHIFT_SUPERVISOR']);
    if (cfg?.headCapabilities?.delegate_staff_onboarding_to_mgr_sup !== false && (!isSupOnly || cfg?.onboardingDelegation?.enabled !== false)) {
      throw new Error('ONBOARDING GATE: Complete First-Login Staff Onboarding & Roster Verification before accessing agency operations.');
    }
  }
}

async function assertOpsWrite(user, cfgOpt = null) {
  await assertOperationalReady(user, cfgOpt);
  if (isExecViewer(user)) {
    throw new Error('READ-ONLY EXECUTIVE ACCOUNT: Executive Director and Board Chair accounts have view-only access and cannot modify operational records.');
  }
}

function maskConfigForCaller(cfg, user = null) {
  if (!cfg || typeof cfg !== 'object') return cfg;
  const clone = { ...cfg };
  if (clone.photoMandates && typeof clone.photoMandates === 'object') {
    const { ocrApiKey: _omit, ...cleanMandates } = clone.photoMandates;
    clone.photoMandates = cleanMandates;
  }
  if (!isSuperadmin(user)) {
    delete clone.defaultResetPassword;
  }
  if (!isSuperadmin(user) && (clone.updated_by_name === 'System Owner' || clone.updated_by_name === 'System Administrator')) {
    clone.updated_by_name = 'Station Governance Policy';
  }
  return clone;
}

function maskTemplateForCaller(tpl, user = null) {
  if (!tpl || typeof tpl !== 'object') return tpl;
  if (!isSuperadmin(user) && (tpl.updated_by_name === 'System Owner' || tpl.updated_by_name === 'System Administrator')) {
    return { ...tpl, updated_by_name: 'Station Governance Policy' };
  }
  return tpl;
}

function normalizeReceiptChecklist(checkDefs, input, isoTs, verifierName) {
  const checkedSet = new Set();
  if (Array.isArray(input)) {
    input.forEach((k) => {
      if (k) checkedSet.add(String(k));
    });
  } else if (input && typeof input === 'object') {
    Object.entries(input).forEach(([k, v]) => {
      if (v === true || (v && typeof v === 'object' && v.checked)) {
        checkedSet.add(k);
      }
    });
  }
  const map = {};
  let allConfirmed = true;
  checkDefs.forEach((c) => {
    const isChecked = checkedSet.has(c.key);
    if (!isChecked) allConfirmed = false;
    map[c.key] = {
      step: c.step,
      title: c.title,
      checked: isChecked,
      checked_at: isChecked ? isoTs : null,
      checked_by: isChecked ? verifierName : null,
    };
  });
  return { allConfirmed, checkedCount: checkedSet.size, map };
}

function addDaysToIsoDate(isoDateStr, days) {
  const clean = assertStrictIsoDate(isoDateStr || getIstToday(), 'Base Date');
  const baseMs = new Date(`${clean}T00:00:00+05:30`).getTime();
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(baseMs + Number(days || 0) * 86400000));
}

function buildDynamicAuditReminders(schedules) {
  const auditTargetRoles = ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'];
  const reminders = [];
  (schedules || []).forEach((a) => {
    if (!a?.next_due_date) return;
    const rem = daysUntil(a.next_due_date);
    if (rem === null) return;
    const threshold = Number(a.remind_before_days || 15);
    if (rem <= threshold) {
      const isOverdue = rem < 0;
      reminders.push({
        alert_id: `dyn-aud-${a.schedule_id}`,
        schedule_id: a.schedule_id,
        created_at: a.last_recorded_at || `${getIstToday()}T08:00:00+05:30`,
        severity: isOverdue ? 'CRITICAL' : 'WARNING',
        alert_type: 'IOCL_AUDIT_REMINDER',
        doc_type: 'IOCL_AUDIT',
        target_roles: auditTargetRoles,
        message: isOverdue
          ? `OVERDUE IOCL AUDIT (${Math.abs(rem)}d past due • Action: Manager | Info: Agency Head): ${a.audit_title} (${a.periodicity_label}, ${a.authority_standard}) — Last Action: ${a.last_action_date || 'None'}. Record Date of Action on /manager Compliance → IOCL Audit Schedule.`
          : `IOCL AUDIT REMINDER (Due in ${rem}d on ${a.next_due_date} • Action: Manager | Info: Agency Head): ${a.audit_title} (${a.periodicity_label}, ${a.authority_standard}) — Record Date of Action once completed.`,
        isDynamicAuditReminder: true,
      });
    }
  });
  return reminders.sort((x, y) => (x.severity === y.severity ? 0 : x.severity === 'CRITICAL' ? -1 : 1));
}

function constantTimeEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyDemoPassword(staffRow, plainPin) {
  if (!staffRow) return false;
  if (staffRow.pin !== undefined) {
    const salt = staffRow.pin_salt || generateDemoSalt();
    staffRow.pin_salt = salt;
    staffRow.pin_hash = await sha256Hex(`${salt}:${String(staffRow.pin)}`);
    delete staffRow.pin;
  }
  if (!staffRow.pin_salt || !staffRow.pin_hash) return false;
  const computed = await sha256Hex(`${staffRow.pin_salt}:${plainPin}`);
  return constantTimeEqual(computed, staffRow.pin_hash);
}

async function setDemoPassword(staffRow, newPlainPin) {
  const salt = cryptoRandomTokenHex(16);
  staffRow.pin_salt = salt;
  staffRow.pin_hash = await sha256Hex(`${salt}:${newPlainPin}`);
  delete staffRow.pin;
}

async function insertLiveAudit(user, actionType, metadata = {}) {
  if (!supabase || !user?.user_id) return;
  try {
    await supabase.from('login_audit_logs').insert({
      user_id: user.user_id,
      full_name: user.full_name,
      mobile_no: user.mobile_no,
      role: user.role,
      action_type: actionType,
      metadata_json: metadata,
      ip_or_device: getDeviceId(),
    });
  } catch {
    // non-fatal if secondary audit insert fails
  }
}

function decodeUploadInput(fileOrBlob) {
  if (typeof fileOrBlob === 'string') {
    const m = fileOrBlob.match(/^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) {
      throw new Error('Invalid file data URL format.');
    }
    const mime = m[1].toLowerCase();
    if (!ALLOWED_UPLOAD_MIMES.includes(mime)) {
      throw new Error('Unsupported file type. Allowed formats: JPEG, PNG, WebP, or PDF.');
    }
    const raw = atob(m[2]);
    if (raw.length > MAX_UPLOAD_BYTES) {
      throw new Error('File exceeds the 5 MB upload size limit.');
    }
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return { mime, size: bytes.length, body: new Blob([bytes], { type: mime }) };
  }
  if (fileOrBlob && typeof fileOrBlob === 'object' && typeof fileOrBlob.size === 'number') {
    const mime = String(fileOrBlob.type || '').toLowerCase();
    if (!ALLOWED_UPLOAD_MIMES.includes(mime)) {
      throw new Error('Unsupported file type. Allowed formats: JPEG, PNG, WebP, or PDF.');
    }
    if (fileOrBlob.size <= 0 || fileOrBlob.size > MAX_UPLOAD_BYTES) {
      throw new Error('File must be between 1 byte and 5 MB.');
    }
    return { mime, size: fileOrBlob.size, body: fileOrBlob };
  }
  throw new Error('Valid image or PDF file is required.');
}

function getUploadAllowedRoles(folder) {
  if (folder === 'odo-photos' || folder === 'repair-bills') {
    return ['DRIVER', 'CO_DRIVER', 'MECHANIC', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'];
  }
  if (folder === 'insurance' || folder === 'puc') {
    return ['DRIVER', 'CO_DRIVER', 'SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'];
  }
  if (folder === 'pos-slips') {
    return ['BILLING_CLERK', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'];
  }
  if (folder === 'expense-formats') {
    return ['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'];
  }
  return ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'];
}

function computeAuthoritativeEodTotals(stockEntries, trips, stockDate) {
  const dayStocks = (stockEntries || []).filter((s) => s.entry_date === stockDate);
  const opening14 = dayStocks.filter((s) => s.entry_type === 'OPENING_STOCK').reduce((a, s) => a + Number(s.filled_14kg || 0), 0);
  const opening19 = dayStocks.filter((s) => s.entry_type === 'OPENING_STOCK').reduce((a, s) => a + Number(s.filled_19kg || 0), 0);
  const opening5 = dayStocks.filter((s) => s.entry_type === 'OPENING_STOCK').reduce((a, s) => a + Number(s.filled_5kg || 0), 0);
  const opening_filled_total = opening14 + opening19 + opening5;

  const plant14 = dayStocks.filter((s) => s.entry_type === 'PLANT_RECEIPT').reduce((a, s) => a + Number(s.filled_14kg || 0), 0);
  const plant19 = dayStocks.filter((s) => s.entry_type === 'PLANT_RECEIPT').reduce((a, s) => a + Number(s.filled_19kg || 0), 0);
  const plant5 = dayStocks.filter((s) => s.entry_type === 'PLANT_RECEIPT').reduce((a, s) => a + Number(s.filled_5kg || 0), 0);
  const plant_receipts_total = plant14 + plant19 + plant5;

  const dayTrips = (trips || []).filter((t) => t.trip_date === stockDate);
  const net_delivered_total = dayTrips.reduce((a, t) => {
    if (t.delivered_count !== null && t.delivered_count !== undefined) return a + Number(t.delivered_count);
    const outT = Number(t.filled_out_14kg || 0) + Number(t.filled_out_19kg || 0) + Number(t.filled_out_5kg || 0);
    return a + Math.max(0, outT - Number(t.godown_undelivered_filled_returned || 0));
  }, 0);

  const net_closing_stock = opening_filled_total + plant_receipts_total - net_delivered_total;
  return {
    opening_filled_total,
    plant_receipts_total,
    net_delivered_total,
    net_closing_stock,
    breakdown_json: { opening14, opening19, opening5, plant14, plant19, plant5 },
  };
}

function sanitizeLiveAuthError(err) {
  const msg = String(err?.message || '').toLowerCase();
  if (msg.includes('banned')) {
    return 'ACCESS DENIED: Your account has been disabled or archived.';
  }
  return 'Invalid Mobile Number or Password.';
}

function cleanLiveSessionStorage() {
  localStorage.removeItem('vitaran_live_session_meta');
  localStorage.removeItem('vitaran_last_mobile');
  Object.keys(localStorage).forEach((k) => {
    if (k.startsWith('vitaran_newmob_')) localStorage.removeItem(k);
  });
  Object.keys(sessionStorage).forEach((k) => {
    if (k.startsWith('vitaran_')) sessionStorage.removeItem(k);
  });
}

const PAD_LOW_THRESHOLD_INR = 300000;
let _liveSessLastCheckedAt = 0;
let _liveSessCheckedToken = '';

function diffIsoDaysSafe(fromIso, toIso) {
  const a = String(fromIso || '').slice(0, 10);
  const b = String(toIso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return 0;
  const msA = Date.parse(`${a}T00:00:00Z`);
  const msB = Date.parse(`${b}T00:00:00Z`);
  return Math.max(0, Math.round((msB - msA) / 86400000));
}

function buildDynamicTrialsAlerts({ user, stockEntries = [], creditSales = [], padState = null, essentialState = null, today = cryptoMod.getIstToday() }) {
  const alerts = [];
  const nowIso = new Date().toISOString();

  // 1. IOCL PAD Initialization, Low Balance (< ₹3L), and Today Stock Debit Notice
  if (padState && areasMod.userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
    if (!padState.initiated && areasMod.userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'SUPERADMIN'])) {
      alerts.push({
        alert_id: 'dyn-pad-init-required',
        created_at: nowIso,
        severity: 'WARNING',
        alert_type: 'PAD_INIT_REQUIRED',
        doc_type: 'PAD_LEDGER',
        target_roles: ['ACCOUNTS', 'OPS_MANAGER', 'SUPERADMIN'],
        message: 'Accounts must initiate today’s current IOCL PAD balance so Godown stock receipts deduct accurately and < ₹3,00,000 alerts trigger.',
      });
    } else if (padState.initiated && padState.isLow) {
      alerts.push({
        alert_id: 'dyn-pad-low-3l',
        created_at: padState.lastEntry?.created_at || nowIso,
        severity: 'CRITICAL',
        alert_type: 'PAD_BALANCE_LOW',
        doc_type: 'PAD_LEDGER',
        target_roles: ['AGENCY_HEAD', 'OPS_MANAGER', 'ACCOUNTS', 'SUPERADMIN'],
        message: `CRITICAL LOW IOCL PAD BALANCE: Current PAD balance is ₹${Number(padState.currentBalanceInr || 0).toLocaleString('en-IN')} (< ₹3,00,000 threshold). Immediate PAD Refill required!`,
      });
    }
    const todayPadDebits = (padState.todayDebits || []);
    if (todayPadDebits.length > 0 && areasMod.userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'SUPERADMIN'])) {
      alerts.push({
        alert_id: `dyn-pad-debit-${today}`,
        created_at: todayPadDebits[0].created_at || nowIso,
        severity: 'INFO',
        alert_type: 'PAD_STOCK_DEBIT_NOTICE',
        doc_type: 'PAD_LEDGER',
        target_roles: ['ACCOUNTS', 'OPS_MANAGER', 'SUPERADMIN'],
        message: `PAD Expenditure from Godown Stock Receipt: ${todayPadDebits.length} plant receipt(s) debited ₹${Number(padState.totalDebitsTodayInr || 0).toLocaleString('en-IN')} from IOCL PAD today (Bal ₹${Number(padState.currentBalanceInr || 0).toLocaleString('en-IN')}).`,
      });
    }
  }

  // 2. Plant Stock-In Notice for Billing Desk (unacknowledged receipts from today/yesterday)
  if (areasMod.userHasRole(user, ['BILLING_CLERK', 'OPS_MANAGER', 'SUPERADMIN'])) {
    const recentUnack = (stockEntries || []).filter(
      (s) =>
        s.entry_type === 'PLANT_RECEIPT' &&
        !s.billing_acknowledged_at &&
        diffIsoDaysSafe(s.entry_date, today) <= 2
    );
    recentUnack.slice(0, 3).forEach((s) => {
      alerts.push({
        alert_id: `dyn-bill-stkin-${s.entry_id}`,
        created_at: s.created_at || nowIso,
        severity: 'INFO',
        alert_type: 'PLANT_STOCK_IN_NOTICE',
        doc_type: 'PLANT_RECEIPT',
        target_roles: ['BILLING_CLERK', 'OPS_MANAGER', 'SUPERADMIN'],
        message: `STOCK IN FROM GODOWN: Truck ${s.plant_truck_no || 'Plant'} (${s.challan_no || 'Challan'}) received +${Number(s.filled_14kg || 0)}×14.2kg, +${Number(s.filled_19kg || 0)}×19kg, +${Number(s.filled_5kg || 0)}×5kg. Tap to acknowledge on Billing Desk.`,
      });
    });
  }

  // 3. Daily LGS Credit Truckload Payment Reminder (until cleared & credited in bank)
  if (areasMod.userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'AGENCY_HEAD', 'SUPERADMIN'])) {
    const pendingCs = (creditSales || []).filter((c) => c.status === 'CREDIT_PENDING');
    pendingCs.forEach((cs) => {
      const elapsed = diffIsoDaysSafe(cs.sale_date, today);
      const isOverdue5d = cs.due_date && cryptoMod.daysUntil(cs.due_date) !== null && cryptoMod.daysUntil(cs.due_date) < 0;
      const fwdTag = cs.last_reminder_forwarded_at
        ? `Forwarded by Accounts (${cs.reminder_count || 1}×)`
        : 'Pending Accounts daily reminder forward';
      alerts.push({
        alert_id: `dyn-lgs-daily-${cs.credit_sale_id}`,
        created_at: cs.last_reminder_forwarded_at || cs.logged_at || nowIso,
        severity: isOverdue5d ? 'CRITICAL' : 'WARNING',
        alert_type: 'LGS_CREDIT_DAILY_REMINDER',
        doc_type: 'CREDIT_SALE',
        target_roles: ['ACCOUNTS', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'AGENCY_HEAD', 'SUPERADMIN'],
        message: `DAILY LGS PAYMENT DUE REMINDER: ${cs.is_truckload ? '[TRUCKLOAD] ' : ''}${cs.party_name} — ₹${Number(cs.amount_inr || 0).toLocaleString('en-IN')} (${cs.cylinders_14kg}×14kg / ${cs.cylinders_19kg}×19kg / ${cs.cylinders_5kg}×5kg, ${elapsed}d pending, Due ${cs.due_date}) — ${fwdTag}. Follow up till credited in bank.`,
      });
    });
  }

  // 4. 7-Day Essential Data Completion & Day 5 / Day 7 / 3d / 2d Escalation Alerts
  const edRows = essentialState?.rows || [];
  if (edRows.length > 0) {
    const incomplete = edRows.filter((r) => !r.isComplete);
    if (incomplete.length > 0 && areasMod.userHasRole(user, ['SHIFT_SUPERVISOR', 'SUPERADMIN'])) {
      alerts.push({
        alert_id: 'dyn-ed-sup-daily',
        created_at: nowIso,
        severity: 'WARNING',
        alert_type: 'ESSENTIAL_DATA_DAILY_FOLLOWUP',
        doc_type: 'ESSENTIAL_DATA',
        target_roles: ['SHIFT_SUPERVISOR', 'SUPERADMIN'],
        message: `DAILY ESSENTIAL DATA FOLLOW-UP (7-Day SLA): ${incomplete.length} staff member(s) pending mandatory setup (${incomplete.slice(0, 3).map((r) => `${r.role_short}: ${r.missingLabels.join(', ')}`).join(' · ')}).`,
      });
    }
    const day5Mgr = incomplete.filter((r) => r.status === 'DAY5_REPORTED_MANAGER' || (r.dayNumber >= 5 && r.dayNumber < 7 && r.status === 'IN_PROGRESS'));
    if (day5Mgr.length > 0 && areasMod.userHasRole(user, ['OPS_MANAGER', 'SHIFT_SUPERVISOR', 'SUPERADMIN'])) {
      alerts.push({
        alert_id: 'dyn-ed-day5-mgr',
        created_at: nowIso,
        severity: 'WARNING',
        alert_type: 'ESSENTIAL_DATA_DAY5_MANAGER',
        doc_type: 'ESSENTIAL_DATA',
        target_roles: ['OPS_MANAGER', 'SHIFT_SUPERVISOR', 'SUPERADMIN'],
        message: `DAY 5 MANAGER REPORT: ${day5Mgr.length} staff member(s) still pending essential data on/after Day 5 — Manager can dispatch reminder to all concerned + Supervisor.`,
      });
    }
    const day7Oic = incomplete.filter((r) => r.status === 'DAY7_REPORTED_HEAD' || (r.dayNumber >= 7 && !['HEAD_RETURNED_3D', 'MANAGER_DIRECTED_SUP_2D'].includes(r.status)));
    if (day7Oic.length > 0 && areasMod.userHasRole(user, ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'SUPERADMIN'])) {
      alerts.push({
        alert_id: 'dyn-ed-day7-head',
        created_at: nowIso,
        severity: 'CRITICAL',
        alert_type: 'ESSENTIAL_DATA_DAY7_HEAD',
        doc_type: 'ESSENTIAL_DATA',
        target_roles: ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'SUPERADMIN'],
        message: `DAY 7 Agency Head ESCALATION: ${day7Oic.length} role essential data item(s) still incomplete at Day 7 — Agency Head can return to Manager to complete within 3 days.`,
      });
    }
    const oicRet3d = incomplete.filter((r) => r.status === 'HEAD_RETURNED_3D');
    if (oicRet3d.length > 0 && areasMod.userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      alerts.push({
        alert_id: 'dyn-ed-head-ret-3d',
        created_at: oicRet3d[0].head_returned_at || nowIso,
        severity: 'CRITICAL',
        alert_type: 'ESSENTIAL_DATA_HEAD_RETURN_3D',
        doc_type: 'ESSENTIAL_DATA',
        target_roles: ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'],
        message: `Agency Head RETURNED (3-DAY DEADLINE): Complete pending essential data for ${oicRet3d.length} staff member(s) by ${oicRet3d[0].head_return_due_date || '3 days'} — Manager to direct Supervisor + concerned staff (2-day target).`,
      });
    }

    // Alerts directed to the individual incomplete operational staff + Supervisor
    const myIncomplete = incomplete.find((r) => r.user_id === user.user_id);
    if (myIncomplete) {
      if (myIncomplete.status === 'MANAGER_DIRECTED_SUP_2D') {
        alerts.push({
          alert_id: `dyn-ed-final2d-${user.user_id}`,
          created_at: myIncomplete.mgr_sent_to_sup_at || nowIso,
          severity: 'CRITICAL',
          alert_type: 'ESSENTIAL_DATA_FINAL_2D',
          doc_type: 'ESSENTIAL_DATA',
          target_roles: [myIncomplete.role, 'SHIFT_SUPERVISOR'],
          message: `FINAL 2-DAY MANAGER & SUPERVISOR DIRECTIVE (Due ${myIncomplete.mgr_sup_due_date || '2 days'}): Complete missing ${myIncomplete.missingLabels.join(', ')} immediately!`,
        });
      } else if (Number(myIncomplete.day5_manager_reminder_count || 0) > 0) {
        alerts.push({
          alert_id: `dyn-ed-rem-${user.user_id}`,
          created_at: myIncomplete.day5_manager_reminder_at || nowIso,
          severity: 'WARNING',
          alert_type: 'ESSENTIAL_DATA_REMINDER_ALL',
          doc_type: 'ESSENTIAL_DATA',
          target_roles: [myIncomplete.role, 'SHIFT_SUPERVISOR'],
          message: `MANAGER ESSENTIAL DATA REMINDER (Day ${myIncomplete.dayNumber}/7): Please complete ${myIncomplete.missingLabels.join(', ')} before Day 7 Agency Head escalation.`,
        });
      } else {
        alerts.push({
          alert_id: `dyn-ed-self-${user.user_id}`,
          created_at: nowIso,
          severity: myIncomplete.dayNumber >= 5 ? 'WARNING' : 'INFO',
          alert_type: 'ESSENTIAL_DATA_ACTION_DUE',
          doc_type: 'ESSENTIAL_DATA',
          target_roles: [myIncomplete.role],
          message: `ESSENTIAL DATA PENDING (Day ${myIncomplete.dayNumber} of 7 • ${myIncomplete.daysRemaining}d left): Complete ${myIncomplete.missingLabels.join(', ')}.`,
        });
      }
    }
    const supFinal2d = incomplete.filter((r) => r.status === 'MANAGER_DIRECTED_SUP_2D');
    if (supFinal2d.length > 0 && areasMod.userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'SUPERADMIN'])) {
      alerts.push({
        alert_id: 'dyn-ed-sup-final2d',
        created_at: supFinal2d[0].mgr_sent_to_sup_at || nowIso,
        severity: 'CRITICAL',
        alert_type: 'ESSENTIAL_DATA_FINAL_2D',
        doc_type: 'ESSENTIAL_DATA',
        target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'SUPERADMIN'],
        message: `2-DAY COMPLETION DIRECTIVE (Manager → Supervisor + Staff): Monitor & close pending essential data for ${supFinal2d.map((r) => `${r.full_name} (${r.missingLabels.join(', ')})`).slice(0, 2).join('; ')} by ${supFinal2d[0].mgr_sup_due_date || '2d'}.`,
      });
    }
  }
  return alerts;
}

function getLiveSessionMetaSafe(expectedUserId) {
  let meta = null;
  try {
    meta = JSON.parse(localStorage.getItem('vitaran_live_session_meta') || 'null');
  } catch {
    meta = null;
  }
  if (
    !meta ||
    typeof meta !== 'object' ||
    meta.userId !== expectedUserId ||
    !Number.isFinite(meta.loginAt) ||
    !Number.isFinite(meta.lastActivityAt)
  ) {
    return null;
  }
  return meta;
}

async function checkLiveAccessStatusFailClosed() {
  try {
    const { data, error } = await supabase.rpc('get_my_access_status');
    if (error || !data || data.is_active !== true || data.role_disabled === true || data.account_locked === true) {
      return { ok: false, status: data || null };
    }
    return { ok: true, status: data };
  } catch {
    return { ok: false, status: null };
  }
}

const LOCKED_ACCOUNT_ERR =
  'Account locked after 3 failed login attempts today. Contact Manager or Agency Head to unlock and reset your password.';

/**
 * Automatically routes operational expenditures (driver fuel, vehicle repair bills,
 * plant unloading labour) into Accounts verification (`PENDING_ACCOUNTS`) without
 * double-counting items already corroborated from the ₹5k Cash Advance register.
 */
async function routeExpenditureToAccounts({
  db = null,
  user,
  expense_date,
  category = 'VEHICLE_PETTY',
  description,
  amount_inr,
  bill_voucher_no = '',
  justification = '',
  other_funding_source = 'Auto-routed operational bill',
  source_ref_type,
  source_ref_id,
  auto_routed_from_stock = false,
}) {
  const amt = Number(Number(amount_inr || 0).toFixed(2));
  if (!(amt > 0)) return null;
  const nowIso = new Date().toISOString();
  const cleanDate = String(expense_date || getIstToday()).slice(0, 10);
  const cleanDesc = String(description || 'Operational Expenditure').trim().slice(0, 300);
  const cleanVch = String(bill_voucher_no || '').trim().slice(0, 60);
  const cleanJust = String(justification || '').trim().slice(0, 300);
  const cleanSrc = String(other_funding_source || 'Auto-routed operational bill').trim().slice(0, 120);

  if (IS_DEMO_MODE && db) {
    if (!Array.isArray(db.agencyExpenses)) db.agencyExpenses = [];
    const rec = {
      expense_id: `exp-auto-${Date.now()}-${cryptoRandomTokenHex(2)}`,
      expense_date: cleanDate,
      category,
      description: cleanDesc.length >= 4 ? cleanDesc : `${cleanDesc} Log`,
      amount_inr: amt,
      bill_voucher_no: cleanVch,
      justification: cleanJust,
      funding_source_type: 'OTHER',
      other_funding_source: cleanSrc,
      paid_from_cash_advance: false,
      advance_drawal_id: null,
      auto_routed_from_stock: Boolean(auto_routed_from_stock),
      source_ref_type: source_ref_type || 'OP_LOG',
      source_ref_id: source_ref_id || null,
      status: 'PENDING_ACCOUNTS',
      logged_by: user.user_id,
      logged_by_name: user.full_name,
      logged_by_role: user.role,
      accounts_verified_by: null,
      accounts_verified_name: null,
      accounts_verified_at: null,
      accounts_remarks: '',
      manager_forwarded_by: null,
      manager_forwarded_name: null,
      manager_forwarded_at: null,
      manager_forward_remarks: '',
      head_decision: null,
      head_sanction_no: '',
      head_remarks: '',
      head_action_by: null,
      head_action_name: null,
      head_action_at: null,
      rejected_by: null,
      rejected_by_name: null,
      rejected_reason: '',
      rejected_at: null,
      created_at: nowIso,
    };
    db.agencyExpenses.unshift(rec);
    appendDemoAudit(db, user, 'EXPENSE_AUTO_ROUTED_ACCOUNTS', {
      source_ref_type,
      source_ref_id,
      amount_inr: amt,
      category,
    });
    return rec;
  }

  const { data, error } = await supabase
    .from('agency_expenses')
    .insert({
      expense_date: cleanDate,
      category,
      description: cleanDesc.length >= 4 ? cleanDesc : `${cleanDesc} Log`,
      amount_inr: amt,
      bill_voucher_no: cleanVch,
      justification: cleanJust,
      funding_source_type: 'OTHER',
      other_funding_source: cleanSrc,
      paid_from_cash_advance: false,
      auto_routed_from_stock: Boolean(auto_routed_from_stock),
      source_ref_type: source_ref_type || 'OP_LOG',
      source_ref_id: source_ref_id || null,
    })
    .select()
    .single();
  if (error) throw error;
  await insertLiveAudit(user, 'EXPENSE_AUTO_ROUTED_ACCOUNTS', {
    expense_id: data.expense_id,
    source_ref_type,
    source_ref_id,
    amount_inr: amt,
    category,
  });
  return data;
}

export const api = {
  isDemoMode: () => IS_DEMO_MODE,
  hasConfigError: () => ENV_CONFIG_ERROR,

  resetDemo: () => {
    if (!IS_DEMO_MODE) return;
    resetDemoDb();
    localStorage.removeItem(SESSION_KEY);
    Object.keys(sessionStorage).forEach((k) => {
      if (k.startsWith('vitaran_')) sessionStorage.removeItem(k);
    });
  },

  // ---------------------------------------------------------------------------
  // AUTHENTICATION (10-Digit Mobile + Password, Hash-Backed Demo, Hardened Live)
  // ---------------------------------------------------------------------------
  async loginWithMobilePin(mobileNo, pin) {
    assertNoConfigError();
    const cleanMob = String(mobileNo || '').trim();
    const cleanPin = String(pin || '').trim();
    if (!/^[6-9][0-9]{9}$/.test(cleanMob)) {
      throw new Error('Enter a valid 10-digit Indian mobile number.');
    }
    if (cleanPin.length < 6) {
      throw new Error('Enter a valid password.');
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const today = getIstToday();
      const matchingUsers = db.staff.filter((s) => s.mobile_no === cleanMob);
      const lockedAcc = matchingUsers.find((s) => s.account_locked_at && matchingUsers.length === 1);
      if (lockedAcc) {
        appendDemoAudit(db, lockedAcc, 'LOGIN_BLOCKED_INACTIVE', { reason: '3_FAILED_LOGINS_LOCK' });
        saveDb(db);
        throw new Error(LOCKED_ACCOUNT_ERR);
      }

      const orderedCandidates = [...matchingUsers].sort((a, b) => {
        if (a.role === 'AGENCY_HEAD' && b.role !== 'AGENCY_HEAD') return -1;
        if (b.role === 'AGENCY_HEAD' && a.role !== 'AGENCY_HEAD') return 1;
        return Number(a.role_rank ?? 9) - Number(b.role_rank ?? 9);
      });
      let user = null;
      for (const cand of orderedCandidates) {
        if (cand.account_locked_at) continue;
        if (await verifyDemoPassword(cand, cleanPin)) {
          user = cand;
          break;
        }
      }
      if (!user) {
        const failTarget = orderedCandidates.find((s) => s.is_active && !s.account_locked_at) || matchingUsers[0];
        if (failTarget && failTarget.is_active && !failTarget.account_locked_at) {
          const prevCount = failTarget.failed_login_date === today ? Number(failTarget.failed_login_count || 0) : 0;
          const nextCount = prevCount + 1;
          failTarget.failed_login_date = today;
          failTarget.failed_login_count = nextCount;
          appendDemoAudit(db, failTarget, 'LOGIN_FAILED', { device: getDeviceId(), attempt_today: nextCount });
          if (nextCount >= 3) {
            failTarget.account_locked_at = new Date().toISOString();
            failTarget.account_lock_reason = `3 failed login attempts on ${today}`;
            appendDemoAudit(db, failTarget, 'ACCOUNT_LOCKED_3_FAILURES', { device: getDeviceId(), ist_date: today });
            saveDb(db);
            throw new Error(LOCKED_ACCOUNT_ERR);
          }
          saveDb(db);
        }
        throw new Error('Invalid Mobile Number or Password.');
      }

      user.failed_login_count = 0;
      user.failed_login_date = null;
      const disabledRoles = db.config?.disabledRoles || [];
      const activeRoles = getUserActiveRoles(user).filter((r) => r === 'SUPERADMIN' || !disabledRoles.includes(r));
      if (!activeRoles.length) {
        appendDemoAudit(db, user, 'LOGIN_BLOCKED_INACTIVE', { reason: `Role ${user.role} suspended` });
        saveDb(db);
        throw new Error(`ACCESS SUSPENDED: Role "${ROLE_META[user.role]?.label || user.role}" is currently disabled by system policy.`);
      }
      if (!user.is_active) {
        appendDemoAudit(db, user, 'LOGIN_BLOCKED_INACTIVE', { reason: user.archive_reason || 'Account deactivated' });
        saveDb(db);
        throw new Error('ACCESS DENIED: Your account has been disabled or archived. Contact Agency Head.');
      }
      user.last_login_at = new Date().toISOString();
      user.last_login_device = getDeviceId();
      setDemoSessionMeta(user.user_id);
      appendDemoAudit(db, user, 'LOGIN', { device: getDeviceId(), active_roles: activeRoles });
      saveDb(db);
      const sanitized = sanitizeStaffRecord(user);
      const linked = db.staff
        .filter((s) => s.is_active && !s.account_locked_at && s.mobile_no === user.mobile_no && s.user_id !== user.user_id && ['SUPERADMIN', 'AGENCY_HEAD'].includes(user.role) && ['SUPERADMIN', 'AGENCY_HEAD'].includes(s.role))
        .map((s) => ({ user_id: s.user_id, full_name: s.full_name, role: s.role, mobile_no: s.mobile_no }));
      if (linked.length) {
        sanitized._linkedAccounts = [
          { user_id: sanitized.user_id, full_name: sanitized.full_name, role: sanitized.role, mobile_no: sanitized.mobile_no },
          ...linked,
        ];
      }
      return sanitized;
    }

    const email = `${cleanMob}@vitaran.internal`;
    const { data, error } = await supabase.auth.signInWithPassword({ email, password: cleanPin });
    if (error || !data?.user) {
      let rpcMsg = '';
      try {
        const { data: lockRes } = await supabase.rpc('record_failed_login_attempt', {
          p_mobile: cleanMob,
          p_device: getDeviceId(),
        });
        if (lockRes?.locked && lockRes?.message) {
          rpcMsg = lockRes.message;
        }
      } catch {
        // fail closed with generic error
      }
      if (rpcMsg) throw new Error(rpcMsg);
      throw new Error(sanitizeLiveAuthError(error));
    }

    const { data: profile, error: profErr } = await supabase
      .from('staff_profiles')
      .select('*')
      .eq('user_id', data.user.id)
      .single();

    if (profErr || !profile) {
      await supabase.auth.signOut();
      throw new Error('Staff profile not found. Contact Agency Head.');
    }

    const access = await checkLiveAccessStatusFailClosed();
    if (!access.ok) {
      try {
        await supabase.rpc('log_blocked_inactive_login', { p_device: getDeviceId() });
      } catch {
        // best-effort audit
      }
      try {
        await supabase.auth.signOut();
      } catch {
        // ignore signOut failure
      }
      cleanLiveSessionStorage();
      if (access.status?.account_locked) {
        throw new Error(LOCKED_ACCOUNT_ERR);
      }
      if (access.status?.role_disabled) {
        throw new Error(`ACCESS SUSPENDED: Role "${ROLE_META[profile.role]?.label || profile.role}" is currently disabled by system policy.`);
      }
      throw new Error('ACCESS DENIED: Your account is marked INACTIVE / ARCHIVED by Manager or Agency Head.');
    }

    try {
      await supabase.rpc('clear_my_failed_logins');
    } catch {
      // non-fatal reset of failed counter
    }

    const liveSessionToken = `sess-${Date.now()}-${cryptoRandomTokenHex(6)}`;
    localStorage.setItem(
      'vitaran_live_session_meta',
      JSON.stringify({ userId: profile.user_id, sessionToken: liveSessionToken, loginAt: Date.now(), lastActivityAt: Date.now() })
    );
    _liveSessLastCheckedAt = Date.now();
    _liveSessCheckedToken = liveSessionToken;
    try {
      await supabase.rpc('register_user_session', { p_session_token: liveSessionToken, p_device: getDeviceId() });
    } catch {
      // Non-blocking if RPC absent in older local snapshot
    }

    await supabase
      .from('staff_profiles')
      .update({ last_login_at: new Date().toISOString(), last_login_device: getDeviceId() })
      .eq('user_id', profile.user_id);

    await insertLiveAudit(profile, 'LOGIN', { device: getDeviceId() });
    return sanitizeStaffRecord({
      ...profile,
      active_roles: access.status?.active_roles || profile.active_roles || [profile.role],
      assigned_roles: access.status?.assigned_roles || profile.assigned_roles || [profile.role],
      pay_role: access.status?.pay_role || profile.pay_role || profile.role,
      role: access.status?.role || profile.role,
      role_rank: access.status?.role_rank ?? profile.role_rank,
    });
  },

  async requestFreeOtp(mobileNoOrEmail) {
    assertNoConfigError();
    const clean = String(mobileNoOrEmail || '').trim();
    if (!clean) throw new Error('Enter your registered 10-digit mobile number or email.');
    const isValidMob = /^[6-9][0-9]{9}$/.test(clean);
    const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
    if (!isValidMob && !isValidEmail) {
      throw new Error('Enter a valid 10-digit Indian mobile number or email address.');
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!db.otpRateLimits) db.otpRateLimits = {};
      const now = Date.now();
      const rl = db.otpRateLimits[clean] || { reqTimes: [], lockedUntil: 0 };
      if (rl.lockedUntil && now < rl.lockedUntil) {
        throw new Error('Too many OTP requests. Please wait a few minutes before requesting another OTP.');
      }
      rl.reqTimes = (rl.reqTimes || []).filter((t) => now - t < 10 * 60000);
      if (rl.reqTimes.length >= 5) {
        rl.lockedUntil = now + 10 * 60000;
        db.otpRateLimits[clean] = rl;
        saveDb(db);
        throw new Error('OTP request rate limit reached. Try again after 10 minutes.');
      }
      rl.reqTimes.push(now);
      db.otpRateLimits[clean] = rl;

      const user = db.staff.find((s) => s.mobile_no === clean || (s.email && s.email === clean));
      const disabledRoles = db.config?.disabledRoles || [];
      const activeRoles = user ? getUserActiveRoles(user) : [];
      if (!user || !user.is_active || (!activeRoles.includes('SUPERADMIN') && activeRoles.every((r) => disabledRoles.includes(r)))) {
        if (user && !user.is_active) {
          appendDemoAudit(db, user, 'LOGIN_BLOCKED_INACTIVE', { method: 'OTP' });
        }
        saveDb(db);
        return {
          sent: true,
          target: clean,
          message: 'If an eligible active account matches, a 6-digit OTP has been issued (valid 5 min).',
        };
      }

      const code = cryptoRandomDigits(6);
      db.otpTokens[user.mobile_no] = { code, expiresAt: now + 5 * 60000, attempts: 0 };
      saveDb(db);
      return {
        sent: true,
        target: user.mobile_no,
        demoOtpCode: code,
        message: `Free 6-digit OTP generated (valid 5 min). In Demo Sandbox your code is ${code}.`,
      };
    }

    const emailTarget = clean.includes('@') ? clean : `${clean}@vitaran.internal`;
    const { error } = await supabase.auth.signInWithOtp({ email: emailTarget, options: { shouldCreateUser: false } });
    if (error) {
      // Non-enumerating failure on invalid/absent target
      if (String(error.message || '').toLowerCase().includes('rate')) {
        throw new Error('Too many OTP requests. Please wait before trying again.');
      }
    }
    return {
      sent: true,
      target: clean,
      message: 'If an active account matches, a 6-digit verification OTP has been dispatched (valid 5 min).',
    };
  },

  async verifyFreeOtp(mobileNoOrEmail, otpCode) {
    assertNoConfigError();
    const clean = String(mobileNoOrEmail || '').trim();
    const code = String(otpCode || '').trim();
    if (!/^[0-9]{6}$/.test(code)) throw new Error('Enter the 6-digit OTP.');

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const user = db.staff.find((s) => s.mobile_no === clean || (s.email && s.email === clean));
      const tok = user ? db.otpTokens[user.mobile_no] : null;
      if (!user || !tok || Date.now() > tok.expiresAt) {
        throw new Error('Invalid or expired OTP. Request a new OTP.');
      }
      if (Number(tok.attempts || 0) >= 5) {
        delete db.otpTokens[user.mobile_no];
        saveDb(db);
        throw new Error('Too many incorrect OTP attempts. Request a new OTP.');
      }
      if (!constantTimeEqual(tok.code, code)) {
        tok.attempts = Number(tok.attempts || 0) + 1;
        if (tok.attempts >= 5) delete db.otpTokens[user.mobile_no];
        saveDb(db);
        throw new Error('Invalid or expired OTP.');
      }
      if (user.account_locked_at) {
        delete db.otpTokens[user.mobile_no];
        saveDb(db);
        throw new Error(LOCKED_ACCOUNT_ERR);
      }
      if (user.last_password_reset_at) {
        const lastMs = new Date(user.last_password_reset_at).getTime();
        if (Number.isFinite(lastMs) && Date.now() - lastMs < WEEK_MS) {
          throw new Error('Weekly Reset Limit Reached: Only 1 password reset per person per week is allowed.');
        }
      }
      const userActive = getUserActiveRoles(user);
      if (!userActive.includes('SUPERADMIN') && userActive.every((r) => (db.config?.disabledRoles || []).includes(r))) {
        delete db.otpTokens[user.mobile_no];
        saveDb(db);
        throw new Error(`ACCESS SUSPENDED: Role "${ROLE_META[user.role]?.label || user.role}" is disabled.`);
      }
      if (!user.is_active) {
        delete db.otpTokens[user.mobile_no];
        saveDb(db);
        throw new Error('ACCESS DENIED: Account is inactive.');
      }
      delete db.otpTokens[user.mobile_no];
      user.last_login_at = new Date().toISOString();
      user.last_login_device = getDeviceId();
      setDemoSessionMeta(user.user_id);
      appendDemoAudit(db, user, 'OTP_LOGIN', { device: getDeviceId() });
      saveDb(db);
      return sanitizeStaffRecord(user);
    }

    const emailTarget = clean.includes('@') ? clean : `${clean}@vitaran.internal`;
    const { data, error } = await supabase.auth.verifyOtp({ email: emailTarget, token: code, type: 'email' });
    if (error || !data?.user) throw new Error('Invalid or expired OTP.');

    const { data: profile } = await supabase.from('staff_profiles').select('*').eq('user_id', data.user.id).single();
    const access = await checkLiveAccessStatusFailClosed();
    if (!profile || !access.ok) {
      try {
        await supabase.rpc('log_blocked_inactive_login', { p_device: getDeviceId() });
      } catch {
        // best-effort audit
      }
      try {
        await supabase.auth.signOut();
      } catch {
        // ignore signOut failure
      }
      cleanLiveSessionStorage();
      throw new Error('ACCESS DENIED: Account is inactive, archived, or role suspended.');
    }

    const liveSessionToken = `sess-${Date.now()}-${cryptoRandomTokenHex(6)}`;
    localStorage.setItem(
      'vitaran_live_session_meta',
      JSON.stringify({ userId: profile.user_id, sessionToken: liveSessionToken, loginAt: Date.now(), lastActivityAt: Date.now() })
    );
    _liveSessLastCheckedAt = Date.now();
    _liveSessCheckedToken = liveSessionToken;
    try {
      await supabase.rpc('register_user_session', { p_session_token: liveSessionToken, p_device: getDeviceId() });
    } catch {
      // Non-blocking if RPC absent in older local snapshot
    }
    await insertLiveAudit(profile, 'OTP_LOGIN', { device: getDeviceId() });
    return sanitizeStaffRecord({
      ...profile,
      active_roles: access.status?.active_roles || profile.active_roles || [profile.role],
      assigned_roles: access.status?.assigned_roles || profile.assigned_roles || [profile.role],
      pay_role: access.status?.pay_role || profile.pay_role || profile.role,
      role: access.status?.role || profile.role,
      role_rank: access.status?.role_rank ?? profile.role_rank,
    });
  },

  async getSessionStatus() {
    if (ENV_CONFIG_ERROR) {
      return { maxHrs: 12, idleMins: 30, idleRemainingMins: 0, maxRemainingHours: '0.0' };
    }
    const cfg = await this.getConfig();
    const maxHrs = Number(cfg.antiFraud?.sessionMaxHours || 12);
    const idleMins = Number(cfg.antiFraud?.idleTimeoutMins || 30);
    let meta = null;
    if (IS_DEMO_MODE) {
      meta = getDemoSessionMeta();
    } else {
      const { data: { session } } = await supabase.auth.getSession();
      meta = session?.user ? getLiveSessionMetaSafe(session.user.id) : null;
    }
    if (!meta) return { maxHrs, idleMins, idleRemainingMins: idleMins, maxRemainingHours: maxHrs };
    const now = Date.now();
    const idleRemainingMins = Math.max(0, Math.round((idleMins * 60000 - (now - meta.lastActivityAt)) / 60000));
    const maxRemainingHours = Math.max(0, (maxHrs * 3600000 - (now - meta.loginAt)) / 3600000).toFixed(1);
    return { maxHrs, idleMins, idleRemainingMins, maxRemainingHours };
  },

  async getCurrentUser(opts = {}) {
    if (ENV_CONFIG_ERROR) return null;
    if (IS_DEMO_MODE) {
      return getDemoSessionUser();
    }
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) {
      localStorage.removeItem('vitaran_live_session_meta');
      return null;
    }
    const access = await checkLiveAccessStatusFailClosed();
    if (!access.ok) {
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        // ignore signOut error
      }
      localStorage.removeItem('vitaran_live_session_meta');
      return null;
    }
    const cfg = await this.getConfig();
    const maxHrs = Number(cfg.antiFraud?.sessionMaxHours || 12);
    const idleMins = Number(cfg.antiFraud?.idleTimeoutMins || 30);
    const meta = getLiveSessionMetaSafe(session.user.id);
    const now = Date.now();
    if (!meta || now - meta.loginAt > maxHrs * 3600000 || now - meta.lastActivityAt > idleMins * 60000) {
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        // ignore signOut error
      }
      localStorage.removeItem('vitaran_live_session_meta');
      return null;
    }
    if (meta.sessionToken && (opts?.forceSessionCheck || _liveSessCheckedToken !== meta.sessionToken || now - _liveSessLastCheckedAt > 15000)) {
      try {
        const { data: validSess, error: vErr } = await supabase.rpc('validate_user_session', { p_session_token: meta.sessionToken });
        if (!vErr && validSess === false) {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
          cleanLiveSessionStorage();
          _liveSessCheckedToken = '';
          return null;
        }
        if (!vErr) {
          _liveSessLastCheckedAt = now;
          _liveSessCheckedToken = meta.sessionToken;
        }
      } catch {
        // ignore transient network check error
      }
    }
    localStorage.setItem(
      'vitaran_live_session_meta',
      JSON.stringify({ userId: session.user.id, sessionToken: meta.sessionToken || null, loginAt: meta.loginAt, lastActivityAt: now })
    );

    const { data: profile } = await supabase
      .from('staff_profiles')
      .select('*')
      .eq('user_id', session.user.id)
      .single();
    if (!profile || !profile.is_active) {
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        // ignore signOut error
      }
      localStorage.removeItem('vitaran_live_session_meta');
      return null;
    }
    return sanitizeStaffRecord({
      ...profile,
      active_roles: access.status?.active_roles || profile.active_roles || [profile.role],
      assigned_roles: access.status?.assigned_roles || profile.assigned_roles || [profile.role],
      pay_role: access.status?.pay_role || profile.pay_role || profile.role,
      role: access.status?.role || profile.role,
      role_rank: access.status?.role_rank ?? profile.role_rank,
    });
  },

  async changeOwnPassword(currentPassword, newPassword) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertActive(user);
    const cur = String(currentPassword || '').trim();
    const next = String(newPassword || '').trim();
    const skipOldCheck = Boolean(user.must_change_password) && !cur;
    if (!cur && !skipOldCheck) throw new Error('Enter your current password.');
    let configuredDefault = DEFAULT_RESET_PASSWORD;
    if (IS_DEMO_MODE) {
      const dbSnap = loadDb();
      configuredDefault = String(dbSnap.config?.defaultResetPassword || DEFAULT_RESET_PASSWORD).trim() || DEFAULT_RESET_PASSWORD;
    } else {
      const { data: rawCfgRow } = await supabase
        .from('agency_config')
        .select('config_json')
        .eq('config_key', 'main')
        .maybeSingle();
      configuredDefault = String(rawCfgRow?.config_json?.defaultResetPassword || DEFAULT_RESET_PASSWORD).trim() || DEFAULT_RESET_PASSWORD;
    }
    if (next === configuredDefault || next === DEFAULT_RESET_PASSWORD) {
      throw new Error('Choose a personal strong password (cannot keep the default reset password).');
    }
    const check = validateStrongPassword(next, user.mobile_no);
    if (!check.valid) throw new Error(check.error);

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const target = db.staff.find((s) => s.user_id === user.user_id);
      if (!target) throw new Error('User record not found.');
      if (!skipOldCheck && !(await verifyDemoPassword(target, cur))) {
        throw new Error('Current password is incorrect.');
      }
      await setDemoPassword(target, next);
      target.must_change_password = false;
      appendDemoAudit(db, user, 'PASSWORD_CHANGED_FIRST_LOGIN', { role: user.role, forced_without_old: skipOldCheck });
      saveDb(db);
      return sanitizeStaffRecord(target);
    }

    if (!skipOldCheck) {
      const email = `${user.mobile_no}@vitaran.internal`;
      const { error: verifyErr } = await supabase.auth.signInWithPassword({ email, password: cur });
      if (verifyErr) throw new Error('Current password is incorrect.');
    }
    const { error: updErr } = await supabase.auth.updateUser({ password: next });
    if (updErr) throw new Error(updErr.message);
    const { data, error } = await supabase
      .from('staff_profiles')
      .update({ must_change_password: false })
      .eq('user_id', user.user_id)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(data, 'PASSWORD_CHANGED_FIRST_LOGIN', { role: data.role, forced_without_old: skipOldCheck });
    return sanitizeStaffRecord(data);
  },

  async requestNewMobileOtp(newMobileNo) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    const cleanNew = String(newMobileNo || '').trim();
    if (!/^[6-9][0-9]{9}$/.test(cleanNew)) {
      throw new Error('Enter a valid 10-digit Indian mobile number (starting with 6–9).');
    }
    if (cleanNew === user.mobile_no) {
      throw new Error('New mobile number must be different from your current mobile number.');
    }
    if (!IS_DEMO_MODE) {
      throw new Error('Live Mode Security Policy: Self-service mobile number updates require Agency Head / Manager verification via the Staff Lifecycle Console so authentication credentials stay synchronized.');
    }

    const db = loadDb();
    const conflict = db.staff.find(
      (s) => s.user_id !== user.user_id && s.mobile_no === cleanNew && !(['SUPERADMIN', 'AGENCY_HEAD'].includes(s.role) && ['SUPERADMIN', 'AGENCY_HEAD'].includes(user.role) && s.role !== user.role)
    );
    if (conflict) {
      throw new Error(`PHONE CLASH: ${cleanNew} is already registered to ${conflict.full_name}. Enter a unique number.`);
    }
    const code = cryptoRandomDigits(6);
    db.otpTokens[`NEWMOB_${user.user_id}_${cleanNew}`] = { code, expiresAt: Date.now() + 5 * 60000, attempts: 0 };
    saveDb(db);
    return {
      sent: true,
      target: cleanNew,
      demoOtpCode: code,
      message: `6-digit OTP sent to new number ${cleanNew} (Sandbox code: ${code}).`,
    };
  },

  async verifyNewMobileOtp(newMobileNo, otpCode) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    const cleanNew = String(newMobileNo || '').trim();
    const code = String(otpCode || '').trim();
    if (!/^[6-9][0-9]{9}$/.test(cleanNew)) throw new Error('Enter valid new 10-digit mobile number.');
    if (!/^[0-9]{6}$/.test(code)) throw new Error('Enter the 6-digit OTP received on the new mobile number.');

    if (!IS_DEMO_MODE) {
      throw new Error('Live Mode Security Policy: Self-service mobile number updates require Agency Head / Manager verification via the Staff Lifecycle Console.');
    }

    const db = loadDb();
    const conflict = db.staff.find(
      (s) => s.user_id !== user.user_id && s.mobile_no === cleanNew && !(['SUPERADMIN', 'AGENCY_HEAD'].includes(s.role) && ['SUPERADMIN', 'AGENCY_HEAD'].includes(user.role) && s.role !== user.role)
    );
    if (conflict) {
      throw new Error(`PHONE CLASH: ${cleanNew} is already registered to ${conflict.full_name}.`);
    }
    const tokKey = `NEWMOB_${user.user_id}_${cleanNew}`;
    const tok = db.otpTokens[tokKey];
    if (!tok || Date.now() > tok.expiresAt) {
      throw new Error('OTP expired or not requested for this new mobile number.');
    }
    if (Number(tok.attempts || 0) >= 5) {
      delete db.otpTokens[tokKey];
      saveDb(db);
      throw new Error('Too many incorrect OTP attempts. Request a new OTP.');
    }
    if (!constantTimeEqual(tok.code, code)) {
      tok.attempts = Number(tok.attempts || 0) + 1;
      if (tok.attempts >= 5) delete db.otpTokens[tokKey];
      saveDb(db);
      throw new Error('Incorrect 6-digit OTP.');
    }
    delete db.otpTokens[tokKey];
    const self = db.staff.find((s) => s.user_id === user.user_id);
    if (!self) throw new Error('Profile not found.');
    const oldMob = self.mobile_no;
    self.mobile_no = cleanNew;
    appendDemoAudit(db, self, 'MOBILE_NO_CHANGED_VIA_OTP', { old_mobile: oldMob, new_mobile: cleanNew });
    saveDb(db);
    return sanitizeStaffRecord(self);
  },

  async logout() {
    let user = null;
    try {
      user = await this.getCurrentUser();
    } catch {
      user = null;
    }
    cryptoMod.setActiveDownloadActor(null);
    if (IS_DEMO_MODE) {
      const demoMeta = getDemoSessionMeta();
      if (user) {
        const db = loadDb();
        appendDemoAudit(db, user, 'LOGOUT', {});
        saveDb(db);
      }
      revokeDemoSession(user?.user_id || demoMeta?.userId, demoMeta?.sessionToken);
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem('vitaran_last_mobile');
      Object.keys(sessionStorage).forEach((k) => {
        if (k.startsWith('vitaran_')) sessionStorage.removeItem(k);
      });
      return;
    }
    let liveToken = '';
    try {
      liveToken = JSON.parse(localStorage.getItem('vitaran_live_session_meta') || 'null')?.sessionToken || '';
    } catch {
      liveToken = '';
    }
    if (liveToken) {
      try {
        await supabase.rpc('revoke_user_session', { p_session_token: liveToken });
      } catch {
        // best-effort session revoke
      }
    }
    if (user) {
      try {
        await insertLiveAudit(user, 'LOGOUT', {});
      } catch {
        // best-effort logout audit
      }
    }
    _liveSessCheckedToken = '';
    _liveSessLastCheckedAt = 0;
    cleanLiveSessionStorage();
    if (supabase) {
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        // ignore signOut failure
      }
    }
  },

  async checkActiveSessionSilent() {
    if (ENV_CONFIG_ERROR) return false;
    try {
      const cur = await this.getCurrentUser({ forceSessionCheck: true });
      return Boolean(cur);
    } catch {
      return true;
    }
  },

  // ---------------------------------------------------------------------------
  // AGENCY CONFIG & Agency Head EDITABLE TEMPLATES
  // ---------------------------------------------------------------------------
  async getConfig(callerUser = null) {
    if (ENV_CONFIG_ERROR) return maskConfigForCaller({ ...DEFAULT_AGENCY_CONFIG, version_no: 1, pending_manager_ack: false }, callerUser);
    if (IS_DEMO_MODE) {
      return maskConfigForCaller(loadDb().config, callerUser);
    }
    const { data } = await supabase.from('agency_config').select('*').eq('config_key', 'main').maybeSingle();
    if (!data) return maskConfigForCaller({ ...DEFAULT_AGENCY_CONFIG, version_no: 1, pending_manager_ack: false }, callerUser);
    const merged = { ...DEFAULT_AGENCY_CONFIG, ...(data.config_json || {}), ...data };
    return maskConfigForCaller(merged, callerUser);
  },

  async getPublicAgencyBranding() {
    const fallback = {
      agencyName: 'Vitaran LPG Agency',
      shortCode: 'VITARAN',
      distributorType: 'LPG Distributorship',
      selectedLogo: 'concept-1',
      setupCompleted: false,
    };
    if (ENV_CONFIG_ERROR) return fallback;
    if (IS_DEMO_MODE) {
      const cfg = loadDb().config || {};
      return {
        agencyName: String(cfg.agencyName || '').trim() || fallback.agencyName,
        shortCode: String(cfg.shortCode || '').trim() || fallback.shortCode,
        distributorType: String(cfg.distributorType || '').trim() || fallback.distributorType,
        selectedLogo: VALID_LOGO_IDS.includes(cfg.selectedLogo) ? cfg.selectedLogo : 'concept-1',
        setupCompleted: cfg.setupCompleted === true,
      };
    }
    try {
      const { data, error } = await supabase.rpc('get_public_agency_branding');
      if (error || !data || typeof data !== 'object') return fallback;
      return {
        agencyName: String(data.agencyName || '').trim() || fallback.agencyName,
        shortCode: String(data.shortCode || '').trim() || fallback.shortCode,
        distributorType: String(data.distributorType || '').trim() || fallback.distributorType,
        selectedLogo: VALID_LOGO_IDS.includes(data.selectedLogo) ? data.selectedLogo : 'concept-1',
        setupCompleted: Boolean(data.setupCompleted),
      };
    } catch {
      return fallback;
    }
  },

  async completeFirstDeploySetup(payload = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    if (!isSuperadmin(user)) {
      throw new Error('Forbidden: Only Platform Admin (SUPERADMIN) can complete first-deploy setup.');
    }
    if (!payload || typeof payload !== 'object') {
      throw new Error('First-deploy setup payload must be an object.');
    }
    const agencyName = String(payload.agencyName || '').trim();
    if (!agencyName) {
      throw new Error('Agency Name is required to complete setup.');
    }
    const shortCode = String(payload.shortCode || '').trim().toUpperCase().slice(0, 16);
    const selectedLogo = VALID_LOGO_IDS.includes(payload.selectedLogo) ? payload.selectedLogo : 'concept-1';
    const completedAt = new Date().toISOString();
    const safePatch = {
      agencyName,
      shortCode: shortCode || 'VITARAN',
      distributorType: String(payload.distributorType || 'LPG Distributorship').trim(),
      sapCode: String(payload.sapCode || '').trim(),
      address: String(payload.address || '').trim(),
      bottlingPlantName: String(payload.bottlingPlantName || '').trim(),
      emergencyHelpline: String(payload.emergencyHelpline || '1906').trim() || '1906',
      activeConsumers: Math.max(0, Number(payload.activeConsumers || 0) || 0),
      fieldOfficerEmail: String(payload.fieldOfficerEmail || '').trim(),
      eodArchiveEmail: String(payload.eodArchiveEmail || '').trim(),
      eodArchiveCcEmail: String(payload.eodArchiveCcEmail || '').trim(),
      eodArchiveFolder: String(payload.eodArchiveFolder || '').trim(),
      externalHddLabel: String(payload.externalHddLabel || '').trim(),
      selectedLogo,
      zoneLabels:
        payload.zoneLabels && typeof payload.zoneLabels === 'object'
          ? {
              EAST: String(payload.zoneLabels.EAST || 'Zone A').trim() || 'Zone A',
              WEST: String(payload.zoneLabels.WEST || 'Zone B').trim() || 'Zone B',
            }
          : { EAST: 'Zone A', WEST: 'Zone B' },
      setupCompleted: true,
      setupCompletedAt: completedAt,
    };
    if (Array.isArray(payload.areas)) {
      safePatch.areas = payload.areas
        .map((a, idx) => ({
          code: Number(a?.code) || idx + 1,
          zone: String(a?.zone || 'EAST').trim().toUpperCase() === 'WEST' ? 'WEST' : 'EAST',
          name: String(a?.name || '').trim(),
        }))
        .filter((a) => a.name);
    }
    if (payload.rspRates && typeof payload.rspRates === 'object') {
      safePatch.rspRates = {
        kg14: Number(payload.rspRates.kg14) || DEFAULT_AGENCY_CONFIG.rspRates.kg14,
        kg19: Number(payload.rspRates.kg19) || DEFAULT_AGENCY_CONFIG.rspRates.kg19,
        kg5: Number(payload.rspRates.kg5) || DEFAULT_AGENCY_CONFIG.rspRates.kg5,
        pr: Number(payload.rspRates.pr) || DEFAULT_AGENCY_CONFIG.rspRates.pr,
        hose: Number(payload.rspRates.hose) || DEFAULT_AGENCY_CONFIG.rspRates.hose,
      };
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.config = maskConfigForCaller(
        {
          ...db.config,
          ...safePatch,
          version_no: (db.config.version_no || 1) + 1,
          updated_by: user.user_id,
          updated_by_name: user.full_name,
          updated_at: completedAt,
        },
        { role: 'SUPERADMIN' }
      );
      appendDemoAudit(db, user, 'FIRST_DEPLOY_SETUP_COMPLETED', {
        agencyName: safePatch.agencyName,
        shortCode: safePatch.shortCode,
        selectedLogo: safePatch.selectedLogo,
        setupCompletedAt: completedAt,
      });
      saveDb(db);
      return maskConfigForCaller(db.config, user);
    }

    const { data, error } = await supabase.rpc('complete_first_deploy_setup', { p_payload: safePatch });
    if (error) throw error;
    return maskConfigForCaller({ ...DEFAULT_AGENCY_CONFIG, ...(data || {}) }, user);
  },

  async updateConfig(newConfigJson) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cfg = await this.getConfig(user);
    await assertOpsWrite(user, cfg);
    if (!isSuperadmin(user) && (isExecViewer(user) || !userHasRole(user, ['AGENCY_HEAD']))) {
      throw new Error('Access Restricted: Only Agency Head or System Administration can modify Agency Config.');
    }

    if (newConfigJson.selectedLogo !== undefined && !VALID_LOGO_IDS.includes(newConfigJson.selectedLogo)) {
      throw new Error('Invalid Agency Emblem selection.');
    }
    const agencyNameChanged =
      newConfigJson.agencyName !== undefined &&
      String(newConfigJson.agencyName || '').trim() !== String(cfg?.agencyName || '').trim();
    const logoChanged =
      newConfigJson.selectedLogo !== undefined &&
      newConfigJson.selectedLogo !== (cfg?.selectedLogo || 'concept-1');
    if ((agencyNameChanged || logoChanged) && !isSuperadmin(user)) {
      throw new Error('Only Platform Admin (System Admin) can modify Agency Name or Agency Icon/Emblem.');
    }
    if (newConfigJson.rspRates !== undefined) {
      const prevRsp = cfg?.rspRates || {};
      const r = newConfigJson.rspRates || {};
      const rspChanged = ['kg14', 'kg19', 'kg5', 'pr', 'hose'].some(
        (k) => r[k] !== undefined && Number(r[k]) !== Number(prevRsp[k] ?? 0)
      );
      if (rspChanged && !userHasRole(user, ['AGENCY_HEAD'])) {
        throw new Error('Only Agency Head (Agency Head) can modify Indane Cylinder RSP rates.');
      }
      const kg14 = toPosNum(r.kg14, '14.2 kg RSP');
      const kg19 = toPosNum(r.kg19, '19 kg RSP');
      const kg5 = toPosNum(r.kg5, '5 kg RSP');
      const pr = toNonNegNum(r.pr, 'PR Rate');
      const hose = toNonNegNum(r.hose, 'Suraksha Hose Rate');
      if (kg14 > 10000 || kg19 > 10000 || kg5 > 10000 || pr > 10000 || hose > 10000) {
        throw new Error('RSP rates cannot exceed ₹10,000.');
      }
    }
    if (newConfigJson.antiFraud !== undefined) {
      const af = newConfigJson.antiFraud || {};
      if (af.odoGapToleranceKm !== undefined) {
        const tol = toNonNegNum(af.odoGapToleranceKm, 'Odometer gap tolerance');
        if (tol > 50) throw new Error('Odometer gap tolerance must be 0–50 km.');
      }
      if (af.mileageAnomalyPct !== undefined) {
        const pct = Number(af.mileageAnomalyPct);
        if (!Number.isFinite(pct) || pct < 5 || pct > 100) {
          throw new Error('Mileage anomaly threshold must be 5–100%.');
        }
      }
      if (af.sessionMaxHours !== undefined) {
        const hrs = Number(af.sessionMaxHours);
        if (!Number.isFinite(hrs) || hrs < 1 || hrs > 24) {
          throw new Error('Max session duration must be 1–24 hours.');
        }
      }
      if (af.idleTimeoutMins !== undefined) {
        const mins = Number(af.idleTimeoutMins);
        if (!Number.isFinite(mins) || mins < 5 || mins > 240) {
          throw new Error('Idle timeout must be 5–240 minutes.');
        }
      }
    }
    if (newConfigJson.activeConsumers !== undefined) {
      const ac = toNonNegInt(newConfigJson.activeConsumers, 'Active consumers', 1000000);
      if (ac > 1000000) throw new Error('Active consumers count out of valid range.');
    }
    if (newConfigJson.defaultResetPassword !== undefined) {
      if (!isSuperadmin(user)) {
        throw new Error('Only System Administration (Platform Admin) can redefine the Default Reset Password.');
      }
      const cleanDef = String(newConfigJson.defaultResetPassword || '').trim();
      const defChk = validateStrongPassword(cleanDef);
      if (!defChk.valid) {
        throw new Error(`Default Reset Password rejected: ${defChk.error}`);
      }
      newConfigJson = { ...newConfigJson, defaultResetPassword: cleanDef };
    }

    if (!isSuperadmin(user) && userHasRole(user, ['AGENCY_HEAD'])) {
      const touchesBranding =
        newConfigJson.agencyName !== undefined ||
        newConfigJson.sapCode !== undefined ||
        newConfigJson.activeConsumers !== undefined ||
        newConfigJson.selectedLogo !== undefined ||
        newConfigJson.address !== undefined ||
        newConfigJson.fieldOfficerEmail !== undefined;
      if (touchesBranding && !oicHasCap(cfg, user, 'cap_agency_identity_branding')) {
        throw new Error('Policy Restriction: Agency Identity & Branding settings are locked by station governance policy.');
      }
      if (newConfigJson.rspRates !== undefined && !oicHasCap(cfg, user, 'cap_rsp_rates')) {
        throw new Error('Policy Restriction: RSP Pricing rates are locked by station governance policy.');
      }
      if (newConfigJson.antiFraud !== undefined && !oicHasCap(cfg, user, 'cap_antifraud_policy')) {
        throw new Error('Policy Restriction: Anti-Fraud & Session Policy is locked by station governance policy.');
      }
    }

    const ALLOWED_CFG_KEYS = [
      'agencyName',
      'shortCode',
      'distributorType',
      'sapCode',
      'address',
      'bottlingPlantName',
      'emergencyHelpline',
      'activeConsumers',
      'fieldOfficerEmail',
      'eodArchiveEmail',
      'eodArchiveCcEmail',
      'eodArchiveFolder',
      'externalHddLabel',
      'zoneLabels',
      'setupCompleted',
      'setupCompletedAt',
      'selectedLogo',
      'rspRates',
      'antiFraud',
      'preTripChecklist',
      'rejectionReasons',
      'repairPresets',
      ...(isSuperadmin(user) ? ['defaultResetPassword'] : []),
    ];
    const safePatch = {};
    ALLOWED_CFG_KEYS.forEach((k) => {
      if (newConfigJson[k] !== undefined) safePatch[k] = newConfigJson[k];
    });
    if (safePatch.rspRates) {
      safePatch.rspRates = {
        ...cfg.rspRates,
        kg14: Number(safePatch.rspRates.kg14),
        kg19: Number(safePatch.rspRates.kg19),
        kg5: Number(safePatch.rspRates.kg5),
        pr: Number(safePatch.rspRates.pr ?? cfg.rspRates.pr),
        hose: Number(safePatch.rspRates.hose ?? cfg.rspRates.hose),
      };
    }
    if (safePatch.antiFraud) {
      safePatch.antiFraud = {
        ...cfg.antiFraud,
        ...safePatch.antiFraud,
        odoGapToleranceKm: Number(safePatch.antiFraud.odoGapToleranceKm ?? cfg.antiFraud.odoGapToleranceKm ?? 2),
        mileageAnomalyPct: Number(safePatch.antiFraud.mileageAnomalyPct ?? cfg.antiFraud.mileageAnomalyPct ?? 20),
        sessionMaxHours: Number(safePatch.antiFraud.sessionMaxHours ?? cfg.antiFraud.sessionMaxHours ?? 12),
        idleTimeoutMins: Number(safePatch.antiFraud.idleTimeoutMins ?? cfg.antiFraud.idleTimeoutMins ?? 30),
      };
    }

    const actorLabel = isSuperadmin(user) ? 'Station Governance Policy' : user.full_name;
    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.config = maskConfigForCaller(
        {
          ...db.config,
          ...safePatch,
          version_no: (db.config.version_no || 1) + 1,
          updated_by: user.user_id,
          updated_by_name: actorLabel,
          updated_at: new Date().toISOString(),
          pending_manager_ack: true,
        },
        { role: 'SUPERADMIN' }
      );
      appendDemoAudit(db, user, 'CONFIG_UPDATED', { version: db.config.version_no });
      saveDb(db);
      return maskConfigForCaller(db.config, user);
    }

    const { data: rawRow } = await supabase.from('agency_config').select('*').eq('config_key', 'main').maybeSingle();
    const baseJson = { ...DEFAULT_AGENCY_CONFIG, ...(rawRow?.config_json || {}) };
    const mergedCfg = maskConfigForCaller({ ...baseJson, ...safePatch }, { role: 'SUPERADMIN' });
    const nextVer = (rawRow?.version_no || 1) + 1;
    const { error } = await supabase.from('agency_config').upsert({
      config_key: 'main',
      config_json: mergedCfg,
      version_no: nextVer,
      updated_by: user.user_id,
      updated_by_name: actorLabel,
      updated_at: new Date().toISOString(),
      pending_manager_ack: true,
    });
    if (error) throw error;
    await insertLiveAudit(user, 'CONFIG_UPDATED', { version: nextVer });
    return this.getConfig(user);
  },

  async updateOicCapabilities(patch = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cur = await this.getConfig(user);
    await assertOpsWrite(user, cur);
    const curCaps = { ...DEFAULT_HEAD_CAPABILITIES, ...(cur.headCapabilities || {}) };

    if (!isSuperadmin(user) && userHasRole(user, ['AGENCY_HEAD'])) {
      const keys = Object.keys(patch).filter((k) => k !== 'delegate_staff_onboarding_to_mgr_sup');
      if (keys.length > 0) {
        throw new Error('Only System Administration can toggle capability switches.');
      }
      if (!oicHasCap(cur, user, 'cap_staff_lifecycle_admin')) {
        throw new Error('Policy Restriction: Staff lifecycle administration is locked by station governance policy.');
      }
      curCaps.delegate_staff_onboarding_to_mgr_sup = Boolean(patch.delegate_staff_onboarding_to_mgr_sup);
    } else if (isSuperadmin(user)) {
      if (patch.restrictToOpNecessity) {
        Object.keys(DEFAULT_HEAD_CAPABILITIES).forEach((k) => {
          curCaps[k] = false;
        });
      } else if (patch.restoreDefaults) {
        Object.keys(DEFAULT_HEAD_CAPABILITIES).forEach((k) => {
          curCaps[k] = true;
        });
      } else {
        Object.keys(DEFAULT_HEAD_CAPABILITIES).forEach((k) => {
          if (patch[k] !== undefined) curCaps[k] = Boolean(patch[k]);
        });
        if (patch.cap_staff_lifecycle_admin === false && patch.delegate_staff_onboarding_to_mgr_sup === undefined) {
          curCaps.delegate_staff_onboarding_to_mgr_sup = false;
        }
      }
    } else {
      throw new Error('Forbidden: Insufficient privileges.');
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.config.headCapabilities = curCaps;
      appendDemoAudit(db, user, 'HEAD_CAPABILITY_UPDATED', { headCapabilities: curCaps });
      saveDb(db);
      return curCaps;
    }

    const updatedJson = { ...cur, headCapabilities: curCaps };
    const { error } = await supabase
      .from('agency_config')
      .update({
        config_json: updatedJson,
        updated_by: user.user_id,
        updated_by_name: isSuperadmin(user) ? 'Station Governance Policy' : user.full_name,
        updated_at: new Date().toISOString(),
      })
      .eq('config_key', 'main');
    if (error) throw error;
    await insertLiveAudit(user, 'HEAD_CAPABILITY_UPDATED', { headCapabilities: curCaps });
    return curCaps;
  },

  async updateSupervisorOnboardingDelegation({ enabled = true, roles = ['DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER', 'BILLING_CLERK'] } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    if (isExecViewer(user) || !userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Manager, Agency Head, or System Admin can delegate staff onboarding to Supervisor.');
    }
    const cur = await this.getConfig(user);
    if (enabled && cur?.headCapabilities?.delegate_staff_onboarding_to_mgr_sup === false && !isSuperadmin(user)) {
      throw new Error('Policy Restriction: Operational onboarding delegation is disabled at station level.');
    }
    const cleanRoles = Array.from(
      new Set((Array.isArray(roles) ? roles : []).filter((r) => SUP_SUBORDINATE_ROLES.includes(r)))
    );
    const finalRoles = enabled && cleanRoles.length === 0 ? ['DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER'] : cleanRoles;
    const delObj = {
      enabled: Boolean(enabled),
      roles: finalRoles,
      delegatedBy: user.user_id,
      delegatedByName: user.full_name,
      updatedAt: new Date().toISOString(),
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.config.onboardingDelegation = delObj;
      appendDemoAudit(db, user, 'SUPERVISOR_ONBOARDING_DELEGATION_UPDATED', delObj);
      saveDb(db);
      return delObj;
    }

    const { data, error } = await supabase.rpc('update_supervisor_onboarding_delegation', {
      p_enabled: Boolean(enabled),
      p_roles: finalRoles,
    });
    if (error) throw error;
    return data || delObj;
  },

  async updatePhotoMandates(patch = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cur = await this.getConfig(user);
    await assertOpsWrite(user, cur);
    if (!userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Manager, Agency Head, or System Admin can toggle daily register/logbook photo mandates.');
    }
    const nextMandates = {
      mandate_godown_register_photo: Boolean(
        patch.mandate_godown_register_photo !== undefined
          ? patch.mandate_godown_register_photo
          : cur.photoMandates?.mandate_godown_register_photo
      ),
      mandate_driver_logbook_photo: Boolean(
        patch.mandate_driver_logbook_photo !== undefined
          ? patch.mandate_driver_logbook_photo
          : cur.photoMandates?.mandate_driver_logbook_photo
      ),
    };
    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.config.photoMandates = nextMandates;
      appendDemoAudit(db, user, 'PHOTO_MANDATE_UPDATED', nextMandates);
      saveDb(db);
      return nextMandates;
    }
    const { data, error } = await supabase.rpc('update_photo_mandates', {
      p_mandate_gdn: nextMandates.mandate_godown_register_photo,
      p_mandate_drv: nextMandates.mandate_driver_logbook_photo,
    });
    if (error) throw error;
    return data || nextMandates;
  },

  async toggleRoleAccess(roleKey, enabled) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!isSuperadmin(user)) {
      throw new Error('Only System Administration can enable or disable whole roles.');
    }
    if (!ROLE_META[roleKey] || roleKey === 'SUPERADMIN') {
      throw new Error('Superadmin role cannot be disabled.');
    }
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const set = new Set(db.config.disabledRoles || []);
      if (enabled) set.delete(roleKey);
      else set.add(roleKey);
      db.config.disabledRoles = [...set];
      appendDemoAudit(db, user, 'ROLE_ACCESS_TOGGLED', {
        role: roleKey,
        enabled: Boolean(enabled),
      });
      saveDb(db);
      return db.config.disabledRoles;
    }
    const cur = await this.getConfig(user);
    const set = new Set(cur.disabledRoles || []);
    if (enabled) set.delete(roleKey);
    else set.add(roleKey);
    const nextList = [...set];
    const { error } = await supabase
      .from('agency_config')
      .update({ config_json: { ...cur, disabledRoles: nextList } })
      .eq('config_key', 'main');
    if (error) throw error;
    await insertLiveAudit(user, 'ROLE_ACCESS_TOGGLED', { role: roleKey, enabled: Boolean(enabled) });
    return nextList;
  },

  async confirmConfigByManager() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager (Manager) or Agency Head can acknowledge config updates.');
    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.config.pending_manager_ack = false;
      db.config.manager_acked_by = user.user_id;
      db.config.manager_acked_name = user.full_name;
      db.config.manager_acked_at = new Date().toISOString();
      Object.values(db.templates).forEach((t) => {
        t.pending_manager_ack = false;
        t.manager_acked_name = user.full_name;
        t.manager_acked_at = new Date().toISOString();
      });
      appendDemoAudit(db, user, 'CONFIG_CONFIRMED_BY_MANAGER', { version: db.config.version_no });
      saveDb(db);
      return true;
    }
    const { error } = await supabase.rpc('acknowledge_agency_config');
    if (error) throw error;
    return true;
  },

  async getTemplates(callerUser = null) {
    if (ENV_CONFIG_ERROR) return JSON.parse(JSON.stringify(DEFAULT_AGENCY_TEMPLATES));
    if (IS_DEMO_MODE) {
      const tpls = loadDb().templates;
      const out = {};
      Object.entries(tpls).forEach(([k, v]) => {
        out[k] = maskTemplateForCaller(v, callerUser);
      });
      return out;
    }
    const { data } = await supabase.from('agency_templates').select('*');
    const merged = JSON.parse(JSON.stringify(DEFAULT_AGENCY_TEMPLATES));
    (data || []).forEach((row) => {
      merged[row.template_key] = maskTemplateForCaller({ ...merged[row.template_key], ...row.template_json, ...row }, callerUser);
    });
    return merged;
  },

  async updateTemplate(templateKey, updatedTpl, reset = false) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cfg = await this.getConfig(user);
    await assertOpsWrite(user, cfg);
    if (!DEFAULT_AGENCY_TEMPLATES[templateKey]) {
      throw new Error('Invalid template key.');
    }
    if (!isSuperadmin(user) && !oicHasCap(cfg, user, 'cap_compliance_templates')) {
      throw new Error('Access Restricted: Template editing requires permitted Agency Head or System Administration.');
    }
    const payload = reset ? JSON.parse(JSON.stringify(DEFAULT_AGENCY_TEMPLATES[templateKey])) : updatedTpl;
    const actorLabel = isSuperadmin(user) ? 'Station Governance Policy' : user.full_name;
    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.templates[templateKey] = {
        ...payload,
        pending_manager_ack: !reset,
        updated_by_name: actorLabel,
        updated_at: new Date().toISOString(),
      };
      db.config.pending_manager_ack = !reset;
      appendDemoAudit(db, user, 'TEMPLATE_UPDATED', { templateKey, reset });
      saveDb(db);
      return maskTemplateForCaller(db.templates[templateKey], user);
    }
    const { error } = await supabase.from('agency_templates').upsert({
      template_key: templateKey,
      title: payload.title,
      doc_ref: payload.docRef,
      revision_no: payload.revisionNo || 'REV-01',
      effective_date: payload.effectiveDate || getIstToday(),
      template_json: payload,
      updated_by: user.user_id,
      updated_by_name: actorLabel,
      updated_at: new Date().toISOString(),
      pending_manager_ack: !reset,
    });
    if (error) throw error;
    await insertLiveAudit(user, 'TEMPLATE_UPDATED', { templateKey, reset });
    return maskTemplateForCaller(payload, user);
  },

  // ---------------------------------------------------------------------------
  // STAFF MANAGEMENT (RANK 0–3 HIERARCHY, DELEGATION & PHONE CLASH PROTECTION)
  // ---------------------------------------------------------------------------
  async listStaff() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    if (IS_DEMO_MODE) {
      const db = loadDb();
      let list;
      if (isSuperadmin(user)) list = db.staff;
      else if (isExecViewer(user)) list = db.staff.filter((s) => s.role !== 'SUPERADMIN');
      else if (user.role_rank === 1) list = db.staff.filter((s) => s.role !== 'SUPERADMIN');
      else if (user.role_rank === 2) list = db.staff.filter((s) => s.role_rank >= 2);
      else list = db.staff.filter((s) => s.role_rank === 3);
      return list.map(sanitizeStaffRecord);
    }
    const { data, error } = await supabase.from('staff_profiles').select('*').order('role_rank').order('full_name');
    if (error) throw error;
    const rows = data || [];
    if (isSuperadmin(user)) return rows.map(sanitizeStaffRecord);
    if (isExecViewer(user)) return rows.filter((s) => s.role !== 'SUPERADMIN').map(sanitizeStaffRecord);
    if (user.role_rank === 1) return rows.filter((s) => s.role !== 'SUPERADMIN').map(sanitizeStaffRecord);
    if (user.role_rank === 2) return rows.filter((s) => s.role_rank >= 2).map(sanitizeStaffRecord);
    return rows.filter((s) => s.role_rank === 3).map(sanitizeStaffRecord);
  },

  async provisionExecutiveCredential({ role, full_name, designation = '', mobile_no, email = '' }) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER'].includes(role)) {
      throw new Error('Credential role must be Executive Director, Board Chair, Agency Head, or Manager.');
    }
    if (['AGENCY_HEAD', 'OPS_MANAGER'].includes(role) && !isSuperadmin(user)) {
      throw new Error('Only Platform Admin (System Administration) can onboard or create Agency Head and Manager credentials.');
    }
    if (!isSuperadmin(user) && !(userHasRole(user, ['AGENCY_HEAD']) && ['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(role))) {
      throw new Error('Only Platform Admin can create Agency Head or Manager credentials; Agency Head can provision Board Chair or Executive Director.');
    }
    const created = await this.onboardStaff({
      role,
      full_name,
      designation: String(designation || ROLE_META[role]?.label || role).trim(),
      mobile_no,
      email: String(email || '').trim() || null,
      assigned_bay:
        role === 'AGENCY_HEAD'
          ? 'HQ Command'
          : role === 'OPS_MANAGER'
          ? 'Agency Operations Desk'
          : `Executive Oversight (${ROLE_META[role]?.short || role})`,
      sidh_ekyc_status: 'NOT_REQUIRED',
      is_active: true,
    });
    if (IS_DEMO_MODE) {
      const db = loadDb();
      appendDemoAudit(db, user, 'EXECUTIVE_CREDENTIAL_PROVISIONED', {
        role,
        target_name: created.full_name,
        target_mobile: created.mobile_no,
      });
      saveDb(db);
    }
    return created;
  },

  async toggleUserActive(targetUserId, enabled) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!isSuperadmin(user)) {
      throw new Error('Only System Administration can directly enable or disable any account.');
    }
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const target = db.staff.find((s) => s.user_id === targetUserId);
      if (!target) throw new Error('Account not found.');
      if (target.is_app_owner || target.user_id === user.user_id) {
        throw new Error('This administrative account is protected and cannot be disabled.');
      }
      target.is_active = Boolean(enabled);
      if (target.is_active) {
        target.archived_at = null;
        target.archive_reason = null;
        target.archive_notes = '';
      } else {
        target.archived_at = new Date().toISOString();
        target.archive_reason = 'Disabled by Governance Policy';
        target.archive_notes = 'Account access suspended via governance console.';
      }
      appendDemoAudit(db, user, 'USER_STATUS_CHANGED', {
        target_name: target.full_name,
        target_role: target.role,
        is_active: target.is_active,
      });
      saveDb(db);
      return sanitizeStaffRecord(target);
    }
    const { data, error } = await supabase.functions.invoke('manage-staff', {
      body: { action: 'TOGGLE_ACTIVE', target_user_id: targetUserId, enabled: Boolean(enabled) },
    });
    if (error || data?.error) throw new Error(data?.error || error?.message || 'Unable to update user status.');
    return sanitizeStaffRecord(data.staff);
  },

  async onboardStaff(form) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    if (isExecViewer(user)) {
      throw new Error('READ-ONLY EXECUTIVE ACCOUNT: Cannot onboard staff.');
    }
    const cfg = await this.getConfig(user);
    const delegOn = cfg?.headCapabilities?.delegate_staff_onboarding_to_mgr_sup !== false;
    const callerCanMultiRole = userHasRole(user, ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER']);
    const {
      assigned: assignedRoles,
      active: activeRoles,
      payRole,
      primary: primaryRole,
      rank: targetRank,
    } = normalizeMultiRoles(form.assigned_roles, form.active_roles, form.pay_role, form.role);

    if (!callerCanMultiRole && (assignedRoles.length > 1 || activeRoles.length > 1 || payRole !== assignedRoles[0])) {
      throw new Error('Only Manager and Agency Head can assign multiple roles, activate dual roles, or choose a separate Pay Role.');
    }
    if (!assignedRoles.length || !activeRoles.length) {
      throw new Error('Select at least one Assigned Role and one Active Role.');
    }
    if (!activeRoles.every((r) => assignedRoles.includes(r))) {
      throw new Error('Active Roles must be chosen from Assigned Roles.');
    }
    if (!assignedRoles.includes(payRole)) {
      throw new Error('Single Pay Role must belong to Assigned Roles.');
    }
    for (const r of assignedRoles) {
      const rm = ROLE_META[r];
      if (!rm || r === 'SUPERADMIN') throw new Error('Invalid or protected role.');
      if ((cfg.disabledRoles || []).includes(r)) {
        throw new Error(`Role "${rm.label}" is currently disabled by system policy.`);
      }
    }

    if (isSuperadmin(user)) {
      // System Admin privileges: may onboard any non-Superadmin role
    } else if (userHasRole(user, ['AGENCY_HEAD'])) {
      if (!oicHasCap(cfg, user, 'cap_staff_lifecycle_admin')) {
        throw new Error('Policy Restriction: Staff Onboarding & Admin is locked by station governance policy.');
      }
      if (assignedRoles.some((r) => !HEAD_ASSIGNABLE_ROLES.includes(r))) {
        throw new Error('Privilege Violation: Agency Head cannot create Agency Head, Manager, or System Admin accounts.');
      }
    } else if (userHasRole(user, ['OPS_MANAGER'])) {
      if (!delegOn) {
        throw new Error('Functionary Onboarding is currently delegated OFF. Contact Agency Head.');
      }
      if (assignedRoles.some((r) => (ROLE_META[r]?.rank ?? 0) < 3)) {
        throw new Error('Access Scope Violation: Manager can only assign Operational Staff roles.');
      }
    } else if (userHasRole(user, ['SHIFT_SUPERVISOR'])) {
      if (!delegOn || cfg?.onboardingDelegation?.enabled === false) {
        throw new Error('Supervisor onboarding delegation is currently OFF.');
      }
      const allowedSupRoles =
        Array.isArray(cfg?.onboardingDelegation?.roles) && cfg.onboardingDelegation.roles.length
          ? cfg.onboardingDelegation.roles.filter((r) => SUP_SUBORDINATE_ROLES.includes(r))
          : SUP_SUBORDINATE_ROLES;
      if (!allowedSupRoles.includes(primaryRole)) {
        throw new Error('Scope Violation: Supervisor can only onboard operational roles delegated by Manager.');
      }
    } else {
      throw new Error('Forbidden: Insufficient privileges to onboard staff.');
    }

    const cleanName = String(form.full_name || '').trim();
    const cleanMob = String(form.mobile_no || '').trim();
    if (cleanName.length < 2) throw new Error('Staff full name is required.');
    if (!/^[6-9][0-9]{9}$/.test(cleanMob)) {
      throw new Error('Enter a valid 10-digit Indian mobile number (starting with 6–9).');
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const conflict = db.staff.find(
        (s) => s.mobile_no === cleanMob && !(['SUPERADMIN', 'AGENCY_HEAD'].includes(s.role) && ['SUPERADMIN', 'AGENCY_HEAD'].includes(primaryRole))
      );
      if (conflict) {
        throw new Error(
          `PHONE CLASH: Mobile ${cleanMob} is already registered to ${conflict.full_name} (${ROLE_META[conflict.role]?.short || conflict.role}). First registered holder retains the number — resolve or enter a unique number.`
        );
      }
      const explicitPin = form.pin !== undefined && form.pin !== null ? String(form.pin).trim() : '';
      let tempPw = null;
      let initialPin;
      if (explicitPin) {
        const chk = validateStrongPassword(explicitPin, cleanMob);
        if (!chk.valid) throw new Error(chk.error);
        initialPin = explicitPin;
      } else {
        tempPw = generateCsprngTempPassword(10);
        initialPin = tempPw;
      }
      const salt = cryptoRandomTokenHex(16);
      const pinHash = await sha256Hex(`${salt}:${initialPin}`);
      const usesSecPass = requiresSecurityPass(payRole) || assignedRoles.some((r) => requiresSecurityPass(r));
      const isDriverRole = primaryRole === 'DRIVER' || assignedRoles.includes('DRIVER') || activeRoles.includes('DRIVER');
      const isCompRole = ['BILLING_CLERK', 'ACCOUNTS'].includes(primaryRole) || assignedRoles.some((r) => ['BILLING_CLERK', 'ACCOUNTS'].includes(r));
      const empCat = String(form.employment_category || 'CASUAL').toUpperCase() === 'NPF' ? 'NPF' : 'CASUAL';
      const empSince = form.employed_since ? String(form.employed_since).slice(0, 10) : null;
      const npfSince = empCat === 'NPF' ? (form.npf_since ? String(form.npf_since).slice(0, 10) : empSince) : null;
      const toBool = (v) => v === true || v === 'true' || v === 'YES' || v === 'yes';

      const created = {
        user_id: `u-${Date.now()}-${cryptoRandomTokenHex(3)}`,
        full_name: cleanName,
        designation: form.designation || ROLE_META[primaryRole]?.label || null,
        mobile_no: cleanMob,
        email: form.email || null,
        pin_salt: salt,
        pin_hash: pinHash,
        role: primaryRole,
        role_rank: targetRank,
        assigned_roles: assignedRoles,
        active_roles: activeRoles,
        pay_role: payRole,
        gender: ['M', 'F', 'OTHER'].includes(form.gender) ? form.gender : 'M',
        is_app_owner: false,
        must_change_password: true,
        staff_roster_verified: !activeRoles.some((r) => ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'].includes(r)),
        dl_number: form.dl_number || null,
        dl_valid_upto: form.dl_valid_upto || null,
        police_verification_no: form.police_verification_no || null,
        police_verification_date: form.police_verification_date || null,
        hssc_qp_code: form.hssc_qp_code || null,
        hssc_cert_no: form.hssc_cert_no || '',
        safety_training_valid_upto: form.safety_training_valid_upto || null,
        dob: form.dob || null,
        experience_years: Number(form.experience_years || 0),
        sidh_ekyc_status: form.sidh_ekyc_status || 'PENDING',
        assigned_vehicle_reg: isDriverRole ? (form.assigned_vehicle_reg || null) : null,
        assigned_bay: form.assigned_bay || null,
        assigned_pos_id: form.assigned_pos_id || null,
        computer_serial_no: isCompRole ? (form.computer_serial_no || null) : null,
        employed_since: empSince,
        employment_category: empCat,
        npf_since: npfSince,
        id_proof_on_file: toBool(form.id_proof_on_file),
        police_verification_available: toBool(form.police_verification_available),
        security_pass_available: toBool(form.security_pass_available),
        avatar_icon_id: form.avatar_icon_id || null,
        security_pass_no: usesSecPass ? (form.security_pass_no || null) : null,
        security_pass_valid_from: usesSecPass ? (form.security_pass_valid_from || null) : null,
        security_pass_valid_till: usesSecPass ? (form.security_pass_valid_till || null) : null,
        security_pass_issued_by: usesSecPass ? (form.security_pass_issued_by || null) : null,
        failed_login_count: 0,
        failed_login_date: null,
        account_locked_at: null,
        account_lock_reason: '',
        last_password_reset_at: null,
        is_active: form.is_active !== false,
        head_approval_status: userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN']) ? 'APPROVED' : 'PENDING_HEAD_2D',
        head_approval_due_at: userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN']) ? null : new Date(Date.now() + 48 * 3600000).toISOString(),
        onboarded_by: user.user_id,
        onboarded_by_name: user.full_name,
        onboarded_at: new Date().toISOString(),
        last_login_at: null,
        last_login_device: null,
      };
      db.staff.push(created);
      appendDemoAudit(db, user, 'USER_ONBOARDED', {
        target_name: created.full_name,
        target_mobile: created.mobile_no,
        role: created.role,
        assigned_roles: assignedRoles,
        active_roles: activeRoles,
        pay_role: payRole,
      });
      saveDb(db);
      await this.autoEnrollNewStaffInPrograms(sanitizeStaffRecord(created)).catch(() => null);
      return { ...sanitizeStaffRecord(created), _oneTimeTempPassword: tempPw };
    }

    const { data, error } = await supabase.functions.invoke('manage-staff', {
      body: {
        action: 'ONBOARD',
        ...form,
        full_name: cleanName,
        mobile_no: cleanMob,
        role: primaryRole,
        assigned_roles: assignedRoles,
        active_roles: activeRoles,
        pay_role: payRole,
      },
    });
    if (error || data?.error) throw new Error(data?.error || error?.message || 'Onboarding failed.');
    await this.autoEnrollNewStaffInPrograms(data.staff).catch(() => null);
    return { ...sanitizeStaffRecord(data.staff), _oneTimeTempPassword: data?.tempPassword || null };
  },

  async resolveStaffPhoneClash(targetUserId, newMobileNo) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    if (isExecViewer(user)) throw new Error('READ-ONLY EXECUTIVE ACCOUNT: Cannot modify staff.');
    const cfg = await this.getConfig(user);
    const delegOn = cfg?.headCapabilities?.delegate_staff_onboarding_to_mgr_sup !== false;
    const cleanMob = String(newMobileNo || '').trim();
    if (!/^[6-9][0-9]{9}$/.test(cleanMob)) {
      throw new Error('Enter a valid 10-digit Indian mobile number (starting with 6–9).');
    }
    if (!isSuperadmin(user) && userHasRole(user, ['AGENCY_HEAD']) && !oicHasCap(cfg, user, 'cap_phone_clash_resolution')) {
      throw new Error('Policy Restriction: Phone clash resolution is locked by station governance policy.');
    }
    if (!isSuperadmin(user) && !userHasRole(user, ['AGENCY_HEAD']) && userHasRole(user, ['OPS_MANAGER', 'SHIFT_SUPERVISOR']) && !delegOn) {
      throw new Error('Delegation is currently OFF. Contact Agency Head.');
    }
    if (!isSuperadmin(user) && !userHasRole(user, ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'])) {
      throw new Error('Forbidden');
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const target = db.staff.find((s) => s.user_id === targetUserId);
      if (!target) throw new Error('Staff profile not found.');
      if (target.is_app_owner && !isSuperadmin(user)) {
        throw new Error('Protected mobile number cannot be altered.');
      }
      if (!isSuperadmin(user) && userHasRole(user, ['AGENCY_HEAD'])) {
        if (!isHeadManageableStaff(target)) throw new Error('Access Scope Violation: Cannot modify peer Agency Head or System Admin mobile numbers.');
      } else if (!isSuperadmin(user) && userHasRole(user, ['OPS_MANAGER'])) {
        if (target.role_rank < 3 || isExecViewer(target) || target.user_id === user.user_id) {
          throw new Error('Manager can only resolve Operational Staff subordinate mobile clashes while delegation is ON.');
        }
      } else if (!isSuperadmin(user) && userHasRole(user, ['SHIFT_SUPERVISOR'])) {
        if (
          target.role_rank < 3 ||
          isExecViewer(target) ||
          !getUserAssignedRoles(target).every((r) => SUP_SUBORDINATE_ROLES.includes(r)) ||
          target.user_id === user.user_id
        ) {
          throw new Error('Supervisor can only update single-rank subordinate functionary numbers while delegation is ON.');
        }
      }

      const conflict = db.staff.find(
        (s) =>
          s.user_id !== targetUserId &&
          s.mobile_no === cleanMob &&
          !(['SUPERADMIN', 'AGENCY_HEAD'].includes(s.role) && ['SUPERADMIN', 'AGENCY_HEAD'].includes(target.role) && s.role !== target.role)
      );
      if (conflict) {
        throw new Error(
          `PHONE CLASH: ${cleanMob} already belongs to ${conflict.full_name} (${ROLE_META[conflict.role]?.short || conflict.role}). First registered record holds this number.`
        );
      }
      const oldMob = target.mobile_no;
      target.mobile_no = cleanMob;
      appendDemoAudit(db, user, 'PHONE_CLASH_RESOLVED', {
        target_name: target.full_name,
        old_mobile: oldMob,
        new_mobile: cleanMob,
      });
      saveDb(db);
      return sanitizeStaffRecord(target);
    }

    const { data, error } = await supabase.functions.invoke('manage-staff', {
      body: { action: 'RESOLVE_PHONE_CLASH', target_user_id: targetUserId, new_mobile_no: cleanMob },
    });
    if (error || data?.error) throw new Error(data?.error || error?.message || 'Unable to resolve mobile clash.');
    return sanitizeStaffRecord(data.staff);
  },

  async completeFirstLoginOnboarding() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    if (isExecViewer(user)) throw new Error('READ-ONLY EXECUTIVE ACCOUNT');
    if (!userHasRole(user, ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'])) {
      return sanitizeStaffRecord(user);
    }
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const activeStaff = db.staff.filter((s) => s.is_active);
      const groups = new Map();
      activeStaff.forEach((s) => {
        groups.set(s.mobile_no, [...(groups.get(s.mobile_no) || []), s]);
      });
      const clashes = [...groups.entries()]
        .filter(([, rows]) => {
          if (rows.length <= 1) return false;
          if (rows.length === 2 && ['SUPERADMIN', 'AGENCY_HEAD'].includes(rows[0].role) && ['SUPERADMIN', 'AGENCY_HEAD'].includes(rows[1].role) && rows[0].role !== rows[1].role) {
            return false;
          }
          return true;
        })
        .map(([mob, rows]) => [mob, rows.map((r) => r.full_name)]);
      if (clashes.length > 0) {
        throw new Error(
          `Resolve ${clashes.length} duplicate mobile clash(es) before continuing (${clashes[0][0]}: ${clashes[0][1].join(' vs ')}).`
        );
      }
      if (userHasRole(user, ['AGENCY_HEAD']) && !isSuperadmin(user)) {
        const hasMgr = activeStaff.some((s) => userHasRole(s, ['OPS_MANAGER']));
        const hasSup = activeStaff.some((s) => userHasRole(s, ['SHIFT_SUPERVISOR']));
        if (!hasMgr || !hasSup) {
          throw new Error('Complete guided onboarding: Ensure both an active Manager and an active Supervisor are onboarded before continuing.');
        }
      }
      const self = db.staff.find((s) => s.user_id === user.user_id);
      if (self) {
        self.staff_roster_verified = true;
        appendDemoAudit(db, user, 'FIRST_LOGIN_ROSTER_VERIFIED', { role: user.role });
        saveDb(db);
        return sanitizeStaffRecord(self);
      }
      return sanitizeStaffRecord(user);
    }
    const { data, error } = await supabase
      .from('staff_profiles')
      .update({ staff_roster_verified: true })
      .eq('user_id', user.user_id)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(data, 'FIRST_LOGIN_ROSTER_VERIFIED', { role: data.role });
    return sanitizeStaffRecord(data);
  },

  async updateStaff(targetUserId, updates = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    if (isExecViewer(user)) throw new Error('READ-ONLY EXECUTIVE ACCOUNT: Cannot modify staff.');
    const cfg = await this.getConfig(user);
    const delegOn = cfg?.headCapabilities?.delegate_staff_onboarding_to_mgr_sup !== false;

    if (!isSuperadmin(user)) {
      if (userHasRole(user, ['AGENCY_HEAD'])) {
        if (!oicHasCap(cfg, user, 'cap_staff_lifecycle_admin')) {
          throw new Error('Policy Restriction: Staff Lifecycle Admin is locked by station governance policy.');
        }
      } else if (userHasRole(user, ['OPS_MANAGER'])) {
        if (!delegOn) {
          throw new Error('Staff editing requires onboarding delegation ON.');
        }
      } else if (userHasRole(user, ['SHIFT_SUPERVISOR'])) {
        if (!delegOn) {
          throw new Error('Supervisor can only edit Operational Staff while delegation is ON.');
        }
      } else {
        throw new Error('Forbidden');
      }
    }

    const ALLOWED_EDIT_FIELDS = [
      'full_name',
      'designation',
      'email',
      'gender',
      'dl_number',
      'dl_valid_upto',
      'police_verification_no',
      'police_verification_date',
      'hssc_qp_code',
      'hssc_cert_no',
      'safety_training_valid_upto',
      'dob',
      'experience_years',
      'sidh_ekyc_status',
      'assigned_vehicle_reg',
      'assigned_bay',
      'assigned_pos_id',
      'computer_serial_no',
      'employed_since',
      'employment_category',
      'npf_since',
      'id_proof_on_file',
      'police_verification_available',
      'security_pass_available',
      'avatar_icon_id',
      'security_pass_no',
      'security_pass_valid_from',
      'security_pass_valid_till',
      'security_pass_issued_by',
      'mobile_no',
      'role',
      'assigned_roles',
      'active_roles',
      'pay_role',
      'is_active',
    ];
    const safeUpdates = {};
    ALLOWED_EDIT_FIELDS.forEach((k) => {
      if (updates[k] !== undefined) safeUpdates[k] = updates[k];
    });

    const callerCanMultiRole = userHasRole(user, ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER']);
    if (
      (safeUpdates.assigned_roles !== undefined || safeUpdates.active_roles !== undefined || safeUpdates.pay_role !== undefined) &&
      !callerCanMultiRole
    ) {
      throw new Error('Only Manager and Agency Head can assign multiple roles, choose active roles, or set Pay Role.');
    }

    if (safeUpdates.mobile_no !== undefined) {
      const cleanMob = String(safeUpdates.mobile_no).trim();
      if (!/^[6-9][0-9]{9}$/.test(cleanMob)) throw new Error('Enter a valid 10-digit Indian mobile number.');
      safeUpdates.mobile_no = cleanMob;
    }

    if (safeUpdates.role !== undefined) {
      if (!ROLE_META[safeUpdates.role] || safeUpdates.role === 'SUPERADMIN') {
        throw new Error('Invalid or protected target role.');
      }
      if (!isSuperadmin(user) && userHasRole(user, ['AGENCY_HEAD']) && !HEAD_ASSIGNABLE_ROLES.includes(safeUpdates.role)) {
        throw new Error('Agency Head cannot assign Agency Head, Manager, or System Admin roles.');
      }
      if (!isSuperadmin(user) && !userHasRole(user, ['AGENCY_HEAD']) && userHasRole(user, ['OPS_MANAGER']) && ROLE_META[safeUpdates.role].rank !== 3) {
        throw new Error('Manager can only assign Operational Staff roles.');
      }
      if (!callerCanMultiRole && userHasRole(user, ['SHIFT_SUPERVISOR']) && !SUP_SUBORDINATE_ROLES.includes(safeUpdates.role)) {
        throw new Error('Supervisor cannot assign roles outside subordinate operational roster.');
      }
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const target = db.staff.find((s) => s.user_id === targetUserId);
      if (!target) throw new Error('Staff not found');
      if (target.is_app_owner && !isSuperadmin(user)) {
        throw new Error('This profile is protected.');
      }
      if (userHasRole(user, ['AGENCY_HEAD']) && !isSuperadmin(user) && !isHeadManageableStaff(target)) {
        throw new Error('Access Scope Violation: Cannot modify peer Agency Head or System Admin profiles.');
      } else if (userHasRole(user, ['OPS_MANAGER']) && !userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN']) && (target.role_rank < 3 || target.user_id === user.user_id)) {
        throw new Error('Manager can only edit Operational Staff below them.');
      } else if (
        !callerCanMultiRole &&
        (target.role_rank < 3 ||
          isExecViewer(target) ||
          !getUserAssignedRoles(target).every((r) => SUP_SUBORDINATE_ROLES.includes(r)) ||
          target.user_id === user.user_id)
      ) {
        throw new Error('Supervisor can only edit single-rank Operational Staff while delegation is ON.');
      }

      if (safeUpdates.is_active !== undefined) {
        const nextActive = Boolean(safeUpdates.is_active);
        safeUpdates.is_active = nextActive;
        if (nextActive !== target.is_active) {
          if (!callerCanMultiRole) throw new Error('Supervisor cannot activate or deactivate staff accounts.');
          if (target.user_id === user.user_id || target.is_app_owner) {
            throw new Error('Cannot alter active status of own or protected account.');
          }
          if (!nextActive && userHasRole(user, ['OPS_MANAGER', 'SHIFT_SUPERVISOR']) && delegOn && !user.staff_roster_verified) {
            throw new Error('Complete first-login staff roster verification before deactivating staff.');
          }
        }
      }

      if (safeUpdates.mobile_no && safeUpdates.mobile_no !== target.mobile_no) {
        const conflict = db.staff.find(
          (s) =>
            s.user_id !== targetUserId &&
            s.mobile_no === safeUpdates.mobile_no &&
            !(['SUPERADMIN', 'AGENCY_HEAD'].includes(s.role) && ['SUPERADMIN', 'AGENCY_HEAD'].includes(target.role) && s.role !== target.role)
        );
        if (conflict) {
          throw new Error(`PHONE CLASH: Mobile ${safeUpdates.mobile_no} is already registered to ${conflict.full_name}.`);
        }
      }

      const prevActive = target.is_active;
      const hadMultiPatch =
        safeUpdates.assigned_roles !== undefined || safeUpdates.active_roles !== undefined || safeUpdates.pay_role !== undefined;
      Object.assign(target, safeUpdates);
      if (hadMultiPatch) {
        const norm = normalizeMultiRoles(
          target.assigned_roles,
          target.active_roles,
          target.pay_role,
          safeUpdates.role || target.role
        );
        if (!norm.active.every((r) => norm.assigned.includes(r))) {
          throw new Error('Active Roles must belong to Assigned Roles.');
        }
        if (!norm.assigned.includes(norm.payRole)) {
          throw new Error('Single Pay Role must belong to Assigned Roles.');
        }
        const assignable = isSuperadmin(user) ? Object.keys(ROLE_META).filter((k) => k !== 'SUPERADMIN') : userHasRole(user, ['AGENCY_HEAD']) ? HEAD_ASSIGNABLE_ROLES : MANAGER_ASSIGNABLE_ROLES;
        if (norm.assigned.some((r) => !assignable.includes(r))) {
          throw new Error('Requested role assignment exceeds your rank authority.');
        }
        target.assigned_roles = norm.assigned;
        target.active_roles = norm.active;
        target.pay_role = norm.payRole;
        target.role = norm.primary;
        target.role_rank = norm.rank;
        appendDemoAudit(db, user, 'ACTIVE_ROLES_UPDATED', {
          target_name: target.full_name,
          assigned_roles: target.assigned_roles,
          active_roles: target.active_roles,
          pay_role: target.pay_role,
        });
      } else {
        const nextRole = safeUpdates.role || target.role;
        target.role_rank = ROLE_META[nextRole].rank;
        target.assigned_roles = getUserAssignedRoles(target);
        target.active_roles = getUserActiveRoles(target);
        if (safeUpdates.role) {
          target.assigned_roles = [nextRole];
          target.active_roles = [nextRole];
          target.pay_role = nextRole;
        }
      }
      const payOrAnySec = requiresSecurityPass(getUserPayRole(target)) || getUserAssignedRoles(target).some((r) => requiresSecurityPass(r));
      if (!payOrAnySec) {
        target.security_pass_no = null;
        target.security_pass_valid_from = null;
        target.security_pass_valid_till = null;
        target.security_pass_issued_by = null;
      }
      const effRoles = getUserAssignedRoles(target);
      if (!effRoles.includes('DRIVER')) {
        target.assigned_vehicle_reg = null;
      }
      const hasBillingComputer = effRoles.some((r) => ['BILLING_CLERK', 'ACCOUNTS'].includes(r));
      if (!hasBillingComputer) {
        target.computer_serial_no = null;
      } else if (safeUpdates.computer_serial_no !== undefined) {
        target.computer_serial_no = String(safeUpdates.computer_serial_no || '').trim().slice(0, 64) || null;
      }
      if (safeUpdates.employed_since !== undefined) {
        target.employed_since = safeUpdates.employed_since ? String(safeUpdates.employed_since).slice(0, 10) : null;
      }
      if (safeUpdates.employment_category !== undefined) {
        target.employment_category = String(safeUpdates.employment_category).toUpperCase() === 'NPF' ? 'NPF' : 'CASUAL';
      }
      if (target.employment_category === 'NPF') {
        if (safeUpdates.npf_since !== undefined) {
          target.npf_since = safeUpdates.npf_since ? String(safeUpdates.npf_since).slice(0, 10) : target.employed_since || null;
        } else if (!target.npf_since && target.employed_since) {
          target.npf_since = target.employed_since;
        }
      } else {
        target.npf_since = null;
      }
      if (safeUpdates.id_proof_on_file !== undefined) target.id_proof_on_file = Boolean(safeUpdates.id_proof_on_file);
      if (safeUpdates.police_verification_available !== undefined) {
        target.police_verification_available = Boolean(safeUpdates.police_verification_available);
      }
      if (safeUpdates.security_pass_available !== undefined) {
        target.security_pass_available = Boolean(safeUpdates.security_pass_available);
      }
      if (prevActive !== target.is_active) {
        if (target.is_active) {
          target.archived_at = null;
          target.archive_reason = null;
          target.archive_notes = '';
        } else {
          target.archived_at = new Date().toISOString();
          target.archive_reason = String(updates.archive_reason || 'Disabled by Governance Policy').trim().slice(0, 120);
        }
        appendDemoAudit(db, user, 'USER_STATUS_CHANGED', {
          target_name: target.full_name,
          is_active: target.is_active,
        });
      }
      saveDb(db);
      return sanitizeStaffRecord(target);
    }

    const { data, error } = await supabase.functions.invoke('manage-staff', {
      body: { action: 'UPDATE_STAFF', target_user_id: targetUserId, updates: safeUpdates },
    });
    if (error || data?.error) throw new Error(data?.error || error?.message || 'Unable to update staff profile.');
    return sanitizeStaffRecord(data.staff);
  },

  async updateStaffActiveRoles(targetUserId, { assigned_roles, active_roles, pay_role } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER'])) {
      throw new Error('Only Manager and Agency Head can assign multiple roles, choose active roles, or set Pay Role.');
    }
    const cfg = await this.getConfig(user);
    if (userHasRole(user, ['AGENCY_HEAD']) && !isSuperadmin(user) && !oicHasCap(cfg, user, 'cap_staff_lifecycle_admin')) {
      throw new Error('Policy Restriction: Staff Admin is locked by station governance policy.');
    }

    const norm = normalizeMultiRoles(assigned_roles, active_roles, pay_role, '');
    if (!norm.assigned.length || !norm.active.length) {
      throw new Error('Select at least one Assigned Role and one Active Role.');
    }
    if (!norm.active.every((r) => norm.assigned.includes(r))) {
      throw new Error('Active Roles must be chosen from Assigned Roles.');
    }
    if (!norm.assigned.includes(norm.payRole)) {
      throw new Error('Single Pay Role must be chosen from Assigned Roles.');
    }
    const assignable = isSuperadmin(user)
      ? Object.keys(ROLE_META).filter((k) => k !== 'SUPERADMIN')
      : userHasRole(user, ['AGENCY_HEAD'])
      ? HEAD_ASSIGNABLE_ROLES
      : MANAGER_ASSIGNABLE_ROLES;
    if (norm.assigned.some((r) => !assignable.includes(r))) {
      throw new Error('Role assignment exceeds your rank authority.');
    }
    if (norm.assigned.some((r) => (cfg.disabledRoles || []).includes(r))) {
      throw new Error('One or more selected roles are currently disabled by system policy.');
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const target = db.staff.find((s) => s.user_id === targetUserId);
      if (!target || (target.is_app_owner && !isSuperadmin(user))) {
        throw new Error('Target staff profile not found or protected.');
      }
      if (userHasRole(user, ['AGENCY_HEAD']) && !isSuperadmin(user) && !isHeadManageableStaff(target)) {
        throw new Error('Agency Head cannot modify peer Agency Head or System Admin role assignments.');
      }
      if (userHasRole(user, ['OPS_MANAGER']) && !userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN']) && (target.role_rank < 3 || target.user_id === user.user_id)) {
        throw new Error('Manager can only manage role assignments for Operational Staff.');
      }
      target.assigned_roles = norm.assigned;
      target.active_roles = norm.active;
      target.pay_role = norm.payRole;
      target.role = norm.primary;
      target.role_rank = norm.rank;
      const payOrAnySec = requiresSecurityPass(norm.payRole) || norm.assigned.some((r) => requiresSecurityPass(r));
      if (!payOrAnySec) {
        target.security_pass_no = null;
        target.security_pass_valid_from = null;
        target.security_pass_valid_till = null;
        target.security_pass_issued_by = null;
      }
      appendDemoAudit(db, user, 'ACTIVE_ROLES_UPDATED', {
        target_name: target.full_name,
        assigned_roles: target.assigned_roles,
        active_roles: target.active_roles,
        pay_role: target.pay_role,
      });
      saveDb(db);
      return sanitizeStaffRecord(target);
    }

    const { data, error } = await supabase.functions.invoke('manage-staff', {
      body: {
        action: 'UPDATE_ACTIVE_ROLES',
        target_user_id: targetUserId,
        assigned_roles: norm.assigned,
        active_roles: norm.active,
        pay_role: norm.payRole,
      },
    });
    if (error || data?.error) throw new Error(data?.error || error?.message || 'Unable to update staff roles.');
    return sanitizeStaffRecord(data.staff);
  },

  async archiveStaff(targetUserId, reason, notes = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    const cfg = await this.getConfig(user);
    const delegOn = cfg?.headCapabilities?.delegate_staff_onboarding_to_mgr_sup !== false;
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) throw new Error('Archive reason (e.g. Quit, Relieved) is mandatory.');
    if (targetUserId === user.user_id) throw new Error('Cannot archive your own active account.');

    if (!isSuperadmin(user)) {
      if (userHasRole(user, ['AGENCY_HEAD'])) {
        if (!oicHasCap(cfg, user, 'cap_staff_lifecycle_admin')) {
          throw new Error('Policy Restriction: Staff Admin is locked by station governance policy.');
        }
      } else if (userHasRole(user, ['OPS_MANAGER'])) {
        if (!delegOn) {
          throw new Error('Manager can only archive Operational Staff when onboarding delegation is ON.');
        }
      } else {
        throw new Error('Only System Administration, permitted Agency Head, or delegated Manager can archive staff.');
      }
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const target = db.staff.find((s) => s.user_id === targetUserId);
      if (!target) throw new Error('Staff not found');
      if (target.is_app_owner) throw new Error('This account cannot be archived.');
      if (!isSuperadmin(user) && userHasRole(user, ['AGENCY_HEAD']) && !isHeadManageableStaff(target)) {
        throw new Error('Access Scope Violation: Cannot archive peer Agency Head or System Admin accounts.');
      }
      if (!isSuperadmin(user) && !userHasRole(user, ['AGENCY_HEAD']) && userHasRole(user, ['OPS_MANAGER']) && target.role_rank < 3) {
        throw new Error('Manager can only archive Operational Staff.');
      }
      target.is_active = false;
      target.archived_at = new Date().toISOString();
      target.archive_reason = cleanReason;
      target.archive_notes = String(notes || '').trim();
      appendDemoAudit(db, user, 'USER_ARCHIVED', {
        target_name: target.full_name,
        target_mobile: target.mobile_no,
        reason: cleanReason,
        notes: target.archive_notes,
      });
      saveDb(db);
      return sanitizeStaffRecord(target);
    }

    const { data, error } = await supabase.functions.invoke('manage-staff', {
      body: { action: 'ARCHIVE_STAFF', target_user_id: targetUserId, reason: cleanReason, notes: String(notes || '').trim() },
    });
    if (error || data?.error) throw new Error(data?.error || error?.message || 'Unable to archive staff.');
    return sanitizeStaffRecord(data.staff);
  },

  async resetStaffPin(targetUserId, newPin, opts = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    if (isExecViewer(user)) {
      throw new Error('READ-ONLY EXECUTIVE ACCOUNT: Cannot reset passwords.');
    }
    const cfg = await this.getConfig(user);
    const useDefault = true; // Reset-to-Default ONLY policy (no custom password on reset)

    if (!isSuperadmin(user)) {
      if (userHasRole(user, ['AGENCY_HEAD'])) {
        if (!oicHasCap(cfg, user, 'cap_staff_lifecycle_admin')) {
          throw new Error('Policy Restriction: Password reset is locked by station governance policy.');
        }
      } else if (userHasRole(user, ['OPS_MANAGER'])) {
        // Manager is authorized to unlock and reset Operational Staff
      } else {
        throw new Error('Only Manager, Agency Head, or System Administration can unlock or reset passwords.');
      }
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const target = db.staff.find((s) => s.user_id === targetUserId);
      if (!target) throw new Error('Staff not found');
      if (target.is_app_owner && !isSuperadmin(user)) {
        throw new Error('Protected: Password cannot be reset by others.');
      }
      if (userHasRole(user, ['AGENCY_HEAD']) && !isSuperadmin(user) && !isHeadManageableStaff(target)) {
        throw new Error('Agency Head cannot reset peer Agency Head or System Admin passwords.');
      }
      if (userHasRole(user, ['OPS_MANAGER']) && !userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN']) && target.role_rank <= 2) {
        throw new Error('Access Scope Violation: Manager can only unlock or reset Operational Staff subordinate passwords.');
      }

      if (target.last_password_reset_at) {
        const lastMs = new Date(target.last_password_reset_at).getTime();
        if (Number.isFinite(lastMs) && Date.now() - lastMs < WEEK_MS) {
          const nextEligible = new Intl.DateTimeFormat('en-IN', {
            timeZone: 'Asia/Kolkata',
            dateStyle: 'medium',
            timeStyle: 'short',
          }).format(new Date(lastMs + WEEK_MS));
          throw new Error(
            `Weekly Reset Limit Reached: Only 1 password reset per person per week is allowed. Next reset permitted after ${nextEligible} IST.`
          );
        }
      }

      const configuredDefault = String(db.config?.defaultResetPassword || DEFAULT_RESET_PASSWORD).trim() || DEFAULT_RESET_PASSWORD;
      const generatedTemp = configuredDefault;
      await setDemoPassword(target, generatedTemp);
      const wasLocked = Boolean(target.account_locked_at);
      const resetIso = new Date().toISOString();
      target.must_change_password = true;
      target.account_locked_at = null;
      target.account_lock_reason = '';
      target.failed_login_count = 0;
      target.failed_login_date = null;
      target.last_password_reset_at = resetIso;
      if (Array.isArray(db.passwordResetRequests)) {
        db.passwordResetRequests.forEach((r) => {
          if (r.target_user_id === target.user_id && r.status === 'PENDING') {
            r.status = 'APPROVED';
            r.reviewed_by = user.user_id;
            r.reviewed_by_name = user.full_name;
            r.reviewed_by_role = user.role;
            r.reviewed_at = resetIso;
            r.review_note = 'Approved via direct Password Reset';
          }
        });
      }
      appendDemoAudit(db, user, 'PIN_RESET', {
        target_name: target.full_name,
        target_mobile: target.mobile_no,
        was_locked: wasLocked,
        mode: generatedTemp ? 'DEFAULT_RESET_PASSWORD' : 'CUSTOM_TEMP_PASSWORD',
      });
      if (wasLocked) {
        appendDemoAudit(db, user, 'ACCOUNT_UNLOCKED_RESET', {
          target_name: target.full_name,
          target_mobile: target.mobile_no,
        });
      }
      saveDb(db);
      return {
        ok: true,
        tempPassword: generatedTemp,
        _oneTimeTempPassword: generatedTemp,
        unlocked: wasLocked,
        last_password_reset_at: resetIso,
      };
    }

    const { data, error } = await supabase.functions.invoke('manage-staff', {
      body: {
        action: 'RESET_PIN',
        target_user_id: targetUserId,
        reset_to_default: true,
      },
    });
    if (error || data?.error) {
      let detail = data?.error;
      if (!detail && error?.context && typeof error.context.json === 'function') {
        try {
          const errJson = await error.context.json();
          detail = errJson?.error || '';
        } catch {
          // ignore parse error
        }
      }
      throw new Error(detail || error?.message || 'Password reset failed.');
    }
    return {
      ok: true,
      tempPassword: data?.tempPassword || null,
      _oneTimeTempPassword: data?.tempPassword || null,
      unlocked: Boolean(data?.unlocked),
      last_password_reset_at: data?.last_password_reset_at || null,
    };
  },

  async requestDefaultPasswordReset(mobileNo) {
    assertNoConfigError();
    const digits = String(mobileNo || '').replace(/\D+/g, '');
    const clean = digits.length >= 10 ? digits.slice(-10) : digits;
    if (!/^[6-9][0-9]{9}$/.test(clean)) {
      throw new Error('Enter a valid 10-digit Indian mobile number.');
    }
    const dev = getDeviceId();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.passwordResetRequests)) db.passwordResetRequests = [];
      const target = (db.staff || []).find((s) => s.mobile_no === clean && s.is_active);
      if (target) {
        const nowIso = new Date().toISOString();
        const existing = db.passwordResetRequests.find((r) => r.target_user_id === target.user_id && r.status === 'PENDING');
        if (existing) {
          existing.requested_at = nowIso;
          existing.requested_device = dev;
          existing.target_name = target.full_name;
          existing.target_role = target.role;
          existing.target_role_rank = target.role_rank;
        } else {
          db.passwordResetRequests.unshift({
            request_id: `prr-${Date.now()}-${cryptoRandomTokenHex(3)}`,
            target_user_id: target.user_id,
            target_name: target.full_name,
            target_mobile: target.mobile_no,
            target_role: target.role,
            target_role_rank: target.role_rank,
            status: 'PENDING',
            requested_at: nowIso,
            requested_device: dev,
            reviewed_by: null,
            reviewed_by_name: null,
            reviewed_by_role: null,
            reviewed_at: null,
            review_note: null,
          });
        }
        appendDemoAudit(db, target, 'PASSWORD_RESET_REQUESTED', { device: dev });
        saveDb(db);
      }
      return {
        ok: true,
        message: 'Reset request submitted. Ask your Manager or Supervisor (or Agency Head / Platform Admin) to approve, then sign in with the default reset password.',
      };
    }

    const { data, error } = await supabase.rpc('request_default_password_reset', {
      p_mobile: clean,
      p_device: dev,
    });
    if (error) throw new Error(error.message || 'Unable to submit reset request.');
    return {
      ok: true,
      message: data?.message || 'Reset request submitted. Ask your Manager or Supervisor (or Agency Head / Platform Admin) to approve.',
    };
  },

  async listPendingResetRequests() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    const viewRole = getActiveViewRole(user);
    if (!['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'].includes(viewRole)) return [];

    let rows = [];
    if (IS_DEMO_MODE) {
      const db = loadDb();
      rows = (db.passwordResetRequests || []).filter((r) => r.status === 'PENDING');
    } else {
      const { data, error } = await supabase
        .from('password_reset_requests')
        .select('*')
        .eq('status', 'PENDING')
        .order('requested_at', { ascending: false });
      if (error) return [];
      rows = data || [];
    }

    return rows.filter((r) => {
      if (r.target_user_id === user.user_id) return false;
      const tRank = Number(r.target_role_rank ?? 3);
      if (viewRole === 'SUPERADMIN') return true;
      if (viewRole === 'AGENCY_HEAD') return HEAD_ASSIGNABLE_ROLES.includes(r.target_role);
      if (viewRole === 'OPS_MANAGER') return tRank > 2 && !['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(r.target_role);
      if (viewRole === 'SHIFT_SUPERVISOR') return tRank === 3 && SUP_SUBORDINATE_ROLES.includes(r.target_role);
      return false;
    });
  },

  async approvePasswordResetRequest(requestId) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    if (isExecViewer(user)) throw new Error('READ-ONLY EXECUTIVE ACCOUNT');
    const viewRole = getActiveViewRole(user);
    if (!['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'].includes(viewRole)) {
      throw new Error('Only Supervisor, Manager, Agency Head, or Platform Admin can approve password reset requests.');
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const reqRow = (db.passwordResetRequests || []).find((r) => r.request_id === requestId && r.status === 'PENDING');
      if (!reqRow) throw new Error('Reset request not found or already processed.');
      const target = (db.staff || []).find((s) => s.user_id === reqRow.target_user_id);
      if (!target) throw new Error('Target staff profile not found.');
      if (target.is_app_owner && !isSuperadmin(user)) {
        throw new Error('Protected account cannot be reset by others.');
      }
      if (!isSuperadmin(user)) {
        if (userHasRole(user, ['AGENCY_HEAD']) && !isHeadManageableStaff(target)) {
          throw new Error('Agency Head cannot reset peer Agency Head or System Admin accounts.');
        }
        if (!userHasRole(user, ['AGENCY_HEAD']) && userHasRole(user, ['OPS_MANAGER']) && (target.role_rank <= 2 || isExecViewer(target))) {
          throw new Error('Manager can only approve resets for roles below Manager.');
        }
        if (!userHasRole(user, ['AGENCY_HEAD', 'OPS_MANAGER']) && userHasRole(user, ['SHIFT_SUPERVISOR'])) {
          const roles = getUserAssignedRoles(target);
          if (target.role_rank !== 3 || isExecViewer(target) || !roles.every((r) => SUP_SUBORDINATE_ROLES.includes(r))) {
            throw new Error('Supervisor can only approve resets for single-rank frontline staff.');
          }
        }
      }
      const activeDefault = String(db.config?.defaultResetPassword || DEFAULT_RESET_PASSWORD).trim() || DEFAULT_RESET_PASSWORD;
      await setDemoPassword(target, activeDefault);
      const wasLocked = Boolean(target.account_locked_at);
      const nowIso = new Date().toISOString();
      target.must_change_password = true;
      target.account_locked_at = null;
      target.account_lock_reason = '';
      target.failed_login_count = 0;
      target.failed_login_date = null;
      target.last_password_reset_at = nowIso;

      reqRow.status = 'APPROVED';
      reqRow.reviewed_by = user.user_id;
      reqRow.reviewed_by_name = user.full_name;
      reqRow.reviewed_by_role = viewRole;
      reqRow.reviewed_at = nowIso;
      reqRow.review_note = 'Approved — reset to default password';

      appendDemoAudit(db, user, 'RESET_REQUEST_APPROVED', {
        request_id: requestId,
        target_name: target.full_name,
        target_mobile: target.mobile_no,
      });
      saveDb(db);
      return {
        ok: true,
        status: 'APPROVED',
        tempPassword: activeDefault,
        target_name: target.full_name,
        target_mobile: target.mobile_no,
        unlocked: wasLocked,
      };
    }

    const { data, error } = await supabase.functions.invoke('manage-staff', {
      body: { action: 'APPROVE_RESET_REQUEST', request_id: requestId },
    });
    if (error || data?.error) {
      let detail = data?.error;
      if (!detail && error?.context && typeof error.context.json === 'function') {
        try {
          const errJson = await error.context.json();
          detail = errJson?.error || '';
        } catch {
          // ignore
        }
      }
      throw new Error(detail || error?.message || 'Unable to approve reset request.');
    }
    return {
      ok: true,
      status: 'APPROVED',
      tempPassword: data?.tempPassword || DEFAULT_RESET_PASSWORD,
      target_name: data?.target_name || '',
      target_mobile: data?.target_mobile || '',
      unlocked: Boolean(data?.unlocked),
    };
  },

  async rejectPasswordResetRequest(requestId, reviewNote = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    const viewRole = getActiveViewRole(user);
    if (!['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'].includes(viewRole)) {
      throw new Error('Only Supervisor, Manager, Agency Head, or Platform Admin can reject password reset requests.');
    }
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const reqRow = (db.passwordResetRequests || []).find((r) => r.request_id === requestId && r.status === 'PENDING');
      if (!reqRow) throw new Error('Reset request not found.');
      reqRow.status = 'REJECTED';
      reqRow.reviewed_by = user.user_id;
      reqRow.reviewed_by_name = user.full_name;
      reqRow.reviewed_by_role = viewRole;
      reqRow.reviewed_at = new Date().toISOString();
      reqRow.review_note = String(reviewNote || 'Rejected by approver').trim().slice(0, 200);
      appendDemoAudit(db, user, 'RESET_REQUEST_REJECTED', { request_id: requestId, target_name: reqRow.target_name });
      saveDb(db);
      return true;
    }
    const { data, error } = await supabase.functions.invoke('manage-staff', {
      body: { action: 'REJECT_RESET_REQUEST', request_id: requestId, review_note: reviewNote },
    });
    if (error || data?.error) {
      throw new Error(data?.error || error?.message || 'Unable to reject reset request.');
    }
    return true;
  },

  async listYearLeaveUsageMap(yearStr = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    const yr = String(yearStr || getIstToday().slice(0, 4)).slice(0, 4);
    const out = {};
    if (IS_DEMO_MODE) {
      const db = loadDb();
      (db.attendanceLogs || []).forEach((a) => {
        if (String(a.attendance_date || '').startsWith(`${yr}-`) && a.status === 'ABSENT' && a.user_id) {
          out[a.user_id] = (out[a.user_id] || 0) + 1;
        }
      });
      return out;
    }
    const { data, error } = await supabase
      .from('staff_attendance_register')
      .select('user_id, attendance_date, status')
      .gte('attendance_date', `${yr}-01-01`)
      .lte('attendance_date', `${yr}-12-31`)
      .eq('status', 'ABSENT');
    if (error) return out;
    (data || []).forEach((a) => {
      if (a?.user_id) out[a.user_id] = (out[a.user_id] || 0) + 1;
    });
    return out;
  },

  async resetPinWithOtp(mobileNoOrEmail, otpCode, newPin) {
    assertNoConfigError();
    const clean = String(mobileNoOrEmail || '').trim();
    const code = String(otpCode || '').trim();
    const pin = String(newPin || '').trim();
    if (!/^[0-9]{6}$/.test(code)) throw new Error('Enter the 6-digit OTP.');

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const user = db.staff.find((s) => s.mobile_no === clean || (s.email && s.email === clean));
      const tok = user ? db.otpTokens[user.mobile_no] : null;
      if (!user || !tok || Date.now() > tok.expiresAt) {
        throw new Error('Invalid or expired OTP. Request an OTP first.');
      }
      if (Number(tok.attempts || 0) >= 5) {
        delete db.otpTokens[user.mobile_no];
        saveDb(db);
        throw new Error('Too many incorrect OTP attempts. Request a new OTP.');
      }
      if (!constantTimeEqual(tok.code, code)) {
        tok.attempts = Number(tok.attempts || 0) + 1;
        if (tok.attempts >= 5) delete db.otpTokens[user.mobile_no];
        saveDb(db);
        throw new Error('Invalid or expired OTP.');
      }
      if (user.account_locked_at) {
        delete db.otpTokens[user.mobile_no];
        saveDb(db);
        throw new Error(LOCKED_ACCOUNT_ERR);
      }
      if (user.last_password_reset_at) {
        const lastMs = new Date(user.last_password_reset_at).getTime();
        if (Number.isFinite(lastMs) && Date.now() - lastMs < WEEK_MS) {
          throw new Error('Weekly Reset Limit Reached: Only 1 password reset per person per week is allowed.');
        }
      }
      const userActive = getUserActiveRoles(user);
      if (!userActive.includes('SUPERADMIN') && userActive.every((r) => (db.config?.disabledRoles || []).includes(r))) {
        delete db.otpTokens[user.mobile_no];
        saveDb(db);
        throw new Error(`ACCESS SUSPENDED: Role "${ROLE_META[user.role]?.label || user.role}" is disabled.`);
      }
      if (!user.is_active) {
        delete db.otpTokens[user.mobile_no];
        saveDb(db);
        throw new Error('ACCESS DENIED: Archived/inactive account cannot reset password.');
      }
      const chk = validateStrongPassword(pin, user.mobile_no);
      if (!chk.valid) throw new Error(chk.error);
      delete db.otpTokens[user.mobile_no];
      await setDemoPassword(user, pin);
      user.must_change_password = false;
      user.last_password_reset_at = new Date().toISOString();
      appendDemoAudit(db, user, 'PIN_RESET_VIA_OTP', { mobile: user.mobile_no, role: user.role });
      saveDb(db);
      return sanitizeStaffRecord(user);
    }

    const chk = validateStrongPassword(pin, clean);
    if (!chk.valid) throw new Error(chk.error);
    const emailTarget = clean.includes('@') ? clean : `${clean}@vitaran.internal`;
    const { data, error } = await supabase.auth.verifyOtp({ email: emailTarget, token: code, type: 'email' });
    if (error || !data?.user) throw new Error('Invalid or expired OTP.');

    const { data: profile } = await supabase.from('staff_profiles').select('*').eq('user_id', data.user.id).single();
    const access = await checkLiveAccessStatusFailClosed();
    if (!profile || !access.ok) {
      try {
        await supabase.rpc('log_blocked_inactive_login', { p_device: getDeviceId() });
      } catch {
        // best-effort audit
      }
      try {
        await supabase.auth.signOut();
      } catch {
        // ignore signOut failure
      }
      cleanLiveSessionStorage();
      throw new Error('ACCESS DENIED: Account is inactive, archived, or role suspended.');
    }
    const pwMobileCheck = validateStrongPassword(pin, profile.mobile_no);
    if (!pwMobileCheck.valid) {
      await supabase.auth.signOut();
      throw new Error(pwMobileCheck.error);
    }

    const { error: updErr } = await supabase.auth.updateUser({ password: pin });
    if (updErr) {
      await supabase.auth.signOut();
      throw new Error(updErr.message);
    }
    await supabase.from('staff_profiles').update({ must_change_password: false }).eq('user_id', profile.user_id);
    await insertLiveAudit(profile, 'PIN_RESET_VIA_OTP', { mobile: profile.mobile_no });
    await supabase.auth.signOut();
    cleanLiveSessionStorage();
    return sanitizeStaffRecord({
      ...profile,
      active_roles: access.status?.active_roles || profile.active_roles || [profile.role],
      assigned_roles: access.status?.assigned_roles || profile.assigned_roles || [profile.role],
      pay_role: access.status?.pay_role || profile.pay_role || profile.role,
      role: access.status?.role || profile.role,
      role_rank: access.status?.role_rank ?? profile.role_rank,
    });
  },

  // ---------------------------------------------------------------------------
  // VEHICLES & PRIVATE STORAGE SIGNED URLs (60s)
  // ---------------------------------------------------------------------------
  async listVehicles() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    if (IS_DEMO_MODE) return loadDb().vehicles;
    const { data, error } = await supabase.from('vehicle_compliance').select('*').order('vehicle_reg_no');
    if (error) throw error;
    return data || [];
  },

  async updateVehicleCompliance(vehicleRegNo, patch = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    const isMgrOrOic = user.role_rank <= 2;
    const isSup = userHasRole(user, ['SHIFT_SUPERVISOR']);
    const isDrv = userHasRole(user, ['DRIVER', 'CO_DRIVER']);
    if (!isMgrOrOic && !isSup && !isDrv) {
      throw new Error('Only Drivers, Supervisor, Manager, or Agency Head can update vehicle compliance.');
    }

    const ALLOWED_VEH_FIELDS = isMgrOrOic
      ? [
          'vehicle_type',
          'default_driver_id',
          'default_codriver_id',
          'default_pos_id',
          'puc_cert_no',
          'puc_valid_upto',
          'puc_doc_path',
          'insurance_policy_no',
          'insurer_name',
          'insurance_valid_upto',
          'insurance_doc_path',
          'fire_extinguisher_due',
          'fitness_valid_upto',
          'is_active',
        ]
      : [
          'puc_cert_no',
          'puc_valid_upto',
          'puc_doc_path',
          'insurance_policy_no',
          'insurance_valid_upto',
          'insurance_doc_path',
        ];
    const safePatch = {};
    ALLOWED_VEH_FIELDS.forEach((k) => {
      if (patch[k] !== undefined) safePatch[k] = patch[k];
    });
    if (safePatch.puc_cert_no !== undefined) {
      safePatch.puc_cert_no = String(safePatch.puc_cert_no || '').replace(/[<>]/g, '').trim().slice(0, 80);
      if (safePatch.puc_cert_no.length < 3) throw new Error('Enter PUC Certificate Number (>= 3 characters).');
    }
    if (safePatch.insurance_policy_no !== undefined) {
      safePatch.insurance_policy_no = String(safePatch.insurance_policy_no || '').replace(/[<>]/g, '').trim().slice(0, 80);
      if (safePatch.insurance_policy_no.length < 3) throw new Error('Enter Insurance Policy Number (>= 3 characters).');
    }
    if (safePatch.puc_valid_upto) safePatch.puc_valid_upto = assertStrictIsoDate(safePatch.puc_valid_upto, 'PUC Validity Date');
    if (safePatch.insurance_valid_upto) safePatch.insurance_valid_upto = assertStrictIsoDate(safePatch.insurance_valid_upto, 'Insurance Validity Date');
    if (safePatch.fire_extinguisher_due) safePatch.fire_extinguisher_due = assertStrictIsoDate(safePatch.fire_extinguisher_due, 'Fire Extinguisher Due Date');
    if (safePatch.fitness_valid_upto) safePatch.fitness_valid_upto = assertStrictIsoDate(safePatch.fitness_valid_upto, 'Fitness Validity Date');

    if (!isMgrOrOic && !isSup) {
      if (!safePatch.puc_cert_no || !safePatch.puc_valid_upto) {
        throw new Error('PUC Certificate Number and Valid Upto Date are mandatory (PUC is not optional).');
      }
      if (!safePatch.insurance_policy_no || !safePatch.insurance_valid_upto) {
        throw new Error('Insurance Policy Number and Valid Upto Date are mandatory.');
      }
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const v = db.vehicles.find((x) => x.vehicle_reg_no === vehicleRegNo);
      if (!v) throw new Error('Vehicle not found');
      Object.assign(v, safePatch);
      if (!isMgrOrOic && !isSup) {
        v.onboarding_status = 'PENDING_SUPERVISOR';
        v.submitted_by = user.user_id;
        v.submitted_by_name = user.full_name;
        v.submitted_at = new Date().toISOString();
        v.supervisor_vetted_by = null;
        v.supervisor_vetted_name = null;
        v.supervisor_vetted_at = null;
        v.manager_approved_by = null;
        v.manager_approved_name = null;
        v.manager_approved_at = null;
      }
      appendDemoAudit(db, user, 'VEHICLE_DOC_UPLOADED', { vehicle_reg_no: vehicleRegNo, onboarding_status: v.onboarding_status || 'APPROVED' });
      saveDb(db);
      return v;
    }
    if (!isMgrOrOic) {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('driver_update_vehicle_docs', {
        p_vehicle_reg_no: vehicleRegNo,
        p_puc_cert_no: safePatch.puc_cert_no || '',
        p_puc_valid_upto: safePatch.puc_valid_upto,
        p_insurance_policy_no: safePatch.insurance_policy_no || '',
        p_insurance_valid_upto: safePatch.insurance_valid_upto,
        p_puc_doc_path: safePatch.puc_doc_path || null,
        p_insurance_doc_path: safePatch.insurance_doc_path || null,
      });
      if (rpcErr) throw rpcErr;
      return rpcData;
    }
    const { data, error } = await supabase
      .from('vehicle_compliance')
      .update({ ...safePatch, updated_by: user.user_id, updated_at: new Date().toISOString() })
      .eq('vehicle_reg_no', vehicleRegNo)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'VEHICLE_DOC_UPLOADED', { vehicle_reg_no: vehicleRegNo });
    return data;
  },

  async submitVehicleOnboarding(payload = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    if (isExecViewer(user)) throw new Error('READ-ONLY EXECUTIVE ACCOUNT');
    if (!userHasRole(user, ['DRIVER', 'CO_DRIVER', 'SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Drivers, Supervisor, Manager, or Agency Head can register a vehicle & compliance documents.');
    }
    const regNo = String(payload.vehicle_reg_no || '')
      .toUpperCase()
      .replace(/\s+/g, '')
      .trim()
      .slice(0, 24);
    if (!/^[A-Z]{2}[0-9]{1,2}[A-Z0-9-]{2,12}$/.test(regNo.replace(/-/g, '')) || regNo.length < 6) {
      throw new Error('Enter a valid Vehicle Registration No. (e.g. XX-01-AB-0000).');
    }
    const vType = String(payload.vehicle_type || '3-Wheeler LPG Delivery Auto').replace(/[<>]/g, '').trim().slice(0, 80);
    const insPolicy = String(payload.insurance_policy_no || '').replace(/[<>]/g, '').trim().slice(0, 80);
    const insurer = String(payload.insurer_name || '').replace(/[<>]/g, '').trim().slice(0, 120);
    const insValid = assertStrictIsoDate(payload.insurance_valid_upto, 'Insurance Valid Upto Date');
    if (insPolicy.length < 3) {
      throw new Error('Enter Insurance Policy Number (>= 3 characters).');
    }
    const pucCert = String(payload.puc_cert_no || '').replace(/[<>]/g, '').trim().slice(0, 80);
    if (pucCert.length < 3) {
      throw new Error('Enter PUC Certificate Number (>= 3 characters).');
    }
    const pucValid = assertStrictIsoDate(payload.puc_valid_upto, 'PUC Valid Upto Date');
    const fireDue = payload.fire_extinguisher_due ? assertStrictIsoDate(payload.fire_extinguisher_due, 'Fire Extinguisher Due Date') : null;
    const lastOdo = Math.max(0, Math.min(MAX_ODO_KM, Number(payload.last_odometer_km || 0) || 0));
    const insDocPath = payload.insurance_doc_path ? String(payload.insurance_doc_path).trim().slice(0, 240) : null;
    const pucDocPath = payload.puc_doc_path ? String(payload.puc_doc_path).trim().slice(0, 240) : null;

    const isMgrOrOic = userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']);
    const isSup = !isMgrOrOic && userHasRole(user, ['SHIFT_SUPERVISOR']);
    const onboardingStatus = isMgrOrOic ? 'APPROVED' : isSup ? 'PENDING_MANAGER' : 'PENDING_SUPERVISOR';
    const nowIso = new Date().toISOString();

    const row = {
      vehicle_reg_no: regNo,
      vehicle_type: vType || '3-Wheeler LPG Delivery Auto',
      default_driver_id: userHasRole(user, ['DRIVER', 'CO_DRIVER']) ? user.user_id : (payload.default_driver_id || null),
      default_codriver_id: payload.default_codriver_id || null,
      default_pos_id: payload.default_pos_id ? String(payload.default_pos_id).trim().slice(0, 60) : null,
      puc_cert_no: pucCert,
      puc_valid_upto: pucValid,
      puc_doc_path: pucDocPath,
      insurance_policy_no: insPolicy,
      insurer_name: insurer,
      insurance_valid_upto: insValid,
      insurance_doc_path: insDocPath,
      fire_extinguisher_due: fireDue,
      last_odometer_km: lastOdo,
      is_active: true,
      onboarding_status: onboardingStatus,
      submitted_by: user.user_id,
      submitted_by_name: user.full_name,
      submitted_at: nowIso,
      supervisor_vetted_by: isSup ? user.user_id : null,
      supervisor_vetted_name: isSup ? user.full_name : null,
      supervisor_vetted_at: isSup ? nowIso : null,
      supervisor_remarks: '',
      manager_approved_by: isMgrOrOic ? user.user_id : null,
      manager_approved_name: isMgrOrOic ? user.full_name : null,
      manager_approved_at: isMgrOrOic ? nowIso : null,
      manager_remarks: '',
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.vehicles)) db.vehicles = [];
      const existingIdx = db.vehicles.findIndex((v) => String(v.vehicle_reg_no).toUpperCase() === regNo);
      const rec = {
        vehicle_id: existingIdx >= 0 ? db.vehicles[existingIdx].vehicle_id : `veh-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        ...row,
        updated_by: user.user_id,
        updated_at: nowIso,
      };
      if (existingIdx >= 0) db.vehicles[existingIdx] = rec;
      else db.vehicles.push(rec);
      appendDemoAudit(db, user, 'VEHICLE_ONBOARDING_SUBMITTED', {
        vehicle_reg_no: regNo,
        onboarding_status: onboardingStatus,
        has_puc: Boolean(pucCert || pucValid || pucDocPath),
      });
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase
      .from('vehicle_compliance')
      .upsert(row, { onConflict: 'vehicle_reg_no' })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'VEHICLE_ONBOARDING_SUBMITTED', {
      vehicle_reg_no: regNo,
      onboarding_status: data?.onboarding_status || onboardingStatus,
      has_puc: Boolean(pucCert || pucValid || pucDocPath),
    });
    return data;
  },

  async reviewVehicleOnboarding(vehicleId, { action = 'SUPERVISOR_VET', remarks = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    const cleanAct = String(action || '').trim().toUpperCase();
    if (!['SUPERVISOR_VET', 'MANAGER_APPROVE', 'RETURN'].includes(cleanAct)) {
      throw new Error('Invalid vehicle review action.');
    }
    const isMgrOrOic = userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']);
    const isSup = userHasRole(user, ['SHIFT_SUPERVISOR']);
    if (!isMgrOrOic && !isSup) {
      throw new Error('Only Supervisor, Manager, or Agency Head can review onboarded vehicles.');
    }
    if (cleanAct === 'MANAGER_APPROVE' && !isMgrOrOic) {
      throw new Error('Maker-Checker Violation: Only Manager or Agency Head can authorize & approve vehicle onboarding.');
    }
    const cleanRem = String(remarks || '').replace(/[<>]/g, '').trim().slice(0, 300);
    if (cleanAct === 'RETURN' && cleanRem.length < 4) {
      throw new Error('Enter a reason (>= 4 characters) when returning vehicle submission.');
    }
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const v = (db.vehicles || []).find((x) => x.vehicle_id === vehicleId || x.vehicle_reg_no === vehicleId);
      if (!v) throw new Error('Vehicle record not found.');
      if (cleanAct === 'SUPERVISOR_VET') {
        v.onboarding_status = 'PENDING_MANAGER';
        v.supervisor_vetted_by = user.user_id;
        v.supervisor_vetted_name = user.full_name;
        v.supervisor_vetted_at = nowIso;
        v.supervisor_remarks = cleanRem || 'Vetted by Supervisor → forwarded for Manager Auth.';
      } else if (cleanAct === 'MANAGER_APPROVE') {
        v.onboarding_status = 'APPROVED';
        v.manager_approved_by = user.user_id;
        v.manager_approved_name = user.full_name;
        v.manager_approved_at = nowIso;
        v.manager_remarks = cleanRem || 'Authorized & approved by Manager.';
      } else {
        v.onboarding_status = 'RETURNED';
        if (isMgrOrOic) v.manager_remarks = cleanRem;
        else v.supervisor_remarks = cleanRem;
      }
      appendDemoAudit(db, user, `VEHICLE_ONBOARDING_${cleanAct}`, { vehicle_reg_no: v.vehicle_reg_no, remarks: cleanRem });
      saveDb(db);
      return v;
    }

    const patch =
      cleanAct === 'SUPERVISOR_VET'
        ? {
            onboarding_status: 'PENDING_MANAGER',
            supervisor_vetted_by: user.user_id,
            supervisor_vetted_name: user.full_name,
            supervisor_vetted_at: nowIso,
            supervisor_remarks: cleanRem || 'Vetted by Supervisor',
          }
        : cleanAct === 'MANAGER_APPROVE'
        ? {
            onboarding_status: 'APPROVED',
            manager_approved_by: user.user_id,
            manager_approved_name: user.full_name,
            manager_approved_at: nowIso,
            manager_remarks: cleanRem || 'Authorized & approved by Manager',
          }
        : isMgrOrOic
        ? { onboarding_status: 'RETURNED', manager_remarks: cleanRem }
        : { onboarding_status: 'RETURNED', supervisor_remarks: cleanRem };

    const { data, error } = await supabase
      .from('vehicle_compliance')
      .update(patch)
      .eq('vehicle_id', vehicleId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, `VEHICLE_ONBOARDING_${cleanAct}`, { vehicle_reg_no: data?.vehicle_reg_no, remarks: cleanRem });
    return data;
  },

  async uploadPrivateDoc(folder, fileName, fileOrBlob) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    const cleanFolder = String(folder || '').trim().replace(/^\/+|\/+$/g, '');
    if (!ALLOWED_UPLOAD_FOLDERS.includes(cleanFolder) || cleanFolder.includes('..')) {
      throw new Error('Invalid document upload folder.');
    }
    const allowedRoles = getUploadAllowedRoles(cleanFolder);
    if (!userHasRole(user, allowedRoles)) {
      throw new Error(`Role "${ROLE_META[user.role]?.short || user.role}" is not authorized to upload into "${cleanFolder}".`);
    }
    const baseName = String(fileName || 'document.jpg').split(/[\\/]/).pop() || 'document.jpg';
    const safeName = baseName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
    if (!safeName || safeName.includes('..')) {
      throw new Error('Invalid upload filename.');
    }
    const decoded = decodeUploadInput(fileOrBlob);
    const path = `${cleanFolder}/${Date.now()}-${cryptoRandomTokenHex(4)}-${safeName}`;

    if (IS_DEMO_MODE) {
      const preview = typeof fileOrBlob === 'string' ? safeImageSrc(fileOrBlob) : null;
      return { path, signedUrl: preview };
    }
    const { error } = await supabase.storage.from('vehicle-docs').upload(path, decoded.body, {
      upsert: false,
      contentType: decoded.mime,
    });
    if (error) throw error;
    return { path };
  },

  async getSignedDocUrl(path) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (!path) return null;
    const cleanPath = String(path).trim();
    if (!cleanPath || cleanPath.includes('..') || cleanPath.startsWith('/')) {
      throw new Error('Invalid document path.');
    }
    const topFolder = cleanPath.split('/')[0];
    if (!ALLOWED_UPLOAD_FOLDERS.includes(topFolder) && !(IS_DEMO_MODE && topFolder === 'demo')) {
      throw new Error('Unauthorized document path.');
    }
    if (IS_DEMO_MODE) {
      return `data:text/plain;charset=utf-8,${encodeURIComponent(`VITARAN Private Document Reference (60-sec Signed URL Verified)\nPath: ${cleanPath}\nAccessed By: ${user.full_name} (${user.role})\nNote: In Live Supabase mode, this opens the actual uploaded PDF/Image from private bucket 'vehicle-docs' with 60s expiry.`)}`;
    }
    const { data, error } = await supabase.storage.from('vehicle-docs').createSignedUrl(cleanPath, 60);
    if (error) throw error;
    const cleanSigned = safeUrl(data?.signedUrl);
    if (!cleanSigned) throw new Error('Invalid or unsafe signed document URL.');
    return cleanSigned;
  },

  // ---------------------------------------------------------------------------
  // 6-STAGE TRIP WORKFLOW
  // ---------------------------------------------------------------------------
  async listTrips(filters = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    let rows;
    if (IS_DEMO_MODE) {
      const db = loadDb();
      rows = [...db.trips];
      if (user.role_rank > 2 && !isExecViewer(user) && !userHasRole(user, ['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'BILLING_CLERK', 'ACCOUNTS'])) {
        if (userHasRole(user, ['DRIVER', 'CO_DRIVER'])) {
          rows = rows.filter((t) => t.driver_id === user.user_id || t.co_driver_id === user.user_id);
        }
      }
    } else {
      let q = supabase.from('driver_vehicle_logs').select('*').order('trip_date', { ascending: false }).order('created_at', { ascending: false });
      if (filters.vehicle_reg_no) q = q.eq('vehicle_reg_no', filters.vehicle_reg_no);
      if (filters.fromDate) q = q.gte('trip_date', filters.fromDate);
      if (filters.toDate) q = q.lte('trip_date', filters.toDate);
      const { data, error } = await q;
      if (error) throw error;
      rows = data || [];
    }
    return rows.filter((t) => {
      if (filters.vehicle_reg_no && t.vehicle_reg_no !== filters.vehicle_reg_no) return false;
      if (filters.fromDate && t.trip_date < filters.fromDate) return false;
      if (filters.toDate && t.trip_date > filters.toDate) return false;
      return true;
    });
  },

  async issueBillingTrip(payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cfg = await this.getConfig(user);
    await assertOpsWrite(user, cfg);
    if (!userHasRole(user, ['BILLING_CLERK', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Billing Clerk, Manager or Agency Head can issue morning invoices.');
    }
    const q14 = toNonNegInt(payload.invoice_issued_14kg, '14.2 kg Invoices');
    const q19 = toNonNegInt(payload.invoice_issued_19kg, '19 kg Invoices');
    const q5 = toNonNegInt(payload.invoice_issued_5kg, '5 kg Invoices');
    if (q14 + q19 + q5 <= 0) {
      throw new Error('Issue at least 1 cylinder invoice.');
    }
    const expectedVal =
      q14 * Number(cfg.rspRates.kg14) +
      q19 * Number(cfg.rspRates.kg19) +
      q5 * Number(cfg.rspRates.kg5);

    const record = {
      trip_id: `trip-${Date.now()}-${cryptoRandomTokenHex(2)}`,
      trip_date: getIstToday(),
      vehicle_reg_no: String(payload.vehicle_reg_no || '').trim(),
      driver_id: payload.driver_id || null,
      driver_name: payload.driver_name || null,
      driver_mobile: payload.driver_mobile || null,
      driver_dl_no: payload.driver_dl_no || null,
      driver_dl_valid_upto: payload.driver_dl_valid_upto || null,
      co_driver_id: payload.co_driver_id || null,
      co_driver_name: payload.co_driver_name || null,
      pos_terminal_id: payload.pos_terminal_id || 'POS-01',
      area_codes: Array.isArray(payload.area_codes) ? payload.area_codes.map(Number).filter(Number.isFinite) : [],
      billing_out_by: user.user_id,
      billing_out_name: user.full_name,
      billing_out_at: new Date().toISOString(),
      invoice_issued_14kg: q14,
      invoice_issued_19kg: q19,
      invoice_issued_5kg: q5,
      expected_invoice_value_inr: expectedVal,
      corroboration_status: 'PENDING',
      fraud_flags: [],
    };
    if (!record.vehicle_reg_no) throw new Error('Select a valid vehicle.');

    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.trips.unshift(record);
      appendDemoAudit(db, user, 'INVOICE_ISSUED', {
        vehicle: record.vehicle_reg_no,
        total_cyl: q14 + q19 + q5,
      });
      saveDb(db);
      return record;
    }
    const { trip_id: _omit, ...insertPayload } = record;
    const { data, error } = await supabase.from('driver_vehicle_logs').insert(insertPayload).select().single();
    if (error) throw error;
    return data;
  },

  async submitGodownGateOut(tripIdOrPayload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Godown Keeper / Supervisor / Manager / Agency Head can execute Gate Out.');
    }
    const f14 = toNonNegInt(tripIdOrPayload.filled_out_14kg, '14.2 kg Filled Out');
    const f19 = toNonNegInt(tripIdOrPayload.filled_out_19kg, '19 kg Filled Out');
    const f5 = toNonNegInt(tripIdOrPayload.filled_out_5kg, '5 kg Filled Out');
    const emp = toNonNegInt(tripIdOrPayload.empty_out_total, 'Empty Out');
    if (f14 + f19 + f5 + emp <= 0) {
      throw new Error('Enter at least 1 cylinder loaded for Gate Out.');
    }
    const device = getDeviceId();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      let trip = tripIdOrPayload.trip_id
        ? db.trips.find((t) => t.trip_id === tripIdOrPayload.trip_id)
        : null;
      if (trip?.godown_out_at) {
        throw new Error('Godown Gate Out already recorded for this trip.');
      }

      if (!trip) {
        trip = {
          trip_id: `trip-${Date.now()}-${cryptoRandomTokenHex(2)}`,
          trip_date: getIstToday(),
          vehicle_reg_no: String(tripIdOrPayload.vehicle_reg_no || '').trim(),
          driver_id: tripIdOrPayload.driver_id || null,
          driver_name: tripIdOrPayload.driver_name || null,
          driver_mobile: tripIdOrPayload.driver_mobile || null,
          driver_dl_no: tripIdOrPayload.driver_dl_no || null,
          driver_dl_valid_upto: tripIdOrPayload.driver_dl_valid_upto || null,
          co_driver_id: tripIdOrPayload.co_driver_id || null,
          co_driver_name: tripIdOrPayload.co_driver_name || null,
          corroboration_status: 'PENDING',
          fraud_flags: [],
        };
        if (!trip.vehicle_reg_no) throw new Error('Select a valid vehicle.');
        db.trips.unshift(trip);
      }

      Object.assign(trip, {
        godown_out_by: user.user_id,
        godown_out_name: user.full_name,
        godown_out_mobile: user.mobile_no,
        godown_out_at: new Date().toISOString(),
        gate_out_authorized_by: null,
        gate_out_authorized_name: null,
        gate_out_authorized_at: null,
        gate_out_status: 'LOADED_AWAITING_DRIVER_GATE_PASS',
        area_codes: Array.isArray(tripIdOrPayload.area_codes) && tripIdOrPayload.area_codes.length ? tripIdOrPayload.area_codes.map(Number).filter(Number.isFinite) : (trip.area_codes || []),
        filled_out_14kg: f14,
        filled_out_19kg: f19,
        filled_out_5kg: f5,
        empty_out_total: emp,
        device_id_out: device,
      });

      appendDemoAudit(db, user, 'GODOWN_LOAD_RECORDED', {
        vehicle: trip.vehicle_reg_no,
        filled_14kg: trip.filled_out_14kg,
        filled_19kg: trip.filled_out_19kg,
        filled_5kg: trip.filled_out_5kg,
      });
      await runDemoFraudSync(db, trip, user);
      saveDb(db);
      return trip;
    }

    const patch = {
      godown_out_by: user.user_id,
      godown_out_name: user.full_name,
      godown_out_mobile: user.mobile_no,
      godown_out_at: new Date().toISOString(),
      area_codes: Array.isArray(tripIdOrPayload.area_codes) && tripIdOrPayload.area_codes.length ? tripIdOrPayload.area_codes.map(Number).filter(Number.isFinite) : [],
      filled_out_14kg: f14,
      filled_out_19kg: f19,
      filled_out_5kg: f5,
      empty_out_total: emp,
      device_id_out: device,
    };

    let res;
    if (tripIdOrPayload.trip_id) {
      res = await supabase.from('driver_vehicle_logs').update(patch).eq('trip_id', tripIdOrPayload.trip_id).select().single();
    } else {
      const safeInsert = {
        vehicle_reg_no: String(tripIdOrPayload.vehicle_reg_no || '').trim(),
        driver_id: tripIdOrPayload.driver_id || null,
        driver_name: tripIdOrPayload.driver_name || null,
        driver_mobile: tripIdOrPayload.driver_mobile || null,
        driver_dl_no: tripIdOrPayload.driver_dl_no || null,
        driver_dl_valid_upto: tripIdOrPayload.driver_dl_valid_upto || null,
        co_driver_id: tripIdOrPayload.co_driver_id || null,
        co_driver_name: tripIdOrPayload.co_driver_name || null,
        ...patch,
      };
      res = await supabase.from('driver_vehicle_logs').insert(safeInsert).select().single();
    }
    if (res.error) throw res.error;
    await this._syncFraudAlertsSupabase(res.data, user);
    return res.data;
  },

  async submitDriverStartTrip(tripId, payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cfg = await this.getConfig(user);
    await assertOpsWrite(user, cfg);
    if (!userHasRole(user, ['DRIVER', 'CO_DRIVER', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only assigned Driver/Co-Driver, Manager, or Agency Head can start a trip.');
    }
    const startKm = toNonNegInt(payload.start_odometer_km, 'Start Odometer', MAX_ODO_KM);
    const loadedConfirmed = toNonNegInt(payload.driver_loaded_confirmed, 'Confirmed Loaded Cylinders');
    const fuelLitres = toNonNegNum(payload.fuel_filled_litres, 'Fuel Litres', 10000);
    const fuelCost = toNonNegNum(payload.fuel_cost_inr, 'Fuel Cost');

    const checkKeys = (cfg.preTripChecklist || []).map((c) => c.key);
    const chkObj = payload.pre_trip_checklist && typeof payload.pre_trip_checklist === 'object' ? payload.pre_trip_checklist : {};
    const allChecksPass = Boolean(payload.pre_trip_passed) && checkKeys.every((k) => chkObj[k] === true);
    if (!allChecksPass) {
      throw new Error('All 10 Pre-Trip Safety Checks must pass before starting trip.');
    }
    if (!payload.driver_receipt_confirmed) {
      throw new Error('Confirm cylinder receipt count loaded by Godown before requesting Gate Pass.');
    }
    const driverAreas = Array.isArray(payload.area_codes)
      ? payload.area_codes.map(Number).filter(Number.isFinite)
      : Array.isArray(payload.driver_areas_covered)
      ? payload.driver_areas_covered.map(Number).filter(Number.isFinite)
      : [];
    if (!driverAreas.length) {
      throw new Error('Select at least 1 Delivery Location before forwarding to Manager/Supervisor.');
    }
    if (!payload.start_odo_photo_path && !payload.start_odo_photo_data_url) {
      throw new Error('Capture / share Start Odometer photo for Supervisor/Manager verification.');
    }
    const startOdoImg = safeImageSrc(payload.start_odo_photo_data_url);

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const trip = db.trips.find((t) => t.trip_id === tripId);
      if (!trip) throw new Error('Trip not found');
      if (!trip.godown_out_at) throw new Error('Godown Cylinder Load must be recorded before Driver Start Trip.');
      if (trip.driver_started_at) throw new Error('Driver Start Trip already recorded.');
      if (!userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) && trip.driver_id !== user.user_id && trip.co_driver_id !== user.user_id) {
        throw new Error('Drivers may only start trips assigned to them.');
      }
      const nowStartIso = new Date().toISOString();
      Object.assign(trip, {
        pre_trip_checklist: chkObj,
        pre_trip_passed: true,
        area_codes: driverAreas,
        driver_areas_covered: driverAreas,
        driver_receipt_confirmed: true,
        start_odometer_km: startKm,
        start_odo_photo_data_url: startOdoImg,
        start_odo_photo_path: payload.start_odo_photo_path || null,
        start_odo_verified_at: null,
        start_odo_verified_by: null,
        start_odo_verified_name: null,
        gate_pass_requested_at: nowStartIso,
        gate_out_status: 'PENDING_GATE_OUT_AUTH',
        odo_gap_flag: Boolean(payload.odo_gap_flag),
        odo_gap_reason: payload.odo_gap_reason || null,
        fuel_filled_litres: fuelLitres,
        fuel_cost_inr: fuelCost,
        driver_loaded_confirmed: loadedConfirmed,
        driver_started_at: nowStartIso,
        device_id_driver: getDeviceId(),
      });
      appendDemoAudit(db, user, 'DRIVER_GATE_PASS_REQUESTED', {
        vehicle: trip.vehicle_reg_no,
        start_km: trip.start_odometer_km,
        areas: driverAreas,
      });
      if (fuelCost > 0) {
        await routeExpenditureToAccounts({
          db,
          user,
          expense_date: trip.trip_date || getIstToday(),
          category: 'VEHICLE_PETTY',
          description: `Fuel Fill — ${trip.vehicle_reg_no} (${fuelLitres} L @ Start Trip)`,
          amount_inr: fuelCost,
          bill_voucher_no: `FUEL-${trip.trip_id}`,
          justification: `Driver logged fuel fill during pre-trip start (${fuelLitres} L).`,
          other_funding_source: 'Driver Fuel Log -> Accounts',
          source_ref_type: 'DRIVER_FUEL',
          source_ref_id: trip.trip_id,
        });
      }
      await runDemoFraudSync(db, trip, user);
      saveDb(db);
      return trip;
    }

    const { data, error } = await supabase
      .from('driver_vehicle_logs')
      .update({
        pre_trip_checklist: chkObj,
        pre_trip_passed: true,
        area_codes: driverAreas,
        driver_areas_covered: driverAreas,
        driver_receipt_confirmed: true,
        start_odometer_km: startKm,
        start_odo_photo_path: payload.start_odo_photo_path || null,
        odo_gap_flag: Boolean(payload.odo_gap_flag),
        odo_gap_reason: payload.odo_gap_reason || null,
        fuel_filled_litres: fuelLitres,
        fuel_cost_inr: fuelCost,
        driver_loaded_confirmed: loadedConfirmed,
        driver_started_at: new Date().toISOString(),
        device_id_driver: getDeviceId(),
      })
      .eq('trip_id', tripId)
      .select()
      .single();
    if (error) throw error;
    if (fuelCost > 0) {
      await routeExpenditureToAccounts({
        user,
        expense_date: data.trip_date || getIstToday(),
        category: 'VEHICLE_PETTY',
        description: `Fuel Fill — ${data.vehicle_reg_no} (${fuelLitres} L @ Start Trip)`,
        amount_inr: fuelCost,
        bill_voucher_no: `FUEL-${data.trip_id}`,
        justification: `Driver logged fuel fill during pre-trip start (${fuelLitres} L).`,
        other_funding_source: 'Driver Fuel Log -> Accounts',
        source_ref_type: 'DRIVER_FUEL',
        source_ref_id: data.trip_id,
      });
    }
    await this._syncFraudAlertsSupabase(data, user);
    return data;
  },

  async authorizeGateOutAndVerifyOdo(tripId, { stage = 'START', remarks = '', checks = null } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('RBAC Violation: Only Supervisor or Manager can authorize Gate Out & verify Odometer photo.');
    }
    const cleanStage = String(stage || 'START').toUpperCase() === 'END' ? 'END' : 'START';
    const isManagerOrHigher = userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']);
    const isManagerDirect = cleanStage === 'START' && isManagerOrHigher && (!checks || checks.manager_direct !== false);
    if (cleanStage === 'START' && !isManagerDirect) {
      if (!checks || !checks.driver_docs || !checks.chain_secured || !checks.vehicle_fit) {
        throw new Error('Supervisor must complete all 3 checks (Driver Documents, Loading Secured by Chain, Vehicle Fit) before issuing Gate Pass.');
      }
    }
    const gateCheckPatch =
      cleanStage === 'START'
        ? {
            gate_chk_driver_docs: true,
            gate_chk_chain_secured: true,
            gate_chk_vehicle_fit: true,
            gate_chk_mode: isManagerDirect ? 'MANAGER_DIRECT_AUTO' : 'SUPERVISOR_STEPWISE',
            gate_chk_completed_by_name: user.full_name,
            gate_chk_completed_at: new Date().toISOString(),
          }
        : {};
    const cleanRem =
      String(remarks || '').trim().slice(0, 300) ||
      (cleanStage === 'START'
        ? isManagerDirect
          ? 'Direct Manager Gate Pass issued (Driver Docs, Chain Secured & Vehicle Fit auto-approved by Manager).'
          : 'Supervisor verified Driver Docs, Loading Secured by Chain, Vehicle Fit & Start Odo photo; Gate Pass issued.'
        : 'EOD Odo photo verified.');
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const trip = db.trips.find((t) => t.trip_id === tripId);
      if (!trip) throw new Error('Trip not found.');
      if (cleanStage === 'START') {
        if (!trip.godown_out_at || !trip.driver_started_at) {
          throw new Error('Driver must confirm morning cylinders, locations, and Start Odo photo before Gate Out Authorization.');
        }
        Object.assign(trip, {
          ...gateCheckPatch,
          gate_out_authorized_by: user.user_id,
          gate_out_authorized_name: user.full_name,
          gate_out_authorized_at: nowIso,
          start_odo_verified_by: user.user_id,
          start_odo_verified_name: user.full_name,
          start_odo_verified_at: nowIso,
          gate_out_auth_remarks: cleanRem,
          gate_out_status: 'GATE_OUT_AUTHORIZED',
        });
        appendDemoAudit(db, user, 'GATE_OUT_AUTHORIZED', {
          trip_id: tripId,
          vehicle: trip.vehicle_reg_no,
          start_km: trip.start_odometer_km,
          areas: trip.area_codes,
          gate_chk_mode: gateCheckPatch.gate_chk_mode,
          remarks: cleanRem,
        });
      } else {
        if (!trip.driver_submitted_at) {
          throw new Error('Driver Close Trip must be submitted before verifying End Odo photo.');
        }
        Object.assign(trip, {
          end_odo_verified_by: user.user_id,
          end_odo_verified_name: user.full_name,
          end_odo_verified_at: nowIso,
          end_odo_verify_remarks: cleanRem,
        });
        appendDemoAudit(db, user, 'END_ODO_VERIFIED', {
          trip_id: tripId,
          vehicle: trip.vehicle_reg_no,
          end_km: trip.end_odometer_km,
          remarks: cleanRem,
        });
      }
      saveDb(db);
      return trip;
    }

    const patch =
      cleanStage === 'START'
        ? {
            ...gateCheckPatch,
            gate_out_authorized_by: user.user_id,
            gate_out_authorized_name: user.full_name,
            gate_out_authorized_at: nowIso,
            start_odo_verified_by: user.user_id,
            start_odo_verified_name: user.full_name,
            start_odo_verified_at: nowIso,
            gate_out_auth_remarks: cleanRem,
          }
        : {
            end_odo_verified_by: user.user_id,
            end_odo_verified_name: user.full_name,
            end_odo_verified_at: nowIso,
          };
    const { data, error } = await supabase.from('driver_vehicle_logs').update(patch).eq('trip_id', tripId).select().single();
    if (error) throw error;
    await insertLiveAudit(user, cleanStage === 'START' ? 'GATE_OUT_AUTHORIZED' : 'END_ODO_VERIFIED', {
      trip_id: tripId,
      gate_chk_mode: gateCheckPatch.gate_chk_mode || null,
      remarks: cleanRem,
    });
    return data;
  },

  async submitDriverCloseTrip(tripId, payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cfg = await this.getConfig(user);
    await assertOpsWrite(user, cfg);
    if (!userHasRole(user, ['DRIVER', 'CO_DRIVER', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only assigned Driver/Co-Driver, Manager, or Agency Head can close a trip.');
    }
    if (!payload.eod_odo_photo_path && !payload.eod_odo_photo_data_url) {
      throw new Error('Capture / share EOD Odometer photo for Supervisor & Manager verification before closing trip.');
    }
    if (!payload.driver_return_confirmed) {
      throw new Error('Tick confirmation of morning carried vs returned cylinders before closing trip.');
    }
    if (cfg?.photoMandates?.mandate_driver_logbook_photo && !payload.logbook_photo_data_url) {
      throw new Error('Manager Mandate Active: Upload or capture the Driver Trip Logbook Page photo before closing the trip.');
    }

    const endKm = toNonNegInt(payload.end_odometer_km, 'End Odometer', MAX_ODO_KM);
    const deliv = toNonNegInt(payload.delivered_count, 'Delivered Count');
    const undeliv = toNonNegInt(payload.undelivered_count, 'Undelivered Count');
    const rHome = toNonNegInt(payload.rej_not_at_home, 'Not at Home');
    const rPhone = toNonNegInt(payload.rej_no_phone_response, 'No Phone Response');
    const rLock = toNonNegInt(payload.rej_door_locked, 'Door Locked');
    const rPay = toNonNegInt(payload.rej_payment_issue, 'Payment Issue');
    const rOther = toNonNegInt(payload.rej_other_address, 'Other Address');
    const empRet = toNonNegInt(payload.driver_empty_returned, 'Empty Returned');
    const defRet = toNonNegInt(payload.driver_defective_returned, 'Defective Returned');

    const rejSum = rHome + rPhone + rLock + rPay + rOther;
    if (rejSum !== undeliv) {
      throw new Error(`Rejection reasons (${rejSum}) must equal Undelivered count (${undeliv}).`);
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const trip = db.trips.find((t) => t.trip_id === tripId);
      if (!trip) throw new Error('Trip not found');
      if (!trip.driver_started_at) throw new Error('Start Trip must be completed before Close Trip.');
      if (trip.driver_submitted_at) throw new Error('Trip Close already submitted.');
      if (!userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) && trip.driver_id !== user.user_id && trip.co_driver_id !== user.user_id) {
        throw new Error('Drivers may only close trips assigned to them.');
      }
      if (endKm < Number(trip.start_odometer_km)) {
        throw new Error('End Odometer cannot be less than Start Odometer.');
      }
      if (deliv + undeliv !== Number(trip.driver_loaded_confirmed || 0)) {
        throw new Error(`Delivered (${deliv}) + Undelivered (${undeliv}) must equal Loaded Confirmed (${trip.driver_loaded_confirmed || 0}).`);
      }
      Object.assign(trip, {
        end_odometer_km: endKm,
        eod_odo_photo_data_url: safeImageSrc(payload.eod_odo_photo_data_url),
        eod_odo_photo_path: payload.eod_odo_photo_path || null,
        logbook_photo_data_url: safeImageSrc(payload.logbook_photo_data_url),
        driver_areas_covered: Array.isArray(payload.driver_areas_covered) ? payload.driver_areas_covered.map(Number).filter(Number.isFinite) : trip.area_codes,
        delivered_count: deliv,
        undelivered_count: undeliv,
        rej_not_at_home: rHome,
        rej_no_phone_response: rPhone,
        rej_door_locked: rLock,
        rej_payment_issue: rPay,
        rej_other_address: rOther,
        driver_empty_returned: empRet,
        driver_defective_returned: defRet,
        driver_return_confirmed: true,
        reported_to_sup_mgr_at: new Date().toISOString(),
        driver_submitted_at: new Date().toISOString(),
        device_id_driver: getDeviceId(),
      });
      const veh = db.vehicles.find((v) => v.vehicle_reg_no === trip.vehicle_reg_no);
      if (veh) veh.last_odometer_km = Math.max(Number(veh.last_odometer_km || 0), trip.end_odometer_km);
      appendDemoAudit(db, user, 'TRIP_SUBMITTED', {
        vehicle: trip.vehicle_reg_no,
        delivered: trip.delivered_count,
        undelivered: trip.undelivered_count,
        end_km: trip.end_odometer_km,
      });
      await runDemoFraudSync(db, trip, user);
      saveDb(db);
      return trip;
    }

    const { data, error } = await supabase
      .from('driver_vehicle_logs')
      .update({
        end_odometer_km: endKm,
        eod_odo_photo_path: payload.eod_odo_photo_path || null,
        driver_areas_covered: Array.isArray(payload.driver_areas_covered) ? payload.driver_areas_covered.map(Number).filter(Number.isFinite) : [],
        delivered_count: deliv,
        undelivered_count: undeliv,
        rej_not_at_home: rHome,
        rej_no_phone_response: rPhone,
        rej_door_locked: rLock,
        rej_payment_issue: rPay,
        rej_other_address: rOther,
        driver_empty_returned: empRet,
        driver_defective_returned: defRet,
        driver_return_confirmed: true,
        reported_to_sup_mgr_at: new Date().toISOString(),
        driver_submitted_at: new Date().toISOString(),
        device_id_driver: getDeviceId(),
      })
      .eq('trip_id', tripId)
      .select()
      .single();
    if (error) throw error;
    await this._syncFraudAlertsSupabase(data, user);
    return data;
  },

  async submitGodownGateIn(tripId, payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Forbidden');
    }
    const gEmp = toNonNegInt(payload.godown_empty_returned, 'Godown Empty Returned');
    const gUndeliv = toNonNegInt(payload.godown_undelivered_filled_returned, 'Godown Undelivered Filled');
    const gDef = toNonNegInt(payload.godown_defective_returned, 'Godown Defective Returned');

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const trip = db.trips.find((t) => t.trip_id === tripId);
      if (!trip) throw new Error('Trip not found');
      if (!trip.godown_out_at) throw new Error('Godown Gate Out must occur before Gate In.');
      if (trip.godown_in_at) throw new Error('Godown Gate In already recorded for this trip.');
      Object.assign(trip, {
        godown_in_by: user.user_id,
        godown_in_name: user.full_name,
        godown_in_mobile: user.mobile_no,
        godown_in_at: new Date().toISOString(),
        godown_empty_returned: gEmp,
        godown_undelivered_filled_returned: gUndeliv,
        godown_defective_returned: gDef,
        device_id_in: getDeviceId(),
      });
      appendDemoAudit(db, user, 'GATE_IN', {
        vehicle: trip.vehicle_reg_no,
        empties: trip.godown_empty_returned,
        undelivered_filled: trip.godown_undelivered_filled_returned,
      });
      await runDemoFraudSync(db, trip, user);
      saveDb(db);
      return trip;
    }
    const { data, error } = await supabase
      .from('driver_vehicle_logs')
      .update({
        godown_in_by: user.user_id,
        godown_in_name: user.full_name,
        godown_in_mobile: user.mobile_no,
        godown_in_at: new Date().toISOString(),
        godown_empty_returned: gEmp,
        godown_undelivered_filled_returned: gUndeliv,
        godown_defective_returned: gDef,
        device_id_in: getDeviceId(),
      })
      .eq('trip_id', tripId)
      .select()
      .single();
    if (error) throw error;
    await this._syncFraudAlertsSupabase(data, user);
    return data;
  },

  async submitBillingSalesTally(tripId, payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cfg = await this.getConfig(user);
    await assertOpsWrite(user, cfg);
    if (!userHasRole(user, ['BILLING_CLERK', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Billing Clerk, Manager or Agency Head can tally evening sales.');
    }
    const retInv = toNonNegInt(payload.billing_returned_invoices, 'Returned Invoices');
    const upiAmt = toNonNegNum(payload.iocl_upi_inr, 'Digital UPI');
    const posAmt = toNonNegNum(payload.pos_machine_inr, 'POS Machine');
    const preAmt = toNonNegNum(payload.prepaid_online_inr, 'Prepaid Online');
    const totalCollected = upiAmt + posAmt + preAmt;

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const trip = db.trips.find((t) => t.trip_id === tripId);
      if (!trip) throw new Error('Trip not found');
      if (!trip.godown_out_at) throw new Error('Godown Gate Out required before Evening Tally.');
      if (trip.billing_in_at) throw new Error('Billing Evening Sales Tally already recorded for this trip.');
      const deliveredValue = Math.max(
        0,
        Number(trip.expected_invoice_value_inr || 0) - retInv * Number(db.config.rspRates.kg14)
      );
      const variance = totalCollected - deliveredValue;
      Object.assign(trip, {
        billing_in_by: user.user_id,
        billing_in_name: user.full_name,
        billing_in_at: new Date().toISOString(),
        billing_returned_invoices: retInv,
        iocl_upi_inr: upiAmt,
        pos_machine_inr: posAmt,
        cash_collected_inr: 0,
        prepaid_online_inr: preAmt,
        pos_slip_photo_data_url: safeImageSrc(payload.pos_slip_photo_data_url),
        pos_slip_photo_path: payload.pos_slip_photo_path || null,
        payment_variance_inr: variance,
      });
      appendDemoAudit(db, user, 'SALES_TALLIED', { vehicle: trip.vehicle_reg_no, totalCollected, variance });
      await runDemoFraudSync(db, trip, user);
      saveDb(db);
      return trip;
    }

    const { data: existing, error: fetchErr } = await supabase.from('driver_vehicle_logs').select('*').eq('trip_id', tripId).single();
    if (fetchErr || !existing) throw fetchErr || new Error('Trip not found');
    const deliveredValue = Math.max(
      0,
      Number(existing.expected_invoice_value_inr || 0) - retInv * Number(cfg.rspRates.kg14)
    );
    const variance = totalCollected - deliveredValue;
    const { data, error } = await supabase
      .from('driver_vehicle_logs')
      .update({
        billing_in_by: user.user_id,
        billing_in_name: user.full_name,
        billing_in_at: new Date().toISOString(),
        billing_returned_invoices: retInv,
        iocl_upi_inr: upiAmt,
        pos_machine_inr: posAmt,
        cash_collected_inr: 0,
        prepaid_online_inr: preAmt,
        pos_slip_photo_path: payload.pos_slip_photo_path || null,
        payment_variance_inr: variance,
      })
      .eq('trip_id', tripId)
      .select()
      .single();
    if (error) throw error;
    await this._syncFraudAlertsSupabase(data, user);
    return data;
  },

  async authenticateAndForwardTrip(tripId, discrepancyNotes = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager (Manager) or Agency Head can authenticate trips.');
    const cleanNotes = String(discrepancyNotes || '').trim();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const trip = db.trips.find((t) => t.trip_id === tripId);
      if (!trip) throw new Error('Trip not found');
      if (['AUTHENTICATED', 'AUTHENTICATED_WITH_VARIANCE'].includes(trip.corroboration_status)) {
        throw new Error('Trip is already authenticated and locked.');
      }
      if (!trip.driver_submitted_at || !trip.godown_in_at) {
        throw new Error('Driver Close Trip and Godown Gate In must be completed before authentication.');
      }
      const ev = evaluateTripCorroboration(trip);
      if (ev.computedStatus === 'DISCREPANCY' && cleanNotes.length < 10) {
        throw new Error('Discrepancy trip requires a resolution note of at least 10 characters.');
      }
      trip.corroboration_status = ev.computedStatus === 'DISCREPANCY' ? 'AUTHENTICATED_WITH_VARIANCE' : 'AUTHENTICATED';
      trip.discrepancy_notes = cleanNotes;
      trip.corroborated_by = user.user_id;
      trip.corroborated_name = user.full_name;
      trip.corroborated_at = new Date().toISOString();
      trip.forwarded_to_head = true;
      appendDemoAudit(db, user, 'TRIP_CORROBORATED', {
        trip_id: trip.trip_id,
        status: trip.corroboration_status,
        note: cleanNotes,
      });
      saveDb(db);
      return trip;
    }

    const { data: existing, error: fErr } = await supabase.from('driver_vehicle_logs').select('*').eq('trip_id', tripId).single();
    if (fErr || !existing) throw fErr || new Error('Trip not found');
    const ev = evaluateTripCorroboration(existing);
    if (ev.computedStatus === 'DISCREPANCY' && cleanNotes.length < 10) {
      throw new Error('Discrepancy trip requires a resolution note of at least 10 characters.');
    }
    const status = ev.computedStatus === 'DISCREPANCY' ? 'AUTHENTICATED_WITH_VARIANCE' : 'AUTHENTICATED';
    const { data, error } = await supabase
      .from('driver_vehicle_logs')
      .update({
        corroboration_status: status,
        discrepancy_notes: cleanNotes,
        corroborated_by: user.user_id,
        corroborated_name: user.full_name,
        corroborated_at: new Date().toISOString(),
        forwarded_to_head: true,
      })
      .eq('trip_id', tripId)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async _syncFraudAlertsSupabase(trip, actor) {
    const cfg = await this.getConfig(actor);
    const { data: allTrips } = await supabase.from('driver_vehicle_logs').select('*').limit(50);
    const flags = detectTripFraudFlags(trip, allTrips || [], cfg);
    try {
      await supabase.from('driver_vehicle_logs').update({ fraud_flags: flags }).eq('trip_id', trip.trip_id);
    } catch {
      // best-effort fraud flag sync
    }
    const { data: existingAlerts } = await supabase
      .from('operational_alerts')
      .select('alert_type')
      .eq('trip_id', trip.trip_id)
      .is('acknowledged_at', null);
    const existingSet = new Set((existingAlerts || []).map((a) => a.alert_type));
    for (const f of flags) {
      if (existingSet.has(f.type)) continue;
      await supabase.from('operational_alerts').insert({
        severity: f.severity,
        alert_type: f.type,
        vehicle_reg_no: trip.vehicle_reg_no,
        trip_id: trip.trip_id,
        target_roles: ['DRIVER', 'OPS_MANAGER', 'AGENCY_HEAD'],
        message: f.message,
      });
      await insertLiveAudit(actor, 'ALERT_RAISED', { type: f.type, vehicle: trip.vehicle_reg_no });
    }
  },

  // ---------------------------------------------------------------------------
  // REPAIRS LOG
  // ---------------------------------------------------------------------------
  async listRepairs(filters = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    let rows;
    if (IS_DEMO_MODE) {
      rows = [...loadDb().repairs];
    } else {
      let q = supabase.from('vehicle_repairs_log').select('*').order('repair_date', { ascending: false });
      if (filters.vehicle_reg_no) q = q.eq('vehicle_reg_no', filters.vehicle_reg_no);
      const { data, error } = await q;
      if (error) throw error;
      rows = data || [];
    }
    return rows.filter((r) => {
      if (filters.vehicle_reg_no && r.vehicle_reg_no !== filters.vehicle_reg_no) return false;
      if (filters.fromDate && r.repair_date < filters.fromDate) return false;
      if (filters.toDate && r.repair_date > filters.toDate) return false;
      return true;
    });
  },

  async addRepair(payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['DRIVER', 'CO_DRIVER', 'MECHANIC', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Unauthorized role for logging vehicle repairs.');
    }
    const ALLOWED_REPAIR_CATS = [
      'Tyre/Puncture',
      'Engine/Oil Service',
      'Brakes/Electrical',
      'Safety Gear/Arrestor',
      'PUC/Insurance Renewal',
      'Other',
    ];
    if (!ALLOWED_REPAIR_CATS.includes(payload.category)) {
      throw new Error('Invalid repair category.');
    }
    const rDate = assertStrictIsoDate(payload.repair_date || getIstToday(), 'Repair Date');
    const odo = toNonNegInt(payload.odometer_km, 'Odometer', MAX_ODO_KM);
    const cost = toNonNegNum(payload.cost_inr, 'Repair Cost');
    const desc = String(payload.description || '').trim();
    const shop = String(payload.workshop_name || '').trim();
    const bill = String(payload.bill_no || '').trim();
    if (!desc || !shop || !bill) throw new Error('Description, workshop name, and bill number are required.');

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = {
        repair_id: `rep-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        repair_date: rDate,
        vehicle_reg_no: String(payload.vehicle_reg_no || '').trim(),
        odometer_km: odo,
        category: payload.category,
        description: desc,
        workshop_name: shop,
        bill_no: bill,
        cost_inr: cost,
        bill_photo_data_url: safeImageSrc(payload.bill_photo_data_url),
        bill_photo_path: payload.bill_photo_path || null,
        logged_by: user.user_id,
        logged_by_name: user.full_name,
        verified_by: null,
        verified_by_name: null,
        verified_at: null,
      };
      db.repairs.unshift(rec);
      appendDemoAudit(db, user, 'REPAIR_LOGGED', { vehicle: rec.vehicle_reg_no, cost_inr: rec.cost_inr });
      if (cost > 0) {
        await routeExpenditureToAccounts({
          db,
          user,
          expense_date: rDate,
          category: 'VEHICLE_PETTY',
          description: `Vehicle Repair — ${rec.vehicle_reg_no}: ${desc}`,
          amount_inr: cost,
          bill_voucher_no: bill,
          justification: `Workshop: ${shop} (@ ${odo} km).`,
          other_funding_source: `Vehicle Repair Bill (${shop})`,
          source_ref_type: 'VEHICLE_REPAIR',
          source_ref_id: rec.repair_id,
        });
      }
      saveDb(db);
      return rec;
    }
    const { data, error } = await supabase
      .from('vehicle_repairs_log')
      .insert({
        repair_date: rDate,
        vehicle_reg_no: String(payload.vehicle_reg_no || '').trim(),
        odometer_km: odo,
        category: payload.category,
        description: desc,
        workshop_name: shop,
        bill_no: bill,
        cost_inr: cost,
        bill_photo_path: payload.bill_photo_path || null,
        logged_by: user.user_id,
        logged_by_name: user.full_name,
      })
      .select()
      .single();
    if (error) throw error;
    if (cost > 0) {
      await routeExpenditureToAccounts({
        user,
        expense_date: rDate,
        category: 'VEHICLE_PETTY',
        description: `Vehicle Repair — ${data.vehicle_reg_no}: ${desc}`,
        amount_inr: cost,
        bill_voucher_no: bill,
        justification: `Workshop: ${shop} (@ ${odo} km).`,
        other_funding_source: `Vehicle Repair Bill (${shop})`,
        source_ref_type: 'VEHICLE_REPAIR',
        source_ref_id: data.repair_id,
      });
    }
    return data;
  },

  async verifyRepair(repairId) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager or Agency Head can verify repair bills.');
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const r = db.repairs.find((x) => x.repair_id === repairId);
      if (!r) throw new Error('Repair record not found');
      if (r.verified_at) throw new Error('Repair bill is already verified.');
      if (r.logged_by === user.user_id) {
        throw new Error('Maker-Checker Violation: Repair logger cannot self-verify repair bill.');
      }
      r.verified_by = user.user_id;
      r.verified_by_name = user.full_name;
      r.verified_at = new Date().toISOString();
      appendDemoAudit(db, user, 'REPAIR_VERIFIED', { repair_id: repairId });
      saveDb(db);
      return r;
    }
    const { data, error } = await supabase
      .from('vehicle_repairs_log')
      .update({
        verified_by: user.user_id,
        verified_by_name: user.full_name,
        verified_at: new Date().toISOString(),
      })
      .eq('repair_id', repairId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'REPAIR_VERIFIED', { repair_id: repairId });
    return data;
  },

  // ---------------------------------------------------------------------------
  // GODOWN STOCK, EOD PHYSICAL AUTHENTICATION & DAILY SALES SUMMARY (DSS)
  // ---------------------------------------------------------------------------
  async listStockEntries(dateStr = getIstToday()) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (IS_DEMO_MODE) {
      const list = loadDb().stockEntries || [];
      return dateStr === 'ALL' ? list : list.filter((e) => e.entry_date === dateStr);
    }
    let q = supabase.from('godown_stock_entries').select('*').order('created_at', { ascending: true });
    if (dateStr !== 'ALL') q = q.eq('entry_date', dateStr);
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  },

  async addStockEntry(payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cfg = await this.getConfig(user);
    await assertOpsWrite(user, cfg);
    if (!userHasRole(user, ['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Forbidden');
    }
    if (!['OPENING_STOCK', 'PLANT_RECEIPT'].includes(payload.entry_type)) {
      throw new Error('Invalid stock entry type.');
    }
    if (cfg?.photoMandates?.mandate_godown_register_photo && !payload.register_photo_data_url) {
      throw new Error('Manager Mandate Active: Capture or upload the Godown Daily Update Register page photo before saving.');
    }

    const entryDate = assertStrictIsoDate(payload.entry_date || getIstToday(), 'Stock Entry Date');
    const f14 = toNonNegInt(payload.filled_14kg, '14.2 kg Filled');
    const f19 = toNonNegInt(payload.filled_19kg, '19 kg Filled');
    const f5 = toNonNegInt(payload.filled_5kg, '5 kg Filled');
    const emptyTot = toNonNegInt(payload.empty_total, 'Empty Total');
    const prQty = toNonNegInt(payload.pr_stock_qty, 'PR Stock Qty');
    const hoseQty = toNonNegInt(payload.suraksha_hose_qty, 'Suraksha Hose Qty');
    const sqcWeighed = toNonNegInt(payload.sqc_cylinders_weighed, 'SQC Cylinders Weighed');
    const sqcUW = toNonNegInt(payload.sqc_underweight_count, 'SQC Underweight Count');
    const sqcLeak = toNonNegInt(payload.sqc_leak_defective_count, 'SQC Leak/Defective Count');
    const invAmt = toNonNegNum(payload.invoice_amount_inr, 'Invoice Amount');

    const isPlant = payload.entry_type === 'PLANT_RECEIPT';
    const rawPay = String(payload.payment_status || 'PAID_PAD').toUpperCase();
    const payStatus = isPlant ? (['CREDIT', 'PAID', 'PAID_PAD'].includes(rawPay) ? rawPay : 'PAID_PAD') : 'PAID';
    const dueDate = payStatus === 'CREDIT'
      ? assertStrictIsoDate(payload.payment_due_date || addDaysToIsoDate(entryDate, 5), 'Payment Due Date')
      : null;

    const canAddLabour = userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']);
    const labourAmt = isPlant && canAddLabour ? toNonNegNum(payload.labour_charges_inr, 'Labour Charges', 100000) : 0;
    const labourRem = labourAmt > 0 ? String(payload.labour_remarks || '').trim() : '';
    if (labourAmt > 0 && labourRem.length < 3) {
      throw new Error('Enter brief unloading labour remarks (e.g. 4 loaders unloading).');
    }
    const labourFromAdv = labourAmt > 0 && Boolean(payload.labour_paid_from_advance);
    const nowIso = new Date().toISOString();

    const gdnNorm =
      isPlant && payload.godown_receipt_checks_json
        ? normalizeReceiptChecklist(IOCL_RECEIPT_GODOWN_CHECKS, payload.godown_receipt_checks_json, nowIso, user.full_name)
        : null;
    const gdnDone = Boolean(gdnNorm?.allConfirmed);

    const safeRecord = {
      entry_date: entryDate,
      entry_type: payload.entry_type,
      plant_truck_no: isPlant ? String(payload.plant_truck_no || '').trim() || null : null,
      challan_no: isPlant ? String(payload.challan_no || '').trim() || null : null,
      filled_14kg: f14,
      filled_19kg: f19,
      filled_5kg: f5,
      empty_total: emptyTot,
      pr_stock_qty: prQty,
      suraksha_hose_qty: hoseQty,
      sqc_cylinders_weighed: sqcWeighed,
      sqc_underweight_count: sqcUW,
      sqc_leak_defective_count: sqcLeak,
      sqc_calibrated_scale_ok: payload.sqc_calibrated_scale_ok !== false,
      payment_status: payStatus,
      invoice_amount_inr: invAmt,
      payment_ref: String(payload.payment_ref || '').trim(),
      payment_due_date: dueDate,
      payment_cleared_by: null,
      payment_cleared_name: null,
      payment_cleared_at: null,
      payment_clearance_remarks: '',
      labour_charges_inr: labourAmt,
      labour_remarks: labourRem,
      labour_logged_by: labourAmt > 0 ? user.user_id : null,
      labour_logged_by_name: labourAmt > 0 ? user.full_name : null,
      labour_logged_by_role: labourAmt > 0 ? user.role : null,
      labour_logged_at: labourAmt > 0 ? nowIso : null,
      labour_paid_from_advance: labourFromAdv,
      labour_advance_drawal_id: null,
      godown_receipt_checks_json: gdnNorm ? gdnNorm.map : null,
      godown_checks_completed_by: gdnDone ? user.user_id : null,
      godown_checks_completed_name: gdnDone ? user.full_name : null,
      godown_checks_completed_at: gdnDone ? nowIso : null,
      manager_receipt_checks_json: null,
      manager_checks_completed_by: null,
      manager_checks_completed_name: null,
      manager_checks_completed_at: null,
      manager_receipt_remarks: '',
      entered_by: user.user_id,
      entered_by_name: user.full_name,
      entered_by_mobile: user.mobile_no,
      is_initial_seed: Boolean(payload.is_initial_seed),
      onboarding_status: payload.is_initial_seed
        ? userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])
          ? 'APPROVED'
          : userHasRole(user, ['SHIFT_SUPERVISOR'])
          ? 'PENDING_MANAGER'
          : 'PENDING_SUPERVISOR'
        : 'APPROVED',
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      let activeDrawalId = null;
      if (labourFromAdv) {
        const activeDrawal = (db.cashAdvanceDrawals || []).find((d) => d.status === 'ACTIVE');
        if (!activeDrawal) {
          throw new Error('No ACTIVE Manager Cash Advance drawal exists. Accounts must issue a cash advance drawal first or select Direct Paid.');
        }
        activeDrawalId = activeDrawal.drawal_id;
      }
      const rec = {
        entry_id: `stk-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        ...safeRecord,
        labour_advance_drawal_id: activeDrawalId,
        register_photo_data_url: safeImageSrc(payload.register_photo_data_url),
        ocr_extracted_summary: payload.ocr_extracted_summary ? String(payload.ocr_extracted_summary).slice(0, 300) : null,
        created_at: nowIso,
      };
      db.stockEntries.push(rec);
      appendDemoAudit(db, user, 'PLANT_RECEIPT_LOGGED', {
        type: rec.entry_type,
        filled_14kg: rec.filled_14kg,
        payment_status: rec.payment_status,
        labour_charges_inr: rec.labour_charges_inr,
        labour_logged_by_role: rec.labour_logged_by_role,
        labour_paid_from_advance: rec.labour_paid_from_advance,
        godown_stage1_done: gdnDone,
        has_register_photo: Boolean(rec.register_photo_data_url),
      });
      if (gdnDone) {
        appendDemoAudit(db, user, 'STOCK_RECEIPT_GODOWN_CHECKED', { entry_id: rec.entry_id, challan: rec.challan_no });
      }
      if (isPlant && payStatus === 'PAID_PAD' && invAmt > 0) {
        if (!Array.isArray(db.padLedger)) db.padLedger = [];
        const sortedPad = [...db.padLedger].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        const prevBal = sortedPad.length ? Number(sortedPad[0].balance_after_inr || 0) : 0;
        const nextBal = Number((prevBal - invAmt).toFixed(2));
        rec.pad_deducted_inr = invAmt;
        db.padLedger.unshift({
          pad_txn_id: `pad-${Date.now()}-${cryptoRandomTokenHex(2)}`,
          txn_date: rec.entry_date || entryDate,
          txn_type: 'STOCK_RECEIPT_DEBIT',
          amount_inr: invAmt,
          balance_after_inr: nextBal,
          stock_entry_id: rec.entry_id,
          reference_no: rec.challan_no || rec.plant_truck_no || '',
          remarks: `Plant Stock Receipt PAD Debit (${rec.filled_14kg}×14.2kg / ${rec.filled_19kg}×19kg / ${rec.filled_5kg}×5kg)`,
          created_by: user.user_id,
          created_by_name: user.full_name,
          created_by_role: user.role,
          created_at: nowIso,
        });
        appendDemoAudit(db, user, 'PAD_STOCK_RECEIPT_DEBITED', {
          entry_id: rec.entry_id,
          amount_inr: invAmt,
          balance_after_inr: nextBal,
        });
      }
      if (labourAmt > 0) {
        await routeExpenditureToAccounts({
          db,
          user,
          expense_date: rec.entry_date || getIstToday(),
          category: 'UNLOADING_LABOUR',
          description: `Plant Unloading Labour — Challan ${rec.challan_no} (${rec.filled_14kg}×14kg / ${rec.filled_19kg}×19kg)`,
          amount_inr: labourAmt,
          bill_voucher_no: rec.challan_no || rec.entry_id,
          justification: `Logged at plant load unloading (${rec.labour_paid_from_advance ? 'drawn from ₹5k advance' : 'direct paid'}).`,
          other_funding_source: rec.labour_paid_from_advance ? 'Plant Labour (₹5k Advance via Stock)' : 'Plant Labour (Direct)',
          source_ref_type: 'PLANT_LABOUR',
          source_ref_id: rec.entry_id,
          auto_routed_from_stock: true,
        });
      }
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase
      .from('godown_stock_entries')
      .insert(safeRecord)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'PLANT_RECEIPT_LOGGED', {
      type: data.entry_type,
      filled_14kg: data.filled_14kg,
      payment_status: data.payment_status,
      labour_charges_inr: data.labour_charges_inr,
      labour_paid_from_advance: data.labour_paid_from_advance,
      godown_stage1_done: gdnDone,
    });
    if (gdnDone) {
      await insertLiveAudit(user, 'STOCK_RECEIPT_GODOWN_CHECKED', { entry_id: data.entry_id, challan: data.challan_no });
    }
    if (isPlant && payStatus === 'PAID_PAD' && invAmt > 0) {
      try {
        const { error: padRpcErr } = await supabase.rpc('record_pad_stock_debit', {
          p_stock_entry_id: data.entry_id,
          p_amount_inr: invAmt,
          p_txn_date: data.entry_date || entryDate,
          p_reference_no: data.challan_no || data.plant_truck_no || '',
          p_remarks: `Plant Stock Receipt PAD Debit (${data.filled_14kg}×14.2kg / ${data.filled_19kg}×19kg / ${data.filled_5kg}×5kg)`,
        });
        if (padRpcErr) throw padRpcErr;
      } catch (padErr) {
        // Non-blocking audit fallback if PAD RPC temporarily unavailable
        await insertLiveAudit(user, 'PAD_STOCK_RECEIPT_DEBITED', { entry_id: data.entry_id, amount_inr: invAmt, note: padErr?.message });
      }
    }
    if (labourAmt > 0) {
      await routeExpenditureToAccounts({
        user,
        expense_date: data.entry_date || getIstToday(),
        category: 'UNLOADING_LABOUR',
        description: `Plant Unloading Labour — Challan ${data.challan_no} (${data.filled_14kg}×14kg / ${data.filled_19kg}×19kg)`,
        amount_inr: labourAmt,
        bill_voucher_no: data.challan_no || data.entry_id,
        justification: `Logged at plant load unloading (${data.labour_paid_from_advance ? 'drawn from ₹5k advance' : 'direct paid'}).`,
        other_funding_source: data.labour_paid_from_advance ? 'Plant Labour (₹5k Advance via Stock)' : 'Plant Labour (Direct)',
        source_ref_type: 'PLANT_LABOUR',
        source_ref_id: data.entry_id,
        auto_routed_from_stock: true,
      });
    }
    return data;
  },

  async submitGodownReceiptChecks(entryId, checkedKeys = []) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Godown Keeper, Supervisor, Manager, or Agency Head can complete Stage 1 Plant Receipt Checks.');
    }
    const nowIso = new Date().toISOString();
    const norm = normalizeReceiptChecklist(IOCL_RECEIPT_GODOWN_CHECKS, checkedKeys, nowIso, user.full_name);
    if (!norm.allConfirmed) {
      throw new Error('All 5 Stage 1 Godown Keeper receipt safety & SQC checks must be confirmed.');
    }
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.stockEntries || []).find((s) => s.entry_id === entryId);
      if (!rec || rec.entry_type !== 'PLANT_RECEIPT') throw new Error('Plant stock receipt entry not found.');
      if (rec.godown_checks_completed_at) {
        throw new Error('Stage 1 Godown Keeper receipt checks are already completed and locked.');
      }
      rec.godown_receipt_checks_json = norm.map;
      rec.godown_checks_completed_by = user.user_id;
      rec.godown_checks_completed_name = user.full_name;
      rec.godown_checks_completed_at = nowIso;
      appendDemoAudit(db, user, 'STOCK_RECEIPT_GODOWN_CHECKED', {
        entry_id: entryId,
        challan: rec.challan_no,
        plant_truck_no: rec.plant_truck_no,
      });
      saveDb(db);
      return rec;
    }
    const { data: existing, error: fetchErr } = await supabase
      .from('godown_stock_entries')
      .select('entry_id, entry_type, godown_checks_completed_at, challan_no')
      .eq('entry_id', entryId)
      .single();
    if (fetchErr || !existing || existing.entry_type !== 'PLANT_RECEIPT') {
      throw new Error('Plant stock receipt entry not found.');
    }
    if (existing.godown_checks_completed_at) {
      throw new Error('Stage 1 Godown Keeper receipt checks are already completed and locked.');
    }
    const { data, error } = await supabase
      .from('godown_stock_entries')
      .update({
        godown_receipt_checks_json: norm.map,
        godown_checks_completed_by: user.user_id,
        godown_checks_completed_name: user.full_name,
        godown_checks_completed_at: nowIso,
      })
      .eq('entry_id', entryId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'STOCK_RECEIPT_GODOWN_CHECKED', { entry_id: entryId, challan: data.challan_no });
    return data;
  },

  async submitManagerReceiptChecks(entryId, { checkedKeys = [], labourChargesInr, labourRemarks, labourPaidFromAdvance, managerRemarks = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Manager or Agency Head can complete Stage 2 sequential receipt verification.');
    }
    const nowIso = new Date().toISOString();
    const norm = normalizeReceiptChecklist(IOCL_RECEIPT_MANAGER_CHECKS, checkedKeys, nowIso, user.full_name);
    if (!norm.allConfirmed) {
      throw new Error('All 5 Manager IOCL receipt checks must be completed in step-by-step sequence.');
    }
    const cleanMgrRemarks = String(managerRemarks || '').trim();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.stockEntries || []).find((s) => s.entry_id === entryId);
      if (!rec || rec.entry_type !== 'PLANT_RECEIPT') throw new Error('Plant stock receipt entry not found.');
      if (!rec.godown_checks_completed_at) {
        throw new Error('Stage 1 Required: Godown Keeper must complete the 5-point unloading & SQC checks first.');
      }
      if (rec.manager_checks_completed_at) {
        throw new Error('Stage 2 Manager receipt verification is already signed off and locked.');
      }
      if (rec.godown_checks_completed_by === user.user_id) {
        throw new Error('Maker-Checker Violation: Same person cannot complete both Stage 1 Godown and Stage 2 Manager receipt checks.');
      }
      if (labourChargesInr !== undefined && labourChargesInr !== null && labourChargesInr !== '') {
        const amt = toNonNegNum(labourChargesInr, 'Labour Charge', 100000);
        const cleanLabRem = String(labourRemarks ?? rec.labour_remarks ?? '').trim();
        if (amt > 0 && cleanLabRem.length < 3) {
          throw new Error('Enter brief unloading labour remarks for Accounts (e.g. 4 loaders unloading).');
        }
        const fromAdv =
          amt > 0
            ? labourPaidFromAdvance !== undefined
              ? Boolean(labourPaidFromAdvance)
              : Boolean(rec.labour_paid_from_advance)
            : false;
        let advDrawalId = null;
        if (fromAdv) {
          if (rec.labour_advance_drawal_id) {
            const linked = (db.cashAdvanceDrawals || []).find((d) => d.drawal_id === rec.labour_advance_drawal_id);
            if (linked?.status === 'CLOSED') {
              throw new Error('Cannot modify labour linked to an already-closed Cash Advance drawal.');
            }
            advDrawalId = rec.labour_advance_drawal_id;
          } else {
            const activeDrawal = (db.cashAdvanceDrawals || []).find((d) => d.status === 'ACTIVE');
            if (!activeDrawal) {
              throw new Error('No ACTIVE Manager Cash Advance drawal exists. Accounts must issue a cash advance drawal first or select Direct Paid.');
            }
            advDrawalId = activeDrawal.drawal_id;
          }
        }
        rec.labour_charges_inr = amt;
        rec.labour_remarks = amt > 0 ? cleanLabRem : '';
        rec.labour_logged_by = amt > 0 ? user.user_id : null;
        rec.labour_logged_by_name = amt > 0 ? user.full_name : null;
        rec.labour_logged_by_role = amt > 0 ? user.role : null;
        rec.labour_logged_at = amt > 0 ? nowIso : null;
        rec.labour_paid_from_advance = fromAdv;
        rec.labour_advance_drawal_id = advDrawalId;
      }
      rec.manager_receipt_checks_json = norm.map;
      rec.manager_checks_completed_by = user.user_id;
      rec.manager_checks_completed_name = user.full_name;
      rec.manager_checks_completed_at = nowIso;
      rec.manager_receipt_remarks = cleanMgrRemarks;
      appendDemoAudit(db, user, 'STOCK_RECEIPT_MANAGER_VERIFIED', {
        entry_id: entryId,
        challan: rec.challan_no,
        labour_charges_inr: rec.labour_charges_inr,
      });
      saveDb(db);
      return rec;
    }

    const { data: existing, error: fetchErr } = await supabase
      .from('godown_stock_entries')
      .select('*')
      .eq('entry_id', entryId)
      .single();
    if (fetchErr || !existing || existing.entry_type !== 'PLANT_RECEIPT') {
      throw fetchErr || new Error('Plant stock receipt entry not found.');
    }
    if (!existing.godown_checks_completed_at) {
      throw new Error('Stage 1 Required: Godown Keeper must complete the 5-point unloading & SQC checks first.');
    }
    if (existing.manager_checks_completed_at) {
      throw new Error('Stage 2 Manager receipt verification is already signed off and locked.');
    }
    if (existing.godown_checks_completed_by === user.user_id) {
      throw new Error('Maker-Checker Violation: Same person cannot complete both Stage 1 Godown and Stage 2 Manager receipt checks.');
    }
    const updatePatch = {
      manager_receipt_checks_json: norm.map,
      manager_checks_completed_by: user.user_id,
      manager_checks_completed_name: user.full_name,
      manager_checks_completed_at: nowIso,
      manager_receipt_remarks: cleanMgrRemarks,
    };
    if (labourChargesInr !== undefined && labourChargesInr !== null && labourChargesInr !== '') {
      const amt = toNonNegNum(labourChargesInr, 'Labour Charge', 100000);
      const cleanLabRem = String(labourRemarks ?? existing.labour_remarks ?? '').trim();
      if (amt > 0 && cleanLabRem.length < 3) throw new Error('Enter brief unloading labour remarks.');
      const fromAdv =
        amt > 0
          ? labourPaidFromAdvance !== undefined
            ? Boolean(labourPaidFromAdvance)
            : Boolean(existing.labour_paid_from_advance)
          : false;
      updatePatch.labour_charges_inr = amt;
      updatePatch.labour_remarks = amt > 0 ? cleanLabRem : '';
      updatePatch.labour_paid_from_advance = fromAdv;
      updatePatch.labour_logged_by = amt > 0 ? user.user_id : null;
      updatePatch.labour_logged_by_name = amt > 0 ? user.full_name : null;
      updatePatch.labour_logged_by_role = amt > 0 ? user.role : null;
      updatePatch.labour_logged_at = amt > 0 ? nowIso : null;
    }
    const { data, error } = await supabase
      .from('godown_stock_entries')
      .update(updatePatch)
      .eq('entry_id', entryId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'STOCK_RECEIPT_MANAGER_VERIFIED', {
      entry_id: entryId,
      challan: data.challan_no,
      labour_charges_inr: data.labour_charges_inr,
    });
    return data;
  },

  async updateStockReceiptLabour(entryId, labourChargesInr, labourRemarks = '', opts = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Manager, Supervisor, or Agency Head can record plant receipt labour expenditure.');
    }
    const amt = toNonNegNum(labourChargesInr, 'Labour Charge', 100000);
    const cleanRem = String(labourRemarks || '').trim();
    if (amt > 0 && cleanRem.length < 3) {
      throw new Error('Enter brief labour/unloading remarks (e.g. 4 loaders unloading).');
    }
    const hasAdvOpt = opts && opts.labourPaidFromAdvance !== undefined;
    const nowIso = new Date().toISOString();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.stockEntries || []).find((s) => s.entry_id === entryId);
      if (!rec) throw new Error('Stock receipt entry not found.');
      if (rec.entry_type !== 'PLANT_RECEIPT') {
        throw new Error('Unloading labour charges apply only to IOCL Plant Truck Receipts.');
      }
      if (rec.manager_checks_completed_at) {
        throw new Error('Receipt Stage 2 is signed off; labour expenditure is locked.');
      }
      if (rec.labour_advance_drawal_id) {
        const linked = (db.cashAdvanceDrawals || []).find((d) => d.drawal_id === rec.labour_advance_drawal_id);
        if (linked?.status === 'CLOSED') {
          throw new Error('Cannot modify labour expenditure linked to an already-closed Cash Advance drawal.');
        }
      }
      const fromAdv = amt > 0 ? (hasAdvOpt ? Boolean(opts.labourPaidFromAdvance) : Boolean(rec.labour_paid_from_advance)) : false;
      let advDrawalId = null;
      if (fromAdv) {
        if (rec.labour_advance_drawal_id) {
          advDrawalId = rec.labour_advance_drawal_id;
        } else {
          const activeDrawal = (db.cashAdvanceDrawals || []).find((d) => d.status === 'ACTIVE');
          if (!activeDrawal) {
            throw new Error('No ACTIVE Manager Cash Advance drawal exists. Accounts must issue a cash advance drawal first or select Direct Paid.');
          }
          advDrawalId = activeDrawal.drawal_id;
        }
      }
      rec.labour_charges_inr = amt;
      rec.labour_remarks = amt > 0 ? cleanRem : '';
      rec.labour_logged_by = amt > 0 ? user.user_id : null;
      rec.labour_logged_by_name = amt > 0 ? user.full_name : null;
      rec.labour_logged_by_role = amt > 0 ? user.role : null;
      rec.labour_logged_at = amt > 0 ? nowIso : null;
      rec.labour_paid_from_advance = fromAdv;
      rec.labour_advance_drawal_id = advDrawalId;
      appendDemoAudit(db, user, 'RECEIPT_LABOUR_EXPENDITURE_LOGGED', {
        entry_id: entryId,
        challan: rec.challan_no,
        labour_charges_inr: amt,
        paid_by_role: user.role,
        labour_paid_from_advance: fromAdv,
        remarks: cleanRem,
      });
      saveDb(db);
      return rec;
    }
    const { data: existing, error: fetchErr } = await supabase
      .from('godown_stock_entries')
      .select('entry_id, entry_type, manager_checks_completed_at, labour_paid_from_advance')
      .eq('entry_id', entryId)
      .single();
    if (fetchErr || !existing) throw fetchErr || new Error('Stock receipt entry not found.');
    if (existing.entry_type !== 'PLANT_RECEIPT') {
      throw new Error('Unloading labour charges apply only to IOCL Plant Truck Receipts.');
    }
    if (existing.manager_checks_completed_at) {
      throw new Error('Receipt Stage 2 is signed off; labour expenditure is locked.');
    }
    const fromAdv = amt > 0 ? (hasAdvOpt ? Boolean(opts.labourPaidFromAdvance) : Boolean(existing.labour_paid_from_advance)) : false;
    const { data, error } = await supabase
      .from('godown_stock_entries')
      .update({
        labour_charges_inr: amt,
        labour_remarks: amt > 0 ? cleanRem : '',
        labour_logged_by: amt > 0 ? user.user_id : null,
        labour_logged_by_name: amt > 0 ? user.full_name : null,
        labour_logged_by_role: amt > 0 ? user.role : null,
        labour_logged_at: amt > 0 ? nowIso : null,
        labour_paid_from_advance: fromAdv,
      })
      .eq('entry_id', entryId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'RECEIPT_LABOUR_EXPENDITURE_LOGGED', {
      entry_id: entryId,
      challan: data.challan_no,
      labour_charges_inr: amt,
      paid_by_role: user.role,
      labour_paid_from_advance: fromAdv,
    });
    return data;
  },

  async clearStockIntakePayment(entryId, paymentRef, remarks = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Accounts, Manager, or Agency Head can clear stock intake payment.');
    }
    const ref = String(paymentRef || '').trim();
    if (!UTR_REGEX.test(ref)) {
      throw new Error('Enter a valid UTR / RTGS / IOCL Portal Payment Reference (6–40 alphanumeric chars).');
    }
    const cleanRem = String(remarks || '').trim();
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.stockEntries || []).find((s) => s.entry_id === entryId);
      if (!rec) throw new Error('Stock intake record not found.');
      if (rec.payment_status !== 'CREDIT') {
        throw new Error('Only pending CREDIT stock intake entries can be cleared.');
      }
      if (rec.entered_by === user.user_id) {
        throw new Error('Maker-Checker Violation: Stock intake creator cannot self-clear payment.');
      }
      const dup = (db.stockEntries || []).find(
        (s) =>
          s.entry_id !== entryId &&
          s.entry_type === 'PLANT_RECEIPT' &&
          ['PAID', 'CLEARED'].includes(s.payment_status) &&
          String(s.payment_ref || '').trim().toUpperCase() === ref.toUpperCase()
      );
      if (dup) {
        throw new Error(`Duplicate UTR/Payment Reference: "${ref}" is already used on another plant receipt.`);
      }
      rec.payment_status = 'CLEARED';
      rec.payment_ref = ref;
      rec.payment_cleared_by = user.user_id;
      rec.payment_cleared_name = user.full_name;
      rec.payment_cleared_at = nowIso;
      if (cleanRem) rec.payment_clearance_remarks = cleanRem;
      appendDemoAudit(db, user, 'STOCK_INTAKE_PAYMENT_CLEARED', { entry_id: entryId, challan: rec.challan_no, payment_ref: ref });
      saveDb(db);
      return rec;
    }

    const { data: existing, error: fErr } = await supabase
      .from('godown_stock_entries')
      .select('*')
      .eq('entry_id', entryId)
      .single();
    if (fErr || !existing) throw fErr || new Error('Stock intake record not found.');
    if (existing.payment_status !== 'CREDIT') {
      throw new Error('Only pending CREDIT stock intake entries can be cleared.');
    }
    if (existing.entered_by === user.user_id) {
      throw new Error('Maker-Checker Violation: Stock intake creator cannot self-clear payment.');
    }
    const { data, error } = await supabase
      .from('godown_stock_entries')
      .update({
        payment_status: 'CLEARED',
        payment_ref: ref,
        payment_cleared_by: user.user_id,
        payment_cleared_name: user.full_name,
        payment_cleared_at: nowIso,
        payment_clearance_remarks: cleanRem,
      })
      .eq('entry_id', entryId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'STOCK_INTAKE_PAYMENT_CLEARED', { entry_id: entryId, challan: data.challan_no, payment_ref: ref });
    return data;
  },

  async listCreditSales() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (IS_DEMO_MODE) return loadDb().creditSales || [];
    const { data, error } = await supabase
      .from('credit_sales')
      .select('*')
      .order('sale_date', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async logCreditSale({ sale_date, party_name, destination_type = 'LGS', cylinders_14kg = 0, cylinders_19kg = 0, cylinders_5kg = 0, amount_inr = 0, remarks = '', is_truckload = false, vehicle_or_challan_ref = '' }) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['BILLING_CLERK', 'ACCOUNTS', 'SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Forbidden');
    }
    const cleanParty = String(party_name || '').trim();
    if (cleanParty.length < 3) throw new Error('Enter LGS / institutional buyer name.');
    const sDate = assertStrictIsoDate(sale_date || getIstToday(), 'Sale Date');
    const dueDate = addDaysToIsoDate(sDate, 5);
    const q14 = toNonNegInt(cylinders_14kg, '14.2 kg Cylinders');
    const q19 = toNonNegInt(cylinders_19kg, '19 kg Cylinders');
    const q5 = toNonNegInt(cylinders_5kg, '5 kg Cylinders');
    if (q14 + q19 + q5 < 1) {
      throw new Error('Enter at least 1 cylinder for a credit sale.');
    }
    const amt = toPosNum(amount_inr, 'Credit Sale Invoice Amount');

    const rec = {
      credit_sale_id: `cs-${Date.now()}-${cryptoRandomTokenHex(2)}`,
      sale_date: sDate,
      party_name: cleanParty,
      destination_type: String(destination_type || 'LGS').trim() || 'LGS',
      cylinders_14kg: q14,
      cylinders_19kg: q19,
      cylinders_5kg: q5,
      amount_inr: amt,
      due_date: dueDate,
      status: 'CREDIT_PENDING',
      payment_ref: '',
      is_truckload: Boolean(is_truckload),
      vehicle_or_challan_ref: String(vehicle_or_challan_ref || '').trim().slice(0, 80),
      daily_reminder_enabled: true,
      last_reminder_forwarded_at: null,
      last_reminder_forwarded_by: null,
      last_reminder_forwarded_name: null,
      reminder_count: 0,
      bank_credited_date: null,
      remarks: String(remarks || '').trim(),
      logged_by: user.user_id,
      logged_by_name: user.full_name,
      logged_at: new Date().toISOString(),
      cleared_by: null,
      cleared_by_name: null,
      cleared_at: null,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.creditSales)) db.creditSales = [];
      db.creditSales.unshift(rec);
      appendDemoAudit(db, user, 'CREDIT_SALE_LOGGED', {
        party: rec.party_name,
        destination: rec.destination_type,
        is_truckload: rec.is_truckload,
        amount_inr: rec.amount_inr,
        due_date: rec.due_date,
      });
      saveDb(db);
      return rec;
    }
    const { credit_sale_id: _omit, ...ins } = rec;
    const { data, error } = await supabase.from('credit_sales').insert(ins).select().single();
    if (error) throw error;
    await insertLiveAudit(user, 'CREDIT_SALE_LOGGED', {
      party: data.party_name,
      is_truckload: data.is_truckload,
      amount_inr: data.amount_inr,
      due_date: data.due_date,
    });
    return data;
  },

  async forwardCreditDailyReminder(creditSaleId, remarks = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Accounts, Manager, or Agency Head can forward LGS daily reminders.');
    }
    const cleanRem = String(remarks || '').trim().slice(0, 250);
    const nowIso = new Date().toISOString();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const cs = (db.creditSales || []).find((x) => x.credit_sale_id === creditSaleId);
      if (!cs) throw new Error('Credit sale record not found.');
      if (cs.status !== 'CREDIT_PENDING') throw new Error('Credit sale is already cleared and credited in bank.');
      cs.daily_reminder_enabled = true;
      cs.last_reminder_forwarded_at = nowIso;
      cs.last_reminder_forwarded_by = user.user_id;
      cs.last_reminder_forwarded_name = user.full_name;
      cs.reminder_count = Number(cs.reminder_count || 0) + 1;
      if (cleanRem) cs.remarks = `${cs.remarks ? `${cs.remarks} • ` : ''}Reminder: ${cleanRem}`;
      appendDemoAudit(db, user, 'CREDIT_DAILY_REMINDER_FORWARDED', {
        credit_sale_id: creditSaleId,
        party: cs.party_name,
        amount_inr: cs.amount_inr,
        reminder_count: cs.reminder_count,
      });
      saveDb(db);
      return cs;
    }
    const { data, error } = await supabase.rpc('forward_credit_daily_reminder', {
      p_credit_sale_id: creditSaleId,
      p_remarks: cleanRem,
    });
    if (error) throw error;
    return data;
  },

  async clearCreditSale(creditSaleId, paymentRef, remarks = '', bankCreditedDate = getIstToday()) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Accounts, Manager, or Agency Head can clear credit sale payments.');
    }
    const ref = String(paymentRef || '').trim();
    if (!UTR_REGEX.test(ref)) {
      throw new Error('Enter a valid payment UTR / IOCL UPI / RTGS Ref (6–40 alphanumeric chars) to clear credit.');
    }
    const creditDt = assertStrictIsoDate(bankCreditedDate || getIstToday(), 'Bank Credited Date');
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const cs = (db.creditSales || []).find((x) => x.credit_sale_id === creditSaleId);
      if (!cs) throw new Error('Credit sale record not found.');
      if (cs.status !== 'CREDIT_PENDING') {
        throw new Error('Credit sale is already cleared.');
      }
      if (cs.logged_by === user.user_id) {
        throw new Error('Maker-Checker Violation: Credit sale creator cannot self-clear payment.');
      }
      const dup = (db.creditSales || []).find(
        (x) =>
          x.credit_sale_id !== creditSaleId &&
          x.status === 'CLEARED' &&
          String(x.payment_ref || '').trim().toUpperCase() === ref.toUpperCase()
      );
      if (dup) {
        throw new Error(`Duplicate UTR/Payment Reference: "${ref}" is already cleared on another credit sale.`);
      }
      cs.status = 'CLEARED';
      cs.payment_ref = ref;
      cs.bank_credited_date = creditDt;
      cs.cleared_by = user.user_id;
      cs.cleared_by_name = user.full_name;
      cs.cleared_at = nowIso;
      if (remarks) cs.remarks = `${cs.remarks ? cs.remarks + ' • ' : ''}Cleared (${creditDt}): ${String(remarks).trim()}`;
      appendDemoAudit(db, user, 'CREDIT_SALE_CLEARED', {
        credit_sale_id: creditSaleId,
        party: cs.party_name,
        amount_inr: cs.amount_inr,
        payment_ref: ref,
        bank_credited_date: creditDt,
      });
      saveDb(db);
      return cs;
    }

    const { data: existing, error: fErr } = await supabase
      .from('credit_sales')
      .select('*')
      .eq('credit_sale_id', creditSaleId)
      .single();
    if (fErr || !existing) throw fErr || new Error('Credit sale record not found.');
    if (existing.status !== 'CREDIT_PENDING') {
      throw new Error('Credit sale is already cleared.');
    }
    if (existing.logged_by === user.user_id) {
      throw new Error('Maker-Checker Violation: Credit sale creator cannot self-clear payment.');
    }
    const { data, error } = await supabase
      .from('credit_sales')
      .update({
        status: 'CLEARED',
        payment_ref: ref,
        bank_credited_date: creditDt,
        cleared_by: user.user_id,
        cleared_by_name: user.full_name,
        cleared_at: nowIso,
      })
      .eq('credit_sale_id', creditSaleId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'CREDIT_SALE_CLEARED', {
      credit_sale_id: creditSaleId,
      party: data.party_name,
      amount_inr: data.amount_inr,
      payment_ref: ref,
      bank_credited_date: creditDt,
    });
    return data;
  },

  async getEodSignoff(dateStr = getIstToday()) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (IS_DEMO_MODE) return loadDb().eodSignoffs.find((s) => s.stock_date === dateStr) || null;
    const { data } = await supabase.from('eod_stock_signoffs').select('*').eq('stock_date', dateStr).maybeSingle();
    return data;
  },

  async listEodSignoffs() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (IS_DEMO_MODE) return loadDb().eodSignoffs;
    const { data } = await supabase.from('eod_stock_signoffs').select('*').order('stock_date', { ascending: false });
    return data || [];
  },

  async lockEodStock(payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager (Manager) or Agency Head can lock EOD stock.');
    if (!payload.physical_verified_checked) {
      throw new Error('Physical verification checkbox MUST be ticked before locking EOD Stock.');
    }
    const stockDate = assertStrictIsoDate(payload.stock_date || getIstToday(), 'EOD Stock Date');
    const physCount = toNonNegInt(payload.physical_counted_total, 'Physical Count');

    const [stockRows, tripRows] = await Promise.all([
      this.listStockEntries(stockDate),
      this.listTrips({ fromDate: stockDate, toDate: stockDate }),
    ]);
    const computed = computeAuthoritativeEodTotals(stockRows, tripRows, stockDate);
    const variance = physCount - computed.net_closing_stock;
    const hash = await sha256Hex({
      stock_date: stockDate,
      net_closing_stock: computed.net_closing_stock,
      physical_counted_total: physCount,
      user: user.mobile_no,
      ts: new Date().toISOString(),
    });
    const record = {
      signoff_id: `eod-${Date.now()}`,
      stock_date: stockDate,
      opening_filled_total: computed.opening_filled_total,
      plant_receipts_total: computed.plant_receipts_total,
      net_delivered_total: computed.net_delivered_total,
      net_closing_stock: computed.net_closing_stock,
      physical_counted_total: physCount,
      physical_variance: variance,
      breakdown_json: computed.breakdown_json,
      physical_verified_checked: true,
      verification_hash: hash,
      is_locked: true,
      authenticated_by: user.user_id,
      authenticated_name: user.full_name,
      authenticated_mobile: user.mobile_no,
      authenticated_at: new Date().toISOString(),
      head_countersigned_by: null,
      head_countersigned_name: null,
      head_countersigned_at: null,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (db.eodSignoffs.some((s) => s.stock_date === stockDate)) {
        throw new Error(`EOD Stock for ${stockDate} is already locked.`);
      }
      db.eodSignoffs.unshift(record);
      appendDemoAudit(db, user, 'EOD_STOCK_AUTHENTICATED', {
        stock_date: record.stock_date,
        closing: record.net_closing_stock,
        physical: record.physical_counted_total,
        hash,
      });
      saveDb(db);
      return record;
    }
    const { signoff_id: _omit, ...insertPayload } = record;
    const { data, error } = await supabase.from('eod_stock_signoffs').insert(insertPayload).select().single();
    if (error) throw error;
    return data;
  },

  async countersignEodByOic(stockDate) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) throw new Error('Only Agency Head or System Administration can countersign EOD Stock Certificate.');
    const cleanDate = assertStrictIsoDate(stockDate, 'Stock Date');
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = db.eodSignoffs.find((s) => s.stock_date === cleanDate);
      if (!rec) throw new Error('EOD record not found');
      if (rec.head_countersigned_at) throw new Error('EOD Stock Certificate is already countersigned.');
      rec.head_countersigned_by = user.user_id;
      rec.head_countersigned_name = user.full_name;
      rec.head_countersigned_at = new Date().toISOString();
      appendDemoAudit(db, user, 'EOD_STOCK_HEAD_COUNTERSIGNED', { stock_date: cleanDate });
      saveDb(db);
      return rec;
    }
    const { data, error } = await supabase
      .from('eod_stock_signoffs')
      .update({
        head_countersigned_by: user.user_id,
        head_countersigned_name: user.full_name,
        head_countersigned_at: new Date().toISOString(),
      })
      .eq('stock_date', cleanDate)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'EOD_STOCK_HEAD_COUNTERSIGNED', { stock_date: cleanDate });
    return data;
  },

  // ---------------------------------------------------------------------------
  // DAILY SALES SUMMARY (3-STAGE MAKER-CHECKER + 2-PAGE PDF)
  // ---------------------------------------------------------------------------
  async getDss(dateStr = getIstToday()) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (IS_DEMO_MODE) return loadDb().dssRecords.find((d) => d.sales_date === dateStr) || null;
    const { data } = await supabase.from('daily_sales_summaries').select('*').eq('sales_date', dateStr).maybeSingle();
    return data;
  },

  async listMonthlyDss(monthKey = null) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    const mk = String(monthKey || getIstToday().slice(0, 7)).slice(0, 7);
    const range = getMonthRangeDates(mk);
    if (IS_DEMO_MODE) {
      return (loadDb().dssRecords || [])
        .filter((d) => String(d.sales_date || '').startsWith(mk))
        .sort((a, b) => String(a.sales_date || '').localeCompare(String(b.sales_date || '')));
    }
    const { data, error } = await supabase
      .from('daily_sales_summaries')
      .select('*')
      .gte('sales_date', range.start)
      .lte('sales_date', range.end)
      .order('sales_date', { ascending: true });
    if (error) return [];
    return data || [];
  },

  async saveBillingDss(payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['BILLING_CLERK', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Billing Clerk, Manager, or Agency Head can prepare DSS Stage 1.');
    }
    const salesDate = assertStrictIsoDate(payload.sales_date || getIstToday(), 'Sales Date');
    const sold14 = toNonNegInt(payload.sold_14kg, '14.2 kg Sold');
    const sold19 = toNonNegInt(payload.sold_19kg, '19 kg Sold');
    const sold5 = toNonNegInt(payload.sold_5kg, '5 kg Sold');
    const pr = toNonNegInt(payload.pr_issued, 'PR Issued');
    const hose = toNonNegInt(payload.suraksha_hose_issued, 'Suraksha Hose Issued');
    const gross = toNonNegNum(payload.gross_sales_inr, 'Gross Sales');
    const upiTot = toNonNegNum(payload.iocl_upi_total_inr, 'IOCL UPI Total');
    const posTot = toNonNegNum(payload.pos_total_inr, 'POS Total');
    const preTot = toNonNegNum(payload.prepaid_total_inr, 'Prepaid Total');
    const webTot = payload.website_sales_inr !== undefined ? toNonNegNum(payload.website_sales_inr, 'Website Sales') : preTot + upiTot;
    const ctrPosTot = payload.counter_pos_sales_inr !== undefined ? toNonNegNum(payload.counter_pos_sales_inr, 'Counter POS Sales') : posTot;
    const posBatchRef = String(payload.pos_batch_ref || '').trim().slice(0, 80);
    const ALLOWED_RECON_STATUS = ['PAID_CONFIRMED', 'PENDING_SETTLEMENT', 'FAILED_REVERSED_FLAGGED'];
    const reconStatus = ALLOWED_RECON_STATUS.includes(payload.payment_recon_status)
      ? payload.payment_recon_status
      : 'PAID_CONFIRMED';
    const unmatchedCount = payload.unmatched_txn_count !== undefined
      ? toNonNegInt(payload.unmatched_txn_count, 'Unmatched / Failed Txns', 9999)
      : 0;
    const variance = upiTot + posTot + preTot - gross;

    const safePayload = {
      sold_14kg: sold14,
      sold_19kg: sold19,
      sold_5kg: sold5,
      pr_issued: pr,
      suraksha_hose_issued: hose,
      gross_sales_inr: gross,
      iocl_upi_total_inr: upiTot,
      pos_total_inr: posTot,
      cash_total_inr: 0,
      prepaid_total_inr: preTot,
      website_sales_inr: webTot,
      counter_pos_sales_inr: ctrPosTot,
      pos_batch_ref: posBatchRef,
      payment_recon_status: reconStatus,
      unmatched_txn_count: unmatchedCount,
      net_variance_inr: variance,
      remarks: String(payload.remarks || '').trim(),
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      let rec = db.dssRecords.find((d) => d.sales_date === salesDate);
      if (rec?.is_locked) throw new Error('DSS is locked after Manager countersignature.');
      if (rec?.accounts_verified_at) throw new Error('DSS already verified by Accounts; Stage 1 edits are locked.');
      if (!rec) {
        rec = {
          dss_id: `dss-${Date.now()}`,
          sales_date: salesDate,
          dss_ref_no: `VITARAN/DSS/${salesDate.replace(/-/g, '')}/01`,
          is_locked: false,
        };
        db.dssRecords.unshift(rec);
      }
      Object.assign(rec, {
        ...safePayload,
        billing_prepared_by: user.user_id,
        billing_prepared_name: user.full_name,
        billing_prepared_mobile: user.mobile_no,
        billing_prepared_at: new Date().toISOString(),
      });
      appendDemoAudit(db, user, 'DSS_PREPARED', { sales_date: salesDate, gross: rec.gross_sales_inr });
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase
      .from('daily_sales_summaries')
      .upsert(
        {
          sales_date: salesDate,
          dss_ref_no: `VITARAN/DSS/${salesDate.replace(/-/g, '')}/01`,
          ...safePayload,
          billing_prepared_by: user.user_id,
          billing_prepared_name: user.full_name,
          billing_prepared_mobile: user.mobile_no,
          billing_prepared_at: new Date().toISOString(),
        },
        { onConflict: 'sales_date' }
      )
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'DSS_PREPARED', { sales_date: salesDate, gross: data.gross_sales_inr });
    return data;
  },

  async verifyDssByAccounts(dateStr, portalSettlementRef, remarks = '', bankSettlementStatus = 'SETTLED', bankSettlementRef = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Maker-Checker Violation: Only Accounts (or Agency Head) can verify Billing Clerk DSS.');
    }
    const cleanDate = assertStrictIsoDate(dateStr, 'DSS Date');
    const cleanRef = String(portalSettlementRef || '').trim();
    if (cleanRef.length < 4) {
      throw new Error('Enter a valid IOCL SDMS / Bank Portal Settlement Reference (>= 4 chars).');
    }
    const ALLOWED_BANK_STATUS = ['UNSETTLED', 'SETTLED', 'DISCREPANCY'];
    const cleanBankStatus = ALLOWED_BANK_STATUS.includes(bankSettlementStatus) ? bankSettlementStatus : 'SETTLED';
    const cleanBankRef = String(bankSettlementRef || cleanRef).trim().slice(0, 80);
    const cleanRem = String(remarks || '').trim();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = db.dssRecords.find((d) => d.sales_date === cleanDate);
      if (!rec) throw new Error('Billing Clerk has not prepared DSS for this date yet.');
      if (rec.is_locked) throw new Error('DSS already locked.');
      if (rec.accounts_verified_at) throw new Error('DSS already verified by Accounts.');
      if (rec.billing_prepared_by === user.user_id) {
        throw new Error('Maker-Checker Violation: Same user cannot prepare and verify DSS.');
      }
      rec.portal_settlement_ref = cleanRef;
      rec.bank_settlement_status = cleanBankStatus;
      rec.bank_settlement_ref = cleanBankRef;
      if (cleanRem) rec.remarks = cleanRem;
      rec.accounts_verified_by = user.user_id;
      rec.accounts_verified_name = user.full_name;
      rec.accounts_verified_mobile = user.mobile_no;
      rec.accounts_verified_at = new Date().toISOString();
      appendDemoAudit(db, user, 'DSS_VERIFIED_ACCOUNTS', { sales_date: cleanDate, ref: cleanRef, bank_status: cleanBankStatus });
      saveDb(db);
      return rec;
    }

    const existing = await this.getDss(cleanDate);
    if (!existing) throw new Error('Billing Clerk has not prepared DSS for this date yet.');
    if (existing.is_locked) throw new Error('DSS already locked.');
    if (existing.accounts_verified_at) throw new Error('DSS already verified by Accounts.');
    if (existing.billing_prepared_by === user.user_id) {
      throw new Error('Maker-Checker Violation: Same user cannot prepare and verify DSS.');
    }
    const { data, error } = await supabase
      .from('daily_sales_summaries')
      .update({
        portal_settlement_ref: cleanRef,
        bank_settlement_status: cleanBankStatus,
        bank_settlement_ref: cleanBankRef,
        remarks: cleanRem || existing.remarks || '',
        accounts_verified_by: user.user_id,
        accounts_verified_name: user.full_name,
        accounts_verified_mobile: user.mobile_no,
        accounts_verified_at: new Date().toISOString(),
      })
      .eq('sales_date', cleanDate)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'DSS_VERIFIED_ACCOUNTS', { sales_date: cleanDate, ref: cleanRef, bank_status: cleanBankStatus });
    return data;
  },

  async countersignDssByManager(dateStr) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager (Manager) or Agency Head can digitally countersign DSS.');
    const cleanDate = assertStrictIsoDate(dateStr, 'DSS Date');
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = db.dssRecords.find((d) => d.sales_date === cleanDate);
      if (!rec) throw new Error('DSS not found');
      if (rec.is_locked) throw new Error('DSS is already locked.');
      if (!rec.accounts_verified_at) throw new Error('Accounts verification must be completed before Manager countersignature.');
      const hash = await sha256Hex({
        dss_ref_no: rec.dss_ref_no,
        gross: rec.gross_sales_inr,
        billing: rec.billing_prepared_name,
        accounts: rec.accounts_verified_name,
        manager: user.full_name,
      });
      rec.manager_countersigned_by = user.user_id;
      rec.manager_countersigned_name = user.full_name;
      rec.manager_countersigned_mobile = user.mobile_no;
      rec.manager_countersigned_at = new Date().toISOString();
      rec.verification_hash = hash;
      rec.is_locked = true;
      appendDemoAudit(db, user, 'DSS_COUNTERSIGNED_MANAGER', { sales_date: cleanDate, hash });
      saveDb(db);
      return rec;
    }
    const rec = await this.getDss(cleanDate);
    if (!rec) throw new Error('DSS not found');
    if (rec.is_locked) throw new Error('DSS is already locked.');
    if (!rec.accounts_verified_at) throw new Error('Accounts verification required first.');
    const hash = await sha256Hex({ dss_ref_no: rec.dss_ref_no, gross: rec.gross_sales_inr, manager: user.full_name });
    const { data, error } = await supabase
      .from('daily_sales_summaries')
      .update({
        manager_countersigned_by: user.user_id,
        manager_countersigned_name: user.full_name,
        manager_countersigned_mobile: user.mobile_no,
        manager_countersigned_at: new Date().toISOString(),
        verification_hash: hash,
        is_locked: true,
      })
      .eq('sales_date', cleanDate)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'DSS_COUNTERSIGNED_MANAGER', { sales_date: cleanDate, hash });
    return data;
  },

  // ---------------------------------------------------------------------------
  // STAGGERED GODOWN SAFETY CHECKLISTS (GODOWN IC -> SUPERVISOR -> Manager)
  // ---------------------------------------------------------------------------
  async listGodownChecklists() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (IS_DEMO_MODE) return loadDb().godownChecklists;
    const { data } = await supabase.from('godown_safety_checklists').select('*').order('check_date', { ascending: false });
    return data || [];
  },

  async submitGodownChecklist(payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Godown Keeper, Supervisor, Manager, or Agency Head can submit Godown safety checklists.');
    }
    if (!Array.isArray(payload.items_json) || payload.items_json.length === 0) {
      throw new Error('Checklist items cannot be empty.');
    }
    const cleanItems = payload.items_json.map((i) => ({
      item: String(i?.item || '').trim(),
      ok: Boolean(i?.ok),
    }));
    const overallStatus = cleanItems.every((i) => i.ok) ? 'PASS' : 'ACTION_REQUIRED';

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (db.godownChecklists.some((c) => c.cadence === payload.cadence && c.period_key === payload.period_key)) {
        throw new Error(`Checklist for ${payload.cadence} (${payload.period_key}) is already submitted.`);
      }
      const rec = {
        checklist_id: `gc-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        check_date: getIstToday(),
        cadence: payload.cadence,
        period_key: String(payload.period_key || getIstToday()),
        items_json: cleanItems,
        overall_status: overallStatus,
        remarks: String(payload.remarks || '').trim(),
        godown_ic_by: user.user_id,
        godown_ic_name: user.full_name,
        godown_ic_at: new Date().toISOString(),
        sup_verified_by: null,
        sup_verified_name: null,
        sup_verified_at: null,
        mgr_authenticated_by: null,
        mgr_authenticated_name: null,
        mgr_authenticated_at: null,
        verification_hash: null,
        is_locked: false,
      };
      db.godownChecklists.unshift(rec);
      appendDemoAudit(db, user, 'GODOWN_CHECKLIST_SUBMITTED', { cadence: rec.cadence, period: rec.period_key });
      saveDb(db);
      return rec;
    }
    const { data, error } = await supabase
      .from('godown_safety_checklists')
      .insert({
        check_date: getIstToday(),
        cadence: payload.cadence,
        period_key: String(payload.period_key || getIstToday()),
        items_json: cleanItems,
        overall_status: overallStatus,
        remarks: String(payload.remarks || '').trim(),
        godown_ic_by: user.user_id,
        godown_ic_name: user.full_name,
      })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'GODOWN_CHECKLIST_SUBMITTED', { cadence: data.cadence, period: data.period_key });
    return data;
  },

  async verifyGodownChecklistNco(checklistId) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Supervisor (or Manager/Agency Head) can verify Godown IC checklists.');
    }
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = db.godownChecklists.find((c) => c.checklist_id === checklistId);
      if (!rec) throw new Error('Checklist not found');
      if (rec.is_locked) throw new Error('Checklist already locked.');
      if (rec.sup_verified_at) throw new Error('Checklist already verified by Supervisor.');
      if (rec.godown_ic_by === user.user_id && !userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
        throw new Error('Maker-Checker Violation: Submit & Verify cannot be by same person.');
      }
      rec.sup_verified_by = user.user_id;
      rec.sup_verified_name = user.full_name;
      rec.sup_verified_at = new Date().toISOString();
      appendDemoAudit(db, user, 'GODOWN_CHECKLIST_VERIFIED', { checklist_id: checklistId });
      saveDb(db);
      return rec;
    }
    const { data: existing, error: fErr } = await supabase
      .from('godown_safety_checklists')
      .select('*')
      .eq('checklist_id', checklistId)
      .single();
    if (fErr || !existing) throw fErr || new Error('Checklist not found');
    if (existing.is_locked) throw new Error('Checklist already locked.');
    if (existing.godown_ic_by === user.user_id && !userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Maker-Checker Violation: Submit & Verify cannot be by same person.');
    }
    const { data, error } = await supabase
      .from('godown_safety_checklists')
      .update({
        sup_verified_by: user.user_id,
        sup_verified_name: user.full_name,
        sup_verified_at: new Date().toISOString(),
      })
      .eq('checklist_id', checklistId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'GODOWN_CHECKLIST_VERIFIED', { checklist_id: checklistId });
    return data;
  },

  async authenticateGodownChecklistManager(checklistId) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager or Agency Head can check & lock Godown safety checks.');
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = db.godownChecklists.find((c) => c.checklist_id === checklistId);
      if (!rec) throw new Error('Checklist not found');
      if (rec.is_locked) throw new Error('Checklist is already locked.');
      const hash = await sha256Hex({ checklistId, cadence: rec.cadence, mgr: user.full_name });
      rec.mgr_authenticated_by = user.user_id;
      rec.mgr_authenticated_name = user.full_name;
      rec.mgr_authenticated_at = new Date().toISOString();
      rec.verification_hash = hash;
      rec.is_locked = true;
      appendDemoAudit(db, user, 'GODOWN_CHECKLIST_MGR_CHECKED', { checklist_id: checklistId, hash });
      saveDb(db);
      return rec;
    }
    const hash = await sha256Hex({ checklistId, mgr: user.full_name });
    const { data, error } = await supabase
      .from('godown_safety_checklists')
      .update({
        mgr_authenticated_by: user.user_id,
        mgr_authenticated_name: user.full_name,
        mgr_authenticated_at: new Date().toISOString(),
        verification_hash: hash,
        is_locked: true,
      })
      .eq('checklist_id', checklistId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'GODOWN_CHECKLIST_MGR_CHECKED', { checklist_id: checklistId, hash });
    return data;
  },

  async recordAuditEvent(actionType, metadata = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    const cleanAction = String(actionType || '').trim();
    if (!ALLOWED_CLIENT_AUDIT_ACTIONS.includes(cleanAction)) {
      throw new Error('Unauthorized or unsupported client audit event type.');
    }
    const safeMeta = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
    if (IS_DEMO_MODE) {
      const db = loadDb();
      appendDemoAudit(db, user, cleanAction, safeMeta);
      saveDb(db);
      return true;
    }
    await insertLiveAudit(user, cleanAction, safeMeta);
    return true;
  },

  async updateStaffAvatar(userId, avatarDataUrl, _isSelf = true) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    if (isExecViewer(user)) throw new Error('READ-ONLY EXECUTIVE ACCOUNT');
    const actualIsSelf = userId === user.user_id;
    if (!actualIsSelf && user.role_rank > 2) {
      throw new Error('Only Manager or Agency Head can update other staff photos.');
    }
    const cleanImg = safeImageSrc(avatarDataUrl);
    if (!cleanImg || !cleanImg.startsWith('data:image/')) {
      throw new Error('Invalid camera image payload.');
    }
    const PHOTO_DISABLED_ROLES = ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'];
    const nowIso = new Date().toISOString();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const target = db.staff.find((s) => s.user_id === userId);
      if (!target) throw new Error('Staff profile not found.');
      if (PHOTO_DISABLED_ROLES.includes(target.role)) {
        throw new Error('Role icon preset is used for this profile.');
      }
      if (!actualIsSelf && !isSuperadmin(user) && target.role_rank <= user.role_rank) {
        throw new Error('Cannot alter peer or superior profile photo.');
      }
      target.avatar_data_url = cleanImg;
      target.avatar_url = cleanImg;
      target.avatar_captured_at = nowIso;
      appendDemoAudit(db, user, 'PROFILE_CAMERA_PHOTO_UPDATED', { target: target.full_name, mobile: target.mobile_no });
      saveDb(db);
      return sanitizeStaffRecord(target);
    }

    const { data: target, error: targetErr } = await supabase
      .from('staff_profiles')
      .select('user_id, full_name, mobile_no, role, role_rank')
      .eq('user_id', userId)
      .single();
    if (targetErr || !target) throw new Error('Staff profile not found.');
    if (PHOTO_DISABLED_ROLES.includes(target.role)) {
      throw new Error('Role icon preset is used for this profile.');
    }
    if (!actualIsSelf && !isSuperadmin(user) && (target.role_rank <= user.role_rank || ['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(target.role))) {
      throw new Error('Cannot alter peer or superior profile photo.');
    }

    const { data, error } = await supabase
      .from('staff_profiles')
      .update({ avatar_url: cleanImg, avatar_captured_at: nowIso })
      .eq('user_id', userId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'PROFILE_CAMERA_PHOTO_UPDATED', { target: data.full_name, mobile: data.mobile_no });
    return sanitizeStaffRecord(data);
  },

  async updateProfileIconVariant(iconId) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    const cleanIcon = String(iconId || '').trim();
    const validPresets = getRoleIconPresets(user.role);
    if (!cleanIcon || cleanIcon.length > 40 || !validPresets.some((p) => p.id === cleanIcon)) {
      throw new Error('Invalid role icon preset for your assigned role.');
    }
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const target = db.staff.find((s) => s.user_id === user.user_id);
      if (!target) throw new Error('Profile not found.');
      target.avatar_icon_id = cleanIcon;
      target.avatar_url = null;
      target.avatar_data_url = null;
      appendDemoAudit(db, user, 'PROFILE_ICON_UPDATED', { icon_id: cleanIcon });
      saveDb(db);
      return sanitizeStaffRecord(target);
    }
    const { data, error } = await supabase
      .from('staff_profiles')
      .update({ avatar_icon_id: cleanIcon, avatar_url: null })
      .eq('user_id', user.user_id)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'PROFILE_ICON_UPDATED', { icon_id: cleanIcon });
    return sanitizeStaffRecord(data);
  },

  async assignGodownIncharge(targetUserId, notes = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager or Agency Head can assign Godown Incharge.');
    const staffList = await this.listStaff();
    const target = staffList.find(
      (s) => s.user_id === targetUserId && s.is_active && !['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(s.role)
    );
    if (!target) throw new Error('Select an active operational staff member.');
    const cleanNotes = String(notes || '').trim();
    const actorLabel = isSuperadmin(user) ? 'Station Governance Policy' : user.full_name;

    if (IS_DEMO_MODE) {
      const nowIso = new Date().toISOString();
      const db = loadDb();
      db.config = {
        ...db.config,
        godownInchargeUserId: target.user_id,
        godownInchargeName: target.full_name,
        godownInchargeRole: target.role,
        godownInchargeAssignedBy: actorLabel,
        godownInchargeAssignedAt: nowIso,
      };
      db.alerts.unshift({
        alert_id: `alt-gdn-${Date.now()}`,
        created_at: nowIso,
        severity: 'INFO',
        alert_type: 'GODOWN_INCHARGE_ASSIGNED',
        doc_type: null,
        vehicle_reg_no: null,
        trip_id: null,
        target_roles: ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'GODOWN_KEEPER'],
        message: `Godown Incharge Assigned: ${target.full_name} (${ROLE_META[target.role]?.short || target.role}) assigned by ${actorLabel}${cleanNotes ? ` — ${cleanNotes}` : ''} (Info to Agency Head).`,
        acknowledged_by: null,
        acknowledged_name: null,
        acknowledged_at: null,
        snoozed_until: null,
        resolution_note: '',
      });
      appendDemoAudit(db, user, 'ASSIGN_GODOWN_INCHARGE', {
        assigned_to: target.full_name,
        role: target.role,
        info_to: 'Agency Head',
        notes: cleanNotes,
      });
      saveDb(db);
      return maskConfigForCaller(db.config, user);
    }

    const { data, error } = await supabase.rpc('assign_godown_incharge', {
      p_target_user_id: targetUserId,
      p_notes: cleanNotes,
    });
    if (error) throw error;
    return maskConfigForCaller(data, user);
  },

  async listOfficeDocFilings() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (IS_DEMO_MODE) return loadDb().officeDocFilings || [];
    const { data, error } = await supabase.from('office_doc_filings').select('*').order('filed_at', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async logOfficeDocFiling({ doc_name, folder_ref, remarks = '' }) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Office Documentation filing is primary responsibility of Supervisor (or Manager / Agency Head).');
    }
    const cleanDoc = String(doc_name || '').trim();
    const cleanRef = String(folder_ref || '').trim();
    if (!cleanDoc || !cleanRef) throw new Error('Document name and Folder Ref are required.');
    const rec = {
      filing_id: `odf-${Date.now()}-${cryptoRandomTokenHex(2)}`,
      doc_name: cleanDoc,
      folder_ref: cleanRef,
      filing_date: getIstToday(),
      remarks: String(remarks || '').trim(),
      filed_by: user.user_id,
      filed_by_name: user.full_name,
      filed_by_role: user.role,
      filed_at: new Date().toISOString(),
    };
    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.officeDocFilings.unshift(rec);
      appendDemoAudit(db, user, 'OFFICE_DOC_FILED', { doc_name: cleanDoc, folder_ref: cleanRef });
      saveDb(db);
      return rec;
    }
    const { filing_id: _omit, ...ins } = rec;
    const { data, error } = await supabase.from('office_doc_filings').insert(ins).select().single();
    if (error) throw error;
    await insertLiveAudit(user, 'OFFICE_DOC_FILED', { doc_name: cleanDoc, folder_ref: cleanRef });
    return data;
  },

  async getOutcampusPending(dateStr = getIstToday()) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (user.role_rank > 2) return null;
    if (IS_DEMO_MODE) return (loadDb().outcampusPending || []).find((x) => x.report_date === dateStr) || null;
    const { data } = await supabase.from('evening_outcampus_pending').select('*').eq('report_date', dateStr).maybeSingle();
    return data;
  },

  async listOutcampusPending() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (user.role_rank > 2) return [];
    if (IS_DEMO_MODE) return loadDb().outcampusPending || [];
    const { data } = await supabase.from('evening_outcampus_pending').select('*').order('report_date', { ascending: false });
    return data || [];
  },

  async saveOutcampusPending({ report_date, band_0_6_count, band_7_9_count, band_gt_9_count, reason_7_9 = '', reason_gt_9 = '' }) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager or Agency Head can submit Out-of-Campus Pending updates.');

    const b06 = toNonNegInt(band_0_6_count, '0-6 Days Band');
    const b79 = toNonNegInt(band_7_9_count, '7-9 Days Band');
    const b9p = toNonNegInt(band_gt_9_count, '>9 Days Band');
    const r79 = String(reason_7_9 || '').trim();
    const r9p = String(reason_gt_9 || '').trim();

    if (b79 > 0 && r79.length < 8) {
      throw new Error('Mandatory exact reason (>= 8 chars) required for 7–9 days Out-of-Campus Pending band.');
    }
    if (b9p > 0 && r9p.length < 8) {
      throw new Error('Mandatory exact reason (>= 8 chars) required for > 9 days Out-of-Campus Pending band.');
    }

    const rDate = assertStrictIsoDate(report_date || getIstToday(), 'Report Date');
    const payload = {
      pending_id: `ocp-${Date.now()}`,
      report_date: rDate,
      band_0_6_count: b06,
      band_7_9_count: b79,
      band_gt_9_count: b9p,
      reason_7_9: r79,
      reason_gt_9: r9p,
      updated_by: user.user_id,
      updated_by_name: user.full_name,
      updated_at: new Date().toISOString(),
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const idx = (db.outcampusPending || []).findIndex((x) => x.report_date === rDate);
      if (idx >= 0) db.outcampusPending[idx] = { ...db.outcampusPending[idx], ...payload, pending_id: db.outcampusPending[idx].pending_id };
      else db.outcampusPending.unshift(payload);
      appendDemoAudit(db, user, 'OUTCAMPUS_PENDING_UPDATED', { report_date: rDate, b06, b79, b9p });
      saveDb(db);
      return payload;
    }

    const { pending_id: _omit, ...ins } = payload;
    const { data, error } = await supabase
      .from('evening_outcampus_pending')
      .upsert(ins, { onConflict: 'report_date' })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'OUTCAMPUS_PENDING_UPDATED', { report_date: rDate, b06, b79, b9p });
    return data;
  },

  // ---------------------------------------------------------------------------
  // STATUTORY COMPLIANCE DOCS, FIRE SAFETY, CUSTOMER CLINICS & 1906 COMPLAINTS
  // ---------------------------------------------------------------------------
  async listComplianceSuite() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (IS_DEMO_MODE) {
      const db = loadDb();
      return {
        docs: db.complianceDocs,
        fireEquipment: db.fireEquipment,
        fireAudits: db.fireAudits,
        customerTrainings: db.customerTrainings,
        complaints: db.complaints,
      };
    }
    const [d, fe, fa, ct, cmp] = await Promise.all([
      supabase.from('agency_compliance_docs').select('*').order('next_due_date'),
      supabase.from('fire_safety_equipment').select('*').order('point_code'),
      supabase.from('fire_section_audits').select('*').order('audit_date', { ascending: false }),
      supabase.from('customer_safety_trainings').select('*').order('training_date', { ascending: false }),
      supabase.from('complaints_1906_log').select('*').order('received_at', { ascending: false }),
    ]);
    return {
      docs: d.data || [],
      fireEquipment: fe.data || [],
      fireAudits: fa.data || [],
      customerTrainings: ct.data || [],
      complaints: cmp.data || [],
    };
  },

  async addComplianceDoc(payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cfg = await this.getConfig(user);
    await assertOpsWrite(user, cfg);
    if (userHasRole(user, ['AGENCY_HEAD']) && !isSuperadmin(user) && !oicHasCap(cfg, user, 'cap_compliance_training_config')) {
      throw new Error('Policy Restriction: Compliance Suite editing is locked by station governance policy.');
    }
    if (user.role_rank > 2) throw new Error('Forbidden');

    const safeDoc = {
      doc_category: String(payload.doc_category || '').trim(),
      doc_title: String(payload.doc_title || '').trim(),
      doc_number: String(payload.doc_number || '').trim(),
      issue_date: assertStrictIsoDate(payload.issue_date, 'Issue Date'),
      valid_from: assertStrictIsoDate(payload.valid_from, 'Valid From'),
      valid_to: assertStrictIsoDate(payload.valid_to, 'Valid To'),
      next_due_date: assertStrictIsoDate(payload.next_due_date, 'Next Due Date'),
      physical_folder_ref: String(payload.physical_folder_ref || '').trim(),
      filed_in_physical_folder: payload.filed_in_physical_folder !== false,
      pdf_doc_path: payload.pdf_doc_path || null,
      notes: String(payload.notes || '').trim(),
    };
    if (!safeDoc.doc_category || !safeDoc.doc_title || !safeDoc.doc_number || !safeDoc.physical_folder_ref) {
      throw new Error('Category, title, number, and physical folder ref are required.');
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = { doc_id: `cd-${Date.now()}`, ...safeDoc, updated_by_name: user.full_name };
      db.complianceDocs.unshift(rec);
      appendDemoAudit(db, user, 'COMPLIANCE_DOC_SAVED', { doc_number: rec.doc_number });
      saveDb(db);
      return rec;
    }
    const { data, error } = await supabase
      .from('agency_compliance_docs')
      .insert({ ...safeDoc, updated_by: user.user_id, updated_by_name: user.full_name })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'COMPLIANCE_DOC_SAVED', { doc_number: data.doc_number });
    return data;
  },

  async addFireEquipment(payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cfg = await this.getConfig(user);
    await assertOpsWrite(user, cfg);
    if (userHasRole(user, ['AGENCY_HEAD']) && !isSuperadmin(user) && !oicHasCap(cfg, user, 'cap_compliance_training_config')) {
      throw new Error('Policy Restriction: Fire Safety equipment admin is locked by station governance policy.');
    }
    if (user.role_rank > 2) throw new Error('Forbidden');
    const safeEquip = {
      point_code: String(payload.point_code || '').trim(),
      location_name: String(payload.location_name || '').trim(),
      equipment_type: String(payload.equipment_type || '').trim(),
      capacity: String(payload.capacity || '').trim(),
      serial_no: String(payload.serial_no || '').trim(),
      last_refill_date: assertStrictIsoDate(payload.last_refill_date, 'Last Refill Date'),
      valid_upto: assertStrictIsoDate(payload.valid_upto, 'Valid Upto Date'),
      hydro_test_due: payload.hydro_test_due ? assertStrictIsoDate(payload.hydro_test_due, 'Hydro Test Due Date') : null,
      pressure_gauge_ok: payload.pressure_gauge_ok !== false,
    };
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = { equip_id: `fe-${Date.now()}`, ...safeEquip };
      db.fireEquipment.push(rec);
      saveDb(db);
      return rec;
    }
    const { data, error } = await supabase
      .from('fire_safety_equipment')
      .insert({ ...safeEquip, updated_by: user.user_id })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async addFireAudit(payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cfg = await this.getConfig(user);
    await assertOpsWrite(user, cfg);
    if (userHasRole(user, ['AGENCY_HEAD']) && !isSuperadmin(user) && !oicHasCap(cfg, user, 'cap_compliance_training_config')) {
      throw new Error('Policy Restriction: Fire audit logging is locked by station governance policy.');
    }
    if (user.role_rank > 2) throw new Error('Forbidden');
    const safeAudit = {
      audit_date: assertStrictIsoDate(payload.audit_date, 'Audit Date'),
      audited_by_section: String(payload.audited_by_section || '').trim(),
      auditor_name: String(payload.auditor_name || '').trim(),
      total_points_inspected: toNonNegInt(payload.total_points_inspected, 'Points Inspected'),
      observations: String(payload.observations || '').trim(),
      next_audit_due: assertStrictIsoDate(payload.next_audit_due, 'Next Audit Due Date'),
      report_pdf_path: payload.report_pdf_path || null,
    };
    if (!safeAudit.audited_by_section || !safeAudit.auditor_name || !safeAudit.observations) {
      throw new Error('Auditing section, auditor name, and observations are required.');
    }
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = { audit_id: `fa-${Date.now()}`, ...safeAudit };
      db.fireAudits.unshift(rec);
      appendDemoAudit(db, user, 'FIRE_AUDIT_LOGGED', { audit_date: rec.audit_date });
      saveDb(db);
      return rec;
    }
    const { data, error } = await supabase
      .from('fire_section_audits')
      .insert({ ...safeAudit, logged_by: user.user_id })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'FIRE_AUDIT_LOGGED', { audit_date: data.audit_date });
    return data;
  },

  async addCustomerTraining(payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cfg = await this.getConfig(user);
    await assertOpsWrite(user, cfg);
    if (userHasRole(user, ['AGENCY_HEAD']) && !isSuperadmin(user) && !oicHasCap(cfg, user, 'cap_compliance_training_config')) {
      throw new Error('Policy Restriction: Customer safety training admin is locked by station governance policy.');
    }
    if (user.role_rank > 2) throw new Error('Forbidden');
    const attendanceTot = toNonNegInt(payload.attendance_total, 'Attendance Total');
    if (attendanceTot < 1) throw new Error('Attendance must be at least 1 participant.');

    const safeTraining = {
      training_date: assertStrictIsoDate(payload.training_date, 'Training Date'),
      area_code: payload.area_code ? Number(payload.area_code) : null,
      location_name: String(payload.location_name || '').trim(),
      conducted_by: String(payload.conducted_by || '').trim(),
      attendance_total: attendanceTot,
      topics_covered: String(payload.topics_covered || '').trim(),
      attendance_pdf_path: payload.attendance_pdf_path || null,
    };
    if (!safeTraining.location_name || !safeTraining.conducted_by || !safeTraining.topics_covered) {
      throw new Error('Location, conductor, and topics covered are required.');
    }
    const cleanPhotos = Array.isArray(payload.photo_data_urls)
      ? payload.photo_data_urls.slice(0, 6).map(safeImageSrc).filter(Boolean)
      : [];
    const cleanPhotoPaths = Array.isArray(payload.photo_paths) ? payload.photo_paths.slice(0, 6) : [];

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = { training_id: `ct-${Date.now()}`, ...safeTraining, photo_data_urls: cleanPhotos };
      db.customerTrainings.unshift(rec);
      appendDemoAudit(db, user, 'CUSTOMER_TRAINING_LOGGED', { attendance: rec.attendance_total });
      saveDb(db);
      return rec;
    }
    const { data, error } = await supabase
      .from('customer_safety_trainings')
      .insert({ ...safeTraining, photo_paths: cleanPhotoPaths, logged_by: user.user_id })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'CUSTOMER_TRAINING_LOGGED', { attendance: data.attendance_total });
    return data;
  },

  async addComplaint(payload) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['MECHANIC', 'BILLING_CLERK', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Unauthorized role for logging 1906 complaints.');
    }
    const ALLOWED_SOURCES = ['1906_HELPLINE', 'IOCL_PORTAL', 'WALK_IN_SHOWROOM', 'PHONE'];
    const ALLOWED_TYPES = ['GAS_LEAK_EMERGENCY', 'DELAYED_DELIVERY', 'SHORT_WEIGHT', 'REGULATOR_HOSE', 'STAFF_BEHAVIOR', 'OTHER'];
    const ALLOWED_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED'];
    const source = ALLOWED_SOURCES.includes(payload.source) ? payload.source : '1906_HELPLINE';
    const complaint_type = ALLOWED_TYPES.includes(payload.complaint_type) ? payload.complaint_type : 'OTHER';
    const status = ALLOWED_STATUSES.includes(payload.status) ? payload.status : 'OPEN';
    const consumer_name_ref = String(payload.consumer_name_ref || '').trim();
    const assigned_staff_name = String(payload.assigned_staff_name || '').trim();
    if (!consumer_name_ref || !assigned_staff_name) {
      throw new Error('Consumer reference and assigned staff name are required.');
    }
    const safeCmp = {
      source,
      complaint_type,
      consumer_name_ref,
      area_code: payload.area_code ? Number(payload.area_code) : null,
      assigned_staff_name,
      resolution_notes: String(payload.resolution_notes || '').trim(),
      status,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = {
        complaint_id: `cmp-${Date.now()}`,
        received_at: new Date().toISOString(),
        ...safeCmp,
        resolved_at: status === 'RESOLVED' ? new Date().toISOString() : null,
      };
      db.complaints.unshift(rec);
      appendDemoAudit(db, user, 'COMPLAINT_1906_LOGGED', { type: rec.complaint_type });
      saveDb(db);
      return rec;
    }
    const { data, error } = await supabase
      .from('complaints_1906_log')
      .insert({
        ...safeCmp,
        resolved_at: status === 'RESOLVED' ? new Date().toISOString() : null,
        logged_by: user.user_id,
      })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'COMPLAINT_1906_LOGGED', { type: data.complaint_type });
    return data;
  },

  // ---------------------------------------------------------------------------
  // IOCL MANDATED FIRE & SAFETY AUDIT PERIODICITY SCHEDULE (MANAGER + Agency Head INFO)
  // ---------------------------------------------------------------------------
  async listIoclAuditSchedules() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (IS_DEMO_MODE) {
      const list = [...(loadDb().ioclAuditSchedules || [])];
      return list.sort((a, b) => String(a.next_due_date || '').localeCompare(String(b.next_due_date || '')));
    }
    const { data, error } = await supabase
      .from('iocl_audit_schedules')
      .select('*')
      .order('next_due_date', { ascending: true });
    if (error) throw error;
    return data || [];
  },

  async recordIoclAuditAction(scheduleId, { action_date, action_taken, ref_no = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) {
      throw new Error('Only Manager or Agency Head can record IOCL audit completion & Date of Action.');
    }
    const cleanDate = assertStrictIsoDate(action_date, 'Date of Action');
    const cleanTaken = String(action_taken || '').trim();
    if (cleanTaken.length < 6) {
      throw new Error('Describe action/audit findings taken (>= 6 chars).');
    }
    const cleanRef = String(ref_no || '').trim();
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.ioclAuditSchedules || []).find((x) => x.schedule_id === scheduleId);
      if (!rec) throw new Error('Audit schedule item not found.');
      const nextDue = addDaysToIsoDate(cleanDate, rec.periodicity_days || 90);
      rec.last_action_date = cleanDate;
      rec.next_due_date = nextDue;
      rec.last_action_taken = cleanTaken;
      rec.last_action_ref_no = cleanRef;
      rec.last_action_by = user.user_id;
      rec.last_action_by_name = user.full_name;
      rec.last_recorded_at = nowIso;
      if (!Array.isArray(rec.action_history_json)) rec.action_history_json = [];
      rec.action_history_json.unshift({
        action_date: cleanDate,
        next_due_date: nextDue,
        action_taken: cleanTaken,
        ref_no: cleanRef,
        recorded_by: user.full_name,
        recorded_at: nowIso,
      });
      appendDemoAudit(db, user, 'IOCL_AUDIT_ACTION_RECORDED', {
        audit_code: rec.audit_code,
        audit_title: rec.audit_title,
        action_date: cleanDate,
        next_due_date: nextDue,
        ref_no: cleanRef,
      });
      saveDb(db);
      return rec;
    }

    const { data: existing, error: fErr } = await supabase
      .from('iocl_audit_schedules')
      .select('*')
      .eq('schedule_id', scheduleId)
      .single();
    if (fErr || !existing) throw fErr || new Error('Audit schedule item not found.');
    const nextDue = addDaysToIsoDate(cleanDate, existing.periodicity_days || 90);
    const nextHist = [
      {
        action_date: cleanDate,
        next_due_date: nextDue,
        action_taken: cleanTaken,
        ref_no: cleanRef,
        recorded_by: user.full_name,
        recorded_at: nowIso,
      },
      ...(Array.isArray(existing.action_history_json) ? existing.action_history_json : []),
    ];
    const { data, error } = await supabase
      .from('iocl_audit_schedules')
      .update({
        last_action_date: cleanDate,
        next_due_date: nextDue,
        last_action_taken: cleanTaken,
        last_action_ref_no: cleanRef,
        last_action_by: user.user_id,
        last_action_by_name: user.full_name,
        last_recorded_at: nowIso,
        action_history_json: nextHist,
      })
      .eq('schedule_id', scheduleId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'IOCL_AUDIT_ACTION_RECORDED', {
      audit_code: data.audit_code,
      action_date: cleanDate,
      next_due_date: nextDue,
    });
    return data;
  },

  // ---------------------------------------------------------------------------
  // OPERATIONAL & EXPIRY ALERTS (NO PERMANENT ACK FOR EXPIRIES: SNOOZE 1D OR RENEW)
  // ---------------------------------------------------------------------------
  async listAlerts() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    const nowMs = Date.now();
    const creditTargetRoles = ['ACCOUNTS', 'BILLING_CLERK', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'];
    const canSeeCreditAlerts = userHasRole(user, creditTargetRoles);
    const canSeeAuditReminders = userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR']);
    const canSeeCashAdvance = userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR']);
    const canSeeLockouts = userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']);

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const stored = (db.alerts || []).filter(
        (a) =>
          !a.acknowledged_at &&
          (!a.snoozed_until || new Date(a.snoozed_until).getTime() <= nowMs) &&
          (user.role_rank <= 2 || userHasRole(user, a.target_roles || []))
      );
      const dynamicLockAlerts = [];
      if (canSeeLockouts) {
        (db.staff || [])
          .filter((s) => s.is_active && s.account_locked_at && (isSuperadmin(user) || userHasRole(user, ['AGENCY_HEAD']) ? s.role_rank >= 2 : s.role_rank >= 3))
          .forEach((s) => {
            dynamicLockAlerts.push({
              alert_id: `dyn-lock-${s.user_id}`,
              created_at: s.account_locked_at,
              severity: 'CRITICAL',
              alert_type: 'ACCOUNT_LOCKED_3_FAILURES',
              doc_type: 'STAFF_LOCKOUT',
              target_roles: ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'],
              message: `Account Locked (3 Failed Logins): ${s.full_name} (${ROLE_META[s.role]?.label || s.role}, ${s.mobile_no}) — Manager or Agency Head must unlock & reset password.`,
            });
          });
      }
      const dynamicCreditAlerts = [];
      if (canSeeCreditAlerts) {
        (db.creditSales || []).forEach((cs) => {
          const rem = cs.due_date ? daysUntil(cs.due_date) : null;
          if (cs.status === 'CREDIT_PENDING' && rem !== null && rem < 0) {
            const overdueDays = Math.abs(rem);
            dynamicCreditAlerts.push({
              alert_id: `dyn-cs-${cs.credit_sale_id}`,
              created_at: cs.logged_at || `${cs.sale_date}T09:00:00+05:30`,
              severity: 'CRITICAL',
              alert_type: 'CREDIT_OVERDUE_5D',
              doc_type: 'CREDIT_SALE',
              target_roles: creditTargetRoles,
              message: `OVERDUE CREDIT SALE (>5 DAYS • ${overdueDays}d past SLA): ${cs.party_name} (${cs.destination_type}) ₹${Number(cs.amount_inr || 0).toLocaleString('en-IN')} due ${cs.due_date} — Uncleared! Daily RED Alert on Accounts, Billing, Manager & Agency Head.`,
              isDynamicCredit: true,
            });
          }
        });
        (db.stockEntries || []).forEach((stk) => {
          const rem = stk.payment_due_date ? daysUntil(stk.payment_due_date) : null;
          if (stk.payment_status === 'CREDIT' && rem !== null && rem < 0) {
            const overdueDays = Math.abs(rem);
            dynamicCreditAlerts.push({
              alert_id: `dyn-stk-${stk.entry_id}`,
              created_at: stk.created_at || `${stk.entry_date}T09:00:00+05:30`,
              severity: 'CRITICAL',
              alert_type: 'CREDIT_OVERDUE_5D',
              doc_type: 'STOCK_INTAKE',
              target_roles: creditTargetRoles,
              message: `OVERDUE CREDIT STOCK INTAKE (>5 DAYS • ${overdueDays}d past SLA): ${stk.challan_no || stk.plant_truck_no} ₹${Number(stk.invoice_amount_inr || 0).toLocaleString('en-IN')} due ${stk.payment_due_date} — Payment Pending! Daily RED Alert on Accounts, Manager & Agency Head.`,
              isDynamicCredit: true,
            });
          }
        });
      }
      const dynamicAuditReminders = canSeeAuditReminders
        ? buildDynamicAuditReminders(db.ioclAuditSchedules || [])
        : [];
      const dynamicCashExpAlerts = [];
      if (canSeeCashAdvance) {
        (db.cashAdvanceRequisitions || [])
          .filter((r) => r.status === 'PENDING_ACCOUNTS')
          .forEach((r) => {
            if (r.corroboration_status === 'MISMATCH') {
              dynamicCashExpAlerts.push({
                alert_id: `dyn-advmm-${r.requisition_id}`,
                created_at: r.created_at,
                severity: 'CRITICAL',
                alert_type: 'CASH_ADVANCE_MISMATCH',
                doc_type: 'CASH_ADVANCE',
                target_roles: ['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'],
                message: `RED CASH ADVANCE CORROBORATION MISMATCH: Manager declared ₹${Number(r.manager_declared_balance_inr).toLocaleString('en-IN')} vs App-Corroborated ₹${Number(r.system_corroborated_balance_inr).toLocaleString('en-IN')} (Var ₹${Number(r.balance_variance_inr).toFixed(2)}) on Next Cheque Requisition!`,
              });
            } else if (userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'SUPERADMIN'])) {
              dynamicCashExpAlerts.push({
                alert_id: `dyn-advreq-${r.requisition_id}`,
                created_at: r.created_at,
                severity: 'WARNING',
                alert_type: 'CASH_ADVANCE_REQ_PENDING',
                doc_type: 'CASH_ADVANCE',
                target_roles: ['ACCOUNTS', 'OPS_MANAGER', 'SUPERADMIN'],
                message: `Next Cheque Requisition (₹${Number(r.requested_amount_inr).toLocaleString('en-IN')}) corroborated & awaiting Accounts issue. Declared balance: ₹${Number(r.manager_declared_balance_inr).toLocaleString('en-IN')}.`,
              });
            }
          });
      }
      if (userHasRole(user, ['ACCOUNTS', 'SUPERADMIN'])) {
        const pendingAcctExp = (db.agencyExpenses || []).filter((e) => e.status === 'PENDING_ACCOUNTS');
        if (pendingAcctExp.length) {
          dynamicCashExpAlerts.push({
            alert_id: 'dyn-exp-acct-queue',
            created_at: pendingAcctExp[0].created_at || new Date().toISOString(),
            severity: 'INFO',
            alert_type: 'EXPENSE_PENDING_ACCOUNTS',
            doc_type: 'EXPENSE_SANCTION',
            target_roles: ['ACCOUNTS', 'SUPERADMIN'],
            message: `${pendingAcctExp.length} operational/Manager expenditure item(s) awaiting Accounts cross-verification (returns to Manager).`,
          });
        }
      }
      if (userHasRole(user, ['OPS_MANAGER', 'SUPERADMIN'])) {
        const acctVerifiedExp = (db.agencyExpenses || []).filter((e) => e.status === 'ACCOUNTS_VERIFIED');
        if (acctVerifiedExp.length) {
          dynamicCashExpAlerts.push({
            alert_id: 'dyn-exp-mgr-fwd-queue',
            created_at: acctVerifiedExp[0].accounts_verified_at || acctVerifiedExp[0].created_at || new Date().toISOString(),
            severity: 'WARNING',
            alert_type: 'EXPENSE_ACCOUNTS_VERIFIED',
            doc_type: 'EXPENSE_SANCTION',
            target_roles: ['OPS_MANAGER', 'SUPERADMIN'],
            message: `${acctVerifiedExp.length} Accounts-verified expense(s) returned to Manager for review & forwarding to Agency Head.`,
          });
        }
      }
      if (userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
        const pendingOicExp = (db.agencyExpenses || []).filter((e) => e.status === 'PENDING_HEAD');
        if (pendingOicExp.length) {
          const recCount = pendingOicExp.filter((e) => Number(e.amount_inr || 0) > HEAD_SANCTION_LIMIT_INR).length;
          dynamicCashExpAlerts.push({
            alert_id: 'dyn-exp-head-queue',
            created_at: pendingOicExp[0].created_at || new Date().toISOString(),
            severity: 'WARNING',
            alert_type: 'EXPENSE_PENDING_HEAD',
            doc_type: 'EXPENSE_SANCTION',
            target_roles: ['AGENCY_HEAD', 'SUPERADMIN'],
            message: `${pendingOicExp.length} Manager-forwarded expense(s) awaiting Agency Head action (${pendingOicExp.length - recCount} within ≤ ₹5,000 Agency Head Sanction; ${recCount} > ₹5,000 requiring Agency Head Recommendation).`,
          });
        }
      }
      const dynamicTemplateAlerts = [];
      if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'])) {
        const allFmts = await this.listAgencyPrintFormats(user);
        const pendingTpl = Object.values(allFmts || {}).filter((f) => f.approval_status === 'PENDING_MANAGER_APPROVAL');
        if (pendingTpl.length) {
          dynamicTemplateAlerts.push({
            alert_id: 'dyn-tpl-approval-queue',
            created_at: pendingTpl[0].submitted_at || pendingTpl[0].updated_at || new Date().toISOString(),
            severity: 'WARNING',
            alert_type: 'PRINT_FORMAT_PENDING_APPROVAL',
            doc_type: 'PRINT_FORMAT',
            target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'],
            message: `${pendingTpl.length} print format request(s) awaiting Supervisor / Manager approval (auto-expires after 2 days if unapproved).`,
          });
        }
      }
      const dynamicBacklogAlerts = [];
      if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'])) {
        const q = await this.listPrintFilingQueue(user);
        if (userHasRole(user, ['SHIFT_SUPERVISOR']) && q?.pendingPrintRequestsCount > 0) {
          dynamicBacklogAlerts.push({
            alert_id: 'dyn-supervisor-print-queue',
            created_at: q.printRequests[0]?.requested_at || new Date().toISOString(),
            severity: 'WARNING',
            alert_type: 'SUPERVISOR_PRINT_QUEUE',
            doc_type: 'PRINT_QUEUE',
            target_roles: ['SHIFT_SUPERVISOR'],
            message: `SUPERVISOR PRINT QUEUE: ${q.pendingPrintRequestsCount} finalized document(s) sent for A4 printing & physical filing.`,
          });
        }
        if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER']) && q?.overdueGt2dCount > 0) {
          const oldest2d = q.overdueGt2dItems[0];
          dynamicBacklogAlerts.push({
            alert_id: 'dyn-supervisor-print-overdue-2d',
            created_at: new Date().toISOString(),
            severity: 'CRITICAL',
            alert_type: 'SUPERVISOR_PRINT_OVERDUE_2D',
            doc_type: 'PRINT_QUEUE',
            target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER'],
            message: `PENDING PRINT OVERDUE (>2 DAYS): ${q.overdueGt2dCount} document(s) in Supervisor Print Queue waiting > 2 days (oldest ${oldest2d.age_days}d: ${oldest2d.doc_title}) — Flagged to Manager!`,
          });
        }
        if (q?.backlogGt3dCount > 0) {
          const oldest = q.backlogItems[0];
          dynamicBacklogAlerts.push({
            alert_id: 'dyn-print-backlog-3d',
            created_at: new Date().toISOString(),
            severity: 'CRITICAL',
            alert_type: 'PRINT_FILING_BACKLOG_3D',
            doc_type: 'PRINT_FILING',
            target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'],
            message: `PRINT & FILING BACKLOG (>3 DAYS): ${q.backlogGt3dCount} document(s) pending print & physical filing (oldest ${oldest.age_days}d: ${oldest.doc_title}). Supervisor / Manager must print & file.`,
          });
        }
      }
      const dynamicPocketAlerts = [];
      if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'])) {
        const gov = db.config?.areasGovernance || {};
        if (gov.status === 'PENDING_MANAGER_APPROVAL') {
          dynamicPocketAlerts.push({
            alert_id: 'dyn-delivery-pockets-pending',
            created_at: gov.submittedAt || new Date().toISOString(),
            severity: 'WARNING',
            alert_type: 'DELIVERY_POCKETS_SETUP',
            doc_type: 'DELIVERY_POCKETS',
            target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'],
            message: `DELIVERY POCKETS PENDING APPROVAL: Supervisor (${gov.submittedByName || 'Supervisor'}) fed ${(gov.pendingAreas || []).length} delivery pocket(s) — Manager approval required.`,
          });
        } else if (gov.firstRunConfirmed !== true) {
          dynamicPocketAlerts.push({
            alert_id: 'dyn-delivery-pockets-firstrun',
            created_at: new Date().toISOString(),
            severity: 'WARNING',
            alert_type: 'DELIVERY_POCKETS_SETUP',
            doc_type: 'DELIVERY_POCKETS',
            target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'],
            message: `FIRST-RUN SETUP REQUIRED: Delivery pockets must be fed by Supervisor (for Manager approval) or entered directly by Manager.`,
          });
        }
      }
      const dynamicResetAlerts = [];
    if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      const pendingResets = await this.listPendingResetRequests().catch(() => []);
      if (pendingResets.length) {
        dynamicResetAlerts.push({
          alert_id: 'dyn-pwd-reset-requests',
          created_at: pendingResets[0].requested_at || new Date().toISOString(),
          severity: 'WARNING',
          alert_type: 'PASSWORD_RESET_PENDING',
          doc_type: 'PASSWORD_RESET',
          target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'],
          message: `${pendingResets.length} password reset request(s) pending approval to default reset password (${pendingResets.map((r) => r.target_name).slice(0, 3).join(', ')}).`,
        });
      }
    }
    const dynamicEodArchiveAlerts = [];
    if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'])) {
      const arch = await this.listEodArchiveStatus(user).catch(() => null);
      if (arch?.weeklyHddOverdue) {
        dynamicEodArchiveAlerts.push({
          alert_id: 'dyn-eod-weekly-hdd-overdue',
          created_at: new Date().toISOString(),
          severity: 'CRITICAL',
          alert_type: 'EOD_WEEKLY_HDD_OVERDUE',
          doc_type: 'EOD_ARCHIVE',
          target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'],
          message: arch.lastHddSync
            ? `WEEKLY EXTERNAL HDD BACKUP OVERDUE: Last External HDD sync was ${arch.daysSinceLastHddSync}d ago (${arch.lastHddSync.archive_date}). Supervisor must copy EOD stack to External HDD & confirm.`
            : 'WEEKLY EXTERNAL HDD BACKUP REQUIRED: No External HDD backup recorded yet. Supervisor must copy EOD stack to External HDD & confirm.',
        });
      }
      if (arch?.flaggedCount > 0) {
        dynamicEodArchiveAlerts.push({
          alert_id: 'dyn-eod-archive-flagged',
          created_at: new Date().toISOString(),
          severity: 'CRITICAL',
          alert_type: 'EOD_ARCHIVE_FLAGGED',
          doc_type: 'EOD_ARCHIVE',
          target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'],
          message: `EOD ARCHIVE FLAGGED BY MANAGER: ${arch.flaggedCount} day(s) flagged — Supervisor must re-save EOD Stack to PC / External HDD and re-confirm.`,
        });
      }
      if (userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD']) && arch?.pendingManagerReviewCount > 0) {
        dynamicEodArchiveAlerts.push({
          alert_id: 'dyn-eod-archive-mgr-review',
          created_at: new Date().toISOString(),
          severity: 'WARNING',
          alert_type: 'EOD_ARCHIVE_MANAGER_REVIEW',
          doc_type: 'EOD_ARCHIVE',
          target_roles: ['OPS_MANAGER', 'AGENCY_HEAD'],
          message: `EOD ARCHIVE VERIFICATION DUE: ${arch.pendingManagerReviewCount} daily EOD Stack PC Save confirmation(s) awaiting Manager monitoring sign-off.`,
        });
      }
    }
    const dynamicWorkflowAlerts = [];
    if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'])) {
      const [attCheck, firstRunQueue] = await Promise.all([
        this.listAttendance(getIstToday().slice(0, 7), getIstToday()).catch(() => null),
        this.listFirstRunApprovals().catch(() => null),
      ]);
      if (userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD']) && (attCheck?.pendingManagerApprovalCount || 0) > 0) {
        dynamicWorkflowAlerts.push({
          alert_id: 'dyn-att-pending-mgr',
          created_at: new Date().toISOString(),
          severity: 'WARNING',
          alert_type: 'ATTENDANCE_PENDING_MANAGER',
          doc_type: 'ATTENDANCE',
          target_roles: ['OPS_MANAGER', 'AGENCY_HEAD'],
          message: `${attCheck.pendingManagerApprovalCount} attendance entry(s) marked by Supervisor awaiting Manager approval & log before Morning Report to Agency Head.`,
        });
      }
      if (userHasRole(user, ['SHIFT_SUPERVISOR']) && (firstRunQueue?.pendingSupervisorCount || 0) > 0) {
        dynamicWorkflowAlerts.push({
          alert_id: 'dyn-first-run-sup-vet',
          created_at: new Date().toISOString(),
          severity: 'WARNING',
          alert_type: 'FIRST_RUN_VET_PENDING',
          doc_type: 'FIRST_RUN_ONBOARDING',
          target_roles: ['SHIFT_SUPERVISOR'],
          message: `${firstRunQueue.pendingSupervisorCount} role setup item(s) (Driver Vehicles/Insurance/PUC, Godown Opening Stock, Accounts Format) awaiting Supervisor vetting.`,
        });
      }
      if (userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD']) && (firstRunQueue?.pendingManagerCount || 0) > 0) {
        dynamicWorkflowAlerts.push({
          alert_id: 'dyn-first-run-mgr-auth',
          created_at: new Date().toISOString(),
          severity: 'WARNING',
          alert_type: 'FIRST_RUN_APPROVAL_PENDING',
          doc_type: 'FIRST_RUN_ONBOARDING',
          target_roles: ['OPS_MANAGER', 'AGENCY_HEAD'],
          message: `${firstRunQueue.pendingManagerCount} Supervisor-vetted setup item(s) awaiting Manager Auth & Approval.`,
        });
      }
    }
    const [padSnap, essentialSnap] = await Promise.all([
      this.getPadState().catch(() => null),
      this.listEssentialDataStatus().catch(() => null),
    ]);
    const dynamicTrialsAlerts = buildDynamicTrialsAlerts({
      user,
      stockEntries: db.stockEntries || [],
      creditSales: db.creditSales || [],
      padState: padSnap,
      essentialState: essentialSnap,
      today: getIstToday(),
    });
    const dynamicTrainingAlerts = await this.listSupervisedTrainingAlerts(user).catch(() => []);
    const dynamicVacancyAlerts = [];
    if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD']) && typeof areasMod.evaluateDepartmentCoverage === 'function') {
      const todayIso = getIstToday();
      const attRows = (db.attendanceLogs || []).filter((a) => String(a.attendance_date || '').slice(0, 10) === todayIso);
      const deptEval = areasMod.evaluateDepartmentCoverage({
        staff: db.staff || [],
        attendanceRecords: attRows,
        handoverCases: db.handoverCases || [],
        today: todayIso,
        viewerRole: typeof areasMod.getActiveViewRole === 'function' ? areasMod.getActiveViewRole(user) : user?.role,
      });
      if (deptEval.vacantDepartments.length > 0) {
        dynamicVacancyAlerts.push({
          alert_id: `dyn-dept-vacancy-${todayIso}`,
          created_at: new Date().toISOString(),
          severity: 'CRITICAL',
          alert_type: 'DEPT_VACANCY_CRITICAL',
          doc_type: 'DEPARTMENT_COVERAGE',
          target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'],
          message: `VACANT DEPARTMENT ALERT (${deptEval.vacantDepartments.length}): ${deptEval.vacantDepartments.map((d) => d.label).join(', ')} has NO on-duty staff. Assign a Secondary Cover or Onboard staff before report submission.`,
        });
      }
    }
    return [...dynamicVacancyAlerts, ...dynamicTrainingAlerts, ...dynamicResetAlerts, ...dynamicTrialsAlerts, ...dynamicWorkflowAlerts, ...dynamicEodArchiveAlerts, ...dynamicBacklogAlerts, ...dynamicPocketAlerts, ...dynamicLockAlerts, ...dynamicCreditAlerts, ...dynamicCashExpAlerts, ...dynamicTemplateAlerts, ...dynamicAuditReminders, ...stored];
    }

    const { data } = await supabase
      .from('operational_alerts')
      .select('*')
      .is('acknowledged_at', null)
      .order('created_at', { ascending: false });
    const stored = (data || []).filter((a) => !a.snoozed_until || new Date(a.snoozed_until).getTime() <= nowMs);
    const dynamicLockAlerts = [];
    if (canSeeLockouts) {
      const { data: lockedRows } = await supabase
        .from('staff_profiles')
        .select('user_id, full_name, role, role_rank, mobile_no, account_locked_at')
        .eq('is_active', true)
        .not('account_locked_at', 'is', null);
      (lockedRows || [])
        .filter((s) => (isSuperadmin(user) || userHasRole(user, ['AGENCY_HEAD']) ? s.role_rank >= 2 : s.role_rank >= 3))
        .forEach((s) => {
          dynamicLockAlerts.push({
            alert_id: `dyn-lock-${s.user_id}`,
            created_at: s.account_locked_at,
            severity: 'CRITICAL',
            alert_type: 'ACCOUNT_LOCKED_3_FAILURES',
            doc_type: 'STAFF_LOCKOUT',
            target_roles: ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'],
            message: `Account Locked (3 Failed Logins): ${s.full_name} (${ROLE_META[s.role]?.label || s.role}, ${s.mobile_no}) — Manager or Agency Head must unlock & reset password.`,
          });
        });
    }
    const dynamicCreditAlerts = [];
    if (canSeeCreditAlerts) {
      const [{ data: csRows }, { data: stkRows }] = await Promise.all([
        supabase.from('credit_sales').select('*').eq('status', 'CREDIT_PENDING'),
        supabase.from('godown_stock_entries').select('*').eq('payment_status', 'CREDIT'),
      ]);
      (csRows || []).forEach((cs) => {
        const rem = cs.due_date ? daysUntil(cs.due_date) : null;
        if (rem !== null && rem < 0) {
          const overdueDays = Math.abs(rem);
          dynamicCreditAlerts.push({
            alert_id: `dyn-cs-${cs.credit_sale_id}`,
            created_at: cs.logged_at,
            severity: 'CRITICAL',
            alert_type: 'CREDIT_OVERDUE_5D',
            doc_type: 'CREDIT_SALE',
            target_roles: creditTargetRoles,
            message: `OVERDUE CREDIT SALE (>5 DAYS • ${overdueDays}d past SLA): ${cs.party_name} ₹${Number(cs.amount_inr || 0).toLocaleString('en-IN')} due ${cs.due_date} — Uncleared!`,
            isDynamicCredit: true,
          });
        }
      });
      (stkRows || []).forEach((stk) => {
        const rem = stk.payment_due_date ? daysUntil(stk.payment_due_date) : null;
        if (rem !== null && rem < 0) {
          const overdueDays = Math.abs(rem);
          dynamicCreditAlerts.push({
            alert_id: `dyn-stk-${stk.entry_id}`,
            created_at: stk.created_at,
            severity: 'CRITICAL',
            alert_type: 'CREDIT_OVERDUE_5D',
            doc_type: 'STOCK_INTAKE',
            target_roles: creditTargetRoles,
            message: `OVERDUE CREDIT STOCK INTAKE (>5 DAYS • ${overdueDays}d past SLA): ${stk.challan_no || stk.plant_truck_no} ₹${Number(stk.invoice_amount_inr || 0).toLocaleString('en-IN')} due ${stk.payment_due_date}`,
            isDynamicCredit: true,
          });
        }
      });
    }
    let dynamicAuditReminders = [];
    if (canSeeAuditReminders) {
      const { data: audRows } = await supabase.from('iocl_audit_schedules').select('*');
      dynamicAuditReminders = buildDynamicAuditReminders(audRows || []);
    }
    const dynamicCashExpAlerts = [];
    if (canSeeCashAdvance) {
      const [{ data: reqRows }, { data: expRows }] = await Promise.all([
        supabase.from('cash_advance_requisitions').select('*').eq('status', 'PENDING_ACCOUNTS'),
        supabase.from('agency_expenses').select('expense_id, amount_inr, status, created_at, accounts_verified_at').in('status', ['PENDING_ACCOUNTS', 'ACCOUNTS_VERIFIED', 'PENDING_HEAD']),
      ]);
      (reqRows || []).forEach((r) => {
        if (r.corroboration_status === 'MISMATCH') {
          dynamicCashExpAlerts.push({
            alert_id: `dyn-advmm-${r.requisition_id}`,
            created_at: r.created_at,
            severity: 'CRITICAL',
            alert_type: 'CASH_ADVANCE_MISMATCH',
            doc_type: 'CASH_ADVANCE',
            target_roles: ['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'],
            message: `RED CASH ADVANCE CORROBORATION MISMATCH: Manager declared ₹${Number(r.manager_declared_balance_inr).toLocaleString('en-IN')} vs App-Corroborated ₹${Number(r.system_corroborated_balance_inr).toLocaleString('en-IN')}!`,
          });
        } else if (userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'SUPERADMIN'])) {
          dynamicCashExpAlerts.push({
            alert_id: `dyn-advreq-${r.requisition_id}`,
            created_at: r.created_at,
            severity: 'WARNING',
            alert_type: 'CASH_ADVANCE_REQ_PENDING',
            doc_type: 'CASH_ADVANCE',
            target_roles: ['ACCOUNTS', 'OPS_MANAGER', 'SUPERADMIN'],
            message: `Next Cheque Requisition (₹${Number(r.requested_amount_inr).toLocaleString('en-IN')}) corroborated & awaiting Accounts issue.`,
          });
        }
      });
      if (userHasRole(user, ['ACCOUNTS', 'SUPERADMIN'])) {
        const pendingAcctExp = (expRows || []).filter((e) => e.status === 'PENDING_ACCOUNTS');
        if (pendingAcctExp.length) {
          dynamicCashExpAlerts.push({
            alert_id: 'dyn-exp-acct-queue',
            created_at: pendingAcctExp[0].created_at || new Date().toISOString(),
            severity: 'INFO',
            alert_type: 'EXPENSE_PENDING_ACCOUNTS',
            doc_type: 'EXPENSE_SANCTION',
            target_roles: ['ACCOUNTS', 'SUPERADMIN'],
            message: `${pendingAcctExp.length} operational/Manager expenditure item(s) awaiting Accounts cross-verification (returns to Manager).`,
          });
        }
      }
      if (userHasRole(user, ['OPS_MANAGER', 'SUPERADMIN'])) {
        const acctVerifiedExp = (expRows || []).filter((e) => e.status === 'ACCOUNTS_VERIFIED');
        if (acctVerifiedExp.length) {
          dynamicCashExpAlerts.push({
            alert_id: 'dyn-exp-mgr-fwd-queue',
            created_at: acctVerifiedExp[0].accounts_verified_at || acctVerifiedExp[0].created_at || new Date().toISOString(),
            severity: 'WARNING',
            alert_type: 'EXPENSE_ACCOUNTS_VERIFIED',
            doc_type: 'EXPENSE_SANCTION',
            target_roles: ['OPS_MANAGER', 'SUPERADMIN'],
            message: `${acctVerifiedExp.length} Accounts-verified expense(s) returned to Manager for forwarding to Agency Head.`,
          });
        }
      }
      if (userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
        const pendingOicExp = (expRows || []).filter((e) => e.status === 'PENDING_HEAD');
        if (pendingOicExp.length) {
          const recCount = pendingOicExp.filter((e) => Number(e.amount_inr || 0) > HEAD_SANCTION_LIMIT_INR).length;
          dynamicCashExpAlerts.push({
            alert_id: 'dyn-exp-head-queue',
            created_at: pendingOicExp[0].created_at || new Date().toISOString(),
            severity: 'WARNING',
            alert_type: 'EXPENSE_PENDING_HEAD',
            doc_type: 'EXPENSE_SANCTION',
            target_roles: ['AGENCY_HEAD', 'SUPERADMIN'],
            message: `${pendingOicExp.length} Manager-forwarded expense(s) awaiting Agency Head action (${pendingOicExp.length - recCount} ≤ ₹5,000 Sanction; ${recCount} > ₹5,000 Recommendation).`,
          });
        }
      }
    }
    const dynamicTemplateAlerts = [];
    if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'])) {
      const allFmts = await this.listAgencyPrintFormats(user);
      const pendingTpl = Object.values(allFmts || {}).filter((f) => f.approval_status === 'PENDING_MANAGER_APPROVAL');
      if (pendingTpl.length) {
        dynamicTemplateAlerts.push({
          alert_id: 'dyn-tpl-approval-queue',
          created_at: pendingTpl[0].submitted_at || pendingTpl[0].updated_at || new Date().toISOString(),
          severity: 'WARNING',
          alert_type: 'PRINT_FORMAT_PENDING_APPROVAL',
          doc_type: 'PRINT_FORMAT',
          target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'],
          message: `${pendingTpl.length} print format request(s) awaiting Supervisor / Manager approval (auto-expires after 2 days if unapproved).`,
        });
      }
    }
    const dynamicBacklogAlerts = [];
    if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'])) {
      const q = await this.listPrintFilingQueue(user);
      if (userHasRole(user, ['SHIFT_SUPERVISOR']) && q?.pendingPrintRequestsCount > 0) {
        dynamicBacklogAlerts.push({
          alert_id: 'dyn-supervisor-print-queue',
          created_at: q.printRequests[0]?.requested_at || new Date().toISOString(),
          severity: 'WARNING',
          alert_type: 'SUPERVISOR_PRINT_QUEUE',
          doc_type: 'PRINT_QUEUE',
          target_roles: ['SHIFT_SUPERVISOR'],
          message: `SUPERVISOR PRINT QUEUE: ${q.pendingPrintRequestsCount} finalized document(s) sent for A4 printing & physical filing.`,
        });
      }
      if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER']) && q?.overdueGt2dCount > 0) {
        const oldest2d = q.overdueGt2dItems[0];
        dynamicBacklogAlerts.push({
          alert_id: 'dyn-supervisor-print-overdue-2d',
          created_at: new Date().toISOString(),
          severity: 'CRITICAL',
          alert_type: 'SUPERVISOR_PRINT_OVERDUE_2D',
          doc_type: 'PRINT_QUEUE',
          target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER'],
          message: `PENDING PRINT OVERDUE (>2 DAYS): ${q.overdueGt2dCount} document(s) in Supervisor Print Queue waiting > 2 days (oldest ${oldest2d.age_days}d: ${oldest2d.doc_title}) — Flagged to Manager!`,
        });
      }
      if (q?.backlogGt3dCount > 0) {
        const oldest = q.backlogItems[0];
        dynamicBacklogAlerts.push({
          alert_id: 'dyn-print-backlog-3d',
          created_at: new Date().toISOString(),
          severity: 'CRITICAL',
          alert_type: 'PRINT_FILING_BACKLOG_3D',
          doc_type: 'PRINT_FILING',
          target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'],
          message: `PRINT & FILING BACKLOG (>3 DAYS): ${q.backlogGt3dCount} document(s) pending print & physical filing (oldest ${oldest.age_days}d: ${oldest.doc_title}). Supervisor / Manager must print & file.`,
        });
      }
    }
    const dynamicPocketAlerts = [];
    if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'])) {
      const cfg = await this.getConfig(user);
      const gov = cfg?.areasGovernance || {};
      if (gov.status === 'PENDING_MANAGER_APPROVAL') {
        dynamicPocketAlerts.push({
          alert_id: 'dyn-delivery-pockets-pending',
          created_at: gov.submittedAt || new Date().toISOString(),
          severity: 'WARNING',
          alert_type: 'DELIVERY_POCKETS_SETUP',
          doc_type: 'DELIVERY_POCKETS',
          target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'],
          message: `DELIVERY POCKETS PENDING APPROVAL: Supervisor (${gov.submittedByName || 'Supervisor'}) fed ${(gov.pendingAreas || []).length} delivery pocket(s) — Manager approval required.`,
        });
      } else if (gov.firstRunConfirmed !== true) {
        dynamicPocketAlerts.push({
          alert_id: 'dyn-delivery-pockets-firstrun',
          created_at: new Date().toISOString(),
          severity: 'WARNING',
          alert_type: 'DELIVERY_POCKETS_SETUP',
          doc_type: 'DELIVERY_POCKETS',
          target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'],
          message: `FIRST-RUN SETUP REQUIRED: Delivery pockets must be fed by Supervisor (for Manager approval) or entered directly by Manager.`,
        });
      }
    }
    const dynamicResetAlerts = [];
    if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      const pendingResets = await this.listPendingResetRequests().catch(() => []);
      if (pendingResets.length) {
        dynamicResetAlerts.push({
          alert_id: 'dyn-pwd-reset-requests',
          created_at: pendingResets[0].requested_at || new Date().toISOString(),
          severity: 'WARNING',
          alert_type: 'PASSWORD_RESET_PENDING',
          doc_type: 'PASSWORD_RESET',
          target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'],
          message: `${pendingResets.length} password reset request(s) pending approval to default reset password (${pendingResets.map((r) => r.target_name).slice(0, 3).join(', ')}).`,
        });
      }
    }
    const dynamicEodArchiveAlerts = [];
    if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'])) {
      const arch = await this.listEodArchiveStatus(user).catch(() => null);
      if (arch?.weeklyHddOverdue) {
        dynamicEodArchiveAlerts.push({
          alert_id: 'dyn-eod-weekly-hdd-overdue',
          created_at: new Date().toISOString(),
          severity: 'CRITICAL',
          alert_type: 'EOD_WEEKLY_HDD_OVERDUE',
          doc_type: 'EOD_ARCHIVE',
          target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'],
          message: arch.lastHddSync
            ? `WEEKLY EXTERNAL HDD BACKUP OVERDUE: Last External HDD sync was ${arch.daysSinceLastHddSync}d ago (${arch.lastHddSync.archive_date}). Supervisor must copy EOD stack to External HDD & confirm.`
            : 'WEEKLY EXTERNAL HDD BACKUP REQUIRED: No External HDD backup recorded yet. Supervisor must copy EOD stack to External HDD & confirm.',
        });
      }
      if (arch?.flaggedCount > 0) {
        dynamicEodArchiveAlerts.push({
          alert_id: 'dyn-eod-archive-flagged',
          created_at: new Date().toISOString(),
          severity: 'CRITICAL',
          alert_type: 'EOD_ARCHIVE_FLAGGED',
          doc_type: 'EOD_ARCHIVE',
          target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'],
          message: `EOD ARCHIVE FLAGGED BY MANAGER: ${arch.flaggedCount} day(s) flagged — Supervisor must re-save EOD Stack to PC / External HDD and re-confirm.`,
        });
      }
      if (userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD']) && arch?.pendingManagerReviewCount > 0) {
        dynamicEodArchiveAlerts.push({
          alert_id: 'dyn-eod-archive-mgr-review',
          created_at: new Date().toISOString(),
          severity: 'WARNING',
          alert_type: 'EOD_ARCHIVE_MANAGER_REVIEW',
          doc_type: 'EOD_ARCHIVE',
          target_roles: ['OPS_MANAGER', 'AGENCY_HEAD'],
          message: `EOD ARCHIVE VERIFICATION DUE: ${arch.pendingManagerReviewCount} daily EOD Stack PC Save confirmation(s) awaiting Manager monitoring sign-off.`,
        });
      }
    }
    const dynamicWorkflowAlerts = [];
    if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'])) {
      const [attCheck, firstRunQueue] = await Promise.all([
        this.listAttendance(getIstToday().slice(0, 7), getIstToday()).catch(() => null),
        this.listFirstRunApprovals().catch(() => null),
      ]);
      if (userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD']) && (attCheck?.pendingManagerApprovalCount || 0) > 0) {
        dynamicWorkflowAlerts.push({
          alert_id: 'dyn-att-pending-mgr',
          created_at: new Date().toISOString(),
          severity: 'WARNING',
          alert_type: 'ATTENDANCE_PENDING_MANAGER',
          doc_type: 'ATTENDANCE',
          target_roles: ['OPS_MANAGER', 'AGENCY_HEAD'],
          message: `${attCheck.pendingManagerApprovalCount} attendance entry(s) marked by Supervisor awaiting Manager approval & log before Morning Report to Agency Head.`,
        });
      }
      if (userHasRole(user, ['SHIFT_SUPERVISOR']) && (firstRunQueue?.pendingSupervisorCount || 0) > 0) {
        dynamicWorkflowAlerts.push({
          alert_id: 'dyn-first-run-sup-vet',
          created_at: new Date().toISOString(),
          severity: 'WARNING',
          alert_type: 'FIRST_RUN_VET_PENDING',
          doc_type: 'FIRST_RUN_ONBOARDING',
          target_roles: ['SHIFT_SUPERVISOR'],
          message: `${firstRunQueue.pendingSupervisorCount} role setup item(s) (Driver Vehicles/Insurance/PUC, Godown Opening Stock, Accounts Format) awaiting Supervisor vetting.`,
        });
      }
      if (userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD']) && (firstRunQueue?.pendingManagerCount || 0) > 0) {
        dynamicWorkflowAlerts.push({
          alert_id: 'dyn-first-run-mgr-auth',
          created_at: new Date().toISOString(),
          severity: 'WARNING',
          alert_type: 'FIRST_RUN_APPROVAL_PENDING',
          doc_type: 'FIRST_RUN_ONBOARDING',
          target_roles: ['OPS_MANAGER', 'AGENCY_HEAD'],
          message: `${firstRunQueue.pendingManagerCount} Supervisor-vetted setup item(s) awaiting Manager Auth & Approval.`,
        });
      }
    }
    const [livePadSnap, liveEssentialSnap, liveStockSnap, liveCreditSnap] = await Promise.all([
      this.getPadState().catch(() => null),
      this.listEssentialDataStatus().catch(() => null),
      userHasRole(user, ['BILLING_CLERK', 'OPS_MANAGER', 'SUPERADMIN'])
        ? supabase.from('godown_stock_entries').select('entry_id,entry_date,entry_type,plant_truck_no,challan_no,filled_14kg,filled_19kg,filled_5kg,billing_acknowledged_at,created_at').eq('entry_type', 'PLANT_RECEIPT').order('entry_date', { ascending: false }).limit(20).then((r) => r.data || []).catch(() => [])
        : Promise.resolve([]),
      userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'AGENCY_HEAD', 'SUPERADMIN'])
        ? supabase.from('credit_sales').select('*').eq('status', 'CREDIT_PENDING').then((r) => r.data || []).catch(() => [])
        : Promise.resolve([]),
    ]);
    const dynamicTrialsAlerts = buildDynamicTrialsAlerts({
      user,
      stockEntries: liveStockSnap,
      creditSales: liveCreditSnap,
      padState: livePadSnap,
      essentialState: liveEssentialSnap,
      today: getIstToday(),
    });
    const dynamicTrainingAlerts = await this.listSupervisedTrainingAlerts(user).catch(() => []);
    const dynamicVacancyAlerts = [];
    if (userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD']) && typeof areasMod.evaluateDepartmentCoverage === 'function') {
      const todayIso = getIstToday();
      const [liveStaff, liveAtt, liveHandoverCases] = await Promise.all([
        this.listStaff().catch(() => []),
        this.listAttendance(todayIso.slice(0, 7), todayIso).catch(() => null),
        this.listHandoverCases().catch(() => []),
      ]);
      const deptEval = areasMod.evaluateDepartmentCoverage({
        staff: liveStaff || [],
        attendanceSummary: liveAtt?.monthlySummary || [],
        handoverCases: liveHandoverCases || [],
        today: todayIso,
        viewerRole: typeof areasMod.getActiveViewRole === 'function' ? areasMod.getActiveViewRole(user) : user?.role,
      });
      if (deptEval.vacantDepartments.length > 0) {
        dynamicVacancyAlerts.push({
          alert_id: `dyn-dept-vacancy-${todayIso}`,
          created_at: new Date().toISOString(),
          severity: 'CRITICAL',
          alert_type: 'DEPT_VACANCY_CRITICAL',
          doc_type: 'DEPARTMENT_COVERAGE',
          target_roles: ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD'],
          message: `VACANT DEPARTMENT ALERT (${deptEval.vacantDepartments.length}): ${deptEval.vacantDepartments.map((d) => d.label).join(', ')} has NO on-duty staff. Assign a Secondary Cover or Onboard staff before report submission.`,
        });
      }
    }
    return [...dynamicVacancyAlerts, ...dynamicTrainingAlerts, ...dynamicResetAlerts, ...dynamicTrialsAlerts, ...dynamicWorkflowAlerts, ...dynamicEodArchiveAlerts, ...dynamicBacklogAlerts, ...dynamicPocketAlerts, ...dynamicLockAlerts, ...dynamicCreditAlerts, ...dynamicCashExpAlerts, ...dynamicTemplateAlerts, ...dynamicAuditReminders, ...stored];
  },

  async snoozeAlert1Day(alertId) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager or Agency Head can snooze alerts.');
    const snoozeUntil = new Date(Date.now() + 24 * 3600000).toISOString();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const al = db.alerts.find((a) => a.alert_id === alertId);
      if (al) {
        al.snoozed_until = snoozeUntil;
        appendDemoAudit(db, user, 'ALERT_SNOOZED_1D', { alert_id: alertId, snoozed_until: snoozeUntil });
        saveDb(db);
      }
      return true;
    }
    const { error } = await supabase
      .from('operational_alerts')
      .update({ snoozed_until: snoozeUntil })
      .eq('alert_id', alertId);
    if (error) throw error;
    await insertLiveAudit(user, 'ALERT_SNOOZED_1D', { alert_id: alertId, snoozed_until: snoozeUntil });
    return true;
  },

  async renewExpiringDoc({ alertId, vehicle_reg_no, doc_type, new_no, new_valid_upto }) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager or Agency Head can renew compliance docs.');
    const cleanDate = assertStrictIsoDate(new_valid_upto, 'New Validity Date');
    const rem = daysUntil(cleanDate);
    if (rem === null || rem <= 15) {
      throw new Error('New validity date must be a valid date more than 15 days in the future.');
    }
    const cleanNo = String(new_no || '').trim();
    if (!cleanNo) throw new Error('New Certificate / Policy number is required.');

    const patch = {};
    if (doc_type === 'PUC') {
      patch.puc_cert_no = cleanNo;
      patch.puc_valid_upto = cleanDate;
    } else if (doc_type === 'INSURANCE') {
      patch.insurance_policy_no = cleanNo;
      patch.insurance_valid_upto = cleanDate;
    } else {
      patch.fire_extinguisher_due = cleanDate;
    }

    if (vehicle_reg_no) {
      await this.updateVehicleCompliance(vehicle_reg_no, patch);
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const al = db.alerts.find((a) => a.alert_id === alertId);
      if (al) {
        al.acknowledged_by = user.user_id;
        al.acknowledged_name = user.full_name;
        al.acknowledged_at = new Date().toISOString();
        al.resolution_note = `Renewed ${doc_type} (${cleanNo}) valid upto ${cleanDate}`;
      }
      appendDemoAudit(db, user, 'EXPIRY_RENEWED', { vehicle_reg_no, doc_type, new_no: cleanNo, new_valid_upto: cleanDate });
      saveDb(db);
      return true;
    }
    const { error } = await supabase
      .from('operational_alerts')
      .update({
        acknowledged_by: user.user_id,
        acknowledged_name: user.full_name,
        acknowledged_at: new Date().toISOString(),
        resolution_note: `Renewed ${doc_type} (${cleanNo}) valid upto ${cleanDate}`,
      })
      .eq('alert_id', alertId);
    if (error) throw error;
    await insertLiveAudit(user, 'EXPIRY_RENEWED', { vehicle_reg_no, doc_type, new_no: cleanNo, new_valid_upto: cleanDate });
    return true;
  },

  async acknowledgeAlert(alertId, resolutionNote = 'Resolved & actioned') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager or Agency Head can clear alerts.');
    const cleanNote = String(resolutionNote || '').trim() || 'Resolved & actioned';
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const al = db.alerts.find((a) => a.alert_id === alertId);
      if (al) {
        if (al.alert_type === 'STATUTORY_EXPIRY') {
          throw new Error('Expiry alerts cannot be acknowledged — Snooze 1 Day or enter renewed certificate details.');
        }
        al.acknowledged_by = user.user_id;
        al.acknowledged_name = user.full_name;
        al.acknowledged_at = new Date().toISOString();
        al.resolution_note = cleanNote;
        appendDemoAudit(db, user, 'ALERT_ACKNOWLEDGED', { alert_id: alertId, note: cleanNote });
        saveDb(db);
      }
      return true;
    }
    const { data: existing, error: fErr } = await supabase
      .from('operational_alerts')
      .select('alert_id, alert_type')
      .eq('alert_id', alertId)
      .single();
    if (fErr || !existing) throw fErr || new Error('Alert not found.');
    if (existing.alert_type === 'STATUTORY_EXPIRY') {
      throw new Error('Expiry alerts cannot be acknowledged — Snooze 1 Day or enter renewed certificate details.');
    }
    const { error } = await supabase
      .from('operational_alerts')
      .update({
        acknowledged_by: user.user_id,
        acknowledged_name: user.full_name,
        acknowledged_at: new Date().toISOString(),
        resolution_note: cleanNote,
      })
      .eq('alert_id', alertId);
    if (error) throw error;
    await insertLiveAudit(user, 'ALERT_ACKNOWLEDGED', { alert_id: alertId, note: cleanNote });
    return true;
  },

  // ---------------------------------------------------------------------------
  // Agency Head <-> MANAGER/Manager DIRECTIVES, POLICY LOG & 4-STEP TASKS
  // Operational Staff ONLY see task title & due date — origin directive is hidden!
  // ---------------------------------------------------------------------------
  async listDirectives() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (user.role_rank > 2) return [];
    if (IS_DEMO_MODE) return loadDb().oicDirectives || [];
    const { data, error } = await supabase.from('head_directives').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async createDirective({ title, discussion_notes = '', directive_type = 'TASK', due_date = null, suggested_assignee_user_id = null }) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) throw new Error('Only Agency Head or System Administration can issue top-level directives.');
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) throw new Error('Directive / discussion point title is required.');
    const type = directive_type === 'POLICY_ONLY' ? 'POLICY_ONLY' : 'TASK';
    const cleanDue = type === 'TASK' ? assertStrictIsoDate(due_date || getIstDateOffset(3), 'Directive Due Date') : null;

    let suggestedName = null;
    let suggestedRole = null;
    if (suggested_assignee_user_id) {
      const list = await this.listStaff();
      const s = list.find((x) => x.user_id === suggested_assignee_user_id && x.is_active);
      if (s) {
        suggestedName = s.full_name;
        suggestedRole = s.role;
      }
    }

    const rec = {
      directive_id: `dir-${Date.now()}`,
      title: cleanTitle,
      discussion_notes: String(discussion_notes || '').trim(),
      directive_type: type,
      policy_change_requested: false,
      policy_change_reason: '',
      due_date: cleanDue,
      status: type === 'POLICY_ONLY' ? 'POLICY_ACTIVE' : 'OPEN',
      suggested_assignee_user_id: type === 'TASK' && suggestedName ? suggested_assignee_user_id : null,
      suggested_assignee_name: type === 'TASK' ? suggestedName : null,
      suggested_assignee_role: type === 'TASK' ? suggestedRole : null,
      manager_completion_remarks: '',
      reported_eod_date: null,
      created_by: user.user_id,
      created_by_name: isSuperadmin(user) ? 'Station Governance Policy' : user.full_name,
      created_at: new Date().toISOString(),
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.oicDirectives.unshift(rec);
      appendDemoAudit(db, user, 'DIRECTIVE_LOGGED', { type, title: cleanTitle });
      saveDb(db);
      return rec;
    }
    const { directive_id: _omit, ...ins } = rec;
    const { data, error } = await supabase.from('head_directives').insert(ins).select().single();
    if (error) throw error;
    await insertLiveAudit(user, 'DIRECTIVE_LOGGED', { type, title: cleanTitle });
    return data;
  },

  async requestDirectivePolicyChange(directiveId, reason) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager or Agency Head can request policy reclassification.');
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 5) {
      throw new Error('Provide a brief reason why this directive should be Policy Only.');
    }
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const d = db.oicDirectives.find((x) => x.directive_id === directiveId);
      if (!d) throw new Error('Directive not found');
      if (['REPORTED_TO_HEAD', 'POLICY_ACTIVE'].includes(d.status)) throw new Error('Directive already finalized.');
      d.policy_change_requested = true;
      d.policy_change_reason = cleanReason;
      appendDemoAudit(db, user, 'DIRECTIVE_POLICY_REQUESTED', { directive_id: directiveId, reason: cleanReason });
      saveDb(db);
      return d;
    }
    const { data, error } = await supabase
      .from('head_directives')
      .update({ policy_change_requested: true, policy_change_reason: cleanReason })
      .eq('directive_id', directiveId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'DIRECTIVE_POLICY_REQUESTED', { directive_id: directiveId, reason: cleanReason });
    return data;
  },

  async resolveDirectivePolicyChange(directiveId, approveAsPolicy) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) throw new Error('Only Agency Head or System Administration can approve or decline reclassification.');
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const d = db.oicDirectives.find((x) => x.directive_id === directiveId);
      if (!d) throw new Error('Directive not found');
      d.policy_change_requested = false;
      if (approveAsPolicy) {
        d.directive_type = 'POLICY_ONLY';
        d.status = 'POLICY_ACTIVE';
      }
      appendDemoAudit(db, user, 'DIRECTIVE_POLICY_RESOLVED', { directive_id: directiveId, approveAsPolicy: Boolean(approveAsPolicy) });
      saveDb(db);
      return d;
    }
    const patch = approveAsPolicy
      ? { policy_change_requested: false, directive_type: 'POLICY_ONLY', status: 'POLICY_ACTIVE' }
      : { policy_change_requested: false };
    const { data, error } = await supabase.from('head_directives').update(patch).eq('directive_id', directiveId).select().single();
    if (error) throw error;
    await insertLiveAudit(user, 'DIRECTIVE_POLICY_RESOLVED', { directive_id: directiveId, approveAsPolicy: Boolean(approveAsPolicy) });
    return data;
  },

  async reportDirectiveCompleteForEod(directiveId, mandatoryRemarks) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Forbidden');
    const cleanRemarks = String(mandatoryRemarks || '').trim();
    if (cleanRemarks.length < 8) {
      throw new Error('Mandatory completion remarks (>= 8 characters) required before EOD reporting.');
    }
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const d = db.oicDirectives.find((x) => x.directive_id === directiveId);
      if (!d) throw new Error('Directive not found');
      if (['REPORTED_TO_HEAD', 'POLICY_ACTIVE'].includes(d.status)) throw new Error('Directive already finalized.');
      d.status = 'READY_FOR_EOD';
      d.manager_completion_remarks = cleanRemarks;
      saveDb(db);
      return d;
    }
    const { data, error } = await supabase
      .from('head_directives')
      .update({ status: 'READY_FOR_EOD', manager_completion_remarks: cleanRemarks })
      .eq('directive_id', directiveId)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async consolidateEodDirectivesReport() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager or Agency Head can send consolidated EOD report.');
    const today = getIstToday();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      let count = 0;
      (db.delegatedTasks || []).forEach((t) => {
        if (t.status === 'MANAGER_OK_FOR_EOD') {
          t.status = 'REPORTED_TO_HEAD';
          t.included_in_eod_date = today;
          count++;
        }
      });
      (db.oicDirectives || []).forEach((d) => {
        if (d.status === 'READY_FOR_EOD') {
          d.status = 'REPORTED_TO_HEAD';
          d.reported_eod_date = today;
          count++;
        }
      });
      appendDemoAudit(db, user, 'DIRECTIVE_EOD_CONSOLIDATED', { date: today, itemsReported: count });
      saveDb(db);
      return count;
    }
    const [{ data: tUpd, error: tErr }, { data: dUpd, error: dErr }] = await Promise.all([
      supabase.from('delegated_tasks').update({ status: 'REPORTED_TO_HEAD', included_in_eod_date: today }).eq('status', 'MANAGER_OK_FOR_EOD').select('task_id'),
      supabase.from('head_directives').update({ status: 'REPORTED_TO_HEAD', reported_eod_date: today }).eq('status', 'READY_FOR_EOD').select('directive_id'),
    ]);
    if (tErr) throw tErr;
    if (dErr) throw dErr;
    const count = (tUpd?.length || 0) + (dUpd?.length || 0);
    await insertLiveAudit(user, 'DIRECTIVE_EOD_CONSOLIDATED', { date: today, itemsReported: count });
    return count;
  },

  async listTasks() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    let rows;
    if (IS_DEMO_MODE) {
      const db = loadDb();
      rows = db.delegatedTasks || [];
    } else {
      const { data, error } = await supabase.from('delegated_tasks').select('*').order('due_date');
      if (error) throw error;
      rows = data || [];
      if (user.role_rank <= 2) {
        const { data: links } = await supabase.from('directive_task_links').select('task_id, directive_id');
        const linkMap = new Map((links || []).map((l) => [l.task_id, l.directive_id]));
        rows = rows.map((r) => ({ ...r, parent_directive_id: linkMap.get(r.task_id) || null }));
      }
    }

    if (user.role_rank <= 2) return rows;
    if (userHasRole(user, ['SHIFT_SUPERVISOR'])) {
      return rows
        .filter((t) => t.assigned_to_user_id === user.user_id || t.status === 'AWAITING_SUP_AUTH')
        .map(({ parent_directive_id: _hide, ...rest }) => rest);
    }
    return rows
      .filter((t) => t.assigned_to_user_id === user.user_id)
      .map(({ parent_directive_id: _hide, ...rest }) => rest);
  },

  async assignTask({ title, assigned_to_user_id, due_date, parent_directive_id = null }) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager or Agency Head can assign tasks.');
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) throw new Error('Task description is required.');
    const cleanDue = assertStrictIsoDate(due_date, 'Task Due Date');

    const today = getIstToday();
    const deltaDays = Math.round((new Date(`${cleanDue}T00:00:00+05:30`) - new Date(`${today}T00:00:00+05:30`)) / 86400000);
    if (deltaDays < 0 || deltaDays > 5) {
      throw new Error('Due date must be within 0 to 5 days from today (Max 5 days).');
    }

    const existing = await this.listTasks();
    const todayCount = existing.filter((t) => t.created_date === today && t.created_by === user.user_id).length;
    if (todayCount >= 2) {
      throw new Error('Daily Limit Reached: Manager can assign at most 2 tasks per day.');
    }

    const staffList = await this.listStaff();
    const assignee = staffList.find((s) => s.user_id === assigned_to_user_id && s.is_active && s.role_rank === 3);
    if (!assignee) throw new Error('Select an active Operational Staff member below Manager.');

    const rec = {
      task_id: `tsk-${Date.now()}-${cryptoRandomTokenHex(2)}`,
      parent_directive_id: parent_directive_id || null,
      title: cleanTitle,
      assigned_to_user_id: assignee.user_id,
      assigned_to_name: assignee.full_name,
      assigned_to_role: assignee.role,
      created_date: today,
      due_date: cleanDue,
      status: 'PENDING',
      snoozed_until: null,
      snooze_count: 0,
      completion_note: '',
      sup_auth_by: null,
      sup_auth_name: null,
      sup_auth_at: null,
      manager_ok_by: null,
      manager_ok_name: null,
      manager_ok_at: null,
      manager_ok_remarks: '',
      included_in_eod_date: null,
      created_by: user.user_id,
      created_by_name: isSuperadmin(user) ? 'Station Governance Policy' : user.full_name,
      created_at: new Date().toISOString(),
      completed_at: null,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.delegatedTasks.unshift(rec);
      if (parent_directive_id) {
        const dir = db.oicDirectives.find((d) => d.directive_id === parent_directive_id);
        if (dir && dir.status === 'OPEN') dir.status = 'IN_PROGRESS';
      }
      appendDemoAudit(db, user, 'TASK_ASSIGNED', { title: rec.title, assignee: rec.assigned_to_name, due_date: cleanDue });
      saveDb(db);
      return rec;
    }

    const { task_id: _omit, parent_directive_id: _omitLink, ...ins } = rec;
    const { data, error } = await supabase.from('delegated_tasks').insert(ins).select().single();
    if (error) throw error;
    if (parent_directive_id) {
      await supabase
        .from('directive_task_links')
        .insert({ task_id: data.task_id, directive_id: parent_directive_id, created_by: user.user_id });
      await supabase
        .from('head_directives')
        .update({ status: 'IN_PROGRESS' })
        .eq('directive_id', parent_directive_id)
        .eq('status', 'OPEN');
    }
    await insertLiveAudit(user, 'TASK_ASSIGNED', { title: data.title, assignee: data.assigned_to_name, due_date: cleanDue });
    return { ...data, parent_directive_id: parent_directive_id || null };
  },

  async completeTask(taskId, note = 'Completed by staff') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    const cleanNote = String(note || '').trim() || `Completed by ${user.full_name}`;
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const t = db.delegatedTasks.find((x) => x.task_id === taskId);
      if (!t) throw new Error('Task not found');
      if (t.status !== 'PENDING') throw new Error('Only pending tasks can be marked completed.');
      if (user.role_rank > 2 && t.assigned_to_user_id !== user.user_id) {
        throw new Error('Only the assigned staff member can mark this task completed.');
      }
      t.status = 'AWAITING_SUP_AUTH';
      t.completion_note = cleanNote;
      t.completed_at = new Date().toISOString();
      appendDemoAudit(db, user, 'TASK_COMPLETED', { task_id: taskId, routed_to: 'SHIFT_SUPERVISOR' });
      saveDb(db);
      const { parent_directive_id: _hide, ...clean } = t;
      return user.role_rank <= 2 ? t : clean;
    }
    const { data, error } = await supabase
      .from('delegated_tasks')
      .update({ status: 'AWAITING_SUP_AUTH', completion_note: cleanNote, completed_at: new Date().toISOString() })
      .eq('task_id', taskId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'TASK_COMPLETED', { task_id: taskId, routed_to: 'SHIFT_SUPERVISOR' });
    return data;
  },

  async authorizeTaskBySupervisor(taskId) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Supervisor (or Manager) can authorize completed tasks.');
    }
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const t = db.delegatedTasks.find((x) => x.task_id === taskId);
      if (!t) throw new Error('Task not found');
      if (t.status !== 'AWAITING_SUP_AUTH') throw new Error('Task must be awaiting Supervisor authorization.');
      t.status = 'AWAITING_MANAGER_OK';
      t.sup_auth_by = user.user_id;
      t.sup_auth_name = user.full_name;
      t.sup_auth_at = new Date().toISOString();
      appendDemoAudit(db, user, 'TASK_SUP_AUTHORIZED', { task_id: taskId });
      saveDb(db);
      const { parent_directive_id: _hide, ...clean } = t;
      return user.role_rank <= 2 ? t : clean;
    }
    const { data, error } = await supabase
      .from('delegated_tasks')
      .update({
        status: 'AWAITING_MANAGER_OK',
        sup_auth_by: user.user_id,
        sup_auth_name: user.full_name,
        sup_auth_at: new Date().toISOString(),
      })
      .eq('task_id', taskId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'TASK_SUP_AUTHORIZED', { task_id: taskId });
    return data;
  },

  async rejectTaskToStaff(taskId, reason = 'Incomplete — please recheck and resubmit') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Supervisor or Manager can return tasks to staff.');
    }
    const cleanReason = String(reason || '').trim();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const t = db.delegatedTasks.find((x) => x.task_id === taskId);
      if (!t) throw new Error('Task not found');
      if (t.status !== 'AWAITING_SUP_AUTH') throw new Error('Task must be awaiting Supervisor authorization to return.');
      t.status = 'PENDING';
      t.completion_note = `Returned by ${user.full_name}: ${cleanReason}`;
      t.completed_at = null;
      appendDemoAudit(db, user, 'TASK_RETURNED_BY_SUP', { task_id: taskId, reason: cleanReason });
      saveDb(db);
      const { parent_directive_id: _hide, ...clean } = t;
      return user.role_rank <= 2 ? t : clean;
    }
    const { data, error } = await supabase
      .from('delegated_tasks')
      .update({ status: 'PENDING', completion_note: `Returned by ${user.full_name}: ${cleanReason}`, completed_at: null })
      .eq('task_id', taskId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'TASK_RETURNED_BY_SUP', { task_id: taskId, reason: cleanReason });
    return data;
  },

  async finalOkTaskByManager(taskId, mandatoryRemarks) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager or Agency Head can give Final OK.');
    const cleanRem = String(mandatoryRemarks || '').trim();
    if (cleanRem.length < 6) {
      throw new Error('Mandatory verification remarks (>= 6 chars) required before Final OK.');
    }
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const t = db.delegatedTasks.find((x) => x.task_id === taskId);
      if (!t) throw new Error('Task not found');
      if (t.status !== 'AWAITING_MANAGER_OK') throw new Error('Task must be Supervisor-authorized before Manager Final OK.');
      t.status = 'MANAGER_OK_FOR_EOD';
      t.manager_ok_by = user.user_id;
      t.manager_ok_name = user.full_name;
      t.manager_ok_at = new Date().toISOString();
      t.manager_ok_remarks = cleanRem;
      appendDemoAudit(db, user, 'TASK_MANAGER_FINAL_OK', { task_id: taskId, remarks: cleanRem });
      saveDb(db);
      return t;
    }
    const { data, error } = await supabase
      .from('delegated_tasks')
      .update({
        status: 'MANAGER_OK_FOR_EOD',
        manager_ok_by: user.user_id,
        manager_ok_name: user.full_name,
        manager_ok_at: new Date().toISOString(),
        manager_ok_remarks: cleanRem,
      })
      .eq('task_id', taskId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'TASK_MANAGER_FINAL_OK', { task_id: taskId, remarks: cleanRem });
    return data;
  },

  async snoozeTask1Day(taskId) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    const until = new Date(Date.now() + 24 * 3600000).toISOString();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const t = db.delegatedTasks.find((x) => x.task_id === taskId);
      if (!t) throw new Error('Task not found');
      if (t.status !== 'PENDING') throw new Error('Only pending tasks can be snoozed.');
      if (user.role_rank > 2 && t.assigned_to_user_id !== user.user_id) {
        throw new Error('Unauthorized task snooze.');
      }
      const curCount = Number(t.snooze_count || 0);
      if (curCount >= 3) {
        throw new Error('SNOOZE LOCKED: Task snoozed 3 continuous days — cannot be snoozed by Manager or anyone.');
      }
      const nextCount = curCount + 1;
      t.snooze_count = nextCount;
      t.snoozed_until = nextCount >= 3 ? null : until;
      appendDemoAudit(db, user, nextCount >= 3 ? 'TASK_SNOOZE_LOCKED_3D' : 'TASK_SNOOZED_1D', {
        task_id: taskId,
        snooze_count: nextCount,
        snoozed_until: t.snoozed_until,
      });
      saveDb(db);
      const { parent_directive_id: _hide, ...clean } = t;
      return user.role_rank <= 2 ? t : clean;
    }
    const { data: existing, error: fetchErr } = await supabase
      .from('delegated_tasks')
      .select('snooze_count, status, assigned_to_user_id')
      .eq('task_id', taskId)
      .single();
    if (fetchErr || !existing) throw fetchErr || new Error('Task not found');
    if (existing.status !== 'PENDING') throw new Error('Only pending tasks can be snoozed.');
    if (user.role_rank > 2 && existing.assigned_to_user_id !== user.user_id) {
      throw new Error('Unauthorized task snooze.');
    }
    const curCount = Number(existing.snooze_count || 0);
    if (curCount >= 3) {
      throw new Error('SNOOZE LOCKED: Task snoozed 3 continuous days — cannot be snoozed by Manager or anyone.');
    }
    const nextCount = curCount + 1;
    const nextUntil = nextCount >= 3 ? null : until;
    const { data, error } = await supabase
      .from('delegated_tasks')
      .update({ snooze_count: nextCount, snoozed_until: nextUntil })
      .eq('task_id', taskId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, nextCount >= 3 ? 'TASK_SNOOZE_LOCKED_3D' : 'TASK_SNOOZED_1D', {
      task_id: taskId,
      snooze_count: nextCount,
    });
    if (user.role_rank > 2 && data && typeof data === 'object') {
      const { parent_directive_id: _hide, ...clean } = data;
      return clean;
    }
    return data;
  },

  async listAuditLogs() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (user.role_rank > 2 && !isExecViewer(user)) throw new Error('Forbidden');

    let rows;
    if (IS_DEMO_MODE) {
      rows = loadDb().auditLogs || [];
    } else {
      const { data, error } = await supabase
        .from('login_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw error;
      rows = data || [];
    }

    if (isSuperadmin(user)) return rows;
    const isHiddenSystemMeta = (l, hideAllRank0) => {
      if (l.role !== 'SYSTEM') return false;
      const metaRole = l.metadata_json?.role;
      const metaRank = l.metadata_json?.role_rank;
      if (metaRole === 'SUPERADMIN') return true;
      if (hideAllRank0 && (['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(metaRole) || String(metaRank) === '0')) return true;
      if (!hideAllRank0 && !metaRole && String(metaRank) === '0') return true;
      return false;
    };
    if (isExecViewer(user)) {
      return rows.filter((l) => l.role !== 'SUPERADMIN' && !isHiddenSystemMeta(l, false));
    }
    if (user.role_rank === 1) {
      return rows.filter((l) => l.role !== 'SUPERADMIN' && !isHiddenSystemMeta(l, true));
    }
    return rows.filter(
      (l) => !['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'].includes(l.role) && !isHiddenSystemMeta(l, true)
    );
  },

  // ---------------------------------------------------------------------------
  // ROLE-SCOPED JOB READING & KNOWLEDGE TESTS (/training) — SERVER/API GRADED
  // ---------------------------------------------------------------------------
  async listQuizAttempts() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    let rows;
    if (IS_DEMO_MODE) {
      rows = loadDb().quizAttempts || [];
    } else {
      const { data, error } = await supabase
        .from('role_training_attempts')
        .select('*')
        .order('submitted_at', { ascending: false });
      if (error) throw error;
      rows = data || [];
    }
    if (isSuperadmin(user)) return rows;
    if (isExecViewer(user) || user.role_rank <= 1) {
      return rows.filter((r) => r.role !== 'SUPERADMIN');
    }
    if (user.role_rank === 2) return rows.filter((r) => (r.role_rank || 3) >= 2 && r.role !== 'SUPERADMIN');
    return rows.filter((r) => r.user_id === user.user_id && getUserActiveRoles(user).includes(r.role));
  },

  async saveQuizAttempt(payload = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    const reqRole = payload.role || user.role;
    if (reqRole !== user.role) {
      throw new Error('Scope Violation: Staff can only submit knowledge tests for their own assigned role.');
    }
    const mod = ROLE_TRAINING_MODULES[user.role];
    if (!mod || !Array.isArray(mod.quiz) || mod.quiz.length === 0) {
      throw new Error('No authorized training quiz module found for your role.');
    }
    const rawAnswers = Array.isArray(payload) ? payload : payload.answers ?? payload.selectedAnswers;
    if (!rawAnswers || typeof rawAnswers !== 'object') {
      throw new Error('Submit your quiz answers for authoritative grading.');
    }

    const total = mod.quiz.length;
    const answerArray = [];
    for (let idx = 0; idx < total; idx++) {
      const chosen = Array.isArray(rawAnswers)
        ? rawAnswers[idx]
        : rawAnswers[idx] ?? rawAnswers[String(idx)];
      if (chosen === undefined || chosen === null || chosen === '' || !Number.isInteger(Number(chosen))) {
        throw new Error(`Please answer Question ${idx + 1} before submitting.`);
      }
      answerArray.push(Number(chosen));
    }

    if (IS_DEMO_MODE) {
      let score = 0;
      for (let idx = 0; idx < total; idx++) {
        if (answerArray[idx] === mod.quiz[idx].answerIndex) {
          score += 1;
        }
      }
      const percent = Math.round((score / total) * 100);
      const passed = percent >= Number(mod.passPercent || 75);
      const rec = {
        attempt_id: `trn-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        user_id: user.user_id,
        full_name: user.full_name,
        role: user.role,
        role_rank: user.role_rank,
        score,
        total,
        percent,
        passed,
        submitted_at: new Date().toISOString(),
      };
      const db = loadDb();
      if (!db.quizAttempts) db.quizAttempts = [];
      db.quizAttempts.unshift(rec);
      appendDemoAudit(db, user, 'ROLE_TRAINING_QUIZ_COMPLETED', {
        role: rec.role,
        score: `${rec.score}/${rec.total}`,
        percent: rec.percent,
        passed: rec.passed,
      });
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase.rpc('submit_role_quiz_attempt', {
      p_answers: answerArray,
    });
    if (error) throw error;
    return data;
  },

  // ---------------------------------------------------------------------------
  // FORMAL MANAGER MORNING (10:30 AM), EVENING (17:30 HR) & ADDITIONAL REPORTS
  // ---------------------------------------------------------------------------
  async listManagerReports(dateStr = null) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (user.role_rank > 2) return [];
    let rows;
    if (IS_DEMO_MODE) {
      rows = loadDb().managerReports || [];
    } else {
      let q = supabase.from('manager_daily_reports').select('*').order('submitted_at', { ascending: false });
      if (dateStr) q = q.eq('report_date', dateStr);
      const { data, error } = await q;
      if (error) throw error;
      rows = data || [];
    }
    return dateStr ? rows.filter((r) => r.report_date === dateStr) : rows;
  },

  async listHandoverCases() {
    const { handoverService } = await import('./handoverService.js');
    return handoverService.listHandoverCases();
  },

  async submitManagerReport({ reportType, title, summaryNotes = '', payload = {}, photos = [] }) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) throw new Error('Only Manager or Agency Head can submit station reports.');
    const type = ['MORNING', 'EVENING', 'ADDITIONAL'].includes(reportType) ? reportType : 'ADDITIONAL';
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) throw new Error('Report title is required.');
    const rDate = getIstToday();
    if (['MORNING', 'EVENING'].includes(type) && typeof areasMod.evaluateDepartmentCoverage === 'function') {
      const [allStaff, attData, hoCases] = await Promise.all([
        this.listStaff().catch(() => []),
        this.listAttendance(rDate.slice(0, 7), rDate).catch(() => null),
        this.listHandoverCases().catch(() => []),
      ]);
      const liveEval = areasMod.evaluateDepartmentCoverage({
        staff: allStaff || [],
        attendanceSummary: attData?.monthlySummary || [],
        handoverCases: hoCases || [],
        today: rDate,
      });
      if (liveEval.vacantDepartments.length > 0) {
        throw new Error(
          `No department can go vacant before submitting report: ${liveEval.vacantDepartments.map((d) => d.label).join(', ')}. Assign a Secondary Cover or Onboard staff first.`
        );
      }
    }
    const cleanPhotos = Array.isArray(photos)
      ? photos
          .slice(0, 6)
          .map((p) => (typeof p === 'string' ? safeImageSrc(p) : p && typeof p === 'object' ? { ...p, dataUrl: safeImageSrc(p.dataUrl || p.url || '') } : null))
          .filter(Boolean)
      : [];

    const rec = {
      report_id: `rep-${Date.now()}-${cryptoRandomTokenHex(2)}`,
      report_date: rDate,
      report_type: type,
      title: cleanTitle,
      summary_notes: String(summaryNotes || '').trim(),
      report_payload_json: payload && typeof payload === 'object' ? payload : {},
      photos_json: cleanPhotos,
      submitted_by: user.user_id,
      submitted_by_name: user.full_name,
      submitted_at: new Date().toISOString(),
      head_acknowledged_by: null,
      head_acknowledged_name: null,
      head_acknowledged_at: null,
      head_remarks: '',
    };
    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!db.managerReports) db.managerReports = [];
      db.managerReports.unshift(rec);
      appendDemoAudit(db, user, 'MANAGER_REPORT_SUBMITTED', {
        report_type: type,
        report_date: rDate,
        photo_count: rec.photos_json.length,
        title: cleanTitle,
      });
      saveDb(db);
      return rec;
    }
    const { report_id: _omit, ...ins } = rec;
    const { data, error } = await supabase.from('manager_daily_reports').insert(ins).select().single();
    if (error) throw error;
    await insertLiveAudit(user, 'MANAGER_REPORT_SUBMITTED', {
      report_type: type,
      report_date: rDate,
      photo_count: rec.photos_json.length,
    });
    return data;
  },

  async sendHeadReportReminderBuzz({ reportType = 'MORNING', customNote = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Agency Head or System Administration can send Report Reminder Buzzes.');
    }
    const typeNorm = String(reportType || '').toUpperCase() === 'EVENING' ? 'EVENING' : 'MORNING';
    const docType = typeNorm === 'EVENING' ? 'EVENING_REPORT' : 'MORNING_REPORT';
    const label = typeNorm === 'EVENING' ? 'Evening Closure Report (17:30 PM)' : 'Morning Report (10:30 AM)';
    const todayIso = getIstToday();
    const cleanNote = String(customNote || '').trim().slice(0, 200);
    const message = `Agency Head REMINDER BUZZ (${label} · ${todayIso}): Hello, ${label} on Vitaran platform is awaited. Open the Visual Report Flow to verify Attendance, 6-Dept Coverage & submit.${cleanNote ? ` Note: ${cleanNote}` : ''}`;

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.alerts)) db.alerts = [];
      db.alerts = db.alerts.filter(
        (a) => !(a.alert_type === 'HEAD_REPORT_REMINDER_BUZZ' && a.doc_type === docType && String(a.created_at || '').slice(0, 10) === todayIso)
      );
      const alertObj = {
        alert_id: `head-buzz-${typeNorm.toLowerCase()}-${Date.now()}`,
        created_at: new Date().toISOString(),
        severity: 'WARNING',
        alert_type: 'HEAD_REPORT_REMINDER_BUZZ',
        doc_type: docType,
        target_roles: ['OPS_MANAGER', 'SHIFT_SUPERVISOR'],
        message,
        acknowledged_at: null,
      };
      db.alerts.unshift(alertObj);
      appendDemoAudit(db, user, 'HEAD_REPORT_REMINDER_SENT', {
        report_type: typeNorm,
        date: todayIso,
        note: cleanNote,
      });
      saveDb(db);
      return alertObj;
    }

    const { data, error } = await supabase
      .from('operational_alerts')
      .insert({
        severity: 'WARNING',
        alert_type: 'HEAD_REPORT_REMINDER_BUZZ',
        doc_type: docType,
        target_roles: ['OPS_MANAGER', 'SHIFT_SUPERVISOR'],
        message,
      })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'HEAD_REPORT_REMINDER_SENT', {
      report_type: typeNorm,
      date: todayIso,
      note: cleanNote,
    });
    return data;
  },

  async acknowledgeManagerReport(reportId, remarks = 'Reviewed & acknowledged by Agency Head') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) throw new Error('Only Agency Head or System Administration can acknowledge Manager reports.');
    const cleanRem = String(remarks || '').trim() || 'Reviewed & acknowledged';
    const nowIso = new Date().toISOString();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rep = (db.managerReports || []).find((r) => r.report_id === reportId);
      if (!rep) throw new Error('Report not found.');
      if (rep.head_acknowledged_at) throw new Error('Report already acknowledged.');
      rep.head_acknowledged_by = user.user_id;
      rep.head_acknowledged_name = user.full_name;
      rep.head_acknowledged_at = nowIso;
      rep.head_remarks = cleanRem;
      appendDemoAudit(db, user, 'HEAD_REPORT_ACKNOWLEDGED', {
        report_id: reportId,
        report_type: rep.report_type,
        remarks: cleanRem,
      });
      saveDb(db);
      return rep;
    }
    const { data, error } = await supabase
      .from('manager_daily_reports')
      .update({
        head_acknowledged_by: user.user_id,
        head_acknowledged_name: user.full_name,
        head_acknowledged_at: nowIso,
        head_remarks: cleanRem,
      })
      .eq('report_id', reportId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'HEAD_REPORT_ACKNOWLEDGED', { report_id: reportId, remarks: cleanRem });
    return data;
  },

  async updateDeliveryAreas(areasList) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cfg = await this.getConfig(user);
    await assertOpsWrite(user, cfg);
    if (!userHasRole(user, ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'])) {
      throw new Error('Delivery Areas are configurable by Agency Head and Manager (or fed by Supervisor for approval). Platform Admin does not configure Delivery Areas.');
    }
    if (cfg?.headCapabilities?.cap_delivery_areas === false) {
      throw new Error('Policy Restriction: Delivery Areas master is locked by station governance policy.');
    }
    const clean = (Array.isArray(areasList) ? areasList : [])
      .map((a, idx) => ({
        code: Math.max(1, Math.min(999, Number(a?.code) || idx + 1)),
        zone: areasMod.inferPocketZone ? areasMod.inferPocketZone(a) : String(a?.zone || '').toUpperCase() === 'WEST' ? 'WEST' : 'EAST',
        name: String(a?.name || '').replace(/[<>]/g, '').trim().slice(0, 160),
      }))
      .filter((a) => a.name.length >= 2)
      .sort((a, b) => a.code - b.code);

    if (!clean.length) throw new Error('At least one valid Delivery Area (code + name) is required.');

    const isDirectEditor = userHasRole(user, ['AGENCY_HEAD', 'OPS_MANAGER']);
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const prevGov = db.config.areasGovernance || {};
      if (isDirectEditor) {
        db.config.areas = clean;
        db.config.areasGovernance = {
          firstRunConfirmed: true,
          status: 'APPROVED',
          pendingAreas: null,
          submittedBy: prevGov.submittedBy || user.user_id,
          submittedByName: prevGov.submittedByName || user.full_name,
          submittedByRole: prevGov.submittedByRole || user.role,
          submittedAt: prevGov.submittedAt || nowIso,
          approvedBy: user.user_id,
          approvedByName: user.full_name,
          approvedByRole: user.role,
          approvedAt: nowIso,
          remarks: `Entered & approved directly by ${userHasRole(user, ['AGENCY_HEAD']) ? 'AGENCY_HEAD' : 'Manager'}`,
        };
        appendDemoAudit(db, user, 'DELIVERY_AREAS_APPROVED', {
          updated_by_role: user.role,
          area_count: clean.length,
          direct: true,
        });
      } else {
        db.config.areasGovernance = {
          ...prevGov,
          firstRunConfirmed: Boolean(prevGov.firstRunConfirmed),
          status: 'PENDING_MANAGER_APPROVAL',
          pendingAreas: clean,
          submittedBy: user.user_id,
          submittedByName: user.full_name,
          submittedByRole: 'SHIFT_SUPERVISOR',
          submittedAt: nowIso,
          remarks: 'Fed by Supervisor — awaiting Agency Head / Manager approval',
        };
        appendDemoAudit(db, user, 'DELIVERY_AREAS_SUBMITTED', {
          submitted_by_role: 'SHIFT_SUPERVISOR',
          area_count: clean.length,
        });
      }
      saveDb(db);
      return {
        status: db.config.areasGovernance.status,
        areas: db.config.areas,
        areasGovernance: db.config.areasGovernance,
      };
    }

    const { data, error } = await supabase.rpc('update_delivery_areas', { p_areas: clean });
    if (error) throw error;
    return data || { status: isDirectEditor ? 'APPROVED' : 'PENDING_MANAGER_APPROVAL', areas: clean };
  },

  async reviewDeliveryAreas({ action = 'APPROVE', remarks = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    const cfg = await this.getConfig(user);
    await assertOpsWrite(user, cfg);
    if (!userHasRole(user, ['AGENCY_HEAD', 'OPS_MANAGER'])) {
      throw new Error('Only Agency Head or Manager can approve or return Delivery Areas fed by Supervisor.');
    }
    const act = String(action || 'APPROVE').toUpperCase();
    if (!['APPROVE', 'RETURN'].includes(act)) throw new Error('Invalid delivery pocket review action.');
    const cleanRem = String(remarks || '').replace(/[<>]/g, '').trim().slice(0, 300);
    if (act === 'RETURN' && cleanRem.length < 4) {
      throw new Error('Enter brief remarks (>= 4 chars) when returning Delivery Pockets to Supervisor.');
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const gov = db.config?.areasGovernance || {};
      if (gov.status !== 'PENDING_MANAGER_APPROVAL' || !Array.isArray(gov.pendingAreas) || !gov.pendingAreas.length) {
        throw new Error('No pending Delivery Pockets submission from Supervisor found.');
      }
      const nowIso = new Date().toISOString();
      if (act === 'APPROVE') {
        db.config.areas = gov.pendingAreas;
        db.config.areasGovernance = {
          ...gov,
          firstRunConfirmed: true,
          status: 'APPROVED',
          pendingAreas: null,
          approvedBy: user.user_id,
          approvedByName: user.full_name,
          approvedByRole: user.role,
          approvedAt: nowIso,
          remarks: cleanRem || 'Supervisor delivery pockets approved by Manager',
        };
        appendDemoAudit(db, user, 'DELIVERY_AREAS_APPROVED', {
          approved_by_role: user.role,
          area_count: db.config.areas.length,
          direct: false,
        });
      } else {
        db.config.areasGovernance = {
          ...gov,
          status: 'RETURNED',
          remarks: cleanRem,
        };
        appendDemoAudit(db, user, 'DELIVERY_AREAS_RETURNED', { remarks: cleanRem });
      }
      saveDb(db);
      return {
        status: db.config.areasGovernance.status,
        areas: db.config.areas,
        areasGovernance: db.config.areasGovernance,
      };
    }

    const { data, error } = await supabase.rpc('review_delivery_areas', {
      p_action: act,
      p_remarks: cleanRem,
    });
    if (error) throw error;
    return data;
  },

  async getNcoOfficeAuth(dateStr = getIstToday()) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (IS_DEMO_MODE) {
      return (loadDb().ncoOfficeAuths || []).find((a) => a.report_date === dateStr) || null;
    }
    const { data } = await supabase
      .from('sup_office_pre_auths')
      .select('*')
      .eq('report_date', dateStr)
      .maybeSingle();
    return data;
  },

  async submitNcoOfficeAuth({ reportDate = getIstToday(), checkedItems = [], remarks = '' }) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Supervisor, Manager, or Agency Head can authenticate office routine items.');
    }
    if (!Array.isArray(checkedItems) || checkedItems.length === 0) {
      throw new Error('Select at least one verified office item.');
    }
    const rDate = assertStrictIsoDate(reportDate, 'Report Date');
    const rec = {
      auth_id: `ncoauth-${Date.now()}`,
      report_date: rDate,
      checked_items: checkedItems,
      remarks: String(remarks || '').trim(),
      auth_by: user.user_id,
      auth_by_name: user.full_name,
      auth_by_role: user.role,
      auth_at: new Date().toISOString(),
    };
    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!db.ncoOfficeAuths) db.ncoOfficeAuths = [];
      const idx = db.ncoOfficeAuths.findIndex((a) => a.report_date === rDate);
      if (idx >= 0) db.ncoOfficeAuths[idx] = { ...db.ncoOfficeAuths[idx], ...rec };
      else db.ncoOfficeAuths.unshift(rec);
      appendDemoAudit(db, user, 'SUP_OFFICE_PRE_AUTH', {
        report_date: rDate,
        items_count: checkedItems.length,
      });
      saveDb(db);
      return rec;
    }
    const { auth_id: _omit, ...ins } = rec;
    const { data, error } = await supabase
      .from('sup_office_pre_auths')
      .upsert(ins, { onConflict: 'report_date' })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'SUP_OFFICE_PRE_AUTH', {
      report_date: rDate,
      items_count: checkedItems.length,
    });
    return data;
  },

  // ---------------------------------------------------------------------------
  // CRITICAL DATA MISMATCH VERIFICATION (GODOWN & ACCOUNTS -> VISIBLE TO ALL)
  // ---------------------------------------------------------------------------
  async listCriticalMismatches() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    const filterRows = (rows) => {
      if (user.role_rank <= 2 || isExecViewer(user)) return rows;
      return (rows || []).filter((m) => {
        if (m.domain === 'ACCOUNTS') return userHasRole(user, ['ACCOUNTS', 'BILLING_CLERK']);
        if (m.domain === 'GODOWN') return userHasRole(user, ['GODOWN_KEEPER', 'SHIFT_SUPERVISOR']);
        return false;
      });
    };
    if (IS_DEMO_MODE) {
      return filterRows(loadDb().criticalMismatches || []);
    }
    const { data, error } = await supabase
      .from('critical_data_mismatches')
      .select('*')
      .order('logged_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    return filterRows(data || []);
  },

  async logCriticalMismatch({ domain, entityRef, expectedSummary, enteredSummary, varianceText, staffRemarks }) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2 && !userHasRole(user, ['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'ACCOUNTS'])) {
      throw new Error('Only Godown, Supervisor, Accounts, Manager, or Agency Head can log critical data mismatches.');
    }
    const cleanRemarks = String(staffRemarks || '').trim();
    if (cleanRemarks.length < 8) {
      throw new Error('Mandatory mismatch explanation remarks (>= 8 chars) required before confirmation.');
    }
    const cleanDomain = domain === 'ACCOUNTS' ? 'ACCOUNTS' : 'GODOWN';
    const rec = {
      mismatch_id: `cm-${Date.now()}-${cryptoRandomTokenHex(2)}`,
      report_date: getIstToday(),
      domain: cleanDomain,
      entity_ref: String(entityRef || getIstToday()),
      expected_summary: String(expectedSummary || '—'),
      entered_summary: String(enteredSummary || '—'),
      variance_text: String(varianceText || 'Mismatch'),
      staff_remarks: cleanRemarks,
      logged_by: user.user_id,
      logged_by_name: user.full_name,
      logged_by_role: user.role,
      logged_at: new Date().toISOString(),
      manager_reason: '',
      resolved_by: null,
      resolved_by_name: null,
      resolved_at: null,
    };
    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!db.criticalMismatches) db.criticalMismatches = [];
      db.criticalMismatches.unshift(rec);
      appendDemoAudit(db, user, 'CRITICAL_MISMATCH_CONFIRMED', {
        domain: cleanDomain,
        variance: rec.variance_text,
        remarks: cleanRemarks,
      });
      saveDb(db);
      return rec;
    }
    const { mismatch_id: _omit, ...ins } = rec;
    const { data, error } = await supabase.from('critical_data_mismatches').insert(ins).select().single();
    if (error) throw error;
    await insertLiveAudit(user, 'CRITICAL_MISMATCH_CONFIRMED', {
      domain: cleanDomain,
      variance: rec.variance_text,
      remarks: cleanRemarks,
    });
    return data;
  },

  async resolveCriticalMismatch(mismatchId, managerReason) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (user.role_rank > 2) {
      throw new Error('Only Manager or Agency Head can record the Manager Reason for a critical mismatch.');
    }
    const cleanReason = String(managerReason || '').trim();
    if (cleanReason.length < 8) {
      throw new Error('Mandatory Manager Reason (>= 8 chars) required.');
    }
    const nowIso = new Date().toISOString();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const item = (db.criticalMismatches || []).find((m) => m.mismatch_id === mismatchId);
      if (!item) throw new Error('Mismatch record not found.');
      if (item.resolved_at) throw new Error('Critical mismatch is already resolved and locked.');
      item.manager_reason = cleanReason;
      item.resolved_by = user.user_id;
      item.resolved_by_name = user.full_name;
      item.resolved_at = nowIso;
      appendDemoAudit(db, user, 'CRITICAL_MISMATCH_MANAGER_REASON', {
        mismatch_id: mismatchId,
        domain: item.domain,
        manager_reason: cleanReason,
      });
      saveDb(db);
      return item;
    }
    const { data, error } = await supabase
      .from('critical_data_mismatches')
      .update({
        manager_reason: cleanReason,
        resolved_by: user.user_id,
        resolved_by_name: user.full_name,
        resolved_at: nowIso,
      })
      .eq('mismatch_id', mismatchId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'CRITICAL_MISMATCH_MANAGER_REASON', {
      mismatch_id: mismatchId,
      manager_reason: cleanReason,
    });
    return data;
  },

  // ---------------------------------------------------------------------------
  // MANAGER DAILY ATTENDANCE REGISTER, 3-LATES Agency Head FLAG & SALARY SHEET FLOW
  // ---------------------------------------------------------------------------
  async listAttendance(monthKey = null, targetDate = null) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    const today = getIstToday();
    const mk = String(monthKey || today.slice(0, 7)).slice(0, 7);
    const range = getMonthRangeDates(mk);
    const dt = targetDate ? assertStrictIsoDate(targetDate, 'Target Date') : today;

    let staffRows = [];
    let attRows = [];
    if (IS_DEMO_MODE) {
      const db = loadDb();
      staffRows = (db.staff || []).filter((s) => s.is_active && requiresSecurityPass(getUserPayRole(s)));
      attRows = (db.attendanceLogs || []).filter((a) => String(a.attendance_date || '').startsWith(mk));
    } else {
      const [{ data: stData, error: stErr }, { data: atData, error: atErr }] = await Promise.all([
        supabase.from('staff_profiles').select('*').eq('is_active', true),
        supabase
          .from('staff_attendance_register')
          .select('*')
          .gte('attendance_date', range.start)
          .lte('attendance_date', range.end),
      ]);
      if (stErr) throw stErr;
      if (atErr) throw atErr;
      staffRows = (stData || []).filter((s) => requiresSecurityPass(getUserPayRole(s)));
      attRows = atData || [];
    }

    const demoLateOverrides = IS_DEMO_MODE ? (loadDb().lateOverrides || {}) : {};
    let liveSignoffOverrides = {};
    if (!IS_DEMO_MODE) {
      try {
        const { data: msRow } = await supabase
          .from('monthly_attendance_signoffs')
          .select('late_override_recommendations_json')
          .eq('month_key', mk)
          .maybeSingle();
        liveSignoffOverrides = msRow?.late_override_recommendations_json || {};
      } catch {
        liveSignoffOverrides = {};
      }
    }

    const monthlySummary = staffRows.map((s) => {
      const mine = attRows.filter((a) => a.user_id === s.user_id);
      const presentCount = mine.filter((a) => a.status === 'PRESENT').length;
      const lateCount = mine.filter((a) => a.status === 'PRESENT_LATE').length;
      const absentCount = mine.filter((a) => a.status === 'ABSENT').length;
      const onDate = mine.find((a) => a.attendance_date === dt) || null;
      const payRole = getUserPayRole(s);
      const activeRoles = getUserActiveRoles(s);
      const assignedRoles = getUserAssignedRoles(s);
      const lateOverride = IS_DEMO_MODE ? (demoLateOverrides[`${mk}:${s.user_id}`] || null) : (liveSignoffOverrides[s.user_id] || null);
      return {
        user_id: s.user_id,
        full_name: s.full_name,
        role: payRole,
        pay_role: payRole,
        pay_role_label: ROLE_META[payRole]?.short || payRole,
        role_label: ROLE_META[payRole]?.short || payRole,
        active_roles: activeRoles,
        assigned_roles: assignedRoles,
        is_multi_role: assignedRoles.length > 1 || activeRoles.length > 1,
        daily_role_override_role: s.daily_role_override_date === today ? s.daily_role_override_role : null,
        head_approval_status: s.head_approval_status || 'APPROVED',
        mobile_no: s.mobile_no,
        presentCount,
        lateCount,
        absentCount,
        totalMarkedDays: presentCount + lateCount + absentCount,
        payableDays: presentCount + lateCount,
        flagged3Lates: lateCount >= 3 && lateOverride?.status !== 'APPROVED_BY_HEAD',
        lateOverride,
        statusOnDate: onDate?.status || null,
        remarksOnDate: onDate?.remarks || '',
        markedByOnDate: onDate?.marked_by_name || null,
        markedByRoleOnDate: onDate?.marked_by_role || null,
        approvalStatusOnDate: onDate ? onDate.approval_status || 'APPROVED' : null,
        managerApprovedByOnDate: onDate?.manager_approved_name || null,
        managerApprovedAtOnDate: onDate?.manager_approved_at || null,
      };
    });

    const pendingManagerApprovalCount = monthlySummary.filter(
      (r) => r.statusOnDate && r.approvalStatusOnDate === 'PENDING_MANAGER_APPROVAL'
    ).length;

    return {
      monthKey: mk,
      targetDate: dt,
      today,
      records: attRows,
      monthlySummary,
      pendingManagerApprovalCount,
    };
  },

  async markStaffAttendance({ attendance_date, user_id, status, remarks = '' }) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['OPS_MANAGER', 'SHIFT_SUPERVISOR', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Manager, Supervisor, or Agency Head can mark daily attendance.');
    }
    if (!['PRESENT', 'PRESENT_LATE', 'ABSENT'].includes(status)) {
      throw new Error('Invalid attendance status. Must be Present, Present (Late), or Absent.');
    }
    const dt = assertStrictIsoDate(attendance_date || getIstToday(), 'Attendance Date');
    const mk = dt.slice(0, 7);
    const range = getMonthRangeDates(mk);
    const cleanRemarks = String(remarks || '').trim();
    const nowIso = new Date().toISOString();
    const isMgrOrOic = userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']);
    const approvalStatus = isMgrOrOic ? 'APPROVED' : 'PENDING_MANAGER_APPROVAL';
    const markedRole = isMgrOrOic ? user.role : 'SHIFT_SUPERVISOR';

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const lockedSignoff = (db.monthlyAttendanceSignoffs || []).find(
        (m) => m.month_key === mk && m.status === 'HEAD_COUNTERSIGNED'
      );
      if (lockedSignoff) {
        throw new Error(`Monthly attendance register for ${mk} is Agency Head countersigned and locked.`);
      }
      const target = (db.staff || []).find((s) => s.user_id === user_id && s.is_active);
      if (!target) throw new Error('Active employee not found.');
      if (!requiresSecurityPass(getUserPayRole(target))) {
        throw new Error('Attendance register tracks active security-pass Pay Role employees only (Single Pay Rule).');
      }
      if (!Array.isArray(db.attendanceLogs)) db.attendanceLogs = [];
      let rec = db.attendanceLogs.find((a) => a.attendance_date === dt && a.user_id === user_id);
      const approvalFields = isMgrOrOic
        ? {
            marked_by_role: markedRole,
            approval_status: 'APPROVED',
            manager_approved_by: user.user_id,
            manager_approved_name: user.full_name,
            manager_approved_at: nowIso,
            manager_approval_remarks: '',
          }
        : {
            marked_by_role: 'SHIFT_SUPERVISOR',
            approval_status: 'PENDING_MANAGER_APPROVAL',
            manager_approved_by: null,
            manager_approved_name: null,
            manager_approved_at: null,
            manager_approval_remarks: '',
          };
      if (rec) {
        rec.status = status;
        rec.remarks = cleanRemarks;
        rec.marked_by = user.user_id;
        rec.marked_by_name = user.full_name;
        rec.marked_at = nowIso;
        Object.assign(rec, approvalFields);
      } else {
        rec = {
          attendance_id: `att-${Date.now()}-${cryptoRandomTokenHex(2)}`,
          attendance_date: dt,
          user_id,
          status,
          remarks: cleanRemarks,
          marked_by: user.user_id,
          marked_by_name: user.full_name,
          marked_at: nowIso,
          ...approvalFields,
        };
        db.attendanceLogs.unshift(rec);
      }

      const monthlyLateCount = db.attendanceLogs.filter(
        (a) => a.user_id === user_id && String(a.attendance_date || '').startsWith(mk) && a.status === 'PRESENT_LATE'
      ).length;

      let flaggedToOic = false;
      if (monthlyLateCount >= 3 && status === 'PRESENT_LATE') {
        flaggedToOic = true;
        const msg = `3+ LATES IN MONTH (${mk}): ${target.full_name} (${ROLE_META[target.role]?.short || target.role}) marked Present (Late) ${monthlyLateCount} times in ${mk}. Flagged to Agency Head.`;
        const existing = (db.alerts || []).find(
          (a) => a.alert_type === 'MONTHLY_LATE_3X' && a.doc_type === `${user_id}:${mk}` && !a.acknowledged_at
        );
        if (existing) {
          existing.message = msg;
          existing.created_at = nowIso;
        } else {
          db.alerts.unshift({
            alert_id: `alt-late-${Date.now()}`,
            created_at: nowIso,
            severity: 'CRITICAL',
            alert_type: 'MONTHLY_LATE_3X',
            doc_type: `${user_id}:${mk}`,
            vehicle_reg_no: null,
            trip_id: null,
            target_roles: ['AGENCY_HEAD', 'OPS_MANAGER'],
            message: msg,
            acknowledged_by: null,
            acknowledged_name: null,
            acknowledged_at: null,
            snoozed_until: null,
            resolution_note: '',
          });
        }
        appendDemoAudit(db, user, 'ATTENDANCE_3X_LATE_FLAG', {
          target_user_id: user_id,
          target_name: target.full_name,
          month: mk,
          late_count: monthlyLateCount,
        });
      }

      appendDemoAudit(db, user, 'ATTENDANCE_MARKED', {
        attendance_date: dt,
        target_name: target.full_name,
        status,
        monthly_late_count: monthlyLateCount,
      });
      saveDb(db);
      return { record: rec, monthlyLateCount, flaggedToOic };
    }

    const { data, error } = await supabase
      .from('staff_attendance_register')
      .upsert(
        {
          attendance_date: dt,
          user_id,
          status,
          remarks: cleanRemarks,
          marked_by: user.user_id,
          marked_by_name: user.full_name,
          marked_at: nowIso,
        },
        { onConflict: 'attendance_date,user_id' }
      )
      .select()
      .single();
    if (error) throw error;
    const { data: monthLates } = await supabase
      .from('staff_attendance_register')
      .select('attendance_id')
      .eq('user_id', user_id)
      .eq('status', 'PRESENT_LATE')
      .gte('attendance_date', range.start)
      .lte('attendance_date', range.end);
    const monthlyLateCount = (monthLates || []).length;
    let flaggedToOic = false;
    if (monthlyLateCount >= 3 && status === 'PRESENT_LATE') {
      flaggedToOic = true;
      const lateDocType = `${user_id}:${mk}`;
      const { data: existingLateAlert } = await supabase
        .from('operational_alerts')
        .select('alert_id')
        .eq('alert_type', 'MONTHLY_LATE_3X')
        .eq('doc_type', lateDocType)
        .is('acknowledged_at', null)
        .maybeSingle();
      if (!existingLateAlert) {
        await supabase.from('operational_alerts').insert({
          severity: 'CRITICAL',
          alert_type: 'MONTHLY_LATE_3X',
          doc_type: lateDocType,
          target_roles: ['AGENCY_HEAD', 'OPS_MANAGER'],
          message: `3+ LATES IN MONTH (${mk}): Employee ${user_id} marked Present (Late) ${monthlyLateCount} times in ${mk}. Flagged to Agency Head.`,
        });
      }
      await insertLiveAudit(user, 'ATTENDANCE_3X_LATE_FLAG', {
        target_user_id: user_id,
        month: mk,
        late_count: monthlyLateCount,
      });
    }
    await insertLiveAudit(user, isMgrOrOic ? 'ATTENDANCE_MARKED' : 'ATTENDANCE_MARKED_BY_SUPERVISOR', {
      attendance_date: dt,
      user_id,
      status,
      approval_status: approvalStatus,
      monthly_late_count: monthlyLateCount,
    });
    return { record: data, monthlyLateCount, flaggedToOic };
  },

  async approveSupervisorAttendance({ attendance_date = getIstToday(), user_ids = null, remarks = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Maker-Checker Violation: Only Manager or Agency Head can approve Supervisor-marked attendance.');
    }
    const dt = assertStrictIsoDate(attendance_date || getIstToday(), 'Attendance Date');
    const cleanRemarks = String(remarks || 'Approved by Manager before Morning Report to Agency Head.').replace(/[<>]/g, '').trim().slice(0, 240);
    const idFilter = Array.isArray(user_ids) && user_ids.length ? new Set(user_ids) : null;
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      let count = 0;
      (db.attendanceLogs || []).forEach((a) => {
        if (a.attendance_date === dt && a.approval_status === 'PENDING_MANAGER_APPROVAL' && (!idFilter || idFilter.has(a.user_id))) {
          a.approval_status = 'APPROVED';
          a.manager_approved_by = user.user_id;
          a.manager_approved_name = user.full_name;
          a.manager_approved_at = nowIso;
          a.manager_approval_remarks = cleanRemarks;
          count += 1;
        }
      });
      if (!count) throw new Error('No pending Supervisor-marked attendance rows found for this date.');
      appendDemoAudit(db, user, 'ATTENDANCE_MANAGER_APPROVED', {
        attendance_date: dt,
        approved_count: count,
        remarks: cleanRemarks,
      });
      saveDb(db);
      return { attendance_date: dt, approved_count: count, approved_by: user.full_name, approved_at: nowIso };
    }

    let q = supabase
      .from('staff_attendance_register')
      .update({
        approval_status: 'APPROVED',
        manager_approved_by: user.user_id,
        manager_approved_name: user.full_name,
        manager_approved_at: nowIso,
        manager_approval_remarks: cleanRemarks,
      })
      .eq('attendance_date', dt)
      .eq('approval_status', 'PENDING_MANAGER_APPROVAL');
    if (idFilter) {
      q = q.in('user_id', Array.from(idFilter));
    }
    const { data, error } = await q.select();
    if (error) throw error;
    const count = (data || []).length;
    if (!count) throw new Error('No pending Supervisor-marked attendance rows found for this date.');
    await insertLiveAudit(user, 'ATTENDANCE_MANAGER_APPROVED', {
      attendance_date: dt,
      approved_count: count,
      remarks: cleanRemarks,
    });
    return { attendance_date: dt, approved_count: count, approved_by: user.full_name, approved_at: nowIso };
  },

  async listMonthlyAttendanceSignoffs() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (IS_DEMO_MODE) {
      return loadDb().monthlyAttendanceSignoffs || [];
    }
    const { data, error } = await supabase
      .from('monthly_attendance_signoffs')
      .select('*')
      .order('month_key', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async authenticateMonthlyAttendanceByManager(monthKey, remarks = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Manager or Agency Head can authenticate the monthly attendance sheet.');
    }
    const mk = String(monthKey || getIstToday().slice(0, 7)).slice(0, 7);
    getMonthRangeDates(mk); // validate format
    const { monthlySummary } = await this.listAttendance(mk);
    const nowIso = new Date().toISOString();
    const cleanRemarks = String(remarks || '').trim();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.monthlyAttendanceSignoffs)) db.monthlyAttendanceSignoffs = [];
      let row = db.monthlyAttendanceSignoffs.find((r) => r.month_key === mk);
      if (row) {
        if (row.status === 'HEAD_COUNTERSIGNED') {
          throw new Error(`Monthly attendance sheet for ${mk} is Agency Head countersigned and locked.`);
        }
        row.summary_json = monthlySummary;
        row.manager_authenticated_by = user.user_id;
        row.manager_authenticated_name = user.full_name;
        row.manager_authenticated_at = nowIso;
        row.remarks = cleanRemarks || row.remarks;
        row.status = 'MANAGER_AUTHENTICATED';
      } else {
        row = {
          signoff_id: `mas-${Date.now()}`,
          month_key: mk,
          summary_json: monthlySummary,
          status: 'MANAGER_AUTHENTICATED',
          manager_authenticated_by: user.user_id,
          manager_authenticated_name: user.full_name,
          manager_authenticated_at: nowIso,
          head_countersigned_by: null,
          head_countersigned_name: null,
          head_countersigned_at: null,
          remarks: cleanRemarks,
        };
        db.monthlyAttendanceSignoffs.unshift(row);
      }
      appendDemoAudit(db, user, 'MONTHLY_ATTENDANCE_MANAGER_AUTH', { month_key: mk, staff_count: monthlySummary.length });
      saveDb(db);
      return row;
    }

    const { data, error } = await supabase
      .from('monthly_attendance_signoffs')
      .upsert(
        {
          month_key: mk,
          summary_json: monthlySummary,
          status: 'MANAGER_AUTHENTICATED',
          manager_authenticated_by: user.user_id,
          manager_authenticated_name: user.full_name,
          manager_authenticated_at: nowIso,
          remarks: cleanRemarks,
        },
        { onConflict: 'month_key' }
      )
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'MONTHLY_ATTENDANCE_MANAGER_AUTH', { month_key: mk, staff_count: monthlySummary.length });
    return data;
  },

  async countersignMonthlyAttendanceByOic(monthKey, remarks = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Agency Head or System Administration can countersign the monthly attendance sheet.');
    }
    const mk = String(monthKey || getIstToday().slice(0, 7)).slice(0, 7);
    getMonthRangeDates(mk);
    const { monthlySummary } = await this.listAttendance(mk);
    const nowIso = new Date().toISOString();
    const cleanRemarks = String(remarks || '').trim();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.monthlyAttendanceSignoffs)) db.monthlyAttendanceSignoffs = [];
      let row = db.monthlyAttendanceSignoffs.find((r) => r.month_key === mk);
      if (row?.status === 'HEAD_COUNTERSIGNED') {
        throw new Error(`Monthly attendance sheet for ${mk} is already countersigned.`);
      }
      if (!row) {
        row = {
          signoff_id: `mas-${Date.now()}`,
          month_key: mk,
          summary_json: monthlySummary,
          manager_authenticated_by: user.user_id,
          manager_authenticated_name: 'Manager (Pending / Auto-Snapshot)',
          manager_authenticated_at: nowIso,
          remarks: cleanRemarks,
        };
        db.monthlyAttendanceSignoffs.unshift(row);
      } else {
        row.summary_json = monthlySummary;
        if (cleanRemarks) row.remarks = cleanRemarks;
      }
      row.head_countersigned_by = user.user_id;
      row.head_countersigned_name = user.full_name;
      row.head_countersigned_at = nowIso;
      row.status = 'HEAD_COUNTERSIGNED';

      appendDemoAudit(db, user, 'MONTHLY_ATTENDANCE_HEAD_COUNTERSIGNED', { month_key: mk });
      saveDb(db);
      return row;
    }

    const { data, error } = await supabase
      .from('monthly_attendance_signoffs')
      .upsert(
        {
          month_key: mk,
          summary_json: monthlySummary,
          status: 'HEAD_COUNTERSIGNED',
          head_countersigned_by: user.user_id,
          head_countersigned_name: user.full_name,
          head_countersigned_at: nowIso,
          remarks: cleanRemarks,
        },
        { onConflict: 'month_key' }
      )
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'MONTHLY_ATTENDANCE_HEAD_COUNTERSIGNED', { month_key: mk });
    return data;
  },

  // ---------------------------------------------------------------------------
  // APP IMPROVEMENT IDEAS (APPEND-ONLY LOG, SYSTEM ADMIN TOGGLE)
  // ---------------------------------------------------------------------------
  async toggleAppImprovementIdeas(enabled) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!isSuperadmin(user)) {
      throw new Error('Only System Administration can toggle App Improvement Ideas.');
    }
    const nextVal = Boolean(enabled);
    if (IS_DEMO_MODE) {
      const db = loadDb();
      db.config.appImprovementIdeasEnabled = nextVal;
      appendDemoAudit(db, user, 'APP_IMPROVEMENT_IDEAS_TOGGLED', { enabled: nextVal });
      saveDb(db);
      return nextVal;
    }
    const cur = await this.getConfig(user);
    const { error } = await supabase
      .from('agency_config')
      .update({
        config_json: { ...cur, appImprovementIdeasEnabled: nextVal },
        updated_by: user.user_id,
        updated_by_name: 'Station Governance Policy',
        updated_at: new Date().toISOString(),
      })
      .eq('config_key', 'main');
    if (error) throw error;
    await insertLiveAudit(user, 'APP_IMPROVEMENT_IDEAS_TOGGLED', { enabled: nextVal });
    return nextVal;
  },

  async listAppImprovementIdeas() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (IS_DEMO_MODE) {
      return [...(loadDb().appImprovementIdeas || [])].sort((a, b) =>
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
      );
    }
    const { data, error } = await supabase
      .from('app_improvement_ideas')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async addAppImprovementIdea({ category = 'Workflow / Speed', idea_text = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    const cfg = await this.getConfig(user);
    await assertOperationalReady(user, cfg);
    if (cfg?.appImprovementIdeasEnabled !== true) {
      throw new Error('App Improvement Ideas feature is currently switched OFF.');
    }
    const cleanText = String(idea_text || '').trim();
    if (cleanText.length < 8 || cleanText.length > 500) {
      throw new Error('Improvement idea must be between 8 and 500 characters.');
    }
    const cleanCat = String(category || 'Workflow / Speed').trim() || 'Workflow / Speed';
    if (!VALID_IDEA_CATEGORIES.includes(cleanCat)) {
      throw new Error('Invalid improvement idea category.');
    }
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.appImprovementIdeas)) db.appImprovementIdeas = [];
      const rec = {
        idea_id: `idea-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        category: cleanCat,
        idea_text: cleanText,
        submitted_by: user.user_id,
        submitted_by_name: user.full_name,
        submitted_by_role: user.role,
        created_at: nowIso,
      };
      db.appImprovementIdeas.unshift(rec);
      appendDemoAudit(db, user, 'APP_IMPROVEMENT_IDEA_LOGGED', {
        idea_id: rec.idea_id,
        category: rec.category,
      });
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase
      .from('app_improvement_ideas')
      .insert({
        category: cleanCat,
        idea_text: cleanText,
        submitted_by: user.user_id,
        submitted_by_name: user.full_name,
        submitted_by_role: user.role,
      })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'APP_IMPROVEMENT_IDEA_LOGGED', {
      idea_id: data.idea_id,
      category: data.category,
    });
    return data;
  },

  async listCpoChangeRequests() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (isExecViewer(user)) return [];
    const canSeeAll = isSuperadmin(user) || Number(user.role_rank ?? 99) <= 1;

    if (IS_DEMO_MODE) {
      const rows = [...(loadDb().cpoChangeRequests || [])].sort((a, b) =>
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
      );
      return canSeeAll ? rows : rows.filter((r) => r.submitted_by === user.user_id);
    }

    let query = supabase
      .from('cpo_change_requests')
      .select('*')
      .order('created_at', { ascending: false });
    if (!canSeeAll) {
      query = query.eq('submitted_by', user.user_id);
    }
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  },

  async submitCpoChangeRequest({
    station_id,
    phase_id = 'opening',
    category = 'Workflow / Speed',
    title,
    details,
    format_ref = '',
    format_diff_json = {},
  } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);

    const cleanStation = String(station_id || '').trim();
    if (!cleanStation) {
      throw new Error('Station ID is required for improvement requests.');
    }
    const cleanPhase = String(phase_id || 'opening').trim() || 'opening';
    const cleanCategory = String(category || 'Workflow / Speed').trim() || 'Workflow / Speed';
    const cleanTitle = String(title || '').trim();
    if (cleanTitle.length < 2 || cleanTitle.length > 160) {
      throw new Error('Title must be between 2 and 160 characters.');
    }
    const cleanDetails = String(details || '').trim();
    if (cleanDetails.length < 3 || cleanDetails.length > 1500) {
      throw new Error('Details must be between 3 and 1500 characters.');
    }
    const cleanFormatRef = String(format_ref || '').trim();
    const cleanDiff =
      format_diff_json && typeof format_diff_json === 'object' && !Array.isArray(format_diff_json)
        ? format_diff_json
        : {};
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.cpoChangeRequests)) db.cpoChangeRequests = [];
      const rec = {
        id: `cpo-${Date.now()}-${cryptoRandomTokenHex(4)}`,
        station_id: cleanStation,
        phase_id: cleanPhase,
        category: cleanCategory,
        title: cleanTitle,
        details: cleanDetails,
        format_ref: cleanFormatRef,
        format_diff_json: cleanDiff,
        submitted_by: user.user_id,
        submitted_by_name: user.full_name,
        submitted_by_role: user.role,
        cpo_verdict: null,
        cpo_triage_json: null,
        clearance_status: 'QUEUED',
        cleared_by: null,
        cleared_at: null,
        created_at: nowIso,
      };
      db.cpoChangeRequests.unshift(rec);
      appendDemoAudit(db, user, 'CPO_CHANGE_REQUEST_SUBMITTED', {
        id: rec.id,
        station_id: rec.station_id,
        phase_id: rec.phase_id,
        category: rec.category,
        format_ref: rec.format_ref,
      });
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase
      .from('cpo_change_requests')
      .insert({
        station_id: cleanStation,
        phase_id: cleanPhase,
        category: cleanCategory,
        title: cleanTitle,
        details: cleanDetails,
        format_ref: cleanFormatRef,
        format_diff_json: cleanDiff,
        submitted_by: user.user_id,
        submitted_by_name: user.full_name,
        submitted_by_role: user.role,
      })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'CPO_CHANGE_REQUEST_SUBMITTED', {
      id: data.id,
      station_id: data.station_id,
      phase_id: data.phase_id,
      category: data.category,
      format_ref: data.format_ref,
    });
    return data;
  },

  async updateCpoChangeRequest(id, { cpo_verdict, cpo_triage_json, clearance_status } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (Number(user.role_rank ?? 99) > 1 && !isSuperadmin(user)) {
      throw new Error('FORBIDDEN: Only Agency Head or System Admin can triage improvement requests.');
    }
    const cleanId = String(id || '').trim();
    if (!cleanId) {
      throw new Error('improvement request ID is required.');
    }

    const validClearanceStatuses = ['QUEUED', 'INCLUDED_IN_BUILD', 'HELD', 'APPROVED_GO_AHEAD'];
    const patch = {};
    if (cpo_verdict !== undefined) {
      patch.cpo_verdict = cpo_verdict === null ? null : String(cpo_verdict).trim();
    }
    if (cpo_triage_json !== undefined) {
      patch.cpo_triage_json = cpo_triage_json;
    }
    if (clearance_status !== undefined) {
      const cleanStatus = String(clearance_status || '').trim();
      if (!validClearanceStatuses.includes(cleanStatus)) {
        throw new Error('Invalid review clearance status.');
      }
      patch.clearance_status = cleanStatus;
      if (cleanStatus === 'QUEUED') {
        patch.cleared_by = null;
        patch.cleared_at = null;
      } else {
        patch.cleared_by = user.user_id;
        patch.cleared_at = new Date().toISOString();
      }
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.cpoChangeRequests)) db.cpoChangeRequests = [];
      const idx = db.cpoChangeRequests.findIndex((r) => r.id === cleanId);
      if (idx === -1) {
        throw new Error('improvement request not found.');
      }
      const updated = { ...db.cpoChangeRequests[idx], ...patch };
      db.cpoChangeRequests[idx] = updated;
      appendDemoAudit(db, user, 'CPO_CHANGE_REQUEST_TRIAGED', {
        id: updated.id,
        cpo_verdict: updated.cpo_verdict,
        clearance_status: updated.clearance_status,
      });
      saveDb(db);
      return updated;
    }

    const { data, error } = await supabase
      .from('cpo_change_requests')
      .update(patch)
      .eq('id', cleanId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'CPO_CHANGE_REQUEST_TRIAGED', {
      id: data.id,
      cpo_verdict: data.cpo_verdict,
      clearance_status: data.clearance_status,
    });
    return data;
  },

  // ---------------------------------------------------------------------------
  // MANAGER ₹5,000 CASH ADVANCE (IMPREST), 3-STAGE EXPENSE SANCTION & FORMAT STUDIO
  // ---------------------------------------------------------------------------
  async listAgencyPrintFormats(callerUser = null) {
    assertNoConfigError();
    const user = callerUser || (await this.getCurrentUser());
    await assertOperationalReady(user);
    const merged = JSON.parse(JSON.stringify(DEFAULT_AGENCY_PRINT_FORMATS));
    const nowMs = Date.now();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const saved = db.agencyPrintFormats || {};
      let anyExpired = false;
      Object.keys(merged).forEach((k) => {
        if (saved[k]) {
          const { record, newlyExpired } = applyFormatExpiryToRecord({ ...merged[k], ...saved[k], format_key: k }, nowMs);
          merged[k] = record;
          if (newlyExpired) {
            saved[k] = record;
            anyExpired = true;
            appendDemoAudit(db, user, 'PRINT_FORMAT_EXPIRED', {
              format_key: k,
              expired_at: record.expires_at,
            });
          }
        }
      });
      if (anyExpired) saveDb(db);
      return merged;
    }
    try {
      await supabase.rpc('expire_stale_print_format_requests');
    } catch {
      // ignore if RPC not yet deployed on older schema
    }
    const { data, error } = await supabase.from('agency_print_formats').select('*');
    if (error) return merged;
    (data || []).forEach((row) => {
      if (row.format_key && merged[row.format_key]) {
        const { record } = applyFormatExpiryToRecord({ ...merged[row.format_key], ...row }, nowMs);
        merged[row.format_key] = record;
      }
    });
    return merged;
  },

  async saveAgencyPrintFormat(formatKey, payload = {}, reset = false) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Supervisor, Manager, Accounts, or Agency Head can save print formats.');
    }
    if (!DEFAULT_AGENCY_PRINT_FORMATS[formatKey]) {
      throw new Error('Invalid print format key.');
    }
    const stripHtmlAngle = (v, max) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, max);
    const base = JSON.parse(JSON.stringify(DEFAULT_AGENCY_PRINT_FORMATS[formatKey]));
    const cleanCols = (Array.isArray(payload.table_columns) ? payload.table_columns : base.table_columns || [])
      .map((c) => stripHtmlAngle(c, 60))
      .filter(Boolean)
      .slice(0, 12);
    const cleanSample =
      payload.sample_photo_data_url && safeImageSrc(payload.sample_photo_data_url) && String(payload.sample_photo_data_url).length <= 500000
        ? String(payload.sample_photo_data_url).trim()
        : null;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const isApprover = canApprovePrintFormats(user);
    const existingFormats = await this.listAgencyPrintFormats(user);
    const existing = existingFormats[formatKey] || base;
    const curVer = Number(existing.template_version ?? 1);
    const history = Array.isArray(existing.approval_history) ? [...existing.approval_history] : [];

    const proposedFields = reset
      ? { ...base }
      : {
          format_key: formatKey,
          format_title: stripHtmlAngle(payload.format_title || base.format_title, 160) || base.format_title,
          form_code: stripHtmlAngle(payload.form_code || base.form_code, 80) || base.form_code,
          header_line_1: stripHtmlAngle(payload.header_line_1 || base.header_line_1, 200) || base.header_line_1,
          header_line_2: stripHtmlAngle(payload.header_line_2 ?? base.header_line_2, 220),
          subject_prefix: stripHtmlAngle(payload.subject_prefix ?? base.subject_prefix, 200),
          authority_clause: stripHtmlAngle(payload.authority_clause ?? base.authority_clause, 800),
          table_columns: cleanCols.length ? cleanCols : base.table_columns,
          body_notes_format: stripHtmlAngle(payload.body_notes_format ?? base.body_notes_format, 2500),
          signatory_1_label: stripHtmlAngle(payload.signatory_1_label || base.signatory_1_label, 120) || base.signatory_1_label,
          signatory_2_label: stripHtmlAngle(payload.signatory_2_label || base.signatory_2_label, 120) || base.signatory_2_label,
          signatory_3_label: stripHtmlAngle(payload.signatory_3_label || base.signatory_3_label, 120) || base.signatory_3_label,
          signatory_4_label: stripHtmlAngle(payload.signatory_4_label ?? base.signatory_4_label, 120),
          footer_note: stripHtmlAngle(payload.footer_note ?? base.footer_note, 400),
          sample_photo_data_url: cleanSample,
          extraction_source: stripHtmlAngle(payload.extraction_source || 'MANUAL', 60) || 'MANUAL',
        };

    // Only Supervisor (SHIFT_SUPERVISOR) or Manager (OPS_MANAGER) may directly approve formats; all others create a 2-day expiring request.
    const saveAsDraftOnly = !isApprover || payload.submit_as_draft === true;
    if (reset && !isApprover) {
      throw new Error('Only Supervisor or Manager can reset an approved template to factory default.');
    }

    let nextRecord;
    if (saveAsDraftOnly) {
      const requestedStatus = payload.draft_status === 'DRAFT' ? 'DRAFT' : 'PENDING_MANAGER_APPROVAL';
      const expiresAtIso = new Date(nowMs + FORMAT_APPROVAL_EXPIRY_MS).toISOString();
      nextRecord = {
        ...existing,
        format_key: formatKey,
        approval_status: requestedStatus,
        draft_payload: proposedFields,
        submitted_by: user.user_id,
        submitted_by_name: user.full_name,
        submitted_by_role: user.role,
        submitted_at: nowIso,
        expires_at: expiresAtIso,
        approved_by: existing.approved_by || null,
        approved_by_name: existing.approved_by_name || null,
        approved_by_role: existing.approved_by_role || null,
        approved_at: existing.approved_at || null,
        approval_remarks: stripHtmlAngle(payload.approval_remarks || '', 300),
        updated_by: user.user_id,
        updated_by_name: user.full_name,
        updated_by_role: user.role,
        updated_at: nowIso,
      };
    } else {
      const nextVer = Math.max(1, curVer + 1);
      history.push({
        version: nextVer,
        action: reset ? 'RESET_APPROVED' : 'APPROVED',
        by_name: user.full_name,
        by_role: user.role,
        at: nowIso,
        remarks: reset ? 'Restored factory default & approved' : stripHtmlAngle(payload.approval_remarks || 'Approved & activated', 240),
      });
      nextRecord = {
        ...proposedFields,
        template_version: nextVer,
        approval_status: 'APPROVED',
        draft_payload: null,
        expires_at: null,
        submitted_by: existing.submitted_by || user.user_id,
        submitted_by_name: existing.submitted_by_name || user.full_name,
        submitted_by_role: existing.submitted_by_role || user.role,
        submitted_at: existing.submitted_at || nowIso,
        approved_by: user.user_id,
        approved_by_name: user.full_name,
        approved_by_role: user.role,
        approved_at: nowIso,
        approval_remarks: stripHtmlAngle(payload.approval_remarks || '', 300),
        approval_history: history.slice(-15),
        updated_by: user.user_id,
        updated_by_name: user.full_name,
        updated_by_role: user.role,
        updated_at: nowIso,
      };
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!db.agencyPrintFormats) db.agencyPrintFormats = {};
      db.agencyPrintFormats[formatKey] = nextRecord;
      appendDemoAudit(
        db,
        user,
        saveAsDraftOnly ? 'PRINT_FORMAT_DRAFT_SUBMITTED' : 'PRINT_FORMAT_APPROVED',
        {
          format_key: formatKey,
          form_code: nextRecord.form_code,
          version: nextRecord.template_version,
          status: nextRecord.approval_status,
          expires_at: nextRecord.expires_at,
          reset: Boolean(reset),
          source: proposedFields.extraction_source,
        }
      );
      saveDb(db);
      return nextRecord;
    }

    const { data, error } = await supabase
      .from('agency_print_formats')
      .upsert(nextRecord, { onConflict: 'format_key' })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(
      user,
      saveAsDraftOnly ? 'PRINT_FORMAT_DRAFT_SUBMITTED' : 'PRINT_FORMAT_APPROVED',
      {
        format_key: formatKey,
        form_code: data.form_code,
        version: data.template_version,
        status: data.approval_status,
        expires_at: data.expires_at,
        reset: Boolean(reset),
        source: proposedFields.extraction_source,
      }
    );
    return data;
  },

  async reviewAgencyPrintFormat(formatKey, { action = 'APPROVE', remarks = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!canApprovePrintFormats(user)) {
      throw new Error('Only Supervisor or Manager may approve, return, or reject print formats.');
    }
    if (!DEFAULT_AGENCY_PRINT_FORMATS[formatKey]) throw new Error('Invalid print format key.');
    const stripHtmlAngle = (v, max) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, max);
    const cleanRem = stripHtmlAngle(remarks, 300);
    const act = String(action || 'APPROVE').toUpperCase();
    if (!['APPROVE', 'RETURN', 'REJECT'].includes(act)) throw new Error('Invalid review action.');
    if ((act === 'RETURN' || act === 'REJECT') && cleanRem.length < 4) {
      throw new Error('Enter brief remarks (>= 4 chars) when returning or rejecting a template draft.');
    }

    const formats = await this.listAgencyPrintFormats(user);
    const existing = formats[formatKey] || JSON.parse(JSON.stringify(DEFAULT_AGENCY_PRINT_FORMATS[formatKey]));
    const expMs = existing.expires_at
      ? Date.parse(existing.expires_at)
      : existing.submitted_at
      ? Date.parse(existing.submitted_at) + FORMAT_APPROVAL_EXPIRY_MS
      : null;
    if (
      existing.approval_status === 'EXPIRED' ||
      (existing.approval_status === 'PENDING_MANAGER_APPROVAL' && expMs && Date.now() >= expMs) ||
      (existing.approval_status === 'DRAFT' && expMs && Date.now() >= expMs)
    ) {
      if (IS_DEMO_MODE && existing.approval_status !== 'EXPIRED') {
        const db = loadDb();
        const { record: expiredRec } = applyFormatExpiryToRecord(existing, Date.now());
        if (!db.agencyPrintFormats) db.agencyPrintFormats = {};
        db.agencyPrintFormats[formatKey] = expiredRec;
        appendDemoAudit(db, user, 'PRINT_FORMAT_EXPIRED', { format_key: formatKey, expired_at: expiredRec.expires_at });
        saveDb(db);
      }
      throw new Error('Format approval request expired after 2 days without Supervisor/Manager approval. Submit a fresh request.');
    }
    const draft = existing.draft_payload && typeof existing.draft_payload === 'object' ? existing.draft_payload : null;
    if (existing.approval_status !== 'PENDING_MANAGER_APPROVAL') {
      throw new Error('Only submitted format requests awaiting Manager/Supervisor approval can be reviewed.');
    }
    if (act === 'APPROVE' && !draft) {
      throw new Error('No pending draft proposal found to approve.');
    }

    const nowIso = new Date().toISOString();
    const curVer = Number(existing.template_version ?? 1);
    const history = Array.isArray(existing.approval_history) ? [...existing.approval_history] : [];
    let nextRecord;

    if (act === 'APPROVE') {
      const nextVer = Math.max(1, curVer + 1);
      history.push({
        version: nextVer,
        action: 'APPROVED',
        by_name: user.full_name,
        by_role: user.role,
        at: nowIso,
        remarks: cleanRem || 'Approved & activated',
      });
      nextRecord = {
        ...existing,
        ...(draft || {}),
        format_key: formatKey,
        template_version: nextVer,
        approval_status: 'APPROVED',
        draft_payload: null,
        expires_at: null,
        approved_by: user.user_id,
        approved_by_name: user.full_name,
        approved_by_role: user.role,
        approved_at: nowIso,
        approval_remarks: cleanRem,
        approval_history: history.slice(-15),
        updated_by: user.user_id,
        updated_by_name: user.full_name,
        updated_by_role: user.role,
        updated_at: nowIso,
      };
    } else {
      const nextStatus = act === 'RETURN' ? 'RETURNED' : 'REJECTED';
      history.push({
        version: curVer,
        action: nextStatus,
        by_name: user.full_name,
        by_role: user.role,
        at: nowIso,
        remarks: cleanRem,
      });
      nextRecord = {
        ...existing,
        approval_status: nextStatus,
        draft_payload: nextStatus === 'REJECTED' ? null : existing.draft_payload || null,
        expires_at: null,
        approval_remarks: cleanRem,
        approval_history: history.slice(-15),
        updated_by: user.user_id,
        updated_by_name: user.full_name,
        updated_by_role: user.role,
        updated_at: nowIso,
      };
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!db.agencyPrintFormats) db.agencyPrintFormats = {};
      db.agencyPrintFormats[formatKey] = nextRecord;
      appendDemoAudit(db, user, act === 'APPROVE' ? 'PRINT_FORMAT_APPROVED' : 'PRINT_FORMAT_RETURNED', {
        format_key: formatKey,
        version: nextRecord.template_version,
        status: nextRecord.approval_status,
        approved_by_role: user.role,
        remarks: cleanRem,
      });
      saveDb(db);
      return nextRecord;
    }

    const { data, error } = await supabase
      .from('agency_print_formats')
      .upsert(nextRecord, { onConflict: 'format_key' })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, act === 'APPROVE' ? 'PRINT_FORMAT_APPROVED' : 'PRINT_FORMAT_RETURNED', {
      format_key: formatKey,
      version: data.template_version,
      status: data.approval_status,
      approved_by_role: user.role,
      remarks: cleanRem,
    });
    return data;
  },

  async extractPrintFormatFromPhoto(formatKey, imageDataUrl) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Supervisor, Manager, Accounts, or Agency Head can extract print templates.');
    }
    if (!DEFAULT_AGENCY_PRINT_FORMATS[formatKey]) {
      throw new Error('Unsupported print format key.');
    }
    const formats = await this.listAgencyPrintFormats(user);
    const baseTemplate = formats[formatKey] || DEFAULT_AGENCY_PRINT_FORMATS[formatKey];
    return extractTemplateFromSamplePhoto({
      imageDataUrl,
      formatKey,
      baseTemplate,
      isDemoMode: IS_DEMO_MODE,
      supabaseClient: supabase,
    });
  },

  async listCashAdvanceState(callerUser = null) {
    assertNoConfigError();
    const user = callerUser || (await this.getCurrentUser());
    await assertOperationalReady(user);
    if (!userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'])) {
      throw new Error('Forbidden');
    }
    const printFormats = await this.listAgencyPrintFormats(user);

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const drawals = [...(db.cashAdvanceDrawals || [])].sort((a, b) =>
        String(b.created_at || b.drawal_date).localeCompare(String(a.created_at || a.drawal_date))
      );
      const activeDrawal = drawals.find((d) => d.status === 'ACTIVE') || null;
      const expenses = [...(db.agencyExpenses || [])].sort((a, b) =>
        String(b.created_at || b.expense_date).localeCompare(String(a.created_at || a.expense_date))
      );
      const requisitions = [...(db.cashAdvanceRequisitions || [])].sort((a, b) =>
        String(b.created_at || b.req_date).localeCompare(String(a.created_at || a.req_date))
      );
      const stockEntries = [...(db.stockEntries || [])];
      return { drawals, activeDrawal, expenses, requisitions, stockEntries, printFormats };
    }

    const [{ data: drawalRows, error: dErr }, { data: expRows, error: eErr }, { data: reqRows, error: rErr }, { data: stkRows, error: sErr }] =
      await Promise.all([
        supabase.from('cash_advance_drawals').select('*').order('created_at', { ascending: false }),
        supabase.from('agency_expenses').select('*').order('created_at', { ascending: false }),
        supabase.from('cash_advance_requisitions').select('*').order('created_at', { ascending: false }),
        supabase.from('godown_stock_entries').select('*').order('created_at', { ascending: false }),
      ]);
    if (dErr) throw dErr;
    if (eErr) throw eErr;
    if (rErr) throw rErr;
    if (sErr) throw sErr;
    const drawals = drawalRows || [];
    return {
      drawals,
      activeDrawal: drawals.find((d) => d.status === 'ACTIVE') || null,
      expenses: expRows || [],
      requisitions: reqRows || [],
      stockEntries: stkRows || [],
      printFormats,
    };
  },

  async issueCashAdvanceDrawal({ drawal_date, cheque_no, bank_ref = '', amount_inr = 5000, holder_user_id = '', remarks = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Accounts, Agency Head, or Administrator can issue a Cash Advance cheque drawal.');
    }
    const cleanDate = assertStrictIsoDate(drawal_date || getIstToday(), 'Drawal Date');
    const cleanChq = String(cheque_no || '').trim();
    if (!/^[A-Za-z0-9/_-]{4,40}$/.test(cleanChq)) {
      throw new Error('Enter a valid Cheque No / Bank Instrument Reference (4–40 alphanumeric chars).');
    }
    const amt = toPosNum(amount_inr, 'Cash Advance Cheque Amount', 100000);
    const cleanBankRef = String(bank_ref || '').trim().slice(0, 80);
    const cleanRem = String(remarks || '').trim().slice(0, 300);
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.cashAdvanceDrawals)) db.cashAdvanceDrawals = [];
      if (db.cashAdvanceDrawals.some((d) => d.status === 'ACTIVE')) {
        throw new Error('An ACTIVE Cash Advance drawal already exists. Manager must place Next Cheque Requisition to roll over.');
      }
      const holder =
        db.staff.find((s) => s.user_id === holder_user_id && s.is_active) ||
        db.staff.find((s) => s.role === 'OPS_MANAGER' && s.is_active) ||
        user;
      const rec = {
        drawal_id: `adv-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        drawal_code: `ADV-${cleanDate.replaceAll('-', '')}-${cryptoRandomTokenHex(2).toUpperCase()}`,
        drawal_date: cleanDate,
        cheque_no: cleanChq,
        bank_ref: cleanBankRef,
        amount_inr: Number(amt.toFixed(2)),
        opening_carry_forward_inr: 0,
        total_available_inr: Number(amt.toFixed(2)),
        holder_user_id: holder.user_id,
        holder_name: holder.full_name,
        issued_by: user.user_id,
        issued_by_name: user.full_name,
        issued_by_role: user.role,
        status: 'ACTIVE',
        closing_balance_inr: null,
        closed_at: null,
        remarks: cleanRem,
        created_at: nowIso,
      };
      db.cashAdvanceDrawals.unshift(rec);
      appendDemoAudit(db, user, 'CASH_ADVANCE_DRAWAL_ISSUED', {
        drawal_code: rec.drawal_code,
        cheque_no: cleanChq,
        amount_inr: rec.amount_inr,
      });
      saveDb(db);
      return rec;
    }

    const { data: mgrList } = await supabase
      .from('staff_profiles')
      .select('user_id, full_name')
      .eq('role', 'OPS_MANAGER')
      .eq('is_active', true)
      .limit(1);
    const holderId = holder_user_id || mgrList?.[0]?.user_id || user.user_id;
    const holderName = mgrList?.[0]?.full_name || 'Manager';
    const drawalCode = `ADV-${cleanDate.replaceAll('-', '')}-${cryptoRandomTokenHex(3).toUpperCase()}`;

    const { data, error } = await supabase
      .from('cash_advance_drawals')
      .insert({
        drawal_code: drawalCode,
        drawal_date: cleanDate,
        cheque_no: cleanChq,
        bank_ref: cleanBankRef,
        amount_inr: Number(amt.toFixed(2)),
        opening_carry_forward_inr: 0,
        total_available_inr: Number(amt.toFixed(2)),
        holder_user_id: holderId,
        holder_name: holderName,
        issued_by: user.user_id,
        issued_by_name: user.full_name,
        issued_by_role: user.role,
        status: 'ACTIVE',
        remarks: cleanRem,
      })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'CASH_ADVANCE_DRAWAL_ISSUED', {
      drawal_id: data.drawal_id,
      cheque_no: cleanChq,
      amount_inr: data.amount_inr,
    });
    return data;
  },

  async logAgencyExpense({
    expense_date,
    category = 'STATIONERY_OFFICE',
    description = '',
    amount_inr = 0,
    bill_voucher_no = '',
    justification = '',
    funding_source_type,
    other_funding_source = '',
    paid_from_cash_advance = true,
  } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['OPS_MANAGER', 'SUPERADMIN'])) {
      throw new Error('All expenses must be initiated by Manager (routed to Accounts → Manager → Agency Head).');
    }
    const cleanDate = assertStrictIsoDate(expense_date || getIstToday(), 'Expense Date');
    const cleanCat = String(category || 'OTHER').trim();
    const validCats = ['UNLOADING_LABOUR', 'STATIONERY_OFFICE', 'GODOWN_MAINT', 'VEHICLE_PETTY', 'REFRESHMENT_MISC', 'SAFETY_SUNDRIES', 'OTHER'];
    if (!validCats.includes(cleanCat)) throw new Error('Invalid expense category.');
    const cleanDesc = String(description || '').trim();
    if (cleanDesc.length < 4 || cleanDesc.length > 300) {
      throw new Error('Expense description must be between 4 and 300 characters.');
    }
    const amt = Number(toPosNum(amount_inr, 'Expense Amount', 1000000).toFixed(2));
    const normFunding =
      funding_source_type === 'CASH_ADVANCE_5000' || funding_source_type === 'OTHER'
        ? funding_source_type
        : Boolean(paid_from_cash_advance)
        ? 'CASH_ADVANCE_5000'
        : 'OTHER';
    const fromAdv = normFunding === 'CASH_ADVANCE_5000';
    const cleanOtherSrc = fromAdv ? '' : String(other_funding_source || '').trim().slice(0, 120);
    if (fromAdv && amt > HEAD_SANCTION_LIMIT_INR) {
      throw new Error('Expenses exceeding ₹5,000 cannot be drawn against the ₹5,000 Cash Advance; select "Other" in Expenditure From.');
    }
    const cleanVch = String(bill_voucher_no || '').trim().slice(0, 60);
    const cleanJust = String(justification || '').trim().slice(0, 300);
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      let drawalId = null;
      if (fromAdv) {
        const activeDrawal = (db.cashAdvanceDrawals || []).find((d) => d.status === 'ACTIVE');
        if (!activeDrawal) {
          throw new Error('No ACTIVE Manager Cash Advance drawal exists. Accounts must issue a cash advance drawal first or select "Other".');
        }
        drawalId = activeDrawal.drawal_id;
      }
      if (!Array.isArray(db.agencyExpenses)) db.agencyExpenses = [];
      const rec = {
        expense_id: `exp-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        expense_date: cleanDate,
        category: cleanCat,
        description: cleanDesc,
        amount_inr: amt,
        bill_voucher_no: cleanVch,
        justification: cleanJust,
        funding_source_type: normFunding,
        other_funding_source: cleanOtherSrc,
        paid_from_cash_advance: fromAdv,
        advance_drawal_id: drawalId,
        status: 'PENDING_ACCOUNTS',
        logged_by: user.user_id,
        logged_by_name: user.full_name,
        logged_by_role: user.role,
        accounts_verified_by: null,
        accounts_verified_name: null,
        accounts_verified_at: null,
        accounts_remarks: '',
        manager_forwarded_by: null,
        manager_forwarded_name: null,
        manager_forwarded_at: null,
        manager_forward_remarks: '',
        head_decision: null,
        head_sanction_no: '',
        head_remarks: '',
        head_action_by: null,
        head_action_name: null,
        head_action_at: null,
        rejected_by: null,
        rejected_by_name: null,
        rejected_reason: '',
        rejected_at: null,
        created_at: nowIso,
      };
      db.agencyExpenses.unshift(rec);
      appendDemoAudit(db, user, 'AGENCY_EXPENSE_LOGGED', {
        expense_id: rec.expense_id,
        amount_inr: amt,
        funding_source_type: normFunding,
        paid_from_cash_advance: fromAdv,
        requires_head_recommend: amt > HEAD_SANCTION_LIMIT_INR,
      });
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase
      .from('agency_expenses')
      .insert({
        expense_date: cleanDate,
        category: cleanCat,
        description: cleanDesc,
        amount_inr: amt,
        bill_voucher_no: cleanVch,
        justification: cleanJust,
        funding_source_type: normFunding,
        other_funding_source: cleanOtherSrc,
        paid_from_cash_advance: fromAdv,
        logged_by: user.user_id,
        logged_by_name: user.full_name,
        logged_by_role: user.role,
      })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'AGENCY_EXPENSE_LOGGED', {
      expense_id: data.expense_id,
      amount_inr: amt,
      funding_source_type: normFunding,
      paid_from_cash_advance: fromAdv,
    });
    return data;
  },

  async saveAccountsExpenseFormat({ name = '', path = null, dataUrl = null } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'SUPERADMIN'])) {
      throw new Error('Only Accounts or Manager can upload the Station Expense Approval Format.');
    }
    const cleanPath = path ? String(path).trim() : null;
    if (cleanPath && !/^expense-formats\/[A-Za-z0-9._/-]+$/i.test(cleanPath)) {
      throw new Error('Invalid Expense Approval Format storage path.');
    }
    let cleanData = null;
    if (dataUrl) {
      const rawUrl = String(dataUrl).trim();
      if (
        rawUrl.length <= 500000 &&
        /^data:(image\/(jpeg|jpg|png|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/i.test(rawUrl)
      ) {
        cleanData = rawUrl;
      } else {
        throw new Error('Expense Approval Format must be a valid JPEG/PNG/WebP image or PDF (<= 375 KB base64).');
      }
    }
    if (!cleanPath && !cleanData) {
      throw new Error('Upload the Expense Approval Format file (Image or PDF) first.');
    }
    const cleanName = String(name || 'Expense_Approval_Format').replace(/[<>]/g, '').trim().slice(0, 140) || 'Expense_Approval_Format';
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const isMgr = userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']);
      const fmtObj = {
        name: cleanName,
        path: cleanPath,
        dataUrl: cleanData,
        uploadedBy: user.user_id,
        uploadedByName: user.full_name,
        uploadedAt: nowIso,
        onboarding_status: isMgr ? 'APPROVED' : 'PENDING_SUPERVISOR',
        supervisor_vetted_name: isMgr ? user.full_name : null,
        manager_approved_name: isMgr ? user.full_name : null,
        manager_approved_at: isMgr ? nowIso : null,
        supervisor_remarks: '',
        manager_remarks: '',
      };
      db.config.accountsExpenseFormat = fmtObj;
      appendDemoAudit(db, user, 'ACCOUNTS_EXPENSE_FORMAT_UPDATED', { format_name: cleanName, onboarding_status: fmtObj.onboarding_status });
      saveDb(db);
      return fmtObj;
    }

    const { data, error } = await supabase.rpc('save_accounts_expense_format', {
      p_name: cleanName,
      p_path: cleanPath,
      p_data_url: cleanData,
    });
    if (error) throw error;
    return data;
  },

  async reviewAccountsFormatOnboarding({ action = 'SUPERVISOR_VET', remarks = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    const cleanAct = String(action || '').trim().toUpperCase();
    if (!['SUPERVISOR_VET', 'MANAGER_APPROVE', 'RETURN'].includes(cleanAct)) {
      throw new Error('Invalid Accounts format review action.');
    }
    const isMgr = userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']);
    const isSup = userHasRole(user, ['SHIFT_SUPERVISOR']);
    if (!isMgr && !isSup) {
      throw new Error('Only Supervisor, Manager, or Agency Head can review Accounts format.');
    }
    if (cleanAct === 'MANAGER_APPROVE' && !isMgr) {
      throw new Error('Maker-Checker Violation: Only Manager or Agency Head can approve Accounts Expense Format.');
    }
    const cleanRem = String(remarks || '').replace(/[<>]/g, '').trim().slice(0, 300);
    if (cleanAct === 'RETURN' && cleanRem.length < 4) {
      throw new Error('Enter return reason (>= 4 characters).');
    }
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const fmt = db.config?.accountsExpenseFormat;
      if (!fmt) throw new Error('No Station Expense Approval Format uploaded yet.');
      if (cleanAct === 'SUPERVISOR_VET') {
        fmt.onboarding_status = 'PENDING_MANAGER';
        fmt.supervisor_vetted_by = user.user_id;
        fmt.supervisor_vetted_name = user.full_name;
        fmt.supervisor_vetted_at = nowIso;
        fmt.supervisor_remarks = cleanRem || 'Vetted by Supervisor';
      } else if (cleanAct === 'MANAGER_APPROVE') {
        fmt.onboarding_status = 'APPROVED';
        fmt.manager_approved_by = user.user_id;
        fmt.manager_approved_name = user.full_name;
        fmt.manager_approved_at = nowIso;
        fmt.manager_remarks = cleanRem || 'Approved by Manager';
      } else {
        fmt.onboarding_status = 'RETURNED';
        if (isMgr) fmt.manager_remarks = cleanRem;
        else fmt.supervisor_remarks = cleanRem;
      }
      appendDemoAudit(db, user, 'ACCOUNTS_EXPENSE_FORMAT_REVIEWED', { action: cleanAct, remarks: cleanRem });
      saveDb(db);
      return fmt;
    }

    const { data, error } = await supabase.rpc('review_accounts_expense_format', {
      p_action: cleanAct,
      p_remarks: cleanRem,
    });
    if (error) throw error;
    return data;
  },

  async submitInitialGodownStock(payload = {}) {
    return this.addStockEntry({
      ...payload,
      entry_type: 'OPENING_STOCK',
      entry_date: payload.entry_date || getIstToday(),
      is_initial_seed: true,
    });
  },

  async reviewInitialGodownStock(entryId, { action = 'SUPERVISOR_VET', remarks = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    const cleanAct = String(action || '').trim().toUpperCase();
    if (!['SUPERVISOR_VET', 'MANAGER_APPROVE', 'RETURN'].includes(cleanAct)) {
      throw new Error('Invalid stock onboarding review action.');
    }
    const isMgr = userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']);
    const isSup = userHasRole(user, ['SHIFT_SUPERVISOR']);
    if (!isMgr && !isSup) {
      throw new Error('Only Supervisor, Manager, or Agency Head can review Godown initial stock.');
    }
    if (cleanAct === 'MANAGER_APPROVE' && !isMgr) {
      throw new Error('Maker-Checker Violation: Only Manager or Agency Head can approve Initial Opening Stock.');
    }
    const cleanRem = String(remarks || '').replace(/[<>]/g, '').trim().slice(0, 300);
    if (cleanAct === 'RETURN' && cleanRem.length < 4) {
      throw new Error('Enter return reason (>= 4 characters).');
    }
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.stockEntries || []).find((x) => x.entry_id === entryId);
      if (!rec) throw new Error('Stock entry not found.');
      if (cleanAct === 'SUPERVISOR_VET') {
        rec.onboarding_status = 'PENDING_MANAGER';
        rec.supervisor_vetted_by = user.user_id;
        rec.supervisor_vetted_name = user.full_name;
        rec.supervisor_vetted_at = nowIso;
        rec.supervisor_remarks = cleanRem || 'Vetted by Supervisor';
      } else if (cleanAct === 'MANAGER_APPROVE') {
        rec.onboarding_status = 'APPROVED';
        rec.manager_approved_by = user.user_id;
        rec.manager_approved_name = user.full_name;
        rec.manager_approved_at = nowIso;
        rec.manager_remarks = cleanRem || 'Approved by Manager';
      } else {
        rec.onboarding_status = 'RETURNED';
        if (isMgr) rec.manager_remarks = cleanRem;
        else rec.supervisor_remarks = cleanRem;
      }
      appendDemoAudit(db, user, `INITIAL_STOCK_${cleanAct}`, { entry_id: entryId, remarks: cleanRem });
      saveDb(db);
      return rec;
    }

    const patch =
      cleanAct === 'SUPERVISOR_VET'
        ? {
            onboarding_status: 'PENDING_MANAGER',
            supervisor_vetted_by: user.user_id,
            supervisor_vetted_name: user.full_name,
            supervisor_vetted_at: nowIso,
            supervisor_remarks: cleanRem || 'Vetted by Supervisor',
          }
        : cleanAct === 'MANAGER_APPROVE'
        ? {
            onboarding_status: 'APPROVED',
            manager_approved_by: user.user_id,
            manager_approved_name: user.full_name,
            manager_approved_at: nowIso,
            manager_remarks: cleanRem || 'Approved by Manager',
          }
        : isMgr
        ? { onboarding_status: 'RETURNED', manager_remarks: cleanRem }
        : { onboarding_status: 'RETURNED', supervisor_remarks: cleanRem };

    const { data, error } = await supabase
      .from('godown_stock_entries')
      .update(patch)
      .eq('entry_id', entryId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, `INITIAL_STOCK_${cleanAct}`, { entry_id: entryId, remarks: cleanRem });
    return data;
  },

  async listFirstRunApprovals() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    const [vehicles, allStocks, config] = await Promise.all([
      this.listVehicles().catch(() => []),
      this.listStockEntries('ALL').catch(() => []),
      this.getConfig(user).catch(() => null),
    ]);
    const pendingVehicles = (vehicles || []).filter((v) => ['PENDING_SUPERVISOR', 'PENDING_MANAGER', 'RETURNED'].includes(v.onboarding_status));
    const pendingStocks = (allStocks || []).filter((s) => s.is_initial_seed && ['PENDING_SUPERVISOR', 'PENDING_MANAGER', 'RETURNED'].includes(s.onboarding_status));
    const acctsFmt = config?.accountsExpenseFormat || null;
    const pendingAcctsFmt = acctsFmt && ['PENDING_SUPERVISOR', 'PENDING_MANAGER', 'RETURNED'].includes(acctsFmt.onboarding_status) ? acctsFmt : null;

    const pendingSupervisorCount =
      pendingVehicles.filter((v) => v.onboarding_status === 'PENDING_SUPERVISOR').length +
      pendingStocks.filter((s) => s.onboarding_status === 'PENDING_SUPERVISOR').length +
      (pendingAcctsFmt?.onboarding_status === 'PENDING_SUPERVISOR' ? 1 : 0);

    const pendingManagerCount =
      pendingVehicles.filter((v) => v.onboarding_status === 'PENDING_MANAGER').length +
      pendingStocks.filter((s) => s.onboarding_status === 'PENDING_MANAGER').length +
      (pendingAcctsFmt?.onboarding_status === 'PENDING_MANAGER' ? 1 : 0);

    return {
      vehicles: pendingVehicles,
      initialStocks: pendingStocks,
      accountsFormat: pendingAcctsFmt,
      pendingSupervisorCount,
      pendingManagerCount,
      totalPendingCount: pendingSupervisorCount + pendingManagerCount,
    };
  },

  async completeRoleFirstRunSetup() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    assertPasswordChanged(user);
    if (isExecViewer(user)) throw new Error('READ-ONLY EXECUTIVE ACCOUNT');
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const row = (db.staff || []).find((s) => s.user_id === user.user_id);
      if (row) {
        row.staff_roster_verified = true;
        appendDemoAudit(db, user, 'ROLE_FIRST_RUN_COMPLETED', { role: user.role });
        saveDb(db);
      }
      return { user_id: user.user_id, staff_roster_verified: true };
    }
    const { data, error } = await supabase.rpc('complete_role_first_run_setup');
    if (error) throw error;
    return data;
  },

  async crossVerifyExpenseByAccounts(
    expenseId,
    {
      action = 'VERIFY',
      remarks = '',
      approvalFormatName = '',
      approvalFormatPath = null,
      approvalFormatDataUrl = null,
    } = {}
  ) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['ACCOUNTS', 'SUPERADMIN'])) {
      throw new Error('Only Accounts Clerk (or System Admin) can cross-verify initiated expenses.');
    }
    const cleanAct = String(action || 'VERIFY').trim().toUpperCase();
    if (!['VERIFY', 'REJECT'].includes(cleanAct)) throw new Error('Action must be VERIFY or REJECT.');
    const cleanRem = String(remarks || '').trim().slice(0, 300);
    if (cleanAct === 'REJECT' && cleanRem.length < 5) {
      throw new Error('Enter rejection reason (>= 5 chars) when returning an expense.');
    }

    const standingFmt = cleanAct === 'VERIFY' ? (await this.getConfig(user))?.accountsExpenseFormat || null : null;
    if (cleanAct === 'VERIFY' && (!standingFmt || (!standingFmt.path && !standingFmt.dataUrl))) {
      throw new Error('Upload the Station Expense Approval Format once at the top of the Expense Queue before cross-verifying expenses.');
    }
    const cleanFmtPath = cleanAct === 'VERIFY' && standingFmt?.path ? String(standingFmt.path).trim() : null;
    if (cleanFmtPath && (!/^expense-formats\/[A-Za-z0-9._/-]+$/i.test(cleanFmtPath) || cleanFmtPath.includes('..') || cleanFmtPath.includes('//'))) {
      throw new Error('Invalid Expense Approval Format storage path.');
    }
    let cleanFmtData = null;
    if (cleanAct === 'VERIFY' && standingFmt?.dataUrl) {
      const rawUrl = String(standingFmt.dataUrl).trim();
      if (
        rawUrl.length <= 500000 &&
        /^data:(image\/(jpeg|jpg|png|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/i.test(rawUrl)
      ) {
        cleanFmtData = rawUrl;
      } else {
        throw new Error('Expense Approval Format must be a valid JPEG/PNG/WebP image or PDF (<= 375 KB base64).');
      }
    }
    const cleanFmtName =
      cleanAct === 'VERIFY'
        ? String(standingFmt?.name || 'Expense_Approval_Format')
            .replace(/[<>]/g, '')
            .trim()
            .slice(0, 140) || 'Expense_Approval_Format'
        : '';

    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.agencyExpenses || []).find((e) => e.expense_id === expenseId);
      if (!rec) throw new Error('Expense record not found.');
      if (rec.status !== 'PENDING_ACCOUNTS') {
        throw new Error(`Expense is in status ${rec.status}; Accounts cross-verification is locked.`);
      }
      if (rec.logged_by === user.user_id && !isSuperadmin(user)) {
        throw new Error('Maker-Checker Violation: Initiator cannot cross-verify their own expense.');
      }
      if (cleanAct === 'REJECT') {
        rec.status = 'REJECTED';
        rec.rejected_by = user.user_id;
        rec.rejected_by_name = user.full_name;
        rec.rejected_reason = cleanRem;
        rec.rejected_at = nowIso;
        appendDemoAudit(db, user, 'AGENCY_EXPENSE_REJECTED', { expense_id: expenseId, stage: 'ACCOUNTS', reason: cleanRem });
      } else {
        rec.status = 'ACCOUNTS_VERIFIED';
        rec.accounts_approval_format_name = cleanFmtName || 'Expense_Approval_Format';
        rec.accounts_approval_format_path = cleanFmtPath;
        rec.accounts_approval_format_data_url = cleanFmtData;
        rec.accounts_verified_by = user.user_id;
        rec.accounts_verified_name = user.full_name;
        rec.accounts_verified_at = nowIso;
        rec.accounts_remarks = cleanRem || 'Vouchers & Expense Approval Format uploaded by Accounts; returned to Manager.';
        appendDemoAudit(db, user, 'AGENCY_EXPENSE_VERIFIED', {
          expense_id: expenseId,
          amount_inr: rec.amount_inr,
          format_uploaded: rec.accounts_approval_format_name,
          returned_to_manager: true,
        });
      }
      saveDb(db);
      return rec;
    }

    const patch =
      cleanAct === 'REJECT'
        ? { status: 'REJECTED', rejected_reason: cleanRem }
        : {
            status: 'ACCOUNTS_VERIFIED',
            accounts_approval_format_name: cleanFmtName || 'Expense_Approval_Format',
            accounts_approval_format_path: cleanFmtPath,
            accounts_approval_format_data_url: cleanFmtData,
            accounts_remarks: cleanRem || 'Cross-verified & Expense Approval Format uploaded by Accounts; returned to Manager.',
          };
    const { data, error } = await supabase
      .from('agency_expenses')
      .update(patch)
      .eq('expense_id', expenseId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(
      user,
      cleanAct === 'REJECT' ? 'AGENCY_EXPENSE_REJECTED' : 'AGENCY_EXPENSE_VERIFIED',
      { expense_id: expenseId, status: data.status, format_uploaded: cleanFmtName }
    );
    return data;
  },

  async managerForwardExpenseToOic(expenseId, { action = 'FORWARD', remarks = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['OPS_MANAGER', 'SUPERADMIN'])) {
      throw new Error('Only Manager (or System Admin) can forward Accounts-verified expenses to Agency Head.');
    }
    const cleanAct = String(action || 'FORWARD').trim().toUpperCase();
    if (!['FORWARD', 'REJECT'].includes(cleanAct)) throw new Error('Action must be FORWARD or REJECT.');
    const cleanRem = String(remarks || '').trim().slice(0, 300);
    if (cleanAct === 'REJECT' && cleanRem.length < 5) {
      throw new Error('Enter rejection reason (>= 5 chars) when declining an Accounts-verified expense.');
    }
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.agencyExpenses || []).find((e) => e.expense_id === expenseId);
      if (!rec) throw new Error('Expense record not found.');
      if (rec.status !== 'ACCOUNTS_VERIFIED') {
        throw new Error(`Expense must be cross-verified by Accounts first (current status: ${rec.status}).`);
      }
      if (cleanAct === 'REJECT') {
        rec.status = 'REJECTED';
        rec.rejected_by = user.user_id;
        rec.rejected_by_name = user.full_name;
        rec.rejected_reason = cleanRem;
        rec.rejected_at = nowIso;
        appendDemoAudit(db, user, 'AGENCY_EXPENSE_REJECTED', { expense_id: expenseId, stage: 'MANAGER_REVIEW', reason: cleanRem });
      } else {
        rec.status = 'PENDING_HEAD';
        rec.manager_forwarded_by = user.user_id;
        rec.manager_forwarded_name = user.full_name;
        rec.manager_forwarded_at = nowIso;
        rec.manager_forward_remarks =
          cleanRem ||
          (Number(rec.amount_inr || 0) > HEAD_SANCTION_LIMIT_INR
            ? 'Accounts-verified; forwarded by Manager for Agency Head Recommendation (> ₹5,000).'
            : 'Accounts-verified; forwarded by Manager for Agency Head Sanction (≤ ₹5,000).');
        appendDemoAudit(db, user, 'AGENCY_EXPENSE_FORWARDED_HEAD', {
          expense_id: expenseId,
          amount_inr: rec.amount_inr,
          next_head_action: Number(rec.amount_inr) > HEAD_SANCTION_LIMIT_INR ? 'RECOMMEND' : 'SANCTION',
        });
      }
      saveDb(db);
      return rec;
    }

    const patch =
      cleanAct === 'REJECT'
        ? { status: 'REJECTED', rejected_reason: cleanRem }
        : { status: 'PENDING_HEAD', manager_forward_remarks: cleanRem || 'Reviewed & forwarded to Agency Head by Manager.' };
    const { data, error } = await supabase
      .from('agency_expenses')
      .update(patch)
      .eq('expense_id', expenseId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(
      user,
      cleanAct === 'REJECT' ? 'AGENCY_EXPENSE_REJECTED' : 'AGENCY_EXPENSE_FORWARDED_HEAD',
      { expense_id: expenseId, status: data.status }
    );
    return data;
  },

  async actionExpenseByOic(expenseId, { action, remarks = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Agency Head can sanction (≤ ₹5,000) or recommend (> ₹5,000) forwarded expenses.');
    }
    const cleanAct = String(action || '').trim().toUpperCase();
    if (!['SANCTION', 'RECOMMEND', 'REJECT'].includes(cleanAct)) {
      throw new Error('Agency Head action must be SANCTION, RECOMMEND, or REJECT.');
    }
    const cleanRem = String(remarks || '').trim().slice(0, 300);
    if (cleanAct === 'REJECT' && cleanRem.length < 5) {
      throw new Error('Enter rejection remarks (>= 5 chars) when declining an expense.');
    }
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.agencyExpenses || []).find((e) => e.expense_id === expenseId);
      if (!rec) throw new Error('Expense record not found.');
      if (rec.status !== 'PENDING_HEAD') {
        throw new Error(`Expense must be cross-verified by Accounts and forwarded by Manager first (current status: ${rec.status}).`);
      }
      if ((rec.logged_by === user.user_id || rec.accounts_verified_by === user.user_id || rec.manager_forwarded_by === user.user_id) && !isSuperadmin(user)) {
        throw new Error('Maker-Checker Violation: Agency Head cannot sanction/recommend self-initiated, self-verified, or self-forwarded expense.');
      }
      const amt = Number(rec.amount_inr || 0);
      if (cleanAct === 'SANCTION' && amt > HEAD_SANCTION_LIMIT_INR) {
        throw new Error(`Agency Head financial power is limited to ₹${HEAD_SANCTION_LIMIT_INR.toLocaleString('en-IN')} only; expense ₹${amt.toLocaleString('en-IN')} must be RECOMMENDED to Higher Competent Authority.`);
      }
      if (cleanAct === 'RECOMMEND' && amt <= HEAD_SANCTION_LIMIT_INR) {
        throw new Error(`Expense ₹${amt.toLocaleString('en-IN')} is within Agency Head ₹${HEAD_SANCTION_LIMIT_INR.toLocaleString('en-IN')} powers; use SANCTION.`);
      }

      if (cleanAct === 'REJECT') {
        rec.status = 'REJECTED';
        rec.head_decision = 'REJECTED';
        rec.head_action_by = user.user_id;
        rec.head_action_name = user.full_name;
        rec.head_action_at = nowIso;
        rec.head_remarks = cleanRem;
        rec.rejected_by = user.user_id;
        rec.rejected_by_name = user.full_name;
        rec.rejected_reason = cleanRem;
        rec.rejected_at = nowIso;
        appendDemoAudit(db, user, 'AGENCY_EXPENSE_REJECTED', { expense_id: expenseId, stage: 'AGENCY_HEAD', reason: cleanRem });
      } else {
        const isRec = cleanAct === 'RECOMMEND';
        rec.status = isRec ? 'RECOMMENDED_BY_HEAD' : 'SANCTIONED_HEAD';
        rec.head_decision = isRec ? 'RECOMMENDED_HIGHER_AUTH' : 'SANCTIONED';
        rec.head_sanction_no = `VITARAN/${isRec ? 'REC' : 'SANC'}/${getIstToday().replaceAll('-', '')}/${String(rec.expense_id).slice(-4).toUpperCase()}`;
        rec.head_remarks = cleanRem || (isRec ? 'Recommended to Higher Competent Authority (> ₹5,000).' : 'Sanctioned within Agency Head ₹5,000 financial powers.');
        rec.head_action_by = user.user_id;
        rec.head_action_name = user.full_name;
        rec.head_action_at = nowIso;
        appendDemoAudit(db, user, isRec ? 'AGENCY_EXPENSE_HEAD_RECOMMENDED' : 'AGENCY_EXPENSE_HEAD_SANCTIONED', {
          expense_id: expenseId,
          amount_inr: amt,
          sanction_no: rec.head_sanction_no,
        });
      }
      saveDb(db);
      return rec;
    }

    const { data: existing, error: fetchErr } = await supabase
      .from('agency_expenses')
      .select('expense_id, amount_inr, status')
      .eq('expense_id', expenseId)
      .single();
    if (fetchErr || !existing) throw fetchErr || new Error('Expense record not found.');
    const amt = Number(existing.amount_inr || 0);
    if (cleanAct === 'SANCTION' && amt > HEAD_SANCTION_LIMIT_INR) {
      throw new Error(`Agency Head financial power is limited to ₹${HEAD_SANCTION_LIMIT_INR.toLocaleString('en-IN')} only; recommend to Higher Authority instead.`);
    }
    if (cleanAct === 'RECOMMEND' && amt <= HEAD_SANCTION_LIMIT_INR) {
      throw new Error(`Expense ₹${amt.toLocaleString('en-IN')} is within Agency Head ₹${HEAD_SANCTION_LIMIT_INR.toLocaleString('en-IN')} power; sanction directly.`);
    }
    const patch =
      cleanAct === 'REJECT'
        ? { status: 'REJECTED', head_remarks: cleanRem, rejected_reason: cleanRem }
        : {
            status: cleanAct === 'RECOMMEND' ? 'RECOMMENDED_BY_HEAD' : 'SANCTIONED_HEAD',
            head_remarks: cleanRem,
          };
    const { data, error } = await supabase
      .from('agency_expenses')
      .update(patch)
      .eq('expense_id', expenseId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(
      user,
      cleanAct === 'REJECT'
        ? 'AGENCY_EXPENSE_REJECTED'
        : cleanAct === 'RECOMMEND'
        ? 'AGENCY_EXPENSE_HEAD_RECOMMENDED'
        : 'AGENCY_EXPENSE_HEAD_SANCTIONED',
      { expense_id: expenseId, sanction_no: data.head_sanction_no, amount_inr: amt }
    );
    return data;
  },

  async requestNextCashAdvanceCheque({
    requested_amount_inr = 5000,
    manager_declared_balance_inr,
    purpose_remarks = '',
    variance_explanation = '',
  } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Manager or Agency Head can place a Next Cheque Cash Advance requisition.');
    }
    const reqAmt = Number(toPosNum(requested_amount_inr, 'Requested Cheque Amount', 100000).toFixed(2));
    const declBal = Number(toNonNegNum(manager_declared_balance_inr, 'Previous Drawal Balance', 200000).toFixed(2));
    const cleanPurpose = String(purpose_remarks || '').trim();
    if (cleanPurpose.length < 4 || cleanPurpose.length > 300) {
      throw new Error('Enter purpose/replenishment justification (4–300 chars).');
    }
    const cleanVarExp = String(variance_explanation || '').trim().slice(0, 300);

    const state = await this.listCashAdvanceState(user);
    if (!state.activeDrawal) {
      throw new Error('No ACTIVE previous Cash Advance drawal found. Accounts must issue an initial drawal first.');
    }
    if ((state.requisitions || []).some((r) => r.previous_drawal_id === state.activeDrawal.drawal_id && r.status === 'PENDING_ACCOUNTS')) {
      throw new Error('A Next Cheque Requisition for the current drawal is already pending Accounts review.');
    }
    const corrob = evaluateCashAdvanceCorroboration(
      state.activeDrawal,
      state.expenses,
      state.stockEntries,
      declBal
    );
    if (corrob.corroborationStatus === 'MISMATCH' && cleanVarExp.length < 8) {
      throw new Error(
        `Variance of ₹${corrob.varianceInr.toFixed(2)} vs app-corroborated ₹${corrob.corroboratedBalanceInr.toFixed(2)} detected. Enter detailed variance explanation (>= 8 chars).`
      );
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.cashAdvanceRequisitions)) db.cashAdvanceRequisitions = [];
      const rec = {
        requisition_id: `careq-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        req_date: getIstToday(),
        previous_drawal_id: state.activeDrawal.drawal_id,
        requested_amount_inr: reqAmt,
        purpose_remarks: cleanPurpose,
        manager_declared_balance_inr: declBal,
        system_prev_drawal_total_inr: corrob.totalPoolInr,
        system_tagged_expenses_inr: corrob.totalTaggedSpentInr,
        system_corroborated_balance_inr: corrob.corroboratedBalanceInr,
        balance_variance_inr: corrob.varianceInr,
        corroboration_status: corrob.corroborationStatus,
        variance_explanation: cleanVarExp,
        requested_by: user.user_id,
        requested_by_name: user.full_name,
        status: 'PENDING_ACCOUNTS',
        reviewed_by: null,
        reviewed_by_name: null,
        reviewed_by_role: null,
        reviewed_at: null,
        review_remarks: '',
        new_cheque_no: null,
        new_drawal_id: null,
        created_at: new Date().toISOString(),
      };
      db.cashAdvanceRequisitions.unshift(rec);
      appendDemoAudit(db, user, 'CASH_ADVANCE_CHEQUE_REQUESTED', {
        requisition_id: rec.requisition_id,
        requested_amount_inr: reqAmt,
        corroboration_status: rec.corroboration_status,
      });
      if (rec.corroboration_status === 'MISMATCH') {
        appendDemoAudit(db, user, 'CASH_ADVANCE_BALANCE_MISMATCH', {
          requisition_id: rec.requisition_id,
          declared: declBal,
          corroborated: corrob.corroboratedBalanceInr,
          variance_inr: corrob.varianceInr,
        });
      }
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase
      .from('cash_advance_requisitions')
      .insert({
        req_date: getIstToday(),
        previous_drawal_id: state.activeDrawal.drawal_id,
        requested_amount_inr: reqAmt,
        purpose_remarks: cleanPurpose,
        manager_declared_balance_inr: declBal,
        system_prev_drawal_total_inr: corrob.totalPoolInr,
        system_tagged_expenses_inr: corrob.totalTaggedSpentInr,
        system_corroborated_balance_inr: corrob.corroboratedBalanceInr,
        balance_variance_inr: corrob.varianceInr,
        corroboration_status: corrob.corroborationStatus,
        variance_explanation: cleanVarExp,
        requested_by: user.user_id,
        requested_by_name: user.full_name,
      })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'CASH_ADVANCE_CHEQUE_REQUESTED', {
      requisition_id: data.requisition_id,
      corroboration_status: data.corroboration_status,
    });
    if (data.corroboration_status === 'MISMATCH') {
      await insertLiveAudit(user, 'CASH_ADVANCE_BALANCE_MISMATCH', {
        requisition_id: data.requisition_id,
        variance_inr: data.balance_variance_inr,
      });
    }
    return data;
  },

  async reviewCashAdvanceRequisition(
    requisitionId,
    { action, cheque_no = '', approved_amount_inr = null, review_remarks = '' } = {}
  ) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Accounts, Agency Head, or Administrator can approve or reject cheque requisitions.');
    }
    const cleanAct = String(action || '').trim().toUpperCase();
    if (!['APPROVE', 'REJECT'].includes(cleanAct)) throw new Error('Action must be APPROVE or REJECT.');
    const cleanRem = String(review_remarks || '').trim().slice(0, 300);
    const cleanChq = String(cheque_no || '').trim();
    if (cleanAct === 'REJECT' && cleanRem.length < 5) {
      throw new Error('Enter rejection remarks (>= 5 chars) for audit trail.');
    }
    if (cleanAct === 'APPROVE' && !/^[A-Za-z0-9/_-]{4,40}$/.test(cleanChq)) {
      throw new Error('Enter a valid new Cheque No / Bank Instrument Reference (4–40 alphanumeric chars).');
    }

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const req = (db.cashAdvanceRequisitions || []).find((r) => r.requisition_id === requisitionId);
      if (!req) throw new Error('Cash Advance requisition not found.');
      if (req.status !== 'PENDING_ACCOUNTS') {
        throw new Error(`Requisition already processed (${req.status}).`);
      }
      if (req.requested_by === user.user_id && !isSuperadmin(user)) {
        throw new Error('Maker-Checker Violation: Requisitioner cannot self-approve their own Cash Advance cheque.');
      }
      const nowIso = new Date().toISOString();
      if (cleanAct === 'REJECT') {
        req.status = 'REJECTED';
        req.reviewed_by = user.user_id;
        req.reviewed_by_name = user.full_name;
        req.reviewed_by_role = user.role;
        req.reviewed_at = nowIso;
        req.review_remarks = cleanRem;
        appendDemoAudit(db, user, 'CASH_ADVANCE_CHEQUE_REJECTED', { requisition_id: requisitionId, remarks: cleanRem });
        saveDb(db);
        return req;
      }
      const prevDrawal = (db.cashAdvanceDrawals || []).find((d) => d.drawal_id === req.previous_drawal_id);
      if (!prevDrawal || prevDrawal.status !== 'ACTIVE') {
        throw new Error('Previous Cash Advance drawal is no longer ACTIVE.');
      }
      const amt = Number(toPosNum(approved_amount_inr ?? req.requested_amount_inr, 'Approved Cheque Amount', 100000).toFixed(2));
      const liveCorrob = evaluateCashAdvanceCorroboration(
        prevDrawal,
        db.agencyExpenses || [],
        db.stockEntries || [],
        req.manager_declared_balance_inr
      );
      const closingBal = liveCorrob.corroboratedBalanceInr;
      const carryFwd = Math.max(0, closingBal);
      prevDrawal.status = 'CLOSED';
      prevDrawal.closing_balance_inr = closingBal;
      prevDrawal.closed_at = nowIso;

      const todayStr = getIstToday();
      const newDrawal = {
        drawal_id: `adv-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        drawal_code: `ADV-${todayStr.replaceAll('-', '')}-${cryptoRandomTokenHex(2).toUpperCase()}`,
        drawal_date: todayStr,
        cheque_no: cleanChq,
        bank_ref: cleanRem,
        amount_inr: amt,
        opening_carry_forward_inr: carryFwd,
        total_available_inr: Number((amt + carryFwd).toFixed(2)),
        holder_user_id: req.requested_by,
        holder_name: req.requested_by_name,
        issued_by: user.user_id,
        issued_by_name: user.full_name,
        issued_by_role: user.role,
        status: 'ACTIVE',
        closing_balance_inr: null,
        closed_at: null,
        remarks: cleanRem || req.purpose_remarks,
        created_at: nowIso,
      };
      db.cashAdvanceDrawals.unshift(newDrawal);
      req.status = 'APPROVED_CHEQUE_ISSUED';
      req.reviewed_by = user.user_id;
      req.reviewed_by_name = user.full_name;
      req.reviewed_by_role = user.role;
      req.reviewed_at = nowIso;
      req.review_remarks = cleanRem;
      req.new_cheque_no = cleanChq;
      req.new_drawal_id = newDrawal.drawal_id;
      appendDemoAudit(db, user, 'CASH_ADVANCE_CHEQUE_APPROVED', {
        requisition_id: requisitionId,
        prev_closing_balance_inr: closingBal,
        new_cheque_no: cleanChq,
        approved_amount_inr: amt,
        total_available_inr: newDrawal.total_available_inr,
      });
      saveDb(db);
      return { requisition: req, newDrawal };
    }

    const { data, error } = await supabase.rpc('approve_cash_advance_requisition', {
      p_requisition_id: requisitionId,
      p_action: cleanAct,
      p_cheque_no: cleanChq,
      p_approved_amount_inr: approved_amount_inr !== null ? Number(approved_amount_inr) : null,
      p_review_remarks: cleanRem,
    });
    if (error) throw error;
    return data;
  },

  // ---------------------------------------------------------------------------
  // SUPERVISOR PRINT QUEUE (>2 DAYS OVERDUE FLAGGED TO MANAGER) & >3D BACKLOG
  // ---------------------------------------------------------------------------
  async sendDocumentToSupervisorPrintQueue({
    doc_key = '',
    doc_type = 'AGENCY_DOCUMENT',
    doc_title = 'Agency Document',
    doc_date = getIstToday(),
    folder_ref = 'Folder 8 — Agency Print Queue',
    landscape = false,
    html_content = '',
  } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!canSendToSupervisorPrint(user)) {
      throw new Error('Executive view is strictly read-only and cannot queue documents for printing.');
    }
    const cleanHtml = sanitizePrintableHtml(html_content);
    if (!cleanHtml) {
      throw new Error('Document printable content is empty or unsafe.');
    }
    const cleanDate = assertStrictIsoDate(String(doc_date || getIstToday()).slice(0, 10), 'Document Date');
    const cleanType = String(doc_type || 'AGENCY_DOCUMENT').replace(/[<>]/g, '').trim().slice(0, 60) || 'AGENCY_DOCUMENT';
    const cleanTitle = String(doc_title || cleanType).replace(/[<>]/g, '').trim().slice(0, 200);
    const cleanFolder = String(folder_ref || 'Folder 8 — Agency Print Queue').replace(/[<>]/g, '').trim().slice(0, 80);
    const cleanKey =
      String(doc_key || '')
        .replace(/[<>]/g, '')
        .trim()
        .slice(0, 120) || `${cleanType}:${cleanDate}:${cryptoRandomTokenHex(4)}`;
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.documentPrintRequests)) db.documentPrintRequests = [];
      const rec = {
        request_id: `dpr-${Date.now()}-${cryptoRandomTokenHex(3)}`,
        doc_key: cleanKey,
        doc_type: cleanType,
        doc_title: cleanTitle,
        doc_date: cleanDate,
        folder_ref: cleanFolder,
        landscape: Boolean(landscape),
        html_content: cleanHtml,
        requested_by: user.user_id,
        requested_by_name: user.full_name,
        requested_by_role: user.role,
        requested_at: nowIso,
        status: 'PENDING_PRINT',
        printed_by: null,
        printed_by_name: null,
        printed_by_role: null,
        printed_at: null,
        filing_remarks: '',
      };
      db.documentPrintRequests.unshift(rec);
      appendDemoAudit(db, user, 'DOCUMENT_SENT_TO_SUPERVISOR_PRINT', {
        request_id: rec.request_id,
        doc_key: cleanKey,
        doc_type: cleanType,
        doc_date: cleanDate,
      });
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase
      .from('document_print_requests')
      .insert({
        doc_key: cleanKey,
        doc_type: cleanType,
        doc_title: cleanTitle,
        doc_date: cleanDate,
        folder_ref: cleanFolder,
        landscape: Boolean(landscape),
        html_content: cleanHtml,
      })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'DOCUMENT_SENT_TO_SUPERVISOR_PRINT', {
      request_id: data?.request_id,
      doc_key: cleanKey,
      doc_type: cleanType,
      doc_date: cleanDate,
    });
    return data;
  },

  async listPrintFilingQueue(callerUser = null) {
    assertNoConfigError();
    const user = callerUser || (await this.getCurrentUser());
    await assertOperationalReady(user);
    const canSeeFullQueue = userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR']);

    const todayStr = getIstToday();
    const computeAgeDays = (dateStr) => {
      if (!dateStr) return 0;
      const diff = daysUntil(String(dateStr).slice(0, 10));
      return diff === null ? 0 : Math.max(0, -diff);
    };

    let eodRows = [];
    let dssRows = [];
    let expRows = [];
    let stkRows = [];
    let tripRows = [];
    let repRows = [];
    let attRows = [];
    let filedRows = [];
    let printReqRows = [];

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (canSeeFullQueue) {
        eodRows = db.eodSignoffs || [];
        dssRows = db.dssRecords || [];
        expRows = db.agencyExpenses || [];
        stkRows = db.stockEntries || [];
        tripRows = db.trips || [];
        repRows = db.managerReports || [];
        attRows = db.monthlyAttendanceSignoffs || [];
        filedRows = db.documentPrintFilings || [];
      }
      const allReqs = db.documentPrintRequests || [];
      printReqRows = canSeeFullQueue ? allReqs : allReqs.filter((r) => r.requested_by === user.user_id);
    } else if (canSeeFullQueue) {
      const [
        { data: eodD },
        { data: dssD },
        { data: expD },
        { data: stkD },
        { data: trpD },
        { data: repD },
        { data: attD },
        { data: filD },
        { data: reqD },
      ] = await Promise.all([
        supabase.from('eod_stock_signoffs').select('*').order('stock_date', { ascending: false }).limit(250),
        supabase.from('daily_sales_summaries').select('*').order('sales_date', { ascending: false }).limit(250),
        supabase.from('agency_expenses').select('*').in('status', ['SANCTIONED_HEAD', 'RECOMMENDED_BY_HEAD']).order('expense_date', { ascending: false }).limit(250),
        supabase.from('godown_stock_entries').select('*').eq('entry_type', 'PLANT_RECEIPT').order('entry_date', { ascending: false }).limit(250),
        supabase.from('driver_vehicle_logs').select('*').not('godown_out_at', 'is', null).order('trip_date', { ascending: false }).limit(250),
        supabase.from('manager_daily_reports').select('*').order('report_date', { ascending: false }).limit(250),
        supabase.from('monthly_attendance_signoffs').select('*').order('month_key', { ascending: false }).limit(36),
        supabase.from('document_print_filing_log').select('*'),
        supabase.from('document_print_requests').select('*').order('requested_at', { ascending: false }).limit(250),
      ]);
      eodRows = eodD || [];
      dssRows = dssD || [];
      expRows = expD || [];
      stkRows = stkD || [];
      tripRows = trpD || [];
      repRows = repD || [];
      attRows = attD || [];
      filedRows = filD || [];
      printReqRows = reqD || [];
    } else {
      const { data: ownReqs } = await supabase
        .from('document_print_requests')
        .select('*')
        .eq('requested_by', user.user_id)
        .order('requested_at', { ascending: false })
        .limit(100);
      printReqRows = ownReqs || [];
    }

    const printRequests = (printReqRows || [])
      .filter((r) => r.status === 'PENDING_PRINT')
      .map((r) => {
        const sentDate = String(r.requested_at || r.doc_date || todayStr).slice(0, 10);
        const age_days = computeAgeDays(sentDate);
        return {
          ...r,
          age_days,
          is_overdue_gt2d: age_days > 2,
          is_backlog_gt3d: age_days > 3,
        };
      })
      .sort((a, b) => {
        if (a.is_overdue_gt2d !== b.is_overdue_gt2d) return a.is_overdue_gt2d ? -1 : 1;
        return b.age_days - a.age_days;
      });
    const overdueGt2dItems = printRequests.filter((r) => r.is_overdue_gt2d);

    if (!canSeeFullQueue) {
      return {
        items: [],
        printRequests,
        pendingPrintRequestsCount: printRequests.length,
        overdueGt2dItems,
        overdueGt2dCount: overdueGt2dItems.length,
        pendingCount: 0,
        backlogGt3dCount: 0,
        backlogItems: [],
        filedCount: 0,
      };
    }

    const filedByKey = new Map((filedRows || []).map((f) => [f.doc_key, f]));
    const pendingReqByKey = new Map(printRequests.map((r) => [r.doc_key, r]));
    const rawItems = [];

    eodRows
      .filter((r) => r.is_locked)
      .forEach((r) => {
        rawItems.push({
          doc_key: `EOD_STOCK:${r.stock_date}`,
          doc_type: 'EOD_STOCK',
          doc_title: `EOD Physical Stock Certificate (${r.stock_date}) — Closing ${r.net_closing_stock}`,
          doc_date: r.stock_date,
          folder_ref: 'Folder 8 — Closing Stock',
          ref_id: r.signoff_id || r.stock_date,
        });
      });

    dssRows
      .filter((r) => r.accounts_verified_at || r.is_locked)
      .forEach((r) => {
        rawItems.push({
          doc_key: `DSS_2PAGE:${r.sales_date}`,
          doc_type: 'DSS_2PAGE',
          doc_title: `2-Page Daily Sales Summary (${r.dss_ref_no || r.sales_date})`,
          doc_date: r.sales_date,
          folder_ref: 'Folder 6 & 7 — DSS & Bank Recon',
          ref_id: r.sales_date,
        });
      });

    expRows
      .filter((r) => ['SANCTIONED_HEAD', 'RECOMMENDED_BY_HEAD'].includes(r.status))
      .forEach((r) => {
        const orderDate = r.head_action_at ? String(r.head_action_at).slice(0, 10) : r.expense_date || todayStr;
        rawItems.push({
          doc_key: `EXPENSE_ORDER:${r.expense_id}`,
          doc_type: 'EXPENSE_ORDER',
          doc_title: `${Number(r.amount_inr || 0) > HEAD_SANCTION_LIMIT_INR ? 'Recommendation (>₹5k)' : 'Sanction (≤₹5k)'} — ${r.head_sanction_no || r.description.slice(0, 40)}`,
          doc_date: orderDate,
          folder_ref: 'Folder 9 — Expenditure Sanction File',
          ref_id: r.expense_id,
        });
      });

    stkRows
      .filter((r) => r.entry_type === 'PLANT_RECEIPT')
      .forEach((r) => {
        rawItems.push({
          doc_key: `PLANT_RECEIPT:${r.entry_id}`,
          doc_type: 'PLANT_RECEIPT',
          doc_title: `IOCL Plant Receipt Check (${r.challan_no || r.plant_truck_no || r.entry_date})`,
          doc_date: r.entry_date || todayStr,
          folder_ref: 'Folder 1 — Stock & Plant Receipt',
          ref_id: r.entry_id,
        });
      });

    tripRows
      .filter((r) => r.godown_out_at)
      .forEach((r) => {
        rawItems.push({
          doc_key: `GATE_PASS:${r.trip_id}`,
          doc_type: 'GATE_PASS',
          doc_title: `Driver Gate Pass & Outward Slip (${r.vehicle_reg_no} • ${r.driver_name || 'Driver'})`,
          doc_date: r.trip_date || todayStr,
          folder_ref: 'Folder 3 — Driver Gate Passes',
          ref_id: r.trip_id,
        });
      });

    repRows.forEach((r) => {
      rawItems.push({
        doc_key: `MANAGER_REPORT:${r.report_id}`,
        doc_type: 'MANAGER_REPORT',
        doc_title: `${r.report_type} Report — ${r.title}`,
        doc_date: r.report_date || todayStr,
        folder_ref: 'Folder 9 — Manager & Agency Head Sign-Off',
        ref_id: r.report_id,
      });
    });

    attRows
      .filter((r) => r.manager_authenticated_at || r.head_countersigned_at)
      .forEach((r) => {
        let attDocDate = todayStr;
        try {
          attDocDate = getMonthRangeDates(r.month_key).end;
        } catch {
          attDocDate = `${r.month_key}-28`;
        }
        rawItems.push({
          doc_key: `MONTHLY_ATTENDANCE:${r.month_key}`,
          doc_type: 'MONTHLY_ATTENDANCE',
          doc_title: `Monthly Attendance Register (${r.month_key})`,
          doc_date: attDocDate,
          folder_ref: 'Personnel & Admin File',
          ref_id: r.month_key,
        });
      });

    const seenKeys = new Set(rawItems.map((i) => i.doc_key));
    printRequests.forEach((r) => {
      if (!seenKeys.has(r.doc_key)) {
        seenKeys.add(r.doc_key);
        rawItems.push({
          doc_key: r.doc_key,
          doc_type: r.doc_type,
          doc_title: r.doc_title,
          doc_date: r.doc_date,
          folder_ref: r.folder_ref,
          ref_id: r.request_id,
        });
      }
    });

    const items = rawItems
      .map((it) => {
        const filed = filedByKey.get(it.doc_key) || null;
        const reqMatch = pendingReqByKey.get(it.doc_key) || null;
        const age_days = computeAgeDays(it.doc_date);
        const is_printed_filed = Boolean(filed?.printed_at);
        const is_backlog_gt3d = !is_printed_filed && age_days > 3;
        return {
          ...it,
          age_days,
          is_printed_filed,
          is_backlog_gt3d,
          filed_record: filed,
          request_id: reqMatch?.request_id || null,
          sent_to_supervisor: Boolean(reqMatch),
          requested_by_name: reqMatch?.requested_by_name || null,
          requested_by_role: reqMatch?.requested_by_role || null,
          requested_at: reqMatch?.requested_at || null,
          html_content: reqMatch?.html_content || null,
          landscape: Boolean(reqMatch?.landscape),
          is_overdue_gt2d: Boolean(reqMatch?.is_overdue_gt2d),
        };
      })
      .sort((a, b) => {
        if (a.is_backlog_gt3d !== b.is_backlog_gt3d) return a.is_backlog_gt3d ? -1 : 1;
        if (a.is_printed_filed !== b.is_printed_filed) return a.is_printed_filed ? 1 : -1;
        return b.age_days - a.age_days;
      });

    const backlogItems = items.filter((i) => i.is_backlog_gt3d);
    return {
      items,
      printRequests,
      pendingPrintRequestsCount: printRequests.length,
      overdueGt2dItems,
      overdueGt2dCount: overdueGt2dItems.length,
      pendingCount: items.filter((i) => !i.is_printed_filed).length,
      backlogGt3dCount: backlogItems.length,
      backlogItems,
      filedCount: items.filter((i) => i.is_printed_filed).length,
    };
  },

  async markDocumentPrintedAndFiled({
    request_id = null,
    doc_key,
    doc_type = 'OTHER',
    doc_title = '',
    doc_date = getIstToday(),
    folder_ref = 'Folder 8',
    filing_remarks = '',
  } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!canPrintOrDownload(user)) {
      throw new Error('Only Supervisor or Manager can print and log physical document filing.');
    }
    const cleanReqId = request_id ? String(request_id).trim() : null;
    const cleanKey = String(doc_key || '').trim().slice(0, 120);
    if (!cleanKey) throw new Error('Document key is required.');
    const cleanTitle = String(doc_title || cleanKey).replace(/[<>]/g, '').trim().slice(0, 200);
    const cleanDate = assertStrictIsoDate(String(doc_date || getIstToday()).slice(0, 10), 'Document Date');
    const cleanFolder = String(folder_ref || 'Folder 8').replace(/[<>]/g, '').trim().slice(0, 80);
    const cleanRemarks = String(filing_remarks || '').replace(/[<>]/g, '').trim().slice(0, 300);
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.documentPrintFilings)) db.documentPrintFilings = [];
      if (Array.isArray(db.documentPrintRequests)) {
        db.documentPrintRequests.forEach((r) => {
          if (r.status === 'PENDING_PRINT' && ((cleanReqId && r.request_id === cleanReqId) || r.doc_key === cleanKey)) {
            r.status = 'PRINTED_FILED';
            r.printed_by = user.user_id;
            r.printed_by_name = user.full_name;
            r.printed_by_role = user.role;
            r.printed_at = nowIso;
            r.filing_remarks = cleanRemarks;
          }
        });
      }
      let rec = db.documentPrintFilings.find((f) => f.doc_key === cleanKey);
      if (!rec) {
        rec = {
          filing_log_id: `dpf-${Date.now()}-${cryptoRandomTokenHex(2)}`,
          doc_key: cleanKey,
          doc_type: String(doc_type || 'OTHER').slice(0, 60),
          doc_title: cleanTitle,
          doc_date: cleanDate,
          folder_ref: cleanFolder,
          printed_by: user.user_id,
          printed_by_name: user.full_name,
          printed_by_role: user.role,
          printed_at: nowIso,
          filing_remarks: cleanRemarks,
        };
        db.documentPrintFilings.unshift(rec);
      }
      appendDemoAudit(db, user, 'DOCUMENT_PRINTED_FILED', { request_id: cleanReqId, doc_key: cleanKey, doc_date: cleanDate, folder_ref: cleanFolder });
      saveDb(db);
      return rec;
    }

    if (cleanReqId) {
      await supabase
        .from('document_print_requests')
        .update({ status: 'PRINTED_FILED', filing_remarks: cleanRemarks })
        .eq('request_id', cleanReqId)
        .eq('status', 'PENDING_PRINT');
    } else {
      await supabase
        .from('document_print_requests')
        .update({ status: 'PRINTED_FILED', filing_remarks: cleanRemarks })
        .eq('doc_key', cleanKey)
        .eq('status', 'PENDING_PRINT');
    }

    const { data, error } = await supabase
      .from('document_print_filing_log')
      .insert({
        doc_key: cleanKey,
        doc_type: String(doc_type || 'OTHER').slice(0, 60),
        doc_title: cleanTitle,
        doc_date: cleanDate,
        folder_ref: cleanFolder,
        filing_remarks: cleanRemarks,
      })
      .select()
      .single();
    if (error) {
      if (error.code === '23505') {
        const { data: existingRow } = await supabase
          .from('document_print_filing_log')
          .select('*')
          .eq('doc_key', cleanKey)
          .single();
        if (existingRow) {
          await insertLiveAudit(user, 'DOCUMENT_PRINTED_FILED', { request_id: cleanReqId, doc_key: cleanKey, doc_date: cleanDate, folder_ref: cleanFolder });
          return existingRow;
        }
      }
      throw error;
    }
    await insertLiveAudit(user, 'DOCUMENT_PRINTED_FILED', { request_id: cleanReqId, doc_key: cleanKey, doc_date: cleanDate, folder_ref: cleanFolder });
    return data;
  },

  // ============================================================================
  // DAILY IOCL SURPRISE CHECKS (Agency Head APPROVES 1 OF 3 DAILY; MANAGER & SUPERVISOR
  // SUBMIT SEPARATE EOD REPORTS) & EMPLOYEE TRAINING RECORDS (MGR -> Agency Head)
  // ============================================================================
  async listSurpriseChecks(dateOrAll = 'ALL') {
    const user = await this.getCurrentUser();
    if (!user || !userHasRole(user, ['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'])) {
      throw new Error('Unauthorized: Insufficient privileges for Surprise Checks register.');
    }
    const today = getIstToday();
    const targetDate = dateOrAll && dateOrAll !== 'ALL' ? assertStrictIsoDate(dateOrAll, 'Check Date') : today;
    const candidates = {
      MANAGER: generateDailySurpriseCandidates(targetDate, 'MANAGER'),
      SUPERVISOR: generateDailySurpriseCandidates(targetDate, 'SUPERVISOR'),
    };
    if (IS_DEMO_MODE) {
      const db = loadDb();
      let list = [...(db.dailySurpriseChecks || [])];
      if (dateOrAll && dateOrAll !== 'ALL') {
        list = list.filter((r) => r.check_date === targetDate);
      }
      list.sort((a, b) => String(b.check_date || '').localeCompare(String(a.check_date || '')) || String(a.target_domain || '').localeCompare(String(b.target_domain || '')));
      return { today, targetDate, candidates, records: list };
    }
    let q = supabase
      .from('daily_surprise_checks')
      .select('*')
      .order('check_date', { ascending: false })
      .order('target_domain', { ascending: true });
    if (dateOrAll && dateOrAll !== 'ALL') q = q.eq('check_date', targetDate);
    const { data, error } = await q.limit(120);
    if (error) {
      if (String(error.message || '').includes('daily_surprise_checks') || error.code === '42P01') {
        return { today, targetDate, candidates, records: [] };
      }
      throw error;
    }
    return { today, targetDate, candidates, records: data || [] };
  },

  async approveDailySurpriseCheck({ check_date, target_domain, check_code, head_note = '' }) {
    const user = await this.getCurrentUser();
    if (!user || !userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('RBAC Violation: Only Agency Head may approve daily IOCL surprise checks.');
    }
    const cleanDate = assertStrictIsoDate(check_date || getIstToday(), 'Check Date');
    const dom = String(target_domain || '').toUpperCase();
    if (!['MANAGER', 'SUPERVISOR'].includes(dom)) {
      throw new Error('Invalid domain: must be MANAGER or SUPERVISOR.');
    }
    const candidates = generateDailySurpriseCandidates(cleanDate, dom);
    const chosen = candidates.find((c) => c.code === String(check_code || '').trim());
    if (!chosen) {
      throw new Error('Selected surprise check is not among the 3 auto-generated IOCL candidates for this date.');
    }
    const cleanNote = String(head_note || '').trim().slice(0, 300);
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.dailySurpriseChecks)) db.dailySurpriseChecks = [];
      let rec = db.dailySurpriseChecks.find((r) => r.check_date === cleanDate && r.target_domain === dom);
      if (rec && rec.status !== 'ASSIGNED') {
        throw new Error(`${dom} has already submitted today's EOD surprise check.`);
      }
      if (!rec) {
        rec = {
          check_id: `sc-${dom.toLowerCase()}-${cleanDate}-${cryptoRandomTokenHex(2)}`,
          check_date: cleanDate,
          target_domain: dom,
          candidates_json: candidates,
          selected_check_code: chosen.code,
          selected_check_title: chosen.title,
          selected_check_category: chosen.category,
          selected_metric_label: chosen.metricLabel,
          selected_instructions: chosen.instructions,
          approved_by: user.user_id,
          approved_by_name: user.full_name,
          approved_at: nowIso,
          head_note: cleanNote,
          status: 'ASSIGNED',
          submitted_by: null,
          submitted_by_name: null,
          submitted_at: null,
          items_checked_count: null,
          defects_found_count: null,
          outcome: null,
          findings_remarks: '',
          head_reviewed_by: null,
          head_reviewed_name: null,
          head_reviewed_at: null,
          head_review_remarks: '',
        };
        db.dailySurpriseChecks.unshift(rec);
      } else {
        Object.assign(rec, {
          candidates_json: candidates,
          selected_check_code: chosen.code,
          selected_check_title: chosen.title,
          selected_check_category: chosen.category,
          selected_metric_label: chosen.metricLabel,
          selected_instructions: chosen.instructions,
          approved_by: user.user_id,
          approved_by_name: user.full_name,
          approved_at: nowIso,
          head_note: cleanNote,
        });
      }
      appendDemoAudit(db, user, 'SURPRISE_CHECK_APPROVED_HEAD', {
        check_date: cleanDate,
        domain: dom,
        code: chosen.code,
        title: chosen.title,
      });
      saveDb(db);
      return rec;
    }

    const rowPayload = {
      check_date: cleanDate,
      target_domain: dom,
      candidates_json: candidates,
      selected_check_code: chosen.code,
      selected_check_title: chosen.title,
      selected_check_category: chosen.category,
      selected_metric_label: chosen.metricLabel,
      selected_instructions: chosen.instructions,
      approved_by: user.user_id,
      approved_by_name: user.full_name,
      approved_at: nowIso,
      head_note: cleanNote,
      status: 'ASSIGNED',
    };
    const { data, error } = await supabase
      .from('daily_surprise_checks')
      .upsert(rowPayload, { onConflict: 'check_date,target_domain' })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'SURPRISE_CHECK_APPROVED_HEAD', { check_date: cleanDate, domain: dom, code: chosen.code });
    return data;
  },

  async submitSurpriseCheckEod(checkId, { items_checked_count, defects_found_count = 0, outcome = 'PASS', findings_remarks = '' }) {
    const user = await this.getCurrentUser();
    if (!user) throw new Error('Authentication required.');
    const viewRole = getActiveViewRole(user);
    const checkedCount = toNonNegInt(items_checked_count, 'Items Checked Count', 5000);
    if (checkedCount < 1) throw new Error('Enter at least 1 item/unit checked.');
    const defectsCount = toNonNegInt(defects_found_count, 'Defects / Leaks Found', 5000);
    const cleanOutcome = String(outcome || 'PASS').toUpperCase();
    if (!['PASS', 'DEFECT_FOUND'].includes(cleanOutcome)) {
      throw new Error('Outcome must be PASS or DEFECT_FOUND.');
    }
    const cleanFindings = String(findings_remarks || '').trim().slice(0, 600);
    if (cleanFindings.length < 5) {
      throw new Error('Enter brief inspection findings / observation note (at least 5 characters).');
    }
    if (cleanOutcome === 'DEFECT_FOUND' && defectsCount < 1) {
      throw new Error('When outcome is DEFECT_FOUND, Leaks/Defects Found must be at least 1.');
    }
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.dailySurpriseChecks || []).find((r) => r.check_id === checkId);
      if (!rec) throw new Error('Surprise check assignment not found.');
      const allowedDomain =
        rec.target_domain === 'MANAGER'
          ? (viewRole === 'OPS_MANAGER' || userHasRole(user, ['OPS_MANAGER'])) && viewRole !== 'SHIFT_SUPERVISOR'
          : (viewRole === 'SHIFT_SUPERVISOR' || userHasRole(user, ['SHIFT_SUPERVISOR'])) && viewRole !== 'OPS_MANAGER';
      if (!allowedDomain) {
        throw new Error(`Domain Separation: Only ${rec.target_domain === 'MANAGER' ? 'Manager' : 'Supervisor'} can submit this EOD check.`);
      }
      if (rec.status === 'REVIEWED_HEAD') {
        throw new Error('This surprise check has already been reviewed by Agency Head.');
      }
      rec.status = 'SUBMITTED_EOD';
      rec.submitted_by = user.user_id;
      rec.submitted_by_name = user.full_name;
      rec.submitted_at = nowIso;
      rec.items_checked_count = checkedCount;
      rec.defects_found_count = defectsCount;
      rec.outcome = cleanOutcome;
      rec.findings_remarks = cleanFindings;
      appendDemoAudit(db, user, 'SURPRISE_CHECK_SUBMITTED_EOD', {
        check_id: checkId,
        domain: rec.target_domain,
        checked: checkedCount,
        defects: defectsCount,
        outcome: cleanOutcome,
      });
      saveDb(db);
      return rec;
    }

    const { data: existing, error: fetchErr } = await supabase
      .from('daily_surprise_checks')
      .select('*')
      .eq('check_id', checkId)
      .single();
    if (fetchErr || !existing) throw new Error('Surprise check assignment not found.');
    const allowedDomain =
      existing.target_domain === 'MANAGER'
        ? (viewRole === 'OPS_MANAGER' || userHasRole(user, ['OPS_MANAGER'])) && viewRole !== 'SHIFT_SUPERVISOR'
        : (viewRole === 'SHIFT_SUPERVISOR' || userHasRole(user, ['SHIFT_SUPERVISOR'])) && viewRole !== 'OPS_MANAGER';
    if (!allowedDomain) {
      throw new Error(`Domain Separation: Only ${existing.target_domain === 'MANAGER' ? 'Manager' : 'Supervisor'} can submit this EOD check.`);
    }
    const { data, error } = await supabase
      .from('daily_surprise_checks')
      .update({
        status: 'SUBMITTED_EOD',
        submitted_by: user.user_id,
        submitted_by_name: user.full_name,
        submitted_at: nowIso,
        items_checked_count: checkedCount,
        defects_found_count: defectsCount,
        outcome: cleanOutcome,
        findings_remarks: cleanFindings,
      })
      .eq('check_id', checkId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'SURPRISE_CHECK_SUBMITTED_EOD', { check_id: checkId, domain: existing.target_domain, outcome: cleanOutcome });
    return data;
  },

  async authenticateSurpriseCheckManager(checkId, managerRemarks = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('RBAC Violation: Only Manager or Agency Head can authenticate Supervisor EOD task findings.');
    }
    const cleanRem = String(managerRemarks || '').trim().slice(0, 300) || 'Authenticated by Manager and appended to EOD report.';
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.dailySurpriseChecks || []).find((r) => r.check_id === checkId);
      if (!rec) throw new Error('Surprise / IT / CCTV task record not found.');
      if (!rec.submitted_at) throw new Error('Supervisor must report completion by EOD before Manager authentication.');
      rec.status = 'MANAGER_AUTHENTICATED';
      rec.manager_authenticated_by = user.user_id;
      rec.manager_authenticated_name = user.full_name;
      rec.manager_authenticated_at = nowIso;
      rec.manager_auth_remarks = cleanRem;
      appendDemoAudit(db, user, 'SURPRISE_CHECK_MANAGER_AUTH', { check_id: checkId, domain: rec.target_domain, check_code: rec.selected_check_code });
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase
      .from('daily_surprise_checks')
      .update({
        status: 'MANAGER_AUTHENTICATED',
        manager_authenticated_by: user.user_id,
        manager_authenticated_name: user.full_name,
        manager_authenticated_at: nowIso,
        manager_auth_remarks: cleanRem,
      })
      .eq('check_id', checkId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'SURPRISE_CHECK_MANAGER_AUTH', { check_id: checkId });
    return data;
  },

  async acknowledgeSurpriseCheckOic(checkId, oicReviewRemarks = '') {
    const user = await this.getCurrentUser();
    if (!user || !userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('RBAC Violation: Only Agency Head can acknowledge surprise check EOD reports.');
    }
    const cleanRem = String(oicReviewRemarks || '').trim().slice(0, 300) || 'Reviewed & recorded by Agency Head.';
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.dailySurpriseChecks || []).find((r) => r.check_id === checkId);
      if (!rec) throw new Error('Surprise check record not found.');
      rec.status = 'REVIEWED_HEAD';
      rec.head_reviewed_by = user.user_id;
      rec.head_reviewed_name = user.full_name;
      rec.head_reviewed_at = nowIso;
      rec.head_review_remarks = cleanRem;
      appendDemoAudit(db, user, 'SURPRISE_CHECK_REVIEWED_HEAD', { check_id: checkId, domain: rec.target_domain });
      saveDb(db);
      return rec;
    }
    const { data, error } = await supabase
      .from('daily_surprise_checks')
      .update({
        status: 'REVIEWED_HEAD',
        head_reviewed_by: user.user_id,
        head_reviewed_name: user.full_name,
        head_reviewed_at: nowIso,
        head_review_remarks: cleanRem,
      })
      .eq('check_id', checkId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'SURPRISE_CHECK_REVIEWED_HEAD', { check_id: checkId });
    return data;
  },

  async listEmployeeTrainingRecords() {
    const user = await this.getCurrentUser();
    if (!user || !userHasRole(user, ['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'])) {
      throw new Error('Unauthorized: Insufficient privileges for Employee Training Register.');
    }
    if (IS_DEMO_MODE) {
      const db = loadDb();
      return [...(db.employeeTrainingRecords || [])].sort((a, b) =>
        String(b.training_date || '').localeCompare(String(a.training_date || ''))
      );
    }
    const { data, error } = await supabase
      .from('employee_training_records')
      .select('*')
      .order('training_date', { ascending: false })
      .limit(200);
    if (error) {
      if (String(error.message || '').includes('employee_training_records') || error.code === '42P01') return [];
      throw error;
    }
    return data || [];
  },

  async addEmployeeTrainingRecord(payload) {
    const user = await this.getCurrentUser();
    if (!user || !userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('RBAC Violation: Only Manager or Agency Head can record employee training sessions.');
    }
    const cleanDate = assertStrictIsoDate(payload?.training_date, 'Training Date');
    const cleanType = String(payload?.training_type || 'SAFETY_LEAKAGE').trim();
    if (!EMPLOYEE_TRAINING_TYPES[cleanType]) {
      throw new Error('Select a valid employee training category.');
    }
    const cleanTopic = String(payload?.training_topic || '').trim().slice(0, 180);
    if (cleanTopic.length < 4) throw new Error('Enter training topic (at least 4 characters).');
    const cleanTrainer = String(payload?.trainer_name || user.full_name).trim().slice(0, 120);
    if (cleanTrainer.length < 2) throw new Error('Trainer name is required.');
    const durationMins = toNonNegInt(payload?.duration_mins ?? 30, 'Duration (mins)', 480);
    if (durationMins < 5) throw new Error('Duration must be at least 5 minutes.');
    const attendeeIds = Array.isArray(payload?.attendee_ids) ? payload.attendee_ids.filter(Boolean).map(String) : [];
    const attendeeNames = Array.isArray(payload?.attendee_names) ? payload.attendee_names.filter(Boolean).map(String) : [];
    if (!attendeeIds.length || !attendeeNames.length) {
      throw new Error('Select at least 1 employee attendee.');
    }
    const cleanRemarks = String(payload?.remarks || '').trim().slice(0, 400);
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.employeeTrainingRecords)) db.employeeTrainingRecords = [];
      const rec = {
        record_id: `etr-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        training_date: cleanDate,
        training_type: cleanType,
        training_topic: cleanTopic,
        trainer_name: cleanTrainer,
        duration_mins: durationMins,
        attendee_ids: attendeeIds,
        attendee_names: attendeeNames,
        attendee_count: attendeeNames.length,
        remarks: cleanRemarks,
        reported_by: user.user_id,
        reported_by_name: user.full_name,
        reported_to_head_at: nowIso,
        head_acknowledged_by: null,
        head_acknowledged_name: null,
        head_acknowledged_at: null,
        head_remarks: '',
      };
      db.employeeTrainingRecords.unshift(rec);
      appendDemoAudit(db, user, 'EMPLOYEE_TRAINING_REPORTED_HEAD', {
        training_date: cleanDate,
        topic: cleanTopic,
        attendees: attendeeNames.length,
      });
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase
      .from('employee_training_records')
      .insert({
        training_date: cleanDate,
        training_type: cleanType,
        training_topic: cleanTopic,
        trainer_name: cleanTrainer,
        duration_mins: durationMins,
        attendee_ids: attendeeIds,
        attendee_names: attendeeNames,
        attendee_count: attendeeNames.length,
        remarks: cleanRemarks,
        reported_by: user.user_id,
        reported_by_name: user.full_name,
        reported_to_head_at: nowIso,
      })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'EMPLOYEE_TRAINING_REPORTED_HEAD', { training_date: cleanDate, topic: cleanTopic, attendees: attendeeNames.length });
    return data;
  },

  async acknowledgeEmployeeTrainingOic(recordId, oicRemarks = '') {
    const user = await this.getCurrentUser();
    if (!user || !userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('RBAC Violation: Only Agency Head can acknowledge employee training reports.');
    }
    const cleanRemarks = String(oicRemarks || '').trim().slice(0, 300) || 'Acknowledged by Agency Head.';
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.employeeTrainingRecords || []).find((r) => r.record_id === recordId);
      if (!rec) throw new Error('Employee training record not found.');
      rec.head_acknowledged_by = user.user_id;
      rec.head_acknowledged_name = user.full_name;
      rec.head_acknowledged_at = nowIso;
      rec.head_remarks = cleanRemarks;
      appendDemoAudit(db, user, 'EMPLOYEE_TRAINING_ACK_HEAD', { record_id: recordId, topic: rec.training_topic });
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase
      .from('employee_training_records')
      .update({
        head_acknowledged_by: user.user_id,
        head_acknowledged_name: user.full_name,
        head_acknowledged_at: nowIso,
        head_remarks: cleanRemarks,
      })
      .eq('record_id', recordId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'EMPLOYEE_TRAINING_ACK_HEAD', { record_id: recordId });
    return data;
  },

  async switchLinkedAccount(targetUserId) {
    assertNoConfigError();
    const cur = await this.getCurrentUser();
    if (!cur) throw new Error('Authentication required.');
    if (!IS_DEMO_MODE) {
      throw new Error('Linked account switching uses Demo Sandbox or linked session credentials.');
    }
    const db = loadDb();
    const target = (db.staff || []).find((s) => s.user_id === targetUserId);
    if (!target || !target.is_active || target.account_locked_at) {
      throw new Error('Linked account is inactive or unavailable.');
    }
    if (
      target.mobile_no !== cur.mobile_no ||
      !['SUPERADMIN', 'AGENCY_HEAD'].includes(cur.role) ||
      !['SUPERADMIN', 'AGENCY_HEAD'].includes(target.role)
    ) {
      throw new Error('Access Denied: Only separate Platform Admin and Agency Head accounts sharing the same verified mobile may switch.');
    }
    areasMod.clearActiveViewRole?.();
    setDemoSessionMeta(target.user_id);
    appendDemoAudit(db, cur, 'LINKED_ACCOUNT_SWITCHED', {
      from_user_id: cur.user_id,
      from_role: cur.role,
      to_user_id: target.user_id,
      to_role: target.role,
      shared_mobile: cur.mobile_no,
    });
    saveDb(db);
    return getDemoSessionUser();
  },

  async resolveNewStaffOicApproval(targetUserId, decision = 'APPROVE', remarks = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    if (!user || !userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('RBAC Violation: Only Agency Head or System Admin can approve onboarded staff.');
    }
    const cleanDec = String(decision || 'APPROVE').toUpperCase() === 'REJECT' ? 'REJECTED' : 'APPROVED';
    const cleanRem = String(remarks || '').trim().slice(0, 300) || (cleanDec === 'APPROVED' ? 'Approved by Agency Head within 2-day SLA.' : 'Rejected by Agency Head.');
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const target = (db.staff || []).find((s) => s.user_id === targetUserId);
      if (!target) throw new Error('Staff record not found.');
      target.head_approval_status = cleanDec;
      target.head_approved_by = user.user_id;
      target.head_approved_name = user.full_name;
      target.head_approved_at = nowIso;
      target.head_approval_remarks = cleanRem;
      if (cleanDec === 'REJECTED') {
        target.is_active = false;
        target.archive_reason = cleanRem;
      }
      appendDemoAudit(db, user, 'NEW_STAFF_HEAD_DECISION', {
        target_user_id: targetUserId,
        target_name: target.full_name,
        decision: cleanDec,
        remarks: cleanRem,
      });
      saveDb(db);
      return sanitizeStaffRecord(target);
    }

    const patch = {
      head_approval_status: cleanDec,
      head_approved_by: user.user_id,
      head_approved_at: nowIso,
      ...(cleanDec === 'REJECTED' ? { is_active: false, archive_reason: cleanRem } : {}),
    };
    const { data, error } = await supabase.from('staff_profiles').update(patch).eq('user_id', targetUserId).select().single();
    if (error) throw error;
    await insertLiveAudit(user, 'NEW_STAFF_HEAD_DECISION', { target_user_id: targetUserId, decision: cleanDec, remarks: cleanRem });
    return sanitizeStaffRecord(data);
  },

  async assignDailyRoleOverride(targetUserId, roleForToday, remarks = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['OPS_MANAGER', 'SHIFT_SUPERVISOR', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('RBAC Violation: Only Manager, Supervisor, or Agency Head can assign daily/secondary department cover.');
    }
    const cleanRole = String(roleForToday || '').trim();
    const SUP_COVER_ROLES = ['SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'BILLING_CLERK', 'ACCOUNTS', 'DRIVER', 'CO_DRIVER', 'MECHANIC'];
    const OPS_COVER_ROLES = ['OPS_MANAGER', ...SUP_COVER_ROLES];
    if (!ROLE_META[cleanRole] || !OPS_COVER_ROLES.includes(cleanRole)) {
      throw new Error('Daily secondary coverage may only assign department roles (Manager, Supervisor, Accounts, Billing, Godown, Driver/Delivery/Mechanic).');
    }
    if (!userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) && userHasRole(user, ['SHIFT_SUPERVISOR']) && !SUP_COVER_ROLES.includes(cleanRole)) {
      throw new Error('Supervisor can assign secondary cover for operational departments (Supervisor, Accounts, Billing, Godown, Driver/Delivery/Mechanic).');
    }
    const today = getIstToday();
    const cleanRem = String(remarks || '').trim().slice(0, 240);

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const target = (db.staff || []).find((s) => s.user_id === targetUserId && s.is_active);
      if (!target) throw new Error('Active staff member not found.');
      if (['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD'].includes(target.role)) {
        throw new Error('Cannot reassign daily operational role for leadership/Agency Head accounts.');
      }
      const payRole = getUserPayRole(target);
      const nextActive = Array.from(new Set([payRole, cleanRole]));
      target.daily_role_override_date = today;
      target.daily_role_override_role = cleanRole;
      target.active_roles = nextActive;
      appendDemoAudit(db, user, 'DAILY_ROLE_CHANGED', {
        target_user_id: targetUserId,
        target_name: target.full_name,
        pay_role: payRole,
        role_for_today: cleanRole,
        date: today,
        remarks: cleanRem,
      });
      saveDb(db);
      return sanitizeStaffRecord(target);
    }

    const { data: rpcData, error: rpcErr } = await supabase.rpc('assign_daily_role_override', {
      p_target_user_id: targetUserId,
      p_role_for_today: cleanRole,
      p_remarks: cleanRem,
    });
    if (!rpcErr && rpcData) {
      return sanitizeStaffRecord(rpcData);
    }
    if (rpcErr && !String(rpcErr.code || '').startsWith('42883') && !String(rpcErr.message || '').includes('does not exist')) {
      throw rpcErr;
    }

    const { data: target, error: fErr } = await supabase.from('staff_profiles').select('*').eq('user_id', targetUserId).single();
    if (fErr || !target) throw new Error('Staff not found.');
    const payRole = getUserPayRole(target);
    const nextActive = Array.from(new Set([payRole, cleanRole]));
    const { data, error } = await supabase
      .from('staff_profiles')
      .update({
        daily_role_override_date: today,
        daily_role_override_role: cleanRole,
        active_roles: nextActive,
      })
      .eq('user_id', targetUserId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'DAILY_ROLE_CHANGED', { target_user_id: targetUserId, role_for_today: cleanRole, date: today, remarks: cleanRem });
    return sanitizeStaffRecord(data);
  },

  async recommendFullAttendanceOverride(monthKey, targetUserId, rationale) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Manager or Agency Head can recommend month-end Full Attendance override.');
    }
    const mk = String(monthKey || getIstToday().slice(0, 7)).slice(0, 7);
    const cleanRationale = String(rationale || '').trim().slice(0, 300);
    if (cleanRationale.length < 5) {
      throw new Error('Enter a short rationale (e.g. "Multiple overtimes") of at least 5 characters.');
    }
    const nowIso = new Date().toISOString();
    const recPayload = {
      month_key: mk,
      user_id: targetUserId,
      rationale: cleanRationale,
      status: 'RECOMMENDED_BY_MANAGER',
      recommended_by: user.user_id,
      recommended_by_name: user.full_name,
      recommended_at: nowIso,
      head_by_name: null,
      head_at: null,
      head_remarks: '',
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!db.lateOverrides || typeof db.lateOverrides !== 'object') db.lateOverrides = {};
      db.lateOverrides[`${mk}:${targetUserId}`] = recPayload;
      appendDemoAudit(db, user, 'LATE_OVERRIDE_RECOMMENDED', { month_key: mk, target_user_id: targetUserId, rationale: cleanRationale });
      saveDb(db);
      return recPayload;
    }

    const { data: existing } = await supabase
      .from('monthly_attendance_signoffs')
      .select('late_override_recommendations_json')
      .eq('month_key', mk)
      .maybeSingle();
    const nextMap = { ...(existing?.late_override_recommendations_json || {}), [targetUserId]: recPayload };
    const { error } = await supabase
      .from('monthly_attendance_signoffs')
      .upsert({ month_key: mk, late_override_recommendations_json: nextMap }, { onConflict: 'month_key' });
    if (error) throw error;
    await insertLiveAudit(user, 'LATE_OVERRIDE_RECOMMENDED', { month_key: mk, target_user_id: targetUserId, rationale: cleanRationale });
    return recPayload;
  },

  async resolveFullAttendanceOverrideOic(monthKey, targetUserId, decision = 'APPROVE', oicRemarks = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('RBAC Violation: Only Agency Head can approve or decline Full Attendance overrides.');
    }
    const mk = String(monthKey || getIstToday().slice(0, 7)).slice(0, 7);
    const nextStatus = String(decision || 'APPROVE').toUpperCase() === 'DECLINE' ? 'DECLINED_BY_HEAD' : 'APPROVED_BY_HEAD';
    const cleanRem = String(oicRemarks || '').trim().slice(0, 240) || (nextStatus === 'APPROVED_BY_HEAD' ? 'Approved full attendance based on Manager rationale.' : '3-late penalty retained.');
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!db.lateOverrides || typeof db.lateOverrides !== 'object') db.lateOverrides = {};
      const key = `${mk}:${targetUserId}`;
      const existing = db.lateOverrides[key] || { month_key: mk, user_id: targetUserId, rationale: '' };
      db.lateOverrides[key] = {
        ...existing,
        status: nextStatus,
        head_by: user.user_id,
        head_by_name: user.full_name,
        head_at: nowIso,
        head_remarks: cleanRem,
      };
      appendDemoAudit(db, user, 'LATE_OVERRIDE_HEAD_DECISION', { month_key: mk, target_user_id: targetUserId, decision: nextStatus });
      saveDb(db);
      return db.lateOverrides[key];
    }

    const { data: msRow } = await supabase
      .from('monthly_attendance_signoffs')
      .select('late_override_recommendations_json')
      .eq('month_key', mk)
      .maybeSingle();
    const map = { ...(msRow?.late_override_recommendations_json || {}) };
    map[targetUserId] = {
      ...(map[targetUserId] || { month_key: mk, user_id: targetUserId, rationale: '' }),
      status: nextStatus,
      head_by: user.user_id,
      head_by_name: user.full_name,
      head_at: nowIso,
      head_remarks: cleanRem,
    };
    const { error } = await supabase
      .from('monthly_attendance_signoffs')
      .upsert({ month_key: mk, late_override_recommendations_json: map }, { onConflict: 'month_key' });
    if (error) throw error;
    await insertLiveAudit(user, 'LATE_OVERRIDE_HEAD_DECISION', { month_key: mk, target_user_id: targetUserId, decision: nextStatus });
    return map[targetUserId];
  },

  // ---------------------------------------------------------------------------
  // SUPERVISOR IT SECURITY & LEAST-PRIVILEGE PROFILE ENDORSEMENT LOGS
  // ---------------------------------------------------------------------------
  async listItSecurityLogs() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (IS_DEMO_MODE) {
      const db = loadDb();
      return [...(db.itSecurityLogs || [])].sort((a, b) => String(b.endorsed_at || b.log_date).localeCompare(String(a.endorsed_at || a.log_date)));
    }
    const { data, error } = await supabase
      .from('it_security_logs')
      .select('*')
      .order('endorsed_at', { ascending: false })
      .limit(120);
    if (error) throw error;
    return data || [];
  },

  async logItSecurityCheck(payload = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Supervisor, Manager, or Agency Head can endorse IT Security & Computer Log checks.');
    }
    const logDate = assertStrictIsoDate(payload.log_date || getIstToday(), 'Check Date');
    const logType = String(payload.log_type || 'COMPUTER_LOG_AUDIT').trim().toUpperCase();
    const validTypes = Object.keys(IT_SECURITY_LOG_TYPES || {});
    if (validTypes.length && !validTypes.includes(logType)) {
      throw new Error('Invalid IT Security check type.');
    }
    const workstation = String(payload.workstation_name || '').trim().slice(0, 120);
    const profileAcc = String(payload.profile_or_account || '').trim().slice(0, 120);
    const summary = String(payload.summary || '').trim().slice(0, 320);
    const findings = String(payload.findings || '').trim().slice(0, 320);
    if (workstation.length < 3) throw new Error('Enter workstation / terminal name (e.g. Billing Counter PC #1).');
    if (summary.length < 6) throw new Error('Enter IT security verification summary (>= 6 chars).');
    const lowerPrivVerified = payload.lower_priv_verified !== false;
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.itSecurityLogs)) db.itSecurityLogs = [];
      const rec = {
        log_id: `itsec-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        log_date: logDate,
        log_type: logType,
        workstation_name: workstation,
        profile_or_account: profileAcc || 'Standard Low-Privilege User',
        summary,
        findings: findings || 'Verified compliant.',
        lower_priv_verified: lowerPrivVerified,
        endorsed_by: user.user_id,
        endorsed_by_name: user.full_name,
        endorsed_by_role: user.role,
        endorsed_at: nowIso,
        head_reviewed_by: null,
        head_reviewed_name: null,
        head_reviewed_at: null,
        head_remarks: '',
      };
      db.itSecurityLogs.unshift(rec);
      appendDemoAudit(db, user, 'IT_SECURITY_CHECK_ENDORSED', {
        log_id: rec.log_id,
        log_type: rec.log_type,
        workstation: rec.workstation_name,
        lower_priv_verified: rec.lower_priv_verified,
      });
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase
      .from('it_security_logs')
      .insert({
        log_date: logDate,
        log_type: logType,
        workstation_name: workstation,
        profile_or_account: profileAcc || 'Standard Low-Privilege User',
        summary,
        findings: findings || 'Verified compliant.',
        lower_priv_verified: lowerPrivVerified,
        endorsed_by: user.user_id,
        endorsed_by_name: user.full_name,
        endorsed_by_role: user.role,
        endorsed_at: nowIso,
      })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'IT_SECURITY_CHECK_ENDORSED', {
      log_id: data.log_id,
      log_type: data.log_type,
      workstation: data.workstation_name,
      lower_priv_verified: data.lower_priv_verified,
    });
    return data;
  },

  async acknowledgeItSecurityOic(logId, oicRemarks = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('RBAC Violation: Only Agency Head can acknowledge IT Security & Computer Log records.');
    }
    const cleanRem = String(oicRemarks || '').trim().slice(0, 240) || 'Noted & recorded for IOCL IT Audit compliance.';
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const row = (db.itSecurityLogs || []).find((x) => x.log_id === logId);
      if (!row) throw new Error('IT Security log record not found.');
      row.head_reviewed_by = user.user_id;
      row.head_reviewed_name = user.full_name;
      row.head_reviewed_at = nowIso;
      row.head_remarks = cleanRem;
      appendDemoAudit(db, user, 'IT_SECURITY_CHECK_HEAD_ACK', { log_id: logId });
      saveDb(db);
      return row;
    }

    const { data, error } = await supabase
      .from('it_security_logs')
      .update({
        head_reviewed_by: user.user_id,
        head_reviewed_name: user.full_name,
        head_reviewed_at: nowIso,
        head_remarks: cleanRem,
      })
      .eq('log_id', logId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'IT_SECURITY_CHECK_HEAD_ACK', { log_id: logId });
    return data;
  },

  // ---------------------------------------------------------------------------
  // EOD SUMMARY STACK ARCHIVE (PC SAVE, EMAIL DISPATCH & WEEKLY EXTERNAL HDD)
  // ---------------------------------------------------------------------------
  async getEodStackBundle(targetDate = getIstToday()) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (!userHasRole(user, ['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'])) {
      throw new Error('RBAC Violation: Role is not authorized to view the full 6-Doc EOD Stack.');
    }
    const cleanDate = assertStrictIsoDate(String(targetDate || getIstToday()).slice(0, 10), 'EOD Stack Date');
    const [config, trips, stockEntries, dss, eodSignoff, checklists, surpriseChecksState, directives, tasks, outcampusRec] =
      await Promise.all([
        this.getConfig(user),
        this.listTrips({ fromDate: cleanDate, toDate: cleanDate }),
        this.listStockEntries(cleanDate),
        this.getDss(cleanDate).catch(() => null),
        this.getEodSignoff(cleanDate).catch(() => null),
        this.listGodownChecklists().catch(() => []),
        this.listSurpriseChecks().catch(() => ({ records: [] })),
        this.listDirectives().catch(() => []),
        this.listTasks().catch(() => []),
        this.getOutcampusPending(cleanDate).catch(() => null),
      ]);
    return {
      date: cleanDate,
      config,
      trips: trips || [],
      stockEntries: stockEntries || [],
      dss: dss || null,
      eodSignoff: eodSignoff || null,
      checklists: checklists || [],
      surpriseChecks: surpriseChecksState?.records || [],
      directives: directives || [],
      tasks: tasks || [],
      outcampusRec: outcampusRec || null,
    };
  },

  async listEodArchiveStatus(callerUser = null) {
    assertNoConfigError();
    const user = callerUser || (await this.getCurrentUser());
    await assertOperationalReady(user);
    if (!userHasRole(user, ['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'])) {
      throw new Error('RBAC Violation: Role is not authorized to inspect EOD Archive monitoring.');
    }
    let records = [];
    if (IS_DEMO_MODE) {
      const db = loadDb();
      records = [...(db.eodArchiveConfirmations || [])].sort((a, b) =>
        String(b.archive_date || '').localeCompare(String(a.archive_date || ''))
      );
    } else {
      const { data, error } = await supabase
        .from('eod_archive_confirmations')
        .select('*')
        .order('archive_date', { ascending: false })
        .limit(60);
      if (error) throw error;
      records = data || [];
    }

    const today = getIstToday();
    const prevDayDate = getIstDateOffset(-1);
    const todayRecord = records.find((r) => String(r.archive_date || '').slice(0, 10) === today) || null;
    const prevDayRecord = records.find((r) => String(r.archive_date || '').slice(0, 10) === prevDayDate) || null;
    const todayPcSaved = Boolean(todayRecord?.saved_to_pc);
    const todayEmailSent = Boolean(todayRecord?.email_sent);
    const todayManagerStatus = todayRecord?.manager_status || 'UNCONFIRMED';
    const prevDayPcSaved = Boolean(prevDayRecord?.saved_to_pc);
    const pendingManagerReviewCount = records.filter((r) => r.saved_to_pc && r.manager_status === 'PENDING_REVIEW').length;
    const flaggedCount = records.filter((r) => r.manager_status === 'FLAGGED').length;

    const currentWeekKey = getIstWeekKey(today);
    const lastHddSync = records.find((r) => r.weekly_hdd_synced) || null;
    const daysSinceLastHddSync = lastHddSync
      ? (() => {
          const diff = daysUntil(String(lastHddSync.archive_date || '').slice(0, 10));
          return diff === null ? 999 : Math.max(0, -diff);
        })()
      : null;
    const weeklyHddOverdue = !lastHddSync || daysSinceLastHddSync > 7;
    const weeklyHddCurrent = Boolean(
      lastHddSync && (lastHddSync.hdd_week_key === currentWeekKey || daysSinceLastHddSync <= 7)
    );
    const weeklyHddDueSoon =
      !weeklyHddOverdue && Boolean(lastHddSync && daysSinceLastHddSync >= 6 && lastHddSync.hdd_week_key !== currentWeekKey);

    return {
      records,
      today,
      todayRecord,
      todayPcSaved,
      todayEmailSent,
      todayManagerStatus,
      prevDayDate,
      prevDayPcSaved,
      pendingManagerReviewCount,
      flaggedCount,
      currentWeekKey,
      lastHddSync,
      daysSinceLastHddSync,
      weeklyHddCurrent,
      weeklyHddOverdue,
      weeklyHddDueSoon,
      lastHddDriveLabel: lastHddSync?.hdd_drive_label || '',
    };
  },

  async confirmEodStackArchive(payload = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'SUPERADMIN'])) {
      throw new Error('RBAC Violation: Only Supervisor or Manager can confirm EOD Stack PC Save & Backup.');
    }
    const previewedAtRaw = String(payload.previewed_at || '').trim();
    if (!previewedAtRaw || Number.isNaN(Date.parse(previewedAtRaw))) {
      throw new Error('Preview the entire 6-Doc EOD Stack first before confirming PC save.');
    }
    if (payload.saved_to_pc !== true) {
      throw new Error('Confirm that today’s 6-Doc EOD Stack has been saved onto the Agency PC.');
    }
    const archiveDate = assertStrictIsoDate(payload.archive_date || getIstToday(), 'Archive Date');
    const pcPath = String(payload.pc_folder_path || '').replace(/[<>]/g, '').trim().slice(0, 260);
    if (pcPath.length < 3) {
      throw new Error('Enter the Agency PC folder / file path where the EOD Stack was saved.');
    }
    const emailSent = Boolean(payload.email_sent);
    const emailMethod = String(payload.email_method || (emailSent ? 'EML_ATTACHMENT' : 'NONE')).trim().toUpperCase();
    const validMethods = ['NONE', 'EML_ATTACHMENT', 'MAILTO_APP', 'WEBMAIL_COPY'];
    if (!validMethods.includes(emailMethod)) {
      throw new Error('Invalid EOD email dispatch method.');
    }
    const emailRecipients = String(payload.email_recipients || '').replace(/[<>]/g, '').trim().slice(0, 320);
    if (emailSent && emailRecipients.length < 5) {
      throw new Error('Enter recipient email address(es) for the dispatched EOD Stack email.');
    }
    const weeklyHddSynced = Boolean(payload.weekly_hdd_synced);
    const hddDriveLabel = String(payload.hdd_drive_label || '').replace(/[<>]/g, '').trim().slice(0, 120);
    if (weeklyHddSynced && hddDriveLabel.length < 2) {
      throw new Error('Enter the External HDD Drive Label / Serial (e.g. VITARAN-EXT-HDD-01) when confirming weekly backup.');
    }
    const supervisorRemarks = String(payload.supervisor_remarks || '').replace(/[<>]/g, '').trim().slice(0, 320);
    const docsReadyCount = Math.max(0, Math.min(6, Number(payload.docs_ready_count || 0)));
    const stackHash = String(payload.stack_snapshot_hash || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
    const nowIso = new Date().toISOString();
    const weekKey = weeklyHddSynced ? getIstWeekKey(archiveDate) : '';

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.eodArchiveConfirmations)) db.eodArchiveConfirmations = [];
      const existingIdx = db.eodArchiveConfirmations.findIndex((x) => String(x.archive_date).slice(0, 10) === archiveDate);
      const rec = {
        archive_id: existingIdx >= 0 ? db.eodArchiveConfirmations[existingIdx].archive_id : `eodarch-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        archive_date: archiveDate,
        previewed_at: previewedAtRaw,
        saved_to_pc: true,
        pc_folder_path: pcPath,
        email_sent: emailSent,
        email_recipients: emailRecipients,
        email_method: emailSent ? (emailMethod === 'NONE' ? 'EML_ATTACHMENT' : emailMethod) : 'NONE',
        docs_ready_count: docsReadyCount,
        stack_snapshot_hash: stackHash || (await sha256Hex(`${archiveDate}:${pcPath}:${nowIso}`)).slice(0, 24),
        weekly_hdd_synced: weeklyHddSynced,
        hdd_week_key: weekKey,
        hdd_drive_label: weeklyHddSynced ? hddDriveLabel : '',
        hdd_synced_at: weeklyHddSynced ? nowIso : null,
        supervisor_remarks: supervisorRemarks,
        confirmed_by: user.user_id,
        confirmed_by_name: user.full_name,
        confirmed_by_role: user.role,
        confirmed_at: nowIso,
        manager_status: 'PENDING_REVIEW',
        manager_verified_by: null,
        manager_verified_name: null,
        manager_verified_at: null,
        manager_remarks: '',
      };
      if (existingIdx >= 0) db.eodArchiveConfirmations[existingIdx] = rec;
      else db.eodArchiveConfirmations.unshift(rec);
      appendDemoAudit(db, user, 'EOD_STACK_ARCHIVE_CONFIRMED', {
        archive_id: rec.archive_id,
        archive_date: archiveDate,
        saved_to_pc: true,
        email_sent: emailSent,
        email_method: rec.email_method,
        weekly_hdd_synced: weeklyHddSynced,
        hdd_week_key: weekKey,
      });
      saveDb(db);
      return rec;
    }

    const rowPayload = {
      archive_date: archiveDate,
      previewed_at: previewedAtRaw,
      saved_to_pc: true,
      pc_folder_path: pcPath,
      email_sent: emailSent,
      email_recipients: emailRecipients,
      email_method: emailSent ? (emailMethod === 'NONE' ? 'EML_ATTACHMENT' : emailMethod) : 'NONE',
      docs_ready_count: docsReadyCount,
      stack_snapshot_hash: stackHash || (await sha256Hex(`${archiveDate}:${pcPath}:${nowIso}`)).slice(0, 24),
      weekly_hdd_synced: weeklyHddSynced,
      hdd_week_key: weekKey,
      hdd_drive_label: weeklyHddSynced ? hddDriveLabel : '',
      hdd_synced_at: weeklyHddSynced ? nowIso : null,
      supervisor_remarks: supervisorRemarks,
      confirmed_by: user.user_id,
      confirmed_by_name: user.full_name,
      confirmed_by_role: user.role,
      confirmed_at: nowIso,
      manager_status: 'PENDING_REVIEW',
      manager_verified_by: null,
      manager_verified_name: null,
      manager_verified_at: null,
      manager_remarks: '',
    };
    const { data, error } = await supabase
      .from('eod_archive_confirmations')
      .upsert(rowPayload, { onConflict: 'archive_date' })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'EOD_STACK_ARCHIVE_CONFIRMED', {
      archive_id: data?.archive_id,
      archive_date: archiveDate,
      saved_to_pc: true,
      email_sent: emailSent,
      email_method: rowPayload.email_method,
      weekly_hdd_synced: weeklyHddSynced,
      hdd_week_key: weekKey,
    });
    return data;
  },

  async reviewEodStackArchive(archiveId, { action = 'VERIFY', remarks = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('RBAC Violation: Only Manager or Agency Head can verify or flag EOD Stack archives.');
    }
    const cleanId = String(archiveId || '').trim();
    if (!cleanId) throw new Error('Archive record ID is required.');
    const cleanAction = String(action || 'VERIFY').trim().toUpperCase();
    if (!['VERIFY', 'FLAG'].includes(cleanAction)) {
      throw new Error('Invalid review action. Use VERIFY or FLAG.');
    }
    const cleanRemarks = String(remarks || '').replace(/[<>]/g, '').trim().slice(0, 320);
    if (cleanAction === 'FLAG' && cleanRemarks.length < 4) {
      throw new Error('Enter a reason (>= 4 characters) when flagging an EOD archive record.');
    }
    const nextStatus = cleanAction === 'VERIFY' ? 'VERIFIED' : 'FLAGGED';
    const finalRemarks = cleanRemarks || (cleanAction === 'VERIFY' ? 'Verified PC Save & backup compliance.' : cleanRemarks);
    const nowIso = new Date().toISOString();
    const auditAction = cleanAction === 'VERIFY' ? 'EOD_STACK_ARCHIVE_MANAGER_VERIFIED' : 'EOD_STACK_ARCHIVE_MANAGER_FLAGGED';

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const row = (db.eodArchiveConfirmations || []).find((x) => x.archive_id === cleanId);
      if (!row) throw new Error('EOD Archive confirmation record not found.');
      row.manager_status = nextStatus;
      row.manager_verified_by = user.user_id;
      row.manager_verified_name = user.full_name;
      row.manager_verified_at = nowIso;
      row.manager_remarks = finalRemarks;
      appendDemoAudit(db, user, auditAction, {
        archive_id: cleanId,
        archive_date: row.archive_date,
        manager_status: nextStatus,
      });
      saveDb(db);
      return row;
    }

    const { data, error } = await supabase
      .from('eod_archive_confirmations')
      .update({
        manager_status: nextStatus,
        manager_verified_by: user.user_id,
        manager_verified_name: user.full_name,
        manager_verified_at: nowIso,
        manager_remarks: finalRemarks,
      })
      .eq('archive_id', cleanId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, auditAction, {
      archive_id: cleanId,
      archive_date: data?.archive_date,
      manager_status: nextStatus,
    });
    return data;
  },

  // ---------------------------------------------------------------------------
  // MANAGER REPORT SNOOZE / EXEMPTION -> Agency Head APPROVAL & FIELD OFFICER PACK
  // ---------------------------------------------------------------------------
  async listReportSnoozes() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    if (IS_DEMO_MODE) {
      const db = loadDb();
      return [...(db.reportSnoozeRequests || [])].sort((a, b) => String(b.requested_at || b.target_date).localeCompare(String(a.requested_at || a.target_date)));
    }
    const { data, error } = await supabase
      .from('report_snooze_requests')
      .select('*')
      .order('requested_at', { ascending: false })
      .limit(120);
    if (error) throw error;
    return data || [];
  },

  async requestReportSnooze({ report_type = 'MORNING', target_date, reason = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Manager or Agency Head can request report snooze / exemption.');
    }
    const rType = ['MORNING', 'EVENING', 'DSS', 'ATTENDANCE', 'OTHER'].includes(String(report_type || '').toUpperCase())
      ? String(report_type).toUpperCase()
      : 'MORNING';
    const tDate = assertStrictIsoDate(target_date || getIstToday(), 'Report Date');
    const cleanReason = String(reason || '').trim().slice(0, 320);
    if (cleanReason.length < 8) {
      throw new Error('Provide clear justification (>= 8 chars) for snoozing / waiving this report.');
    }
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.reportSnoozeRequests)) db.reportSnoozeRequests = [];
      const rec = {
        snooze_id: `rsn-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        report_type: rType,
        target_date: tDate,
        reason: cleanReason,
        status: 'PENDING_HEAD',
        requested_by: user.user_id,
        requested_by_name: user.full_name,
        requested_at: nowIso,
        head_by: null,
        head_by_name: null,
        head_at: null,
        head_remarks: '',
      };
      db.reportSnoozeRequests.unshift(rec);
      appendDemoAudit(db, user, 'REPORT_SNOOZE_REQUESTED', { report_type: rType, target_date: tDate, reason: cleanReason });
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase
      .from('report_snooze_requests')
      .insert({
        report_type: rType,
        target_date: tDate,
        reason: cleanReason,
        status: 'PENDING_HEAD',
        requested_by: user.user_id,
        requested_by_name: user.full_name,
        requested_at: nowIso,
      })
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'REPORT_SNOOZE_REQUESTED', { report_type: rType, target_date: tDate, reason: cleanReason });
    return data;
  },

  async resolveReportSnoozeOic(snoozeId, decision = 'APPROVE', oicRemarks = '') {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('RBAC Violation: Only Agency Head can approve or decline report exemptions.');
    }
    const act = String(decision || 'APPROVE').toUpperCase() === 'DECLINE' ? 'DECLINED_BY_HEAD' : 'APPROVED_BY_HEAD';
    const cleanRem = String(oicRemarks || '').trim().slice(0, 300);
    if (cleanRem.length < 4) {
      throw new Error('Agency Head must record a brief remark (>= 4 chars) for the Field Officer Inspection trail.');
    }
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.reportSnoozeRequests || []).find((x) => x.snooze_id === snoozeId);
      if (!rec) throw new Error('Report snooze request not found.');
      rec.status = act;
      rec.head_by = user.user_id;
      rec.head_by_name = user.full_name;
      rec.head_at = nowIso;
      rec.head_remarks = cleanRem;
      appendDemoAudit(db, user, 'REPORT_SNOOZE_HEAD_DECISION', {
        snooze_id: snoozeId,
        report_type: rec.report_type,
        target_date: rec.target_date,
        decision: act,
        head_remarks: cleanRem,
      });
      saveDb(db);
      return rec;
    }

    const { data, error } = await supabase
      .from('report_snooze_requests')
      .update({
        status: act,
        head_by: user.user_id,
        head_by_name: user.full_name,
        head_at: nowIso,
        head_remarks: cleanRem,
      })
      .eq('snooze_id', snoozeId)
      .select()
      .single();
    if (error) throw error;
    await insertLiveAudit(user, 'REPORT_SNOOZE_HEAD_DECISION', {
      snooze_id: snoozeId,
      report_type: data.report_type,
      target_date: data.target_date,
      decision: act,
      head_remarks: cleanRem,
    });
    return data;
  },

  async listIoclDemands() {
    assertNoConfigError();
    await this.getCurrentUser();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      return [...(db.ioclRefillDemands || [])].sort((a, b) =>
        String(b.created_at || b.demand_date || '').localeCompare(String(a.created_at || a.demand_date || ''))
      );
    }
    try {
      const { data, error } = await supabase
        .from('iocl_refill_demands')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30);
      if (error) return [];
      return data || [];
    } catch {
      return [];
    }
  },

  async createIoclDemand({
    demand_date,
    bottling_plant,
    qty_14kg,
    qty_19kg,
    qty_5kg,
    empties_ready = 0,
    priority = 'URGENT_LOW_STOCK',
    expected_delivery_date,
    current_stock_total = 0,
    remarks = '',
  }) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['OPS_MANAGER', 'SHIFT_SUPERVISOR', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('RBAC Violation: Only Manager, Supervisor, or Agency Head can raise an IOCL Refill Demand.');
    }
    const dDate = assertStrictIsoDate(demand_date || getIstToday(), 'Demand date');
    const expDate = assertStrictIsoDate(expected_delivery_date || dDate, 'Expected delivery date');
    const q14 = toNonNegInt(qty_14kg, '14.2kg demand quantity', 5000);
    const q19 = toNonNegInt(qty_19kg, '19kg demand quantity', 5000);
    const q5 = toNonNegInt(qty_5kg, '5kg demand quantity', 5000);
    const totalCyl = q14 + q19 + q5;
    if (totalCyl <= 0) {
      throw new Error('Enter at least 1 cylinder across 14.2 kg, 19 kg, or 5 kg to raise a demand to IOCL.');
    }
    const empReady = toNonNegInt(empties_ready, 'Empties ready count', 5000);
    const curStock = toNonNegInt(current_stock_total, 'Current stock total', 20000);
    const plant = String(bottling_plant || 'IOCL Regional Bottling Plant Bottling Plant').trim().slice(0, 120);
    const prio = ['URGENT_LOW_STOCK', 'ROUTINE'].includes(String(priority)) ? String(priority) : 'URGENT_LOW_STOCK';
    const cleanRem = String(remarks || '').trim().slice(0, 300);
    const suffix = String(Math.floor(1000 + Math.random() * 9000));
    const indentRef = `IND-${dDate.replace(/-/g, '')}-${suffix}`;
    const nowIso = new Date().toISOString();

    const record = {
      demand_id: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `dem-${Date.now()}-${suffix}`,
      indent_ref: indentRef,
      demand_date: dDate,
      expected_delivery_date: expDate,
      bottling_plant: plant,
      qty_14kg: q14,
      qty_19kg: q19,
      qty_5kg: q5,
      total_qty: totalCyl,
      empties_ready: empReady,
      current_stock_at_demand: curStock,
      priority: prio,
      status: 'SUBMITTED_TO_IOCL',
      remarks: cleanRem,
      requested_by: user.user_id,
      requested_by_name: user.full_name,
      created_at: nowIso,
    };

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.ioclRefillDemands)) db.ioclRefillDemands = [];
      db.ioclRefillDemands.unshift(record);
      appendDemoAudit(db, user, 'IOCL_DEMAND_RAISED', {
        indent_ref: indentRef,
        demand_date: dDate,
        total_qty: totalCyl,
        qty_14kg: q14,
        qty_19kg: q19,
        qty_5kg: q5,
        current_stock: curStock,
        priority: prio,
      });
      saveDb(db);
      return record;
    }

    try {
      const { data, error } = await supabase.from('iocl_refill_demands').insert(record).select().single();
      if (!error && data) {
        await insertLiveAudit(user, 'IOCL_DEMAND_RAISED', {
          indent_ref: data.indent_ref,
          total_qty: totalCyl,
          priority: prio,
        });
        return data;
      }
    } catch {
      // Fallback audit trail if optional table is not yet created
    }
    await insertLiveAudit(user, 'IOCL_DEMAND_RAISED', {
      indent_ref: indentRef,
      demand_date: dDate,
      total_qty: totalCyl,
      qty_14kg: q14,
      qty_19kg: q19,
      qty_5kg: q5,
      current_stock: curStock,
      priority: prio,
    });
    return record;
  },

  // ---------------------------------------------------------------------------
  // 13. IOCL PAD LEDGER, PLANT STOCK BILLING ACK & 7-DAY ESSENTIAL DATA TRACKER
  // ---------------------------------------------------------------------------
  async getPadState() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    const today = getIstToday();
    let entries = [];
    if (IS_DEMO_MODE) {
      const db = loadDb();
      entries = [...(db.padLedger || [])].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    } else if (userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'])) {
      const { data, error } = await supabase
        .from('iocl_pad_ledger')
        .select('*')
        .order('created_at', { ascending: false })
        .order('pad_txn_id', { ascending: false })
        .limit(100);
      if (!error) entries = data || [];
    }
    const initiated = entries.some((e) => ['OPENING_INIT', 'REFILL_CREDIT'].includes(e.txn_type));
    const latest = entries[0] || null;
    const currentBalanceInr = latest ? Number(latest.balance_after_inr || 0) : 0;
    const todayDebits = entries.filter((e) => e.txn_type === 'STOCK_RECEIPT_DEBIT' && String(e.txn_date || '').slice(0, 10) === today);
    const totalDebitsTodayInr = todayDebits.reduce((sum, e) => sum + Number(e.amount_inr || 0), 0);
    return {
      initiated,
      currentBalanceInr,
      thresholdInr: PAD_LOW_THRESHOLD_INR,
      isLow: initiated && currentBalanceInr < PAD_LOW_THRESHOLD_INR,
      lastEntry: latest,
      lastInitEntry: entries.find((e) => e.txn_type === 'OPENING_INIT') || null,
      entries,
      todayDebits,
      totalDebitsTodayInr,
    };
  },

  async initiatePadBalance({ balance_inr, as_of_date = getIstToday(), reference_no = '', remarks = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Accounts, Manager, or Agency Head can initiate IOCL PAD balance.');
    }
    const bal = toNonNegNum(balance_inr, 'Current PAD Balance (₹)', 50000000);
    const dt = assertStrictIsoDate(as_of_date || getIstToday(), 'PAD Initiation Date');
    const ref = String(reference_no || '').trim().slice(0, 80);
    const rem = String(remarks || 'Current IOCL PAD balance initiated by Accounts').trim().slice(0, 250);
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.padLedger)) db.padLedger = [];
      const row = {
        pad_txn_id: `pad-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        txn_date: dt,
        txn_type: 'OPENING_INIT',
        amount_inr: Number(bal.toFixed(2)),
        balance_after_inr: Number(bal.toFixed(2)),
        stock_entry_id: null,
        reference_no: ref,
        remarks: rem,
        created_by: user.user_id,
        created_by_name: user.full_name,
        created_by_role: user.role,
        created_at: nowIso,
      };
      db.padLedger.unshift(row);
      appendDemoAudit(db, user, 'PAD_BALANCE_INITIATED', { balance_after_inr: row.balance_after_inr, txn_date: dt });
      saveDb(db);
      return row;
    }
    const { data, error } = await supabase.rpc('initiate_pad_balance', {
      p_balance_inr: bal,
      p_as_of_date: dt,
      p_reference_no: ref,
      p_remarks: rem,
    });
    if (error) throw error;
    return data;
  },

  async topUpPadBalance({ amount_inr, txn_date = getIstToday(), reference_no = '', remarks = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Accounts, Manager, or Agency Head can record PAD refill.');
    }
    const amt = toPosNum(amount_inr, 'PAD Refill Amount (₹)');
    const dt = assertStrictIsoDate(txn_date || getIstToday(), 'PAD Refill Date');
    const ref = String(reference_no || '').trim().slice(0, 80);
    const rem = String(remarks || 'IOCL PAD Refill Deposit').trim().slice(0, 250);
    const nowIso = new Date().toISOString();

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.padLedger)) db.padLedger = [];
      const sorted = [...db.padLedger].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      const prevBal = sorted.length ? Number(sorted[0].balance_after_inr || 0) : 0;
      const nextBal = Number((prevBal + amt).toFixed(2));
      const row = {
        pad_txn_id: `pad-${Date.now()}-${cryptoRandomTokenHex(2)}`,
        txn_date: dt,
        txn_type: 'REFILL_CREDIT',
        amount_inr: Number(amt.toFixed(2)),
        balance_after_inr: nextBal,
        stock_entry_id: null,
        reference_no: ref,
        remarks: rem,
        created_by: user.user_id,
        created_by_name: user.full_name,
        created_by_role: user.role,
        created_at: nowIso,
      };
      db.padLedger.unshift(row);
      appendDemoAudit(db, user, 'PAD_REFILL_CREDITED', { amount_inr: amt, balance_after_inr: nextBal });
      saveDb(db);
      return row;
    }
    const { data, error } = await supabase.rpc('topup_pad_balance', {
      p_amount_inr: amt,
      p_txn_date: dt,
      p_reference_no: ref,
      p_remarks: rem,
    });
    if (error) throw error;
    return data;
  },

  async acknowledgePlantStockBilling(entryId) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['BILLING_CLERK', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Billing Clerk, Manager, or Agency Head can acknowledge Plant Stock In.');
    }
    const nowIso = new Date().toISOString();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      const rec = (db.stockEntries || []).find((s) => s.entry_id === entryId && s.entry_type === 'PLANT_RECEIPT');
      if (!rec) throw new Error('Plant stock receipt entry not found.');
      if (!rec.billing_acknowledged_at) {
        rec.billing_acknowledged_at = nowIso;
        rec.billing_acknowledged_by = user.user_id;
        rec.billing_acknowledged_name = user.full_name;
        appendDemoAudit(db, user, 'PLANT_STOCK_BILLING_ACK', { entry_id: entryId, challan_no: rec.challan_no });
        saveDb(db);
      }
      return rec;
    }
    const { data, error } = await supabase.rpc('acknowledge_plant_stock_billing', { p_entry_id: entryId });
    if (error) throw error;
    return data;
  },

  async listEssentialDataStatus() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOperationalReady(user);
    const today = getIstToday();
    const TARGET_ROLES = ['DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER', 'ACCOUNTS', 'BILLING_CLERK'];

    let staffRows = [];
    let trackerRows = [];
    let vehicles = [];
    let stocks = [];
    let checklists = [];
    let padLedger = [];
    let cfg = null;

    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.essentialDataTrackers)) db.essentialDataTrackers = [];
      staffRows = (db.staff || []).filter((s) => s.is_active && TARGET_ROLES.includes(s.role));
      let touched = false;
      staffRows.forEach((s) => {
        if (!db.essentialDataTrackers.some((tItem) => tItem.user_id === s.user_id)) {
          const startDt = String(s.last_login_at || '').slice(0, 10) || today;
          db.essentialDataTrackers.push({
            tracker_id: `edt-${s.user_id}`,
            user_id: s.user_id,
            role: s.role,
            first_login_date: startDt,
            due_date: addDaysToIsoDate(startDt, 7),
            status: 'IN_PROGRESS',
            billing_baseline_confirmed_at: null,
            day5_reported_at: null,
            day5_reported_by_name: null,
            day5_manager_reminder_at: null,
            day5_manager_reminder_count: 0,
            day7_reported_head_at: null,
            day7_reported_by_name: null,
            head_returned_at: null,
            head_return_due_date: null,
            head_return_remarks: '',
            mgr_sent_to_sup_at: null,
            mgr_sup_due_date: null,
            mgr_sup_remarks: '',
            completed_at: null,
            updated_at: new Date().toISOString(),
          });
          touched = true;
        }
      });
      if (touched) saveDb(db);
      trackerRows = db.essentialDataTrackers;
      vehicles = db.vehicles || [];
      stocks = db.stockEntries || [];
      checklists = db.checklists || [];
      padLedger = db.padLedger || [];
      cfg = db.config || {};
    } else {
      const canSeeAll = userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR']);
      const [syncRes, trFallbackRes, { data: stData }, vehList, stkList, chkList, padList, cfgObj] = await Promise.all([
        supabase.rpc('sync_essential_data_trackers').then((r) => (r.error ? null : r.data)).catch(() => null),
        supabase.from('essential_data_trackers').select('*'),
        canSeeAll
          ? supabase.from('staff_profiles').select('user_id,full_name,role,mobile_no,is_active,last_login_at').eq('is_active', true).in('role', TARGET_ROLES)
          : Promise.resolve({ data: [user] }),
        this.listVehicles().catch(() => []),
        this.listStockEntries('ALL').catch(() => []),
        this.listChecklists().catch(() => []),
        supabase.from('iocl_pad_ledger').select('pad_txn_id,txn_type').limit(10).then((r) => r.data || []).catch(() => []),
        this.getConfig().catch(() => ({})),
      ]);
      staffRows = (stData || []).filter((s) => s.is_active && TARGET_ROLES.includes(s.role));
      trackerRows = Array.isArray(syncRes?.trackers) ? syncRes.trackers : trFallbackRes?.data || [];
      vehicles = vehList || [];
      stocks = stkList || [];
      checklists = chkList || [];
      padLedger = padList || [];
      cfg = cfgObj || {};
      var liveHasPadInit = Boolean(syncRes?.has_pad_init);
    }

    const activeVeh = (vehicles || []).filter((v) => v.is_active !== false);
    const hasVehWithRegIns = activeVeh.some((v) => Boolean(String(v.vehicle_reg_no || '').trim()) && Boolean(v.insurance_valid_upto));
    const hasVehMissingPuc = !activeVeh.length || activeVeh.some((v) => !String(v.puc_cert_no || '').trim() || !v.puc_valid_upto);
    const hasOpeningStock = (stocks || []).length > 0;
    const hasSafetyChecklist = (checklists || []).length > 0;
    const hasPadInit = Boolean(typeof liveHasPadInit !== 'undefined' && liveHasPadInit) || (padLedger || []).some((p) => ['OPENING_INIT', 'REFILL_CREDIT'].includes(p.txn_type));
    const hasExpenseFormat = Boolean(cfg?.accountsExpenseFormat);
    const hasDeliveryPockets = Array.isArray(cfg?.areas) && cfg.areas.length > 0;

    const evaluated = staffRows.map((s) => {
      const tr = trackerRows.find((tItem) => tItem.user_id === s.user_id) || {
        tracker_id: `edt-${s.user_id}`,
        user_id: s.user_id,
        role: s.role,
        first_login_date: today,
        due_date: addDaysToIsoDate(today, 7),
        status: 'IN_PROGRESS',
        day5_manager_reminder_count: 0,
      };
      const missingLabels = [];
      if (['DRIVER', 'CO_DRIVER'].includes(s.role)) {
        if (!hasVehWithRegIns) missingLabels.push('Vehicle Regn & Insurance');
        if (hasVehMissingPuc) missingLabels.push('PUC Cert Details');
      } else if (s.role === 'GODOWN_KEEPER') {
        if (!hasOpeningStock) missingLabels.push('Godown Opening Stock');
        if (!hasSafetyChecklist) missingLabels.push('Godown Safety Baseline');
      } else if (s.role === 'ACCOUNTS') {
        if (!hasPadInit) missingLabels.push('IOCL PAD Balance');
        if (!hasExpenseFormat) missingLabels.push('Station Expense Format');
      } else if (s.role === 'BILLING_CLERK') {
        if (!hasDeliveryPockets) missingLabels.push('Delivery Pockets Setup');
        if (!tr.billing_baseline_confirmed_at) missingLabels.push('Billing POS & Credit Baseline');
      }

      const isComplete = missingLabels.length === 0;
      const startDate = String(tr.first_login_date || today).slice(0, 10);
      const dueDate = String(tr.due_date || addDaysToIsoDate(startDate, 7)).slice(0, 10);
      const dayNumber = Math.max(1, diffIsoDaysSafe(startDate, today) + 1);
      const daysRemaining = Math.max(0, 7 - (dayNumber - 1));
      const effectiveStatus = isComplete ? 'COMPLETED' : tr.status || 'IN_PROGRESS';

      return {
        ...tr,
        full_name: s.full_name,
        mobile_no: s.mobile_no,
        role: s.role,
        role_short: ROLE_META[s.role]?.short || s.role,
        first_login_date: startDate,
        due_date: dueDate,
        dayNumber,
        daysRemaining,
        missingLabels,
        isComplete,
        status: effectiveStatus,
        isDay5Due: !isComplete && (dayNumber >= 5 || effectiveStatus === 'DAY5_REPORTED_MANAGER'),
        isDay7Due: !isComplete && (dayNumber >= 7 || effectiveStatus === 'DAY7_REPORTED_HEAD'),
      };
    });

    return {
      rows: evaluated,
      pendingCount: evaluated.filter((r) => !r.isComplete).length,
      day5Count: evaluated.filter((r) => r.isDay5Due).length,
      day7Count: evaluated.filter((r) => r.isDay7Due).length,
      oicReturnedCount: evaluated.filter((r) => !r.isComplete && r.status === 'HEAD_RETURNED_3D').length,
      mgr2dCount: evaluated.filter((r) => !r.isComplete && r.status === 'MANAGER_DIRECTED_SUP_2D').length,
    };
  },

  async confirmBillingEssentialBaseline() {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    if (!userHasRole(user, ['BILLING_CLERK', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Billing Clerk, Manager, or Agency Head can confirm Billing essential baseline.');
    }
    const nowIso = new Date().toISOString();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.essentialDataTrackers)) db.essentialDataTrackers = [];
      let rec = db.essentialDataTrackers.find((x) => x.user_id === user.user_id);
      if (!rec) {
        const td = getIstToday();
        rec = {
          tracker_id: `edt-${user.user_id}`,
          user_id: user.user_id,
          role: user.role,
          first_login_date: td,
          due_date: addDaysToIsoDate(td, 7),
          status: 'IN_PROGRESS',
          billing_baseline_confirmed_at: nowIso,
          updated_at: nowIso,
        };
        db.essentialDataTrackers.push(rec);
      } else {
        rec.billing_baseline_confirmed_at = rec.billing_baseline_confirmed_at || nowIso;
        rec.updated_at = nowIso;
      }
      appendDemoAudit(db, user, 'BILLING_BASELINE_CONFIRMED', { user_id: user.user_id });
      saveDb(db);
      return rec;
    }
    const { data, error } = await supabase.rpc('confirm_billing_essential_baseline');
    if (error) throw error;
    return data;
  },

  async actionEssentialDataTracker(trackerId, { action, remarks = '' } = {}) {
    assertNoConfigError();
    const user = await this.getCurrentUser();
    await assertOpsWrite(user);
    const cleanAct = String(action || '').toUpperCase().trim();
    const cleanRem = String(remarks || '').trim().slice(0, 250);
    const validActs = ['REPORT_DAY5_MANAGER', 'MANAGER_SEND_REMINDER', 'REPORT_DAY7_HEAD', 'HEAD_RETURN_3D', 'MANAGER_SEND_SUP_2D'];
    if (!validActs.includes(cleanAct)) {
      throw new Error('Invalid essential data escalation action.');
    }
    if (['REPORT_DAY5_MANAGER', 'REPORT_DAY7_HEAD'].includes(cleanAct) && !userHasRole(user, ['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Supervisor or Manager can submit Day 5 / Day 7 compliance reports.');
    }
    if (['MANAGER_SEND_REMINDER', 'MANAGER_SEND_SUP_2D'].includes(cleanAct) && !userHasRole(user, ['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Manager or Agency Head can issue staff / Supervisor completion directives.');
    }
    if (cleanAct === 'HEAD_RETURN_3D' && !userHasRole(user, ['AGENCY_HEAD', 'SUPERADMIN'])) {
      throw new Error('Only Agency Head can return Day 7 non-completions to Manager (3-day deadline).');
    }

    const nowIso = new Date().toISOString();
    const today = getIstToday();
    if (IS_DEMO_MODE) {
      const db = loadDb();
      if (!Array.isArray(db.essentialDataTrackers)) db.essentialDataTrackers = [];
      const rec = db.essentialDataTrackers.find((x) => x.tracker_id === trackerId);
      if (!rec) throw new Error('Essential data tracker entry not found.');
      if (cleanAct === 'REPORT_DAY5_MANAGER') {
        rec.status = 'DAY5_REPORTED_MANAGER';
        rec.day5_reported_at = rec.day5_reported_at || nowIso;
        rec.day5_reported_by_name = rec.day5_reported_by_name || user.full_name;
      } else if (cleanAct === 'MANAGER_SEND_REMINDER') {
        if (rec.status === 'IN_PROGRESS') rec.status = 'DAY5_REPORTED_MANAGER';
        rec.day5_reported_at = rec.day5_reported_at || nowIso;
        rec.day5_manager_reminder_at = nowIso;
        rec.day5_manager_reminder_count = Number(rec.day5_manager_reminder_count || 0) + 1;
      } else if (cleanAct === 'REPORT_DAY7_HEAD') {
        rec.status = 'DAY7_REPORTED_HEAD';
        rec.day7_reported_head_at = rec.day7_reported_head_at || nowIso;
        rec.day7_reported_by_name = rec.day7_reported_by_name || user.full_name;
      } else if (cleanAct === 'HEAD_RETURN_3D') {
        rec.status = 'HEAD_RETURNED_3D';
        rec.head_returned_at = nowIso;
        rec.head_return_due_date = addDaysToIsoDate(today, 3);
        rec.head_return_remarks = cleanRem || 'Complete all pending essential data within 3 days';
      } else if (cleanAct === 'MANAGER_SEND_SUP_2D') {
        rec.status = 'MANAGER_DIRECTED_SUP_2D';
        rec.mgr_sent_to_sup_at = nowIso;
        rec.mgr_sup_due_date = addDaysToIsoDate(today, 2);
        rec.mgr_sup_remarks = cleanRem || 'Supervisor to monitor daily and complete in 2 days';
      }
      rec.updated_at = nowIso;
      appendDemoAudit(db, user, 'ESSENTIAL_DATA_ESCALATED', {
        tracker_id: trackerId,
        target_role: rec.role,
        action: cleanAct,
        remarks: cleanRem,
      });
      saveDb(db);
      return rec;
    }
    const { data, error } = await supabase.rpc('action_essential_data_tracker', {
      p_tracker_id: trackerId,
      p_action: cleanAct,
      p_remarks: cleanRem,
    });
    if (error) throw error;
    return data;
  },
};

// Supervised Training Playlists (Agency Head → Supervisor task, sequential checklist, Training Register sync)
Object.assign(
  api,
  buildSupervisedTrainingApi({
    IS_DEMO_MODE,
    supabase,
    loadDb,
    saveDb,
    appendDemoAudit,
    userHasRole,
    assertNoConfigError,
    assertOpsWrite,
    getIstToday,
    getIstDateOffset,
  }),
  buildSupervisorAfternoonApi({
    IS_DEMO_MODE,
    supabase,
    loadDb,
    saveDb,
    appendDemoAudit,
    insertLiveAudit,
    userHasRole,
    assertNoConfigError,
    assertOpsWrite,
    getIstToday,
    getIstDateOffset,
  })
);
