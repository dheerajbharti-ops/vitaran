// ============================================================================
// DEMO SANDBOX STORE (localStorage-backed, mirrors exact PostgreSQL RLS rules)
// Active ONLY when Supabase env vars are unconfigured (badged DEMO MODE).
// ============================================================================
import {
  DEFAULT_AGENCY_CONFIG,
  DEFAULT_AGENCY_TEMPLATES,
  DEFAULT_AGENCY_PRINT_FORMATS,
  DEFAULT_HEAD_CAPABILITIES,
  ROLE_META,
  HSSC_ROLE_REQUIREMENTS,
  requiresSecurityPass,
  IOCL_RECEIPT_GODOWN_CHECKS,
  IOCL_MANDATED_AUDITS,
  generateDailySurpriseCandidates,
} from '../data/areas.js';
import { getIstToday, getIstDateOffset, getDeviceId, sha256Hex } from './crypto.js';
import { evaluateTripCorroboration } from './corroboration.js';
import { detectTripFraudFlags } from './fraudChecks.js';
import { buildSupervisedTrainingSeed } from './supervisedTrainingApi.js';
import { buildSupervisorAfternoonSeed } from './supervisorAfternoonApi.js';

function buildSeedGodownReceiptChecks(isoTs, verifierName = 'S. K. Yadav') {
  const map = {};
  IOCL_RECEIPT_GODOWN_CHECKS.forEach((c) => {
    map[c.key] = {
      step: c.step,
      title: c.title,
      checked: true,
      checked_at: isoTs,
      checked_by: verifierName,
    };
  });
  return map;
}

function buildInitialAuditSchedules(today) {
  const offsets = {
    scale_legal_metrology_audit: { last: -367, next: -2, taken: 'Annual 100kg Godown & 50kg Showroom digital scale Legal Metrology stamping', ref: 'LM/DEMO/01/2025-1190' },
    fire_mock_drill_quarterly: { last: -86, next: 4, taken: 'Live DCP extinguisher & valve leak isolation mock drill with all godown/delivery staff', ref: 'VITARAN/DRILL/Q3' },
    consumer_safety_clinic_monthly: { last: -25, next: 5, taken: 'Consumer Safety Clinic & Suraksha hose awareness session conducted', ref: 'VITARAN/CLINIC/M-10' },
    fire_safety_joint_audit: { last: -45, next: 135, taken: 'Joint inspection with Local Fire & Safety Authority (All 4 points green, earth 2.1 Ω)', ref: 'DEMO/FIRE-2026-08' },
    electrical_earthing_audit: { last: -155, next: 210, taken: 'Certified electrician pit resistance & flameproof DB continuity test passed (2.1 Ω)', ref: 'EL-EAR-2026-04' },
    fire_extinguisher_refill_audit: { last: -190, next: 175, taken: 'Annual DCP refilling & pressure gauge check across FS-PT-01 to FS-PT-04', ref: 'FIRE-REF-2026-02' },
    peso_godown_statutory_audit: { last: -245, next: 120, taken: 'PESO LPG Storage License (8,000 kg) & OISD-144 self-audit review filed', ref: 'PESO/DEMO/LPG/2021-4418' },
    delivery_fleet_hssc_audit: { last: -145, next: 35, taken: 'All 3 Delivery Vehicles PUC/Insurance/Spark Arrestor & HSSC RPL tracker audited', ref: 'VITARAN/FLEET/H1' },
  };
  return IOCL_MANDATED_AUDITS.map((def, idx) => {
    const o = offsets[def.audit_code] || { last: -30, next: 60, taken: 'Periodic inspection completed', ref: `AUD-${idx + 1}` };
    const lastDate = getIstDateOffset(o.last);
    const nextDate = getIstDateOffset(o.next);
    return {
      schedule_id: `ias-${def.audit_code}`,
      ...def,
      last_action_date: lastDate,
      next_due_date: nextDate,
      last_action_taken: o.taken,
      last_action_ref_no: o.ref,
      last_action_by: 'u-mgr-2',
      last_action_by_name: 'R. S. Chauhan',
      last_recorded_at: `${lastDate}T16:30:00+05:30`,
      action_history_json: [
        {
          action_date: lastDate,
          next_due_date: nextDate,
          action_taken: o.taken,
          ref_no: o.ref,
          recorded_by: 'R. S. Chauhan',
          recorded_at: `${lastDate}T16:30:00+05:30`,
        },
      ],
    };
  });
}

const STORAGE_KEY = 'vitaran_demo_db_v3';
const SESSION_KEY = 'vitaran_demo_session_v3';
const SESSIONS_REGISTRY_KEY = 'vitaran_demo_sessions_v1';

// Synchronous SHA-256 (UPPERCASE hex) matching WebCrypto sha256Hex for sync demo seeding & legacy .pin migration
export function syncSha256Hex(message) {
  const bytes = new TextEncoder().encode(String(message ?? ''));
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const rotr = (n, x) => (x >>> n) | (x << (32 - n));
  const w = new Uint32Array(64);

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
      const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return H.map((v) => v.toString(16).padStart(8, '0')).join('').toUpperCase();
}

export function generateDemoSalt() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function sanitizeStaffRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const { pin: _p, pin_hash: _ph, pin_salt: _ps, ...clean } = rec;
  return clean;
}

function withSeededPinHash(staffObj) {
  const rawPin = staffObj.pin !== undefined ? String(staffObj.pin) : '123456';
  const salt = staffObj.pin_salt || `vitaran-demo-${staffObj.user_id || generateDemoSalt()}`;
  const { pin: _omit, ...rest } = staffObj;
  const assigned = Array.isArray(rest.assigned_roles) && rest.assigned_roles.length ? rest.assigned_roles : [rest.role];
  const active = Array.isArray(rest.active_roles) && rest.active_roles.length ? rest.active_roles : [rest.role];
  const payRole = rest.pay_role || rest.role;
  return {
    failed_login_count: 0,
    failed_login_date: null,
    account_locked_at: null,
    account_lock_reason: '',
    last_password_reset_at: null,
    ...rest,
    assigned_roles: assigned,
    active_roles: active,
    pay_role: payRole,
    pin_salt: salt,
    pin_hash: syncSha256Hex(`${salt}:${rawPin}`),
  };
}

function buildInitialDb() {
  const today = getIstToday();
  const d1 = getIstDateOffset(-1);
  const d2 = getIstDateOffset(-2);
  const d3 = getIstDateOffset(-4);
  const d5 = getIstDateOffset(-6);

  const plusDays = (n) => getIstDateOffset(n);
  const minusDays = (n) => getIstDateOffset(-n);
  const nowIso = new Date().toISOString();

  const rawStaff = [
    {
      user_id: 'u-super-0',
      full_name: 'System Administrator',
      designation: 'System Administration',
      mobile_no: '9845000001',
      role: 'SUPERADMIN',
      role_rank: 0,
      is_app_owner: true,
      must_change_password: true,
      staff_roster_verified: true,
      assigned_bay: 'System Governance',
      is_active: true,
      last_login_at: nowIso,
      last_login_device: 'SYSADMIN-CONSOLE',
    },
    {
      user_id: 'u-exec-0',
      full_name: 'R. Menon',
      designation: 'Executive Director · Agency Oversight',
      mobile_no: '9845000091',
      role: 'EXECUTIVE_DIRECTOR',
      role_rank: 0,
      is_app_owner: false,
      must_change_password: true,
      staff_roster_verified: true,
      assigned_bay: 'Executive Oversight (Executive Director)',
      is_active: true,
      last_login_at: null,
      last_login_device: null,
    },
    {
      user_id: 'u-chair-0',
      full_name: 'S. Nair',
      designation: 'Board Chair · VITARAN Management Committee',
      mobile_no: '9845000092',
      role: 'BOARD_CHAIR',
      role_rank: 0,
      is_app_owner: false,
      must_change_password: true,
      staff_roster_verified: true,
      assigned_bay: 'Executive Oversight (Board Chair)',
      is_active: true,
      last_login_at: null,
      last_login_device: null,
    },
    {
      user_id: 'u-head-1',
      full_name: 'A. K. Nair',
      designation: 'Agency Head',
      mobile_no: '9845000001',
      role: 'AGENCY_HEAD',
      role_rank: 1,
      is_app_owner: false,
      must_change_password: true,
      staff_roster_verified: false,
      dl_number: null,
      dl_valid_upto: null,
      police_verification_no: 'SVC-OPS-001',
      police_verification_date: '2025-06-01',
      hssc_qp_code: 'IOCL-Agency Head',
      hssc_cert_no: 'OPS-Agency Head-2025',
      safety_training_valid_upto: plusDays(180),
      dob: '1978-05-14',
      experience_years: 18,
      sidh_ekyc_status: 'NOT_REQUIRED',
      assigned_vehicle_reg: null,
      assigned_bay: 'HQ Command',
      assigned_pos_id: null,
      is_active: true,
      last_login_at: nowIso,
      last_login_device: 'Agency Head-WORKSTATION',
    },
    {
      user_id: 'u-mgr-2',
      full_name: 'R. S. Chauhan',
      designation: 'Manager',
      mobile_no: '9845000002',
      role: 'OPS_MANAGER',
      role_rank: 2,
      is_app_owner: false,
      must_change_password: true,
      staff_roster_verified: false,
      dl_number: null,
      dl_valid_upto: null,
      police_verification_no: 'SVC-OPS-044',
      police_verification_date: '2025-08-12',
      hssc_qp_code: 'IOCL-MDG-OISD',
      hssc_cert_no: 'IOCL-DEMO-MGR-442',
      safety_training_valid_upto: plusDays(140),
      dob: '1983-11-09',
      experience_years: 12,
      sidh_ekyc_status: 'NOT_REQUIRED',
      assigned_vehicle_reg: null,
      assigned_bay: 'Showroom & Godown Admin',
      assigned_pos_id: null,
      is_active: true,
      last_login_at: nowIso,
      last_login_device: 'MGR-TABLET-01',
    },
    {
      user_id: 'u-sup-3',
      full_name: 'M. Venkatesh',
      designation: 'Supervisor',
      mobile_no: '9845000003',
      role: 'SHIFT_SUPERVISOR',
      role_rank: 3,
      is_app_owner: false,
      must_change_password: true,
      staff_roster_verified: false,
      police_verification_no: 'SVC-OPS-109',
      police_verification_date: '2025-09-01',
      hssc_qp_code: 'OISD-144/150',
      hssc_cert_no: 'OISD-DEMO-109',
      safety_training_valid_upto: plusDays(120),
      dob: '1988-02-18',
      experience_years: 7,
      sidh_ekyc_status: 'NOT_REQUIRED',
      assigned_vehicle_reg: null,
      assigned_bay: 'Godown Supervisor',
      is_active: true,
      last_login_at: nowIso,
      last_login_device: 'Supervisor-PHONE-01',
    },
    {
      user_id: 'u-gdn-4',
      full_name: 'S. K. Yadav',
      designation: 'Godown Keeper',
      mobile_no: '9845000004',
      role: 'GODOWN_KEEPER',
      role_rank: 3,
      must_change_password: true,
      staff_roster_verified: true,
      police_verification_no: 'DEMO-PVC-2025-882',
      police_verification_date: '2025-10-15',
      hssc_qp_code: 'OISD-144/150',
      hssc_cert_no: 'VITARAN-GDN-01',
      safety_training_valid_upto: plusDays(95),
      dob: '1991-07-22',
      experience_years: 5,
      sidh_ekyc_status: 'NOT_REQUIRED',
      assigned_vehicle_reg: null,
      assigned_bay: 'Bay A & Bay B',
      security_pass_no: 'Hub-JLH-SEC-2026-014',
      security_pass_valid_from: getIstDateOffset(-120),
      security_pass_valid_till: plusDays(245),
      security_pass_issued_by: 'Agency Security & Gate Admin',
      is_active: true,
      last_login_at: nowIso,
      last_login_device: 'GDN-ANDROID-01',
    },
    {
      user_id: 'u-drv-5',
      full_name: 'Ramesh Kumar',
      mobile_no: '9845000005',
      role: 'DRIVER',
      role_rank: 3,
      must_change_password: true,
      staff_roster_verified: true,
      dl_number: 'KA0420190045123',
      dl_valid_upto: plusDays(420),
      police_verification_no: 'DEMO-PVC-2025-914',
      police_verification_date: '2025-12-01',
      hssc_qp_code: 'HYC/Q3301 + HYC/Q3201',
      hssc_cert_no: '', // Uncertified -> surfaces in Manager PMKVY RPL To-Do
      safety_training_valid_upto: plusDays(12),
      dob: '1990-04-12',
      experience_years: 6,
      sidh_ekyc_status: 'PENDING',
      assigned_vehicle_reg: 'XX-01-DT-1001',
      assigned_bay: 'Bay A',
      security_pass_no: 'Hub-JLH-SEC-2026-021',
      security_pass_valid_from: getIstDateOffset(-180),
      security_pass_valid_till: plusDays(120),
      security_pass_issued_by: 'Agency Security & Gate Admin',
      is_active: true,
      last_login_at: nowIso,
      last_login_device: 'DRV-ANDROID-4102',
    },
    {
      user_id: 'u-drv-6',
      full_name: 'Suresh Babu',
      mobile_no: '9845000006',
      role: 'DRIVER',
      role_rank: 3,
      must_change_password: true,
      staff_roster_verified: true,
      dl_number: 'KA4120200018912',
      dl_valid_upto: plusDays(310),
      police_verification_no: 'DEMO-PVC-2025-915',
      police_verification_date: '2025-12-04',
      hssc_qp_code: 'HYC/Q3301 + HYC/Q3201',
      hssc_cert_no: 'HSSC-2025-HYC3201-8821',
      safety_training_valid_upto: plusDays(220),
      dob: '1989-09-05',
      experience_years: 8,
      sidh_ekyc_status: 'COMPLETED',
      assigned_vehicle_reg: 'XX-01-DT-1002',
      assigned_bay: 'Bay B',
      security_pass_no: 'Hub-JLH-SEC-2026-022',
      security_pass_valid_from: getIstDateOffset(-100),
      security_pass_valid_till: plusDays(240),
      security_pass_issued_by: 'Agency Security & Gate Admin',
      is_active: true,
      last_login_at: nowIso,
      last_login_device: 'DRV-ANDROID-4109',
    },
    {
      user_id: 'u-codrv-7',
      full_name: 'Manjunath R.',
      mobile_no: '9845000007',
      role: 'CO_DRIVER',
      role_rank: 3,
      must_change_password: true,
      staff_roster_verified: true,
      police_verification_no: 'DEMO-PVC-2026-102',
      police_verification_date: '2026-01-10',
      hssc_qp_code: 'HYC/Q3201',
      hssc_cert_no: '', // Uncertified -> surfaces in Manager PMKVY RPL To-Do
      safety_training_valid_upto: plusDays(65),
      dob: '1995-03-19',
      experience_years: 3,
      sidh_ekyc_status: 'COMPLETED',
      assigned_vehicle_reg: 'XX-01-DT-1001',
      assigned_bay: 'Bay A',
      security_pass_no: 'Hub-JLH-SEC-2026-029',
      security_pass_valid_from: getIstDateOffset(-350),
      security_pass_valid_till: plusDays(8), // Expiring soon (<15 days)
      security_pass_issued_by: 'Agency Security & Gate Admin',
      is_active: true,
      last_login_at: nowIso,
      last_login_device: 'DRV-ANDROID-4102',
    },
    {
      user_id: 'u-bill-8',
      full_name: 'Priya Sharma',
      mobile_no: '9845000008',
      role: 'BILLING_CLERK',
      role_rank: 3,
      must_change_password: true,
      staff_roster_verified: true,
      police_verification_no: 'DEMO-PVC-2025-701',
      police_verification_date: '2025-07-14',
      hssc_qp_code: 'IOCL-SDMS-MDG',
      hssc_cert_no: 'SDMS-DEMO-2025-19',
      safety_training_valid_upto: plusDays(190),
      dob: '1994-11-28',
      experience_years: 4,
      sidh_ekyc_status: 'NOT_REQUIRED',
      assigned_bay: 'Showroom Desk 1',
      assigned_pos_id: 'POS-01',
      security_pass_no: 'Hub-JLH-SEC-2026-031',
      security_pass_valid_from: getIstDateOffset(-90),
      security_pass_valid_till: plusDays(275),
      security_pass_issued_by: 'Agency Security & Gate Admin',
      is_active: true,
      last_login_at: nowIso,
      last_login_device: 'BILLING-PC-01',
    },
    {
      user_id: 'u-acct-9',
      full_name: 'Lakshmi Devi',
      mobile_no: '9845000009',
      role: 'ACCOUNTS',
      role_rank: 3,
      must_change_password: true,
      staff_roster_verified: true,
      police_verification_no: 'DEMO-PVC-2025-702',
      police_verification_date: '2025-07-14',
      hssc_qp_code: 'IOCL-FIN-MAKER-CHECKER',
      hssc_cert_no: 'FIN-DEMO-2025-04',
      safety_training_valid_upto: plusDays(200),
      dob: '1987-08-15',
      experience_years: 9,
      sidh_ekyc_status: 'NOT_REQUIRED',
      assigned_bay: 'Accounts Desk',
      security_pass_no: 'Hub-JLH-SEC-2026-032',
      security_pass_valid_from: getIstDateOffset(-90),
      security_pass_valid_till: plusDays(275),
      security_pass_issued_by: 'Agency Security & Gate Admin',
      is_active: true,
      last_login_at: nowIso,
      last_login_device: 'ACCOUNTS-PC-01',
    },
    {
      user_id: 'u-mech-10',
      full_name: 'Basavaraj K.',
      mobile_no: '9845000010',
      role: 'MECHANIC',
      role_rank: 3,
      must_change_password: true,
      staff_roster_verified: true,
      police_verification_no: 'DEMO-PVC-2025-799',
      police_verification_date: '2025-11-05',
      hssc_qp_code: 'HYC/Q3401',
      hssc_cert_no: 'HSSC-2024-HYC3401-4410',
      safety_training_valid_upto: plusDays(22), // Expiring <30 days alert
      dob: '1986-01-30',
      experience_years: 10,
      sidh_ekyc_status: 'COMPLETED',
      assigned_bay: '1906 Emergency & Safety Check',
      security_pass_no: 'Hub-JLH-SEC-2026-035',
      security_pass_valid_from: getIstDateOffset(-140),
      security_pass_valid_till: plusDays(180),
      security_pass_issued_by: 'Agency Security & Gate Admin',
      is_active: true,
      last_login_at: null,
      last_login_device: null,
    },
    {
      user_id: 'u-inact-99',
      full_name: 'Vikram Singh',
      mobile_no: '9845000099',
      role: 'DRIVER',
      role_rank: 3,
      must_change_password: true,
      staff_roster_verified: true,
      dl_number: 'KA0420180011223',
      dl_valid_upto: plusDays(90),
      is_active: false,
      archived_at: `${d5}T18:00:00+05:30`,
      archive_reason: 'Relieved',
      archive_notes: 'Completed agency tenure and handed over uniform & ID.',
      last_login_at: null,
      last_login_device: null,
    },
  ];
  const staff = rawStaff.map((s) => withSeededPinHash(s));

  const vehicles = [
    {
      vehicle_id: 'v-1',
      vehicle_reg_no: 'XX-01-DT-1001',
      vehicle_type: '3-Wheeler Delivery Vehicle (LPG)',
      default_route_zone: 'EAST',
      default_driver_id: 'u-drv-5',
      default_codriver_id: 'u-codrv-7',
      default_pos_id: 'POS-01',
      puc_cert_no: 'KA04-PUC-2026-88412',
      puc_valid_upto: plusDays(9), // Triggers <15 day warning!
      puc_doc_path: 'demo/puc-4102.pdf',
      insurance_policy_no: 'NIC-DEMO-3004128901',
      insurer_name: 'National Insurance Co. Ltd.',
      insurance_valid_upto: plusDays(164),
      insurance_doc_path: 'demo/ins-4102.pdf',
      fire_extinguisher_due: plusDays(75),
      fitness_valid_upto: plusDays(290),
      last_odometer_km: 48264,
      is_active: true,
    },
    {
      vehicle_id: 'v-2',
      vehicle_reg_no: 'XX-01-DT-1002',
      vehicle_type: '3-Wheeler Delivery Vehicle (LPG)',
      default_route_zone: 'WEST',
      default_driver_id: 'u-drv-6',
      default_codriver_id: 'u-codrv-7',
      default_pos_id: 'POS-02',
      puc_cert_no: 'KA04-PUC-2026-91204',
      puc_valid_upto: plusDays(94),
      puc_doc_path: 'demo/puc-4109.pdf',
      insurance_policy_no: 'UIIC-DEMO-882190441',
      insurer_name: 'United India Insurance Co.',
      insurance_valid_upto: plusDays(215),
      insurance_doc_path: 'demo/ins-4109.pdf',
      fire_extinguisher_due: plusDays(12),
      fitness_valid_upto: plusDays(340),
      last_odometer_km: 31942,
      is_active: true,
    },
    {
      vehicle_id: 'v-3',
      vehicle_reg_no: 'XX-01-DT-1003',
      vehicle_type: '3-Wheeler Delivery Vehicle (CNG/LPG)',
      default_driver_id: 'u-drv-5',
      default_codriver_id: 'u-codrv-7',
      default_pos_id: 'POS-03',
      puc_cert_no: 'KA41-PUC-2026-44120',
      puc_valid_upto: plusDays(145),
      puc_doc_path: 'demo/puc-1906.pdf',
      insurance_policy_no: 'OICL-DEMO-774129004',
      insurer_name: 'Oriental Insurance Co. Ltd.',
      insurance_valid_upto: plusDays(188),
      insurance_doc_path: 'demo/ins-1906.pdf',
      fire_extinguisher_due: plusDays(112),
      fitness_valid_upto: plusDays(410),
      last_odometer_km: 19410,
      is_active: true,
    },
  ];

  const allChecksTrue = Object.fromEntries(DEFAULT_AGENCY_CONFIG.preTripChecklist.map((c) => [c.key, true]));

  const trips = [
    // Today Trip 1: MATCHED across Billing, Godown, Driver (ready for Manager Corroboration)
    {
      trip_id: 't-today-1',
      trip_date: today,
      vehicle_reg_no: 'XX-01-DT-1001',
      driver_id: 'u-drv-5',
      driver_name: 'Ramesh Kumar',
      driver_mobile: '9845000005',
      driver_dl_no: 'KA0420190045123',
      driver_dl_valid_upto: plusDays(420),
      co_driver_id: 'u-codrv-7',
      co_driver_name: 'Manjunath R.',
      pos_terminal_id: 'POS-01',
      billing_out_by: 'u-bill-8',
      billing_out_name: 'Priya Sharma',
      billing_out_at: `${today}T08:10:00+05:30`,
      invoice_issued_14kg: 46,
      invoice_issued_19kg: 4,
      invoice_issued_5kg: 2,
      expected_invoice_value_inr: 46 * 805.5 + 4 * 1732 + 2 * 304.5,
      godown_out_by: 'u-gdn-4',
      godown_out_name: 'S. K. Yadav',
      godown_out_mobile: '9845000004',
      godown_out_at: `${today}T08:30:00+05:30`,
      area_codes: [1, 2, 3, 4],
      filled_out_14kg: 46,
      filled_out_19kg: 4,
      filled_out_5kg: 2,
      empty_out_total: 0,
      device_id_out: 'GDN-ANDROID-01',
      pre_trip_checklist: allChecksTrue,
      pre_trip_passed: true,
      start_odometer_km: 48210,
      odo_gap_flag: false,
      odo_gap_reason: null,
      fuel_filled_litres: 12.5,
      fuel_cost_inr: 1125.0,
      driver_loaded_confirmed: 52,
      driver_started_at: `${today}T08:42:00+05:30`,
      end_odometer_km: 48264,
      eod_odo_photo_data_url: null,
      eod_odo_photo_path: `demo/odo-${today}-4102.jpg`,
      driver_areas_covered: [1, 2, 3, 6],
      delivered_count: 48,
      undelivered_count: 4,
      rej_not_at_home: 2,
      rej_no_phone_response: 1,
      rej_door_locked: 1,
      rej_payment_issue: 0,
      rej_other_address: 0,
      driver_empty_returned: 48,
      driver_defective_returned: 1,
      driver_submitted_at: `${today}T17:15:00+05:30`,
      device_id_driver: 'DRV-ANDROID-4102',
      godown_in_by: 'u-gdn-4',
      godown_in_name: 'S. K. Yadav',
      godown_in_mobile: '9845000004',
      godown_in_at: `${today}T17:28:00+05:30`,
      godown_empty_returned: 48,
      godown_undelivered_filled_returned: 4,
      godown_defective_returned: 1,
      device_id_in: 'GDN-ANDROID-01',
      billing_in_by: 'u-bill-8',
      billing_in_name: 'Priya Sharma',
      billing_in_at: `${today}T17:45:00+05:30`,
      billing_returned_invoices: 4,
      iocl_upi_inr: 29168.0,
      pos_machine_inr: 12200.0,
      cash_collected_inr: 0,
      prepaid_online_inr: 0,
      payment_variance_inr: 0,
      corroboration_status: 'MATCHED',
      discrepancy_notes: '',
      fraud_flags: [],
      corroborated_by: null,
      corroborated_name: null,
      corroborated_at: null,
      forwarded_to_head: false,
    },
    // Today Trip 2: DISCREPANCY (2-cylinder return mismatch)
    {
      trip_id: 't-today-2',
      trip_date: today,
      vehicle_reg_no: 'XX-01-DT-1002',
      driver_id: 'u-drv-6',
      driver_name: 'Suresh Babu',
      driver_mobile: '9845000006',
      driver_dl_no: 'KA4120200018912',
      driver_dl_valid_upto: plusDays(310),
      co_driver_id: 'u-codrv-7',
      co_driver_name: 'Manjunath R.',
      pos_terminal_id: 'POS-02',
      billing_out_by: 'u-bill-8',
      billing_out_name: 'Priya Sharma',
      billing_out_at: `${today}T08:20:00+05:30`,
      invoice_issued_14kg: 36,
      invoice_issued_19kg: 4,
      invoice_issued_5kg: 0,
      expected_invoice_value_inr: 36 * 805.5 + 4 * 1732,
      godown_out_by: 'u-gdn-4',
      godown_out_name: 'S. K. Yadav',
      godown_out_mobile: '9845000004',
      godown_out_at: `${today}T08:40:00+05:30`,
      area_codes: [7, 8, 9],
      filled_out_14kg: 36,
      filled_out_19kg: 4,
      filled_out_5kg: 0,
      empty_out_total: 0,
      device_id_out: 'GDN-ANDROID-01',
      pre_trip_checklist: allChecksTrue,
      pre_trip_passed: true,
      start_odometer_km: 31890,
      odo_gap_flag: false,
      fuel_filled_litres: 0,
      fuel_cost_inr: 0,
      driver_loaded_confirmed: 40,
      driver_started_at: `${today}T08:52:00+05:30`,
      end_odometer_km: 31942,
      eod_odo_photo_path: `demo/odo-${today}-4109.jpg`,
      driver_areas_covered: [4, 5, 7, 8, 12],
      delivered_count: 37,
      undelivered_count: 3,
      rej_not_at_home: 2,
      rej_no_phone_response: 1,
      rej_door_locked: 0,
      rej_payment_issue: 0,
      rej_other_address: 0,
      driver_empty_returned: 37,
      driver_defective_returned: 0,
      driver_submitted_at: `${today}T17:25:00+05:30`,
      device_id_driver: 'DRV-ANDROID-4109',
      godown_in_by: 'u-gdn-4',
      godown_in_name: 'S. K. Yadav',
      godown_in_mobile: '9845000004',
      godown_in_at: `${today}T17:38:00+05:30`,
      godown_empty_returned: 35, // 2 empties short vs Driver 37!
      godown_undelivered_filled_returned: 3,
      godown_defective_returned: 0,
      device_id_in: 'GDN-ANDROID-01',
      billing_in_by: 'u-bill-8',
      billing_in_name: 'Priya Sharma',
      billing_in_at: `${today}T17:52:00+05:30`,
      billing_returned_invoices: 3,
      iocl_upi_inr: 23114.0,
      pos_machine_inr: 10200.0,
      cash_collected_inr: 0,
      prepaid_online_inr: 0,
      payment_variance_inr: 0,
      corroboration_status: 'DISCREPANCY',
      discrepancy_notes: '',
      fraud_flags: [],
      corroborated_by: null,
      corroborated_name: null,
      corroborated_at: null,
      forwarded_to_head: false,
    },
    // Past trips for Logbook Date Range & Agency Head Weekly Analytics
    {
      trip_id: 't-hist-1',
      trip_date: d1,
      vehicle_reg_no: 'XX-01-DT-1001',
      driver_id: 'u-drv-5',
      driver_name: 'Ramesh Kumar',
      driver_mobile: '9845000005',
      driver_dl_no: 'KA0420190045123',
      driver_dl_valid_upto: plusDays(420),
      co_driver_id: 'u-codrv-7',
      co_driver_name: 'Manjunath R.',
      pos_terminal_id: 'POS-01',
      invoice_issued_14kg: 48,
      invoice_issued_19kg: 2,
      invoice_issued_5kg: 0,
      godown_out_by: 'u-gdn-4',
      godown_out_name: 'S. K. Yadav',
      godown_out_mobile: '9845000004',
      godown_out_at: `${d1}T08:25:00+05:30`,
      area_codes: [1, 2, 7, 9],
      filled_out_14kg: 48,
      filled_out_19kg: 2,
      filled_out_5kg: 0,
      empty_out_total: 0,
      pre_trip_checklist: allChecksTrue,
      pre_trip_passed: true,
      start_odometer_km: 48156,
      fuel_filled_litres: 10.0,
      fuel_cost_inr: 902.0,
      driver_loaded_confirmed: 50,
      driver_started_at: `${d1}T08:35:00+05:30`,
      end_odometer_km: 48210,
      driver_areas_covered: [1, 2, 7, 9],
      delivered_count: 47,
      undelivered_count: 3,
      rej_not_at_home: 2,
      rej_no_phone_response: 0,
      rej_door_locked: 1,
      rej_payment_issue: 0,
      rej_other_address: 0,
      driver_empty_returned: 47,
      driver_defective_returned: 0,
      driver_submitted_at: `${d1}T17:10:00+05:30`,
      godown_in_by: 'u-gdn-4',
      godown_in_name: 'S. K. Yadav',
      godown_in_mobile: '9845000004',
      godown_in_at: `${d1}T17:20:00+05:30`,
      godown_empty_returned: 47,
      godown_undelivered_filled_returned: 3,
      godown_defective_returned: 0,
      corroboration_status: 'AUTHENTICATED',
      corroborated_by: 'u-mgr-2',
      corroborated_name: 'R. S. Chauhan',
      corroborated_at: `${d1}T18:10:00+05:30`,
      forwarded_to_head: true,
    },
    {
      trip_id: 't-hist-2',
      trip_date: d2,
      vehicle_reg_no: 'XX-01-DT-1001',
      driver_id: 'u-drv-5',
      driver_name: 'Ramesh Kumar',
      driver_mobile: '9845000005',
      driver_dl_no: 'KA0420190045123',
      driver_dl_valid_upto: plusDays(420),
      co_driver_id: 'u-codrv-7',
      co_driver_name: 'Manjunath R.',
      pos_terminal_id: 'POS-01',
      invoice_issued_14kg: 44,
      invoice_issued_19kg: 4,
      invoice_issued_5kg: 2,
      godown_out_by: 'u-gdn-4',
      godown_out_name: 'S. K. Yadav',
      godown_out_mobile: '9845000004',
      godown_out_at: `${d2}T08:30:00+05:30`,
      area_codes: [3, 6, 10, 11],
      filled_out_14kg: 44,
      filled_out_19kg: 4,
      filled_out_5kg: 2,
      empty_out_total: 0,
      pre_trip_checklist: allChecksTrue,
      pre_trip_passed: true,
      start_odometer_km: 48098,
      fuel_filled_litres: 0,
      fuel_cost_inr: 0,
      driver_loaded_confirmed: 50,
      driver_started_at: `${d2}T08:40:00+05:30`,
      end_odometer_km: 48156,
      driver_areas_covered: [3, 6, 10, 11],
      delivered_count: 45,
      undelivered_count: 5,
      rej_not_at_home: 2,
      rej_no_phone_response: 2,
      rej_door_locked: 0,
      rej_payment_issue: 1,
      rej_other_address: 0,
      driver_empty_returned: 45,
      driver_defective_returned: 1,
      driver_submitted_at: `${d2}T17:18:00+05:30`,
      godown_in_by: 'u-gdn-4',
      godown_in_name: 'S. K. Yadav',
      godown_in_mobile: '9845000004',
      godown_in_at: `${d2}T17:28:00+05:30`,
      godown_empty_returned: 45,
      godown_undelivered_filled_returned: 5,
      godown_defective_returned: 1,
      corroboration_status: 'AUTHENTICATED',
      corroborated_by: 'u-mgr-2',
      corroborated_name: 'R. S. Chauhan',
      corroborated_at: `${d2}T18:15:00+05:30`,
      forwarded_to_head: true,
    },
    {
      trip_id: 't-hist-3',
      trip_date: d3,
      vehicle_reg_no: 'XX-01-DT-1002',
      driver_id: 'u-drv-6',
      driver_name: 'Suresh Babu',
      driver_mobile: '9845000006',
      driver_dl_no: 'KA4120200018912',
      driver_dl_valid_upto: plusDays(310),
      co_driver_id: 'u-codrv-7',
      co_driver_name: 'Manjunath R.',
      pos_terminal_id: 'POS-02',
      invoice_issued_14kg: 38,
      invoice_issued_19kg: 6,
      invoice_issued_5kg: 0,
      godown_out_by: 'u-gdn-4',
      godown_out_name: 'S. K. Yadav',
      godown_out_mobile: '9845000004',
      godown_out_at: `${d3}T08:40:00+05:30`,
      area_codes: [4, 5, 8, 12],
      filled_out_14kg: 38,
      filled_out_19kg: 6,
      filled_out_5kg: 0,
      empty_out_total: 0,
      pre_trip_checklist: allChecksTrue,
      pre_trip_passed: true,
      start_odometer_km: 31820,
      fuel_filled_litres: 14.0,
      fuel_cost_inr: 1260.0,
      driver_loaded_confirmed: 44,
      driver_started_at: `${d3}T08:50:00+05:30`,
      end_odometer_km: 31890,
      driver_areas_covered: [4, 5, 8, 12],
      delivered_count: 42,
      undelivered_count: 2,
      rej_not_at_home: 1,
      rej_no_phone_response: 0,
      rej_door_locked: 0,
      rej_payment_issue: 0,
      rej_other_address: 1,
      driver_empty_returned: 42,
      driver_defective_returned: 0,
      driver_submitted_at: `${d3}T17:05:00+05:30`,
      godown_in_by: 'u-gdn-4',
      godown_in_name: 'S. K. Yadav',
      godown_in_mobile: '9845000004',
      godown_in_at: `${d3}T17:16:00+05:30`,
      godown_empty_returned: 42,
      godown_undelivered_filled_returned: 2,
      godown_defective_returned: 0,
      corroboration_status: 'AUTHENTICATED',
      corroborated_by: 'u-mgr-2',
      corroborated_name: 'R. S. Chauhan',
      corroborated_at: `${d3}T18:05:00+05:30`,
      forwarded_to_head: true,
    },
    {
      trip_id: 't-hist-4',
      trip_date: d5,
      vehicle_reg_no: 'XX-01-DT-1003',
      driver_id: 'u-drv-5',
      driver_name: 'Ramesh Kumar',
      driver_mobile: '9845000005',
      driver_dl_no: 'KA0420190045123',
      driver_dl_valid_upto: plusDays(420),
      co_driver_id: 'u-codrv-7',
      co_driver_name: 'Manjunath R.',
      pos_terminal_id: 'POS-03',
      invoice_issued_14kg: 30,
      invoice_issued_19kg: 5,
      invoice_issued_5kg: 3,
      godown_out_by: 'u-gdn-4',
      godown_out_name: 'S. K. Yadav',
      godown_out_mobile: '9845000004',
      godown_out_at: `${d5}T08:45:00+05:30`,
      area_codes: [6, 7, 10, 12],
      filled_out_14kg: 30,
      filled_out_19kg: 5,
      filled_out_5kg: 3,
      empty_out_total: 0,
      pre_trip_checklist: allChecksTrue,
      pre_trip_passed: true,
      start_odometer_km: 19365,
      fuel_filled_litres: 8.5,
      fuel_cost_inr: 765.0,
      driver_loaded_confirmed: 38,
      driver_started_at: `${d5}T08:55:00+05:30`,
      end_odometer_km: 19410,
      driver_areas_covered: [6, 7, 10, 12],
      delivered_count: 35,
      undelivered_count: 3,
      rej_not_at_home: 1,
      rej_no_phone_response: 1,
      rej_door_locked: 1,
      rej_payment_issue: 0,
      rej_other_address: 0,
      driver_empty_returned: 35,
      driver_defective_returned: 0,
      driver_submitted_at: `${d5}T16:50:00+05:30`,
      godown_in_by: 'u-gdn-4',
      godown_in_name: 'S. K. Yadav',
      godown_in_mobile: '9845000004',
      godown_in_at: `${d5}T17:02:00+05:30`,
      godown_empty_returned: 35,
      godown_undelivered_filled_returned: 3,
      godown_defective_returned: 0,
      corroboration_status: 'AUTHENTICATED',
      corroborated_by: 'u-mgr-2',
      corroborated_name: 'R. S. Chauhan',
      corroborated_at: `${d5}T17:50:00+05:30`,
      forwarded_to_head: true,
    },
  ];

  const repairs = [
    {
      repair_id: 'rep-1',
      repair_date: d2,
      vehicle_reg_no: 'XX-01-DT-1001',
      odometer_km: 48120,
      category: 'Engine/Oil Service',
      description: '5,000 km scheduled engine oil, oil filter & air cleaner service',
      workshop_name: 'Apex Motors, Main Road',
      bill_no: 'SSM-2026-441',
      cost_inr: 2450,
      logged_by: 'u-drv-5',
      logged_by_name: 'Ramesh Kumar',
      verified_by: 'u-mgr-2',
      verified_by_name: 'R. S. Chauhan',
      verified_at: `${d2}T18:20:00+05:30`,
    },
    {
      repair_id: 'rep-2',
      repair_date: d1,
      vehicle_reg_no: 'XX-01-DT-1001',
      odometer_km: 48195,
      category: 'Safety Gear/Arrestor',
      description: 'Replaced PESO spark arrestor clamp & cleaned mesh wire',
      workshop_name: 'Metro Auto Electricals',
      bill_no: 'PAE-1102',
      cost_inr: 420,
      logged_by: 'u-drv-5',
      logged_by_name: 'Ramesh Kumar',
      verified_by: null,
      verified_by_name: null,
      verified_at: null,
    },
    {
      repair_id: 'rep-3',
      repair_date: d3,
      vehicle_reg_no: 'XX-01-DT-1002',
      odometer_km: 31860,
      category: 'Tyre/Puncture',
      description: 'Rear left tyre puncture vulcanizing & valve stem change',
      workshop_name: 'City Tyre Works',
      bill_no: 'GTW-904',
      cost_inr: 280,
      logged_by: 'u-drv-6',
      logged_by_name: 'Suresh Babu',
      verified_by: 'u-mgr-2',
      verified_by_name: 'R. S. Chauhan',
      verified_at: `${d3}T18:10:00+05:30`,
    },
  ];

  const stockEntries = [
    {
      entry_id: 'stk-open-today',
      entry_date: today,
      entry_type: 'OPENING_STOCK',
      plant_truck_no: null,
      challan_no: null,
      filled_14kg: 320,
      filled_19kg: 45,
      filled_5kg: 30,
      empty_total: 140,
      pr_stock_qty: 28,
      suraksha_hose_qty: 42,
      sqc_cylinders_weighed: 0,
      sqc_underweight_count: 0,
      sqc_leak_defective_count: 0,
      sqc_calibrated_scale_ok: true,
      payment_status: 'PAID',
      invoice_amount_inr: 0,
      payment_ref: '',
      payment_due_date: null,
      labour_charges_inr: 0,
      labour_remarks: '',
      labour_logged_by: null,
      labour_logged_by_name: null,
      labour_logged_by_role: null,
      labour_logged_at: null,
      labour_paid_from_advance: false,
      labour_advance_drawal_id: null,
      entered_by: 'u-gdn-4',
      entered_by_name: 'S. K. Yadav',
      entered_by_mobile: '9845000004',
      created_at: `${today}T07:35:00+05:30`,
    },
    {
      entry_id: 'stk-plant-today',
      entry_date: today,
      entry_type: 'PLANT_RECEIPT',
      plant_truck_no: 'XX-01-PT-7712 (Regional LPG Bottling Plant)',
      challan_no: 'IOCL-PLT-2026-99412',
      filled_14kg: 180,
      filled_19kg: 10,
      filled_5kg: 0,
      empty_total: 190,
      pr_stock_qty: 0,
      suraksha_hose_qty: 0,
      sqc_cylinders_weighed: 18,
      sqc_underweight_count: 0,
      sqc_leak_defective_count: 1,
      sqc_calibrated_scale_ok: true,
      payment_status: 'PAID',
      invoice_amount_inr: 162310,
      payment_ref: 'IOCL-RTGS-2026-0811',
      payment_due_date: null,
      labour_charges_inr: 1200,
      labour_remarks: 'Unloading 190 cylinders (4 loaders @ ₹300)',
      labour_logged_by: 'u-mgr-2',
      labour_logged_by_name: 'R. S. Chauhan',
      labour_logged_by_role: 'OPS_MANAGER',
      labour_logged_at: `${today}T11:30:00+05:30`,
      labour_paid_from_advance: true,
      labour_advance_drawal_id: 'adv-demo-001',
      godown_receipt_checks_json: buildSeedGodownReceiptChecks(`${today}T11:12:00+05:30`, 'S. K. Yadav'),
      godown_checks_completed_by: 'u-gdn-4',
      godown_checks_completed_name: 'S. K. Yadav',
      godown_checks_completed_at: `${today}T11:15:00+05:30`,
      manager_receipt_checks_json: null,
      manager_checks_completed_by: null,
      manager_checks_completed_name: null,
      manager_checks_completed_at: null,
      manager_receipt_remarks: '',
      entered_by: 'u-gdn-4',
      entered_by_name: 'S. K. Yadav',
      entered_by_mobile: '9845000004',
      created_at: `${today}T11:15:00+05:30`,
    },
  ];

  const dssRecords = [
    {
      dss_id: 'dss-today',
      sales_date: today,
      dss_ref_no: `VITARAN/DSS/${today.replace(/-/g, '')}/01`,
      sold_14kg: 76,
      sold_19kg: 7,
      sold_5kg: 2,
      pr_issued: 3,
      suraksha_hose_issued: 4,
      gross_sales_inr: 76 * 805.5 + 7 * 1732 + 2 * 304.5 + 3 * 250 + 4 * 190,
      iocl_upi_total_inr: 53061.0,
      pos_total_inr: 22400.0,
      cash_total_inr: 0,
      prepaid_total_inr: 0,
      net_variance_inr: 0,
      website_sales_inr: 31200.0,
      counter_pos_sales_inr: 44261.0,
      pos_batch_ref: 'POS-BATCH-001',
      payment_recon_status: 'PAID_CONFIRMED',
      unmatched_txn_count: 0,
      bank_settlement_status: 'UNSETTLED',
      bank_settlement_ref: '',
      portal_settlement_ref: '',
      remarks: 'Includes 3 PR & 4 Suraksha Hose showroom/delivery counter issues.',
      billing_prepared_by: 'u-bill-8',
      billing_prepared_name: 'Priya Sharma',
      billing_prepared_mobile: '9845000008',
      billing_prepared_at: `${today}T18:05:00+05:30`,
      accounts_verified_by: null,
      accounts_verified_name: null,
      accounts_verified_mobile: null,
      accounts_verified_at: null,
      manager_countersigned_by: null,
      manager_countersigned_name: null,
      manager_countersigned_mobile: null,
      manager_countersigned_at: null,
      verification_hash: null,
      is_locked: false,
    },
  ];

  const complianceDocs = [
    {
      doc_id: 'cd-1',
      doc_category: 'PESO License',
      doc_title: 'PESO LPG Storage Godown License (8,000 kg Capacity)',
      doc_number: 'PESO/DEMO/LPG/2021-4418',
      issue_date: '2024-04-01',
      valid_from: '2024-04-01',
      valid_to: plusDays(120),
      next_due_date: plusDays(90),
      physical_folder_ref: 'FOLDER-01 / TAB-A (PESO)',
      filed_in_physical_folder: true,
      pdf_doc_path: 'demo/peso-license.pdf',
      notes: 'Original displayed inside Godown office & mirror copy in Manager Folder-01.',
      updated_by_name: 'R. S. Chauhan',
    },
    {
      doc_id: 'cd-2',
      doc_category: 'Legal Metrology',
      doc_title: 'Weights & Measures Platform Weighing Scale Stamping Cert (x2)',
      doc_number: 'LM/DEMO/01/2026-1190',
      issue_date: '2026-01-15',
      valid_from: '2026-01-15',
      valid_to: plusDays(21), // Warning <30d
      next_due_date: plusDays(10),
      physical_folder_ref: 'FOLDER-01 / TAB-B (WEIGHTS & MEASURES)',
      filed_in_physical_folder: true,
      pdf_doc_path: 'demo/legal-metrology-scale.pdf',
      notes: 'Both 100kg Godown & 50kg Showroom digital scales stamped; renewal scheduled.',
      updated_by_name: 'R. S. Chauhan',
    },
    {
      doc_id: 'cd-3',
      doc_category: 'Fire NOC',
      doc_title: 'Local Fire & Safety NOC',
      doc_number: 'DEMO/FIRE-NOC/2026/08',
      issue_date: '2026-02-10',
      valid_from: '2026-02-10',
      valid_to: plusDays(180),
      next_due_date: plusDays(150),
      physical_folder_ref: 'FOLDER-01 / TAB-C (FIRE NOC)',
      filed_in_physical_folder: true,
      pdf_doc_path: 'demo/fire-noc.pdf',
      notes: 'Cleared with zero observations during semi-annual inspection.',
      updated_by_name: 'R. S. Chauhan',
    },
  ];

  const fireEquipment = [
    {
      equip_id: 'fe-1',
      point_code: 'FS-PT-01',
      location_name: 'Godown Main Entrance Gate',
      equipment_type: 'DCP Fire Extinguisher (Stored Pressure)',
      capacity: '9 kg',
      serial_no: 'VITARAN-DCP-01',
      last_refill_date: getIstDateOffset(-190),
      valid_upto: plusDays(175),
      hydro_test_due: plusDays(540),
      pressure_gauge_ok: true,
    },
    {
      equip_id: 'fe-2',
      point_code: 'FS-PT-02',
      location_name: 'Filled Cylinder Bay A (North)',
      equipment_type: 'DCP Fire Extinguisher + 4 Dry Sand Buckets',
      capacity: '10 kg',
      serial_no: 'VITARAN-DCP-02',
      last_refill_date: getIstDateOffset(-348),
      valid_upto: plusDays(17), // Amber <30d warning
      hydro_test_due: plusDays(300),
      pressure_gauge_ok: true,
    },
    {
      equip_id: 'fe-3',
      point_code: 'FS-PT-03',
      location_name: 'Loading / Unloading Apron Bay',
      equipment_type: 'CO2 + DCP Extinguisher Pair',
      capacity: '4.5 kg CO2 / 9 kg DCP',
      serial_no: 'VITARAN-DCP-03',
      last_refill_date: getIstDateOffset(-120),
      valid_upto: plusDays(245),
      hydro_test_due: plusDays(610),
      pressure_gauge_ok: true,
    },
    {
      equip_id: 'fe-4',
      point_code: 'FS-PT-04',
      location_name: 'Showroom & Billing Counter',
      equipment_type: 'ABC Dry Powder Extinguisher',
      capacity: '4 kg',
      serial_no: 'VITARAN-ABC-04',
      last_refill_date: getIstDateOffset(-150),
      valid_upto: plusDays(215),
      hydro_test_due: plusDays(480),
      pressure_gauge_ok: true,
    },
  ];

  const fireAudits = [
    {
      audit_id: 'fa-1',
      audit_date: getIstDateOffset(-45),
      audited_by_section: 'Local Fire & Safety Authority',
      auditor_name: 'P. N. Rao (Fire Safety Inspector)',
      total_points_inspected: 4,
      observations: 'All 4 Fire Safety Points green; earthing resistance 2.1 Ohms; 3m perimeter clean. Next refill due for FS-PT-02.',
      next_audit_due: plusDays(45),
      report_pdf_path: 'demo/fire-safety-audit.pdf',
    },
  ];

  const customerTrainings = [
    {
      training_id: 'ct-1',
      training_date: getIstDateOffset(-14),
      area_code: 2,
      location_name: 'Zone East — Residential Block & Staff Canteen',
      conducted_by: 'Basavaraj K. (Certified Mechanic) & R. S. Chauhan',
      attendance_total: 64,
      topics_covered: 'Suraksha hose expiry check, regulator O-ring safety, mercaptan leak smell protocol & 1906 emergency helpline.',
      photo_data_urls: [],
      attendance_pdf_path: 'demo/safety-clinic-area2.pdf',
    },
  ];

  const complaints = [
    {
      complaint_id: 'cmp-1',
      received_at: `${d1}T11:10:00+05:30`,
      source: '1906_HELPLINE',
      complaint_type: 'GAS_LEAK_EMERGENCY',
      consumer_name_ref: 'House 14, Block B (Hub East) — Consumer ID 00000000',
      area_code: 1,
      assigned_staff_name: 'Basavaraj K. (Mechanic)',
      resolution_notes: 'Attended in 32 mins. Replaced perished O-ring & leaky Suraksha hose; soap-bubble test passed.',
      resolved_at: `${d1}T11:42:00+05:30`,
      status: 'RESOLVED',
    },
  ];

  const godownChecklists = [
    {
      checklist_id: 'gc-1',
      check_date: today,
      cadence: 'DAILY',
      period_key: today,
      items_json: [
        { item: 'Security gate lock & unauthorized entry control verified', ok: true },
        { item: 'Full vs Empty cylinders segregated in marked bays & stacked within height limit', ok: true },
        { item: 'Mercaptan smell / leak check done across all bays (zero leakage)', ok: true },
        { item: '3-meter clear zone & high/low ventilation louvers unobstructed', ok: true },
        { item: 'DCP Fire Extinguishers accessible (Green Zone) & flameproof switches only (no loose cords)', ok: true },
      ],
      overall_status: 'PASS',
      remarks: 'Morning bay inspection clean.',
      godown_ic_by: 'u-gdn-4',
      godown_ic_name: 'S. K. Yadav',
      godown_ic_at: `${today}T07:45:00+05:30`,
      sup_verified_by: null,
      sup_verified_name: null,
      sup_verified_at: null,
      mgr_authenticated_by: null,
      mgr_authenticated_name: null,
      mgr_authenticated_at: null,
      verification_hash: null,
      is_locked: false,
    },
  ];

  const alerts = [
    {
      alert_id: 'alt-1',
      created_at: `${today}T08:00:00+05:30`,
      severity: 'WARNING',
      alert_type: 'STATUTORY_EXPIRY',
      doc_type: 'PUC',
      vehicle_reg_no: 'XX-01-DT-1001',
      trip_id: null,
      target_roles: ['DRIVER', 'OPS_MANAGER', 'AGENCY_HEAD'],
      message: 'XX-01-DT-1001 PUC Certificate expires in 9 days — enter renewed certificate or snooze 1 day.',
      acknowledged_by: null,
      acknowledged_name: null,
      acknowledged_at: null,
      snoozed_until: null,
      resolution_note: '',
    },
  ];

  const oicDirectives = [
    {
      directive_id: 'dir-1',
      title: 'Inspect all 3 delivery vehicles (3-wheelers) for PESO spark arrestor clamp & 1906 stencil legibility',
      discussion_notes: 'Discussed during morning briefing — ensure zero loose exhaust clamps before next IOCL Field Officer visit.',
      directive_type: 'TASK',
      policy_change_requested: false,
      policy_change_reason: '',
      due_date: plusDays(2),
      status: 'IN_PROGRESS',
      manager_completion_remarks: '',
      reported_eod_date: null,
      created_by: 'u-head-1',
      created_by_name: 'A. K. Nair',
      created_at: `${d1}T09:15:00+05:30`,
    },
    {
      directive_id: 'dir-2',
      title: 'Zero Personal UPI Policy: All cashless cylinder payments strictly via Agency UPI / POS',
      discussion_notes: 'Standing policy directive agreed between Agency Head and Manager.',
      directive_type: 'POLICY_ONLY',
      policy_change_requested: false,
      policy_change_reason: '',
      due_date: null,
      status: 'POLICY_ACTIVE',
      manager_completion_remarks: '',
      reported_eod_date: null,
      created_by: 'u-head-1',
      created_by_name: 'A. K. Nair',
      created_at: `${d2}T10:00:00+05:30`,
    },
  ];

  const delegatedTasks = [
    {
      task_id: 'tsk-1',
      parent_directive_id: null,
      title: 'Check Bay A DCP Fire Extinguisher pressure gauge & dry sand buckets',
      assigned_to_user_id: 'u-gdn-4',
      assigned_to_name: 'S. K. Yadav',
      assigned_to_role: 'GODOWN_KEEPER',
      created_date: d1,
      due_date: plusDays(1),
      status: 'PENDING',
      snoozed_until: null,
      snooze_count: 2,
      completion_note: '',
      sup_auth_by: null,
      sup_auth_name: null,
      sup_auth_at: null,
      manager_ok_by: null,
      manager_ok_name: null,
      manager_ok_at: null,
      manager_ok_remarks: '',
      included_in_eod_date: null,
      created_by: 'u-mgr-2',
      created_by_name: 'R. S. Chauhan',
      created_at: `${d1}T10:00:00+05:30`,
      completed_at: null,
    },
    {
      task_id: 'tsk-2',
      parent_directive_id: 'dir-1',
      title: 'Inspect XX-01-DT-1001 spark arrestor clamp & clean 1906 stencil',
      assigned_to_user_id: 'u-drv-5',
      assigned_to_name: 'Ramesh Kumar',
      assigned_to_role: 'DRIVER',
      created_date: d1,
      due_date: plusDays(1),
      status: 'AWAITING_SUP_AUTH',
      snoozed_until: null,
      snooze_count: 0,
      completion_note: 'Tightened exhaust clamp and repainted 1906 board.',
      sup_auth_by: null,
      sup_auth_name: null,
      sup_auth_at: null,
      manager_ok_by: null,
      manager_ok_name: null,
      manager_ok_at: null,
      manager_ok_remarks: '',
      included_in_eod_date: null,
      created_by: 'u-mgr-2',
      created_by_name: 'R. S. Chauhan',
      created_at: `${d1}T10:30:00+05:30`,
      completed_at: `${today}T12:15:00+05:30`,
    },
  ];

  const auditLogs = [
    {
      log_id: 1,
      user_id: 'u-head-1',
      full_name: 'A. K. Nair',
      mobile_no: '9845000001',
      role: 'AGENCY_HEAD',
      action_type: 'LOGIN',
      metadata_json: { note: 'Morning command inspection sign-in' },
      ip_or_device: 'Agency Head-WORKSTATION',
      created_at: `${today}T07:15:00+05:30`,
    },
    {
      log_id: 2,
      user_id: 'u-bill-8',
      full_name: 'Priya Sharma',
      mobile_no: '9845000008',
      role: 'BILLING_CLERK',
      action_type: 'INVOICE_ISSUED',
      metadata_json: { vehicle: 'XX-01-DT-1001', invoices_total: 52 },
      ip_or_device: 'BILLING-PC-01',
      created_at: `${today}T08:10:00+05:30`,
    },
    {
      log_id: 3,
      user_id: 'u-gdn-4',
      full_name: 'S. K. Yadav',
      mobile_no: '9845000004',
      role: 'GODOWN_KEEPER',
      action_type: 'GATE_OUT',
      metadata_json: { vehicle: 'XX-01-DT-1001', filled_14kg: 46, filled_19kg: 4, filled_5kg: 2 },
      ip_or_device: 'GDN-ANDROID-01',
      created_at: `${today}T08:30:00+05:30`,
    },
  ];

  const officeDocFilings = [
    {
      filing_id: 'odf-1',
      doc_name: '31-Day Monthly Vehicle Checklist Binder (Folder A)',
      folder_ref: 'OFF-REG-01',
      filing_date: today,
      remarks: 'All 3 active delivery vehicle sheets filed & serial checked.',
      filed_by: 'u-sup-3',
      filed_by_name: 'M. Venkatesh',
      filed_by_role: 'SHIFT_SUPERVISOR',
      filed_at: `${today}T09:10:00+05:30`,
    },
  ];

  const outcampusPending = [
    {
      pending_id: 'ocp-d1',
      report_date: d1,
      band_0_6_count: 5,
      band_7_9_count: 1,
      band_gt_9_count: 0,
      reason_7_9: 'Consumer away at Yelahanka training dett — confirmed delivery for tomorrow',
      reason_gt_9: '',
      updated_by: 'u-mgr-2',
      updated_by_name: 'R. S. Chauhan',
      updated_at: `${d1}T18:30:00+05:30`,
    },
  ];

  const monthKey = today.slice(0, 7);
  const dayNum = Number(today.slice(8, 10));
  const lateDay1 = `${monthKey}-${String(Math.max(1, dayNum > 6 ? 2 : dayNum - 2)).padStart(2, '0')}`;
  const lateDay2 = `${monthKey}-${String(Math.max(1, dayNum > 6 ? 5 : dayNum - 1)).padStart(2, '0')}`;

  const attendanceLogs = [
    {
      attendance_id: 'att-seed-1',
      attendance_date: lateDay1,
      user_id: 'u-drv-5',
      status: 'PRESENT_LATE',
      remarks: 'Reported 25 mins after 07:30 morning muster.',
      marked_by: 'u-mgr-2',
      marked_by_name: 'R. S. Chauhan',
      marked_at: `${lateDay1}T08:05:00+05:30`,
    },
    {
      attendance_id: 'att-seed-2',
      attendance_date: lateDay2,
      user_id: 'u-drv-5',
      status: 'PRESENT_LATE',
      remarks: 'Late arrival at Bay A muster (2nd late this month).',
      marked_by: 'u-mgr-2',
      marked_by_name: 'R. S. Chauhan',
      marked_at: `${lateDay2}T08:12:00+05:30`,
    },
    {
      attendance_id: 'att-seed-3',
      attendance_date: lateDay2,
      user_id: 'u-drv-6',
      status: 'PRESENT',
      remarks: 'On time',
      marked_by: 'u-mgr-2',
      marked_by_name: 'R. S. Chauhan',
      marked_at: `${lateDay2}T07:35:00+05:30`,
    },
    {
      attendance_id: 'att-seed-4',
      attendance_date: lateDay2,
      user_id: 'u-gdn-4',
      status: 'PRESENT',
      remarks: 'Opened godown bays at 07:15',
      marked_by: 'u-mgr-2',
      marked_by_name: 'R. S. Chauhan',
      marked_at: `${lateDay2}T07:35:00+05:30`,
    },
  ];

  const d6 = getIstDateOffset(-6);
  const creditSales = [
    {
      credit_sale_id: 'cs-seed-overdue-1',
      sale_date: d6,
      party_name: 'Demo Institutional Buyer — Hostel Mess & Canteen',
      destination_type: 'LGS',
      cylinders_14kg: 0,
      cylinders_19kg: 12,
      cylinders_5kg: 0,
      amount_inr: 20784.0,
      due_date: d1, // 5-day SLA expired yesterday -> triggers DAILY RED ALERT
      status: 'CREDIT_PENDING',
      payment_ref: '',
      remarks: 'Sent to Demo Hostel Mess on 5-day institutional credit; clear UTR promptly.',
      logged_by: 'u-bill-8',
      logged_by_name: 'Priya Sharma',
      logged_at: `${d6}T11:00:00+05:30`,
      cleared_by: null,
      cleared_by_name: null,
      cleared_at: null,
    },
    {
      credit_sale_id: 'cs-seed-active-2',
      sale_date: d2,
      party_name: 'Demo Institutional Buyer — Staff Mess Kitchen',
      destination_type: 'LGS',
      cylinders_14kg: 0,
      cylinders_19kg: 6,
      cylinders_5kg: 0,
      amount_inr: 10392.0,
      due_date: plusDays(3), // 3 days left inside 5-day SLA
      status: 'CREDIT_PENDING',
      payment_ref: '',
      remarks: 'Scheduled institutional credit clearing via official RTGS.',
      logged_by: 'u-bill-8',
      logged_by_name: 'Priya Sharma',
      logged_at: `${d2}T10:20:00+05:30`,
      cleared_by: null,
      cleared_by_name: null,
      cleared_at: null,
    },
  ];

  const cashAdvanceDrawals = [
    {
      drawal_id: 'adv-demo-001',
      drawal_code: 'ADV-2026-001',
      drawal_date: d3,
      cheque_no: 'CHQ-441802',
      bank_ref: 'SBI-AFJ-00441802',
      amount_inr: 5000,
      opening_carry_forward_inr: 0,
      total_available_inr: 5000,
      holder_user_id: 'u-mgr-2',
      holder_name: 'R. S. Chauhan',
      issued_by: 'u-acct-9',
      issued_by_name: 'A. K. Verma',
      issued_by_role: 'ACCOUNTS',
      status: 'ACTIVE',
      closing_balance_inr: null,
      closed_at: null,
      remarks: 'Standing ₹5,000 Manager petty & unloading cash advance (imprest)',
      created_at: `${d3}T09:30:00+05:30`,
    },
  ];

  const agencyExpenses = [
    {
      expense_id: 'exp-demo-001',
      expense_date: d2,
      category: 'STATIONERY_OFFICE',
      description: 'Register books, carbon pads & A4 printer paper for Dispatch/Billing',
      amount_inr: 650,
      bill_voucher_no: 'VCH-1041',
      justification: 'Required for daily manual backup register & A4 DSS printouts.',
      funding_source_type: 'CASH_ADVANCE_5000',
      other_funding_source: '',
      paid_from_cash_advance: true,
      advance_drawal_id: 'adv-demo-001',
      status: 'SANCTIONED_HEAD',
      logged_by: 'u-mgr-2',
      logged_by_name: 'R. S. Chauhan',
      logged_by_role: 'OPS_MANAGER',
      accounts_verified_by: 'u-acct-9',
      accounts_verified_name: 'A. K. Verma',
      accounts_verified_at: `${d2}T16:15:00+05:30`,
      accounts_remarks: 'Bill verified against stationery supplier receipt.',
      manager_forwarded_by: 'u-mgr-2',
      manager_forwarded_name: 'R. S. Chauhan',
      manager_forwarded_at: `${d2}T16:40:00+05:30`,
      manager_forward_remarks: 'Reviewed & forwarded to Agency Head for sanction.',
      head_decision: 'SANCTIONED',
      head_sanction_no: 'VITARAN/SANC/2026/001',
      head_remarks: 'Sanctioned within Agency Head ₹5,000 financial powers.',
      head_action_by: 'u-head-1',
      head_action_name: 'A. K. Nair',
      head_action_at: `${d2}T17:40:00+05:30`,
      rejected_by: null,
      rejected_by_name: null,
      rejected_reason: '',
      rejected_at: null,
      created_at: `${d2}T11:20:00+05:30`,
    },
    {
      expense_id: 'exp-demo-002',
      expense_date: d1,
      category: 'GODOWN_MAINT',
      description: 'Brass nozzle washers & rubber leak-test soap solution for SQC bay',
      amount_inr: 480,
      bill_voucher_no: 'VCH-1048',
      justification: 'Immediate safety replenishment for 10% SQC leak testing.',
      funding_source_type: 'CASH_ADVANCE_5000',
      other_funding_source: '',
      paid_from_cash_advance: true,
      advance_drawal_id: 'adv-demo-001',
      status: 'PENDING_HEAD',
      logged_by: 'u-mgr-2',
      logged_by_name: 'R. S. Chauhan',
      logged_by_role: 'OPS_MANAGER',
      accounts_verified_by: 'u-acct-9',
      accounts_verified_name: 'A. K. Verma',
      accounts_verified_at: `${d1}T15:50:00+05:30`,
      accounts_remarks: 'Rates & vendor cash memo verified; returned to Manager (≤ ₹5,000).',
      manager_forwarded_by: 'u-mgr-2',
      manager_forwarded_name: 'R. S. Chauhan',
      manager_forwarded_at: `${d1}T16:10:00+05:30`,
      manager_forward_remarks: 'Checked & forwarded to Agency Head for ₹5,000 sanction.',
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
      created_at: `${d1}T15:10:00+05:30`,
    },
    {
      expense_id: 'exp-demo-003',
      expense_date: d1,
      category: 'SAFETY_SUNDRIES',
      description: 'Annual PESO Earthing Grid Pit Reconditioning & Spark Arrestor Bulk Procurement',
      amount_inr: 8400,
      bill_voucher_no: 'QUO-8841',
      justification: 'Exceeds ₹5,000 Agency Head power; requires Agency Head Recommendation to Higher Authority.',
      funding_source_type: 'OTHER',
      other_funding_source: 'Direct Cheque / HQ Capital Sanction',
      paid_from_cash_advance: false,
      advance_drawal_id: null,
      status: 'PENDING_HEAD',
      logged_by: 'u-mgr-2',
      logged_by_name: 'R. S. Chauhan',
      logged_by_role: 'OPS_MANAGER',
      accounts_verified_by: 'u-acct-9',
      accounts_verified_name: 'A. K. Verma',
      accounts_verified_at: `${d1}T18:10:00+05:30`,
      accounts_remarks: 'Comparative quote checked; returned to Manager (> ₹5,000 Agency Head limit).',
      manager_forwarded_by: 'u-mgr-2',
      manager_forwarded_name: 'R. S. Chauhan',
      manager_forwarded_at: `${d1}T18:35:00+05:30`,
      manager_forward_remarks: 'Put up to Agency Head for Recommendation (> ₹5,000) to Higher Authority.',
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
      created_at: `${d1}T16:45:00+05:30`,
    },
    {
      expense_id: 'exp-demo-004',
      expense_date: today,
      category: 'VEHICLE_PETTY',
      description: 'Delivery three-wheeler hazard lamp wiring & reflector tape kit',
      amount_inr: 720,
      bill_voucher_no: 'VCH-1054',
      justification: 'Mandatory pre-trip CMVR night visibility compliance.',
      funding_source_type: 'OTHER',
      other_funding_source: 'Direct Station Petty Vendor Bill',
      paid_from_cash_advance: false,
      advance_drawal_id: null,
      status: 'PENDING_ACCOUNTS',
      logged_by: 'u-mgr-2',
      logged_by_name: 'R. S. Chauhan',
      logged_by_role: 'OPS_MANAGER',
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
      created_at: `${today}T10:15:00+05:30`,
    },
  ];

  const cashAdvanceRequisitions = [];
  const agencyPrintFormats = JSON.parse(JSON.stringify(DEFAULT_AGENCY_PRINT_FORMATS));

  return {
    staff,
    vehicles,
    trips,
    repairs,
    stockEntries,
    creditSales,
    cashAdvanceDrawals,
    agencyExpenses,
    cashAdvanceRequisitions,
    agencyPrintFormats,
    ioclAuditSchedules: buildInitialAuditSchedules(today),
    appImprovementIdeas: [
      {
        idea_id: 'idea-seed-1',
        category: 'Mobile UX',
        idea_text: 'Add quick barcode scan option for 19 kg commercial cylinders during plant truck unloading.',
        submitted_by: 'u-gdn-4',
        submitted_by_name: 'S. K. Yadav',
        submitted_by_role: 'GODOWN_KEEPER',
        created_at: `${d1}T15:40:00+05:30`,
      },
    ],
    eodSignoffs: [
      {
        signoff_id: 'eod-backlog-d5',
        stock_date: d5,
        opening_filled_total: 410,
        plant_receipts_total: 120,
        net_delivered_total: 118,
        net_closing_stock: 412,
        physical_counted_total: 412,
        physical_variance: 0,
        physical_verified_checked: true,
        authenticated_by: 'u-mgr-2',
        authenticated_name: 'R. S. Chauhan',
        authenticated_mobile: '9845000002',
        authenticated_at: `${d5}T19:00:00+05:30`,
        head_countersigned_by: 'u-head-1',
        head_countersigned_name: 'A. K. Nair',
        head_countersigned_at: `${d5}T19:35:00+05:30`,
        verification_hash: 'eod5a4f8b92c0178d',
        is_locked: true,
      },
    ],
    documentPrintFilings: [],
    documentPrintRequests: [
      {
        request_id: 'dpr-demo-overdue-1',
        doc_key: `DSS_2PAGE:${d3}`,
        doc_type: 'DSS_2PAGE',
        doc_title: `2-Page Daily Sales Summary (${d3}) — Awaiting Print`,
        doc_date: d3,
        folder_ref: 'Folder 6 & 7 — DSS & Bank Recon',
        landscape: false,
        html_content: `<div class="print-sheet"><h2 style="margin:0 0 6px;font-size:15px;">Vitaran LPG Agency (VITARAN) — 2-Page Daily Sales Summary</h2><div style="font-size:11px;margin-bottom:8px;">Date: ${d3} • Verified by Accounts (R. P. Kulkarni) • Digital UPI / POS / Prepaid</div><p style="font-size:11.5px;">Final sanitized statement submitted to Supervisor Print Queue for A4 hard-copy filing.</p></div>`,
        requested_by: 'u-acct-1',
        requested_by_name: 'R. P. Kulkarni',
        requested_by_role: 'ACCOUNTS',
        requested_at: `${d3}T18:20:00+05:30`,
        status: 'PENDING_PRINT',
        printed_by: null,
        printed_by_name: null,
        printed_by_role: null,
        printed_at: null,
        filing_remarks: '',
      },
    ],
    dssRecords,
    complianceDocs,
    fireEquipment,
    fireAudits,
    customerTrainings,
    complaints,
    godownChecklists,
    officeDocFilings,
    outcampusPending,
    dailySurpriseChecks: (() => {
      const yMgr = generateDailySurpriseCandidates(d1, 'MANAGER');
      const ySup = generateDailySurpriseCandidates(d1, 'SUPERVISOR');
      return [
        {
          check_id: `sc-mgr-${d1}`,
          check_date: d1,
          target_domain: 'MANAGER',
          candidates_json: yMgr,
          selected_check_code: yMgr[0].code,
          selected_check_title: yMgr[0].title,
          selected_check_category: yMgr[0].category,
          selected_metric_label: yMgr[0].metricLabel,
          selected_instructions: yMgr[0].instructions,
          approved_by: 'u-head-1',
          approved_by_name: 'A. K. Nair',
          approved_at: `${d1}T08:45:00+05:30`,
          head_note: 'Inspect hoses on departing morning lot.',
          status: 'REVIEWED_HEAD',
          submitted_by: 'u-mgr-2',
          submitted_by_name: 'R. S. Chauhan',
          submitted_at: `${d1}T17:40:00+05:30`,
          items_checked_count: 14,
          defects_found_count: 0,
          outcome: 'PASS',
          findings_remarks: '14 hoses/DPR sets inspected; expiry tags clean, zero leaks observed.',
          head_reviewed_by: 'u-head-1',
          head_reviewed_name: 'A. K. Nair',
          head_reviewed_at: `${d1}T19:05:00+05:30`,
          head_review_remarks: 'Noted with zero defects.',
        },
        {
          check_id: `sc-sup-${d1}`,
          check_date: d1,
          target_domain: 'SUPERVISOR',
          candidates_json: ySup,
          selected_check_code: ySup[1].code,
          selected_check_title: ySup[1].title,
          selected_check_category: ySup[1].category,
          selected_metric_label: ySup[1].metricLabel,
          selected_instructions: ySup[1].instructions,
          approved_by: 'u-head-1',
          approved_by_name: 'A. K. Nair',
          approved_at: `${d1}T08:46:00+05:30`,
          head_note: 'Verify platform scale zero first.',
          status: 'REVIEWED_HEAD',
          submitted_by: 'u-sup-3',
          submitted_by_name: 'M. Venkatesh',
          submitted_at: `${d1}T17:25:00+05:30`,
          items_checked_count: 5,
          defects_found_count: 0,
          outcome: 'PASS',
          findings_remarks: '5 random filled 14.2kg cylinders weighed within ±80g tolerance.',
          head_reviewed_by: 'u-head-1',
          head_reviewed_name: 'A. K. Nair',
          head_reviewed_at: `${d1}T19:06:00+05:30`,
          head_review_remarks: 'Scale tolerances compliant.',
        },
      ];
    })(),
    employeeTrainingRecords: [
      {
        record_id: 'etr-seed-1',
        training_date: getIstDateOffset(-10),
        training_type: 'SAFETY_LEAKAGE',
        training_topic: 'Suraksha Hose & Valve O-Ring Leak Test Drill',
        trainer_name: 'R. S. Chauhan (Manager)',
        duration_mins: 45,
        attendee_ids: ['u-gdn-4', 'u-drv-5', 'u-drv-6', 'u-codrv-7'],
        attendee_names: ['S. K. Yadav', 'Ramesh Kumar', 'Harish Gowda', 'Karthik N.'],
        attendee_count: 4,
        remarks: 'Practical soap-solution demonstration at Godown Bay A.',
        reported_by: 'u-mgr-2',
        reported_by_name: 'R. S. Chauhan',
        reported_to_head_at: `${getIstDateOffset(-10)}T16:30:00+05:30`,
        head_acknowledged_by: 'u-head-1',
        head_acknowledged_name: 'A. K. Nair',
        head_acknowledged_at: `${getIstDateOffset(-10)}T18:10:00+05:30`,
        head_remarks: 'Well conducted; repeat next fortnight for Mechanic.',
      },
      {
        record_id: 'etr-seed-2',
        training_date: d1,
        training_type: 'SOP_REFRESHER',
        training_topic: 'Cashless Delivery, UPI/POS & Zero-Cash Variance SOP',
        trainer_name: 'R. S. Chauhan (Manager)',
        duration_mins: 30,
        attendee_ids: ['u-drv-5', 'u-drv-6', 'u-bill-8'],
        attendee_names: ['Ramesh Kumar', 'Harish Gowda', 'Priya Sharma'],
        attendee_count: 3,
        remarks: 'Reviewed UPI slip verification & EOD billing reconciliation.',
        reported_by: 'u-mgr-2',
        reported_by_name: 'R. S. Chauhan',
        reported_to_head_at: `${d1}T17:15:00+05:30`,
        head_acknowledged_by: null,
        head_acknowledged_name: null,
        head_acknowledged_at: null,
        head_remarks: '',
      },
    ],
    quizAttempts: [],
    managerReports: [],
    ncoOfficeAuths: [],
    criticalMismatches: [],
    attendanceLogs,
    monthlyAttendanceSignoffs: [],
    alerts,
    oicDirectives,
    delegatedTasks,
    supervisedTraining: buildSupervisedTrainingSeed(nowIso, plusDays(3)),
    supervisorAfternoon: buildSupervisorAfternoonSeed(today, minusDays(1)),
    itSecurityLogs: [
      {
        log_id: 'itsec-seed-1',
        log_date: d1,
        log_type: 'IOCL_SDMS_LOW_PRIV_PROFILE',
        workstation_name: 'Billing Counter PC #1 (IOCL SDMS)',
        profile_or_account: 'vitaran_billing_ops (Standard Billing Clerk)',
        summary: 'Verified SDMS & Windows login operate on least-privilege billing profile without Admin/Delete rights.',
        findings: 'Zero unauthorized admin elevation; password age 14 days; auto-lock 5 mins active.',
        lower_priv_verified: true,
        endorsed_by: 'u-sup-3',
        endorsed_by_name: 'M. Venkatesh',
        endorsed_by_role: 'SHIFT_SUPERVISOR',
        endorsed_at: `${d1}T16:45:00+05:30`,
        head_reviewed_by: 'u-head-1',
        head_reviewed_name: 'A. K. Nair',
        head_reviewed_at: `${d1}T19:10:00+05:30`,
        head_remarks: 'Approved least-privilege IOCL profile posture.',
      },
      {
        log_id: 'itsec-seed-2',
        log_date: today,
        log_type: 'PC_USER_CREATION',
        workstation_name: 'Accounts Desk PC #2',
        profile_or_account: 'vitaran_acct_verifier (Standard Non-Admin)',
        summary: 'Reviewed OS Event Viewer Security & User Account creation log for unapproved accounts or USB mounts.',
        findings: 'No rogue local accounts created; USB mass-storage disabled for sales counter.',
        lower_priv_verified: true,
        endorsed_by: 'u-sup-3',
        endorsed_by_name: 'M. Venkatesh',
        endorsed_by_role: 'SHIFT_SUPERVISOR',
        endorsed_at: `${today}T10:15:00+05:30`,
        head_reviewed_by: null,
        head_reviewed_name: null,
        head_reviewed_at: null,
        head_remarks: '',
      },
    ],
    eodArchiveConfirmations: [
      {
        archive_id: 'eodarch-seed-d1',
        archive_date: getIstDateOffset(-1),
        previewed_at: `${getIstDateOffset(-1)}T18:10:00+05:30`,
        saved_to_pc: true,
        pc_folder_path: `D:\\VITARAN_EOD_Archives\\${getIstDateOffset(-1).slice(0, 7)}\\VITARAN_EOD_Stack_${getIstDateOffset(-1)}.html`,
        email_sent: true,
        email_recipients: 'archive@demo-agency.local',
        email_method: 'EML_ATTACHMENT',
        docs_ready_count: 6,
        stack_snapshot_hash: 'eod-seed-hash-d1',
        weekly_hdd_synced: false,
        hdd_week_key: '',
        hdd_drive_label: '',
        hdd_synced_at: null,
        supervisor_remarks: 'Daily 6-doc EOD stack archived to agency PC and emailed.',
        confirmed_by: 'u-sup-3',
        confirmed_by_name: 'M. Venkatesh',
        confirmed_by_role: 'SHIFT_SUPERVISOR',
        confirmed_at: `${getIstDateOffset(-1)}T18:15:00+05:30`,
        manager_status: 'VERIFIED',
        manager_verified_by: 'u-mgr-2',
        manager_verified_name: 'R. S. Chauhan',
        manager_verified_at: `${getIstDateOffset(-1)}T19:00:00+05:30`,
        manager_remarks: 'PC save & email dispatch verified.',
      },
      {
        archive_id: 'eodarch-seed-d3',
        archive_date: getIstDateOffset(-3),
        previewed_at: `${getIstDateOffset(-3)}T18:20:00+05:30`,
        saved_to_pc: true,
        pc_folder_path: `D:\\VITARAN_EOD_Archives\\${getIstDateOffset(-3).slice(0, 7)}\\VITARAN_EOD_Stack_${getIstDateOffset(-3)}.html`,
        email_sent: true,
        email_recipients: 'archive@demo-agency.local',
        email_method: 'EML_ATTACHMENT',
        docs_ready_count: 6,
        stack_snapshot_hash: 'eod-seed-hash-d3',
        weekly_hdd_synced: true,
        hdd_week_key: (() => {
          const dStr = getIstDateOffset(-3);
          const dt = new Date(`${dStr}T00:00:00+05:30`);
          const yr = dt.getFullYear();
          const start = new Date(`${yr}-01-01T00:00:00+05:30`);
          const wk = Math.ceil(((dt - start) / 86400000 + start.getDay() + 1) / 7);
          return `${yr}-W${String(wk).padStart(2, '0')}`;
        })(),
        hdd_drive_label: 'VITARAN-EXT-HDD-01 (WD 1TB)',
        hdd_synced_at: `${getIstDateOffset(-3)}T18:40:00+05:30`,
        supervisor_remarks: 'Daily EOD stack saved + weekly backup copied to External HDD.',
        confirmed_by: 'u-sup-3',
        confirmed_by_name: 'M. Venkatesh',
        confirmed_by_role: 'SHIFT_SUPERVISOR',
        confirmed_at: `${getIstDateOffset(-3)}T18:45:00+05:30`,
        manager_status: 'VERIFIED',
        manager_verified_by: 'u-mgr-2',
        manager_verified_name: 'R. S. Chauhan',
        manager_verified_at: `${getIstDateOffset(-3)}T19:15:00+05:30`,
        manager_remarks: 'Weekly external HDD backup verified.',
      },
    ],
    reportSnoozeRequests: [
      {
        snooze_id: 'rsn-seed-1',
        report_type: 'MORNING',
        target_date: getIstDateOffset(-6),
        reason: 'Sunday zero plant dispatch & scheduled civil maintenance; nil morning delivery roll-out.',
        status: 'APPROVED_BY_HEAD',
        requested_by: 'u-mgr-2',
        requested_by_name: 'R. S. Chauhan',
        requested_at: `${getIstDateOffset(-6)}T09:10:00+05:30`,
        head_by: 'u-head-1',
        head_by_name: 'A. K. Nair',
        head_at: `${getIstDateOffset(-6)}T10:05:00+05:30`,
        head_remarks: 'Approved nil-dispatch Morning Report exemption; verify gate register at EOD.',
      },
    ],
    otpTokens: {},
    otpRateLimits: {},
    loginAttempts: {},
    handoverCases: [],
    handoverParticipants: [],
    handoverPoints: [],
    handoverPointSnapshots: [],
    handoverAuthorityTransfers: [],
    handoverOnboardingRecords: [],
    handoverApprovals: [],
    handoverAcknowledgements: [],
    handoverDocuments: [],
    handoverAuditEvents: [],
    auditLogs,
    config: (() => {
      const { ocrApiKey: _omitOcr, ...cleanMandates } = DEFAULT_AGENCY_CONFIG.photoMandates || {};
      return {
        ...DEFAULT_AGENCY_CONFIG,
        setupCompleted: true,
        setupCompletedAt: `${today}T07:00:00+05:30`,
        agencyName: 'Vitaran Demo Gas Agency',
        shortCode: 'VTRN',
        distributorType: 'LPG Distributorship',
        sapCode: '100245',
        address: 'Plot 14, Industrial Estate, Demo City – 500001',
        bottlingPlantName: 'Regional LPG Bottling Plant',
        activeConsumers: 4000,
        fieldOfficerEmail: 'fo@demo-agency.local',
        eodArchiveEmail: 'archive@demo-agency.local',
        eodArchiveFolder: 'D:\\VITARAN_EOD_Archives',
        externalHddLabel: 'VITARAN-EXT-HDD-01 (1TB)',
        zoneLabels: { EAST: 'Zone A (East)', WEST: 'Zone B (West)' },
        areas: [
          { code: 1, zone: 'EAST', name: 'Sector 1' },
          { code: 2, zone: 'EAST', name: 'Sector 2' },
          { code: 3, zone: 'EAST', name: 'North Block' },
          { code: 4, zone: 'EAST', name: 'South Block' },
          { code: 5, zone: 'EAST', name: 'East Enclave' },
          { code: 6, zone: 'EAST', name: 'Market Road' },
          { code: 7, zone: 'WEST', name: 'West Block' },
          { code: 8, zone: 'WEST', name: 'Green Park' },
          { code: 9, zone: 'WEST', name: 'Station Road' },
          { code: 10, zone: 'WEST', name: 'Industrial Area' },
          { code: 11, zone: 'WEST', name: 'Ring Road' },
          { code: 12, zone: 'WEST', name: 'Lake View' },
        ],
        photoMandates: cleanMandates,
        selectedLogo: 'concept-1',
        godownInchargeUserId: 'u-gdn-4',
        godownInchargeName: 'S. K. Yadav',
        godownInchargeRole: 'GODOWN_KEEPER',
        godownInchargeAssignedBy: 'R. S. Chauhan',
        godownInchargeAssignedAt: `${today}T07:10:00+05:30`,
        version_no: 1,
        pending_manager_ack: false,
        updated_by_name: 'A. K. Nair',
        updated_at: `${today}T07:00:00+05:30`,
        manager_acked_name: 'R. S. Chauhan',
        manager_acked_at: `${today}T07:10:00+05:30`,
      };
    })(),
    templates: JSON.parse(JSON.stringify(DEFAULT_AGENCY_TEMPLATES)),
    nextLogId: 4,
  };
}

export function loadDb() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    const db = buildInitialDb();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    return db;
  }
  const parsed = JSON.parse(raw);
  let migrated = false;
  if (!parsed.oicDirectives) parsed.oicDirectives = [];
  if (!parsed.delegatedTasks) parsed.delegatedTasks = [];
  if (!parsed.otpTokens) parsed.otpTokens = {};
  if (!parsed.otpRateLimits) parsed.otpRateLimits = {};
  if (!parsed.loginAttempts) parsed.loginAttempts = {};
  if (!parsed.officeDocFilings) parsed.officeDocFilings = [];
  if (!parsed.outcampusPending) parsed.outcampusPending = [];
  if (!parsed.quizAttempts) parsed.quizAttempts = [];
  if (!parsed.managerReports) parsed.managerReports = [];
  if (!parsed.ncoOfficeAuths) parsed.ncoOfficeAuths = [];
  if (!parsed.criticalMismatches) parsed.criticalMismatches = [];
  if (!Array.isArray(parsed.dailySurpriseChecks)) {
    const d1 = getIstDateOffset(-1);
    const yMgr = generateDailySurpriseCandidates(d1, 'MANAGER');
    const ySup = generateDailySurpriseCandidates(d1, 'SUPERVISOR');
    parsed.dailySurpriseChecks = [
      {
        check_id: `sc-mgr-${d1}`,
        check_date: d1,
        target_domain: 'MANAGER',
        candidates_json: yMgr,
        selected_check_code: yMgr[0].code,
        selected_check_title: yMgr[0].title,
        selected_check_category: yMgr[0].category,
        selected_metric_label: yMgr[0].metricLabel,
        selected_instructions: yMgr[0].instructions,
        approved_by: 'u-head-1',
        approved_by_name: 'A. K. Nair',
        approved_at: `${d1}T08:45:00+05:30`,
        head_note: 'Inspect hoses on departing morning lot.',
        status: 'REVIEWED_HEAD',
        submitted_by: 'u-mgr-2',
        submitted_by_name: 'R. S. Chauhan',
        submitted_at: `${d1}T17:40:00+05:30`,
        items_checked_count: 14,
        defects_found_count: 0,
        outcome: 'PASS',
        findings_remarks: '14 hoses/DPR sets inspected; expiry tags clean, zero leaks observed.',
        head_reviewed_by: 'u-head-1',
        head_reviewed_name: 'A. K. Nair',
        head_reviewed_at: `${d1}T19:05:00+05:30`,
        head_review_remarks: 'Noted with zero defects.',
      },
      {
        check_id: `sc-sup-${d1}`,
        check_date: d1,
        target_domain: 'SUPERVISOR',
        candidates_json: ySup,
        selected_check_code: ySup[1].code,
        selected_check_title: ySup[1].title,
        selected_check_category: ySup[1].category,
        selected_metric_label: ySup[1].metricLabel,
        selected_instructions: ySup[1].instructions,
        approved_by: 'u-head-1',
        approved_by_name: 'A. K. Nair',
        approved_at: `${d1}T08:46:00+05:30`,
        head_note: 'Verify platform scale zero first.',
        status: 'REVIEWED_HEAD',
        submitted_by: 'u-sup-3',
        submitted_by_name: 'M. Venkatesh',
        submitted_at: `${d1}T17:25:00+05:30`,
        items_checked_count: 5,
        defects_found_count: 0,
        outcome: 'PASS',
        findings_remarks: '5 random filled 14.2kg cylinders weighed within ±80g tolerance.',
        head_reviewed_by: 'u-head-1',
        head_reviewed_name: 'A. K. Nair',
        head_reviewed_at: `${d1}T19:06:00+05:30`,
        head_review_remarks: 'Scale tolerances compliant.',
      },
    ];
    migrated = true;
  }
  if (!Array.isArray(parsed.employeeTrainingRecords)) {
    const d1 = getIstDateOffset(-1);
    parsed.employeeTrainingRecords = [
      {
        record_id: 'etr-seed-1',
        training_date: getIstDateOffset(-10),
        training_type: 'SAFETY_LEAKAGE',
        training_topic: 'Suraksha Hose & Valve O-Ring Leak Test Drill',
        trainer_name: 'R. S. Chauhan (Manager)',
        duration_mins: 45,
        attendee_ids: ['u-gdn-4', 'u-drv-5', 'u-drv-6', 'u-codrv-7'],
        attendee_names: ['S. K. Yadav', 'Ramesh Kumar', 'Harish Gowda', 'Karthik N.'],
        attendee_count: 4,
        remarks: 'Practical soap-solution demonstration at Godown Bay A.',
        reported_by: 'u-mgr-2',
        reported_by_name: 'R. S. Chauhan',
        reported_to_head_at: `${getIstDateOffset(-10)}T16:30:00+05:30`,
        head_acknowledged_by: 'u-head-1',
        head_acknowledged_name: 'A. K. Nair',
        head_acknowledged_at: `${getIstDateOffset(-10)}T18:10:00+05:30`,
        head_remarks: 'Well conducted; repeat next fortnight for Mechanic.',
      },
      {
        record_id: 'etr-seed-2',
        training_date: d1,
        training_type: 'SOP_REFRESHER',
        training_topic: 'Cashless Delivery, UPI/POS & Zero-Cash Variance SOP',
        trainer_name: 'R. S. Chauhan (Manager)',
        duration_mins: 30,
        attendee_ids: ['u-drv-5', 'u-drv-6', 'u-bill-8'],
        attendee_names: ['Ramesh Kumar', 'Harish Gowda', 'Priya Sharma'],
        attendee_count: 3,
        remarks: 'Reviewed UPI slip verification & EOD billing reconciliation.',
        reported_by: 'u-mgr-2',
        reported_by_name: 'R. S. Chauhan',
        reported_to_head_at: `${d1}T17:15:00+05:30`,
        head_acknowledged_by: null,
        head_acknowledged_name: null,
        head_acknowledged_at: null,
        head_remarks: '',
      },
    ];
    migrated = true;
  }
  if (!parsed.lateOverrides || typeof parsed.lateOverrides !== 'object') {
    parsed.lateOverrides = {};
    migrated = true;
  }
  if (!Array.isArray(parsed.itSecurityLogs)) {
    const todayIso = getIstToday();
    const d1Iso = getIstDateOffset(-1);
    parsed.itSecurityLogs = [
      {
        log_id: 'itsec-seed-1',
        log_date: d1Iso,
        log_type: 'IOCL_SDMS_LOW_PRIV_PROFILE',
        workstation_name: 'Billing Counter PC #1 (IOCL SDMS)',
        profile_or_account: 'vitaran_billing_ops (Standard Billing Clerk)',
        summary: 'Verified SDMS & Windows login operate on least-privilege billing profile without Admin/Delete rights.',
        findings: 'Zero unauthorized admin elevation; password age 14 days; auto-lock 5 mins active.',
        lower_priv_verified: true,
        endorsed_by: 'u-sup-3',
        endorsed_by_name: 'M. Venkatesh',
        endorsed_by_role: 'SHIFT_SUPERVISOR',
        endorsed_at: `${d1Iso}T16:45:00+05:30`,
        head_reviewed_by: 'u-head-1',
        head_reviewed_name: 'A. K. Nair',
        head_reviewed_at: `${d1Iso}T19:10:00+05:30`,
        head_remarks: 'Approved least-privilege IOCL profile posture.',
      },
      {
        log_id: 'itsec-seed-2',
        log_date: todayIso,
        log_type: 'PC_USER_CREATION',
        workstation_name: 'Accounts Desk PC #2',
        profile_or_account: 'vitaran_acct_verifier (Standard Non-Admin)',
        summary: 'Reviewed OS Event Viewer Security & User Account creation log for unapproved accounts or USB mounts.',
        findings: 'No rogue local accounts created; USB mass-storage disabled for sales counter.',
        lower_priv_verified: true,
        endorsed_by: 'u-sup-3',
        endorsed_by_name: 'M. Venkatesh',
        endorsed_by_role: 'SHIFT_SUPERVISOR',
        endorsed_at: `${todayIso}T10:15:00+05:30`,
        head_reviewed_by: null,
        head_reviewed_name: null,
        head_reviewed_at: null,
        head_remarks: '',
      },
    ];
    migrated = true;
  }
  if (!Array.isArray(parsed.eodArchiveConfirmations)) {
    const d1Iso = getIstDateOffset(-1);
    const d3Iso = getIstDateOffset(-3);
    const dt3 = new Date(`${d3Iso}T00:00:00+05:30`);
    const yr3 = dt3.getFullYear();
    const start3 = new Date(`${yr3}-01-01T00:00:00+05:30`);
    const wk3 = `${yr3}-W${String(Math.ceil(((dt3 - start3) / 86400000 + start3.getDay() + 1) / 7)).padStart(2, '0')}`;
    parsed.eodArchiveConfirmations = [
      {
        archive_id: 'eodarch-seed-d1',
        archive_date: d1Iso,
        previewed_at: `${d1Iso}T18:10:00+05:30`,
        saved_to_pc: true,
        pc_folder_path: `D:\\VITARAN_EOD_Archives\\${d1Iso.slice(0, 7)}\\VITARAN_EOD_Stack_${d1Iso}.html`,
        email_sent: true,
        email_recipients: 'archive@demo-agency.local',
        email_method: 'EML_ATTACHMENT',
        docs_ready_count: 6,
        stack_snapshot_hash: 'eod-seed-hash-d1',
        weekly_hdd_synced: false,
        hdd_week_key: '',
        hdd_drive_label: '',
        hdd_synced_at: null,
        supervisor_remarks: 'Daily 6-doc EOD stack archived to agency PC and emailed.',
        confirmed_by: 'u-sup-3',
        confirmed_by_name: 'M. Venkatesh',
        confirmed_by_role: 'SHIFT_SUPERVISOR',
        confirmed_at: `${d1Iso}T18:15:00+05:30`,
        manager_status: 'VERIFIED',
        manager_verified_by: 'u-mgr-2',
        manager_verified_name: 'R. S. Chauhan',
        manager_verified_at: `${d1Iso}T19:00:00+05:30`,
        manager_remarks: 'PC save & email dispatch verified.',
      },
      {
        archive_id: 'eodarch-seed-d3',
        archive_date: d3Iso,
        previewed_at: `${d3Iso}T18:20:00+05:30`,
        saved_to_pc: true,
        pc_folder_path: `D:\\VITARAN_EOD_Archives\\${d3Iso.slice(0, 7)}\\VITARAN_EOD_Stack_${d3Iso}.html`,
        email_sent: true,
        email_recipients: 'archive@demo-agency.local',
        email_method: 'EML_ATTACHMENT',
        docs_ready_count: 6,
        stack_snapshot_hash: 'eod-seed-hash-d3',
        weekly_hdd_synced: true,
        hdd_week_key: wk3,
        hdd_drive_label: 'VITARAN-EXT-HDD-01 (WD 1TB)',
        hdd_synced_at: `${d3Iso}T18:40:00+05:30`,
        supervisor_remarks: 'Daily EOD stack saved + weekly backup copied to External HDD.',
        confirmed_by: 'u-sup-3',
        confirmed_by_name: 'M. Venkatesh',
        confirmed_by_role: 'SHIFT_SUPERVISOR',
        confirmed_at: `${d3Iso}T18:45:00+05:30`,
        manager_status: 'VERIFIED',
        manager_verified_by: 'u-mgr-2',
        manager_verified_name: 'R. S. Chauhan',
        manager_verified_at: `${d3Iso}T19:15:00+05:30`,
        manager_remarks: 'Weekly external HDD backup verified.',
      },
    ];
    migrated = true;
  }
  if (!Array.isArray(parsed.reportSnoozeRequests)) {
    const d6Iso = getIstDateOffset(-6);
    parsed.reportSnoozeRequests = [
      {
        snooze_id: 'rsn-seed-1',
        report_type: 'MORNING',
        target_date: d6Iso,
        reason: 'Sunday zero plant dispatch & scheduled civil maintenance; nil morning delivery roll-out.',
        status: 'APPROVED_BY_HEAD',
        requested_by: 'u-mgr-2',
        requested_by_name: 'R. S. Chauhan',
        requested_at: `${d6Iso}T09:10:00+05:30`,
        head_by: 'u-head-1',
        head_by_name: 'A. K. Nair',
        head_at: `${d6Iso}T10:05:00+05:30`,
        head_remarks: 'Approved nil-dispatch Morning Report exemption; verify gate register at EOD.',
      },
    ];
    migrated = true;
  }
  if (!Array.isArray(parsed.attendanceLogs)) {
    const t = getIstToday();
    const mk = t.slice(0, 7);
    const dn = Number(t.slice(8, 10));
    const ld1 = `${mk}-${String(Math.max(1, dn > 6 ? 2 : dn - 2)).padStart(2, '0')}`;
    const ld2 = `${mk}-${String(Math.max(1, dn > 6 ? 5 : dn - 1)).padStart(2, '0')}`;
    parsed.attendanceLogs = [
      {
        attendance_id: 'att-seed-1',
        attendance_date: ld1,
        user_id: 'u-drv-5',
        status: 'PRESENT_LATE',
        remarks: 'Reported 25 mins after 07:30 morning muster.',
        marked_by: 'u-mgr-2',
        marked_by_name: 'R. S. Chauhan',
        marked_at: `${ld1}T08:05:00+05:30`,
      },
      {
        attendance_id: 'att-seed-2',
        attendance_date: ld2,
        user_id: 'u-drv-5',
        status: 'PRESENT_LATE',
        remarks: 'Late arrival at Bay A muster (2nd late this month).',
        marked_by: 'u-mgr-2',
        marked_by_name: 'R. S. Chauhan',
        marked_at: `${ld2}T08:12:00+05:30`,
      },
    ];
  }
  if (!Array.isArray(parsed.monthlyAttendanceSignoffs)) parsed.monthlyAttendanceSignoffs = [];
  if (!Array.isArray(parsed.ioclAuditSchedules)) {
    parsed.ioclAuditSchedules = buildInitialAuditSchedules(getIstToday());
  }
  if (!Array.isArray(parsed.appImprovementIdeas)) {
    parsed.appImprovementIdeas = [
      {
        idea_id: 'idea-seed-1',
        category: 'Mobile UX',
        idea_text: 'Add quick barcode scan option for 19 kg commercial cylinders during plant truck unloading.',
        submitted_by: 'u-gdn-4',
        submitted_by_name: 'S. K. Yadav',
        submitted_by_role: 'GODOWN_KEEPER',
        created_at: `${getIstDateOffset(-1)}T15:40:00+05:30`,
      },
    ];
  }
  if (parsed.config.appImprovementIdeasEnabled === undefined) {
    parsed.config.appImprovementIdeasEnabled = true;
  }
  if (!Array.isArray(parsed.creditSales)) {
    const d1 = getIstDateOffset(-1);
    const d2 = getIstDateOffset(-2);
    const d6 = getIstDateOffset(-6);
    const p3 = getIstDateOffset(3);
    parsed.creditSales = [
      {
        credit_sale_id: 'cs-seed-overdue-1',
        sale_date: d6,
        party_name: 'Demo Institutional Buyer — Hostel Mess & Canteen',
        destination_type: 'LGS',
        cylinders_14kg: 0,
        cylinders_19kg: 12,
        cylinders_5kg: 0,
        amount_inr: 20784.0,
        due_date: d1,
        status: 'CREDIT_PENDING',
        payment_ref: '',
        remarks: 'Sent to Demo Hostel Mess on 5-day institutional credit; clear UTR promptly.',
        logged_by: 'u-bill-8',
        logged_by_name: 'Priya Sharma',
        logged_at: `${d6}T11:00:00+05:30`,
        cleared_by: null,
        cleared_by_name: null,
        cleared_at: null,
      },
      {
        credit_sale_id: 'cs-seed-active-2',
        sale_date: d2,
        party_name: 'Demo Institutional Buyer — Staff Mess Kitchen',
        destination_type: 'LGS',
        cylinders_14kg: 0,
        cylinders_19kg: 6,
        cylinders_5kg: 0,
        amount_inr: 10392.0,
        due_date: p3,
        status: 'CREDIT_PENDING',
        payment_ref: '',
        remarks: 'Scheduled institutional credit clearing via official RTGS.',
        logged_by: 'u-bill-8',
        logged_by_name: 'Priya Sharma',
        logged_at: `${d2}T10:20:00+05:30`,
        cleared_by: null,
        cleared_by_name: null,
        cleared_at: null,
      },
    ];
  }
  (parsed.stockEntries || []).forEach((s) => {
    if (!s.payment_status) s.payment_status = 'PAID';
    if (s.invoice_amount_inr === undefined) s.invoice_amount_inr = 0;
    if (s.labour_charges_inr === undefined) s.labour_charges_inr = 0;
    if (s.entry_type === 'OPENING_STOCK' && Number(s.labour_charges_inr) > 0) {
      s.labour_charges_inr = 0;
      s.labour_remarks = '';
      s.labour_logged_by = null;
      s.labour_logged_by_name = null;
      s.labour_logged_by_role = null;
      s.labour_logged_at = null;
      s.labour_paid_from_advance = false;
      s.labour_advance_drawal_id = null;
      migrated = true;
    }
    if (s.entry_id === 'stk-plant-today') {
      if (!s.labour_logged_by_role) {
        s.labour_logged_by_role = 'OPS_MANAGER';
        migrated = true;
      }
      if (s.labour_paid_from_advance === undefined) {
        s.labour_paid_from_advance = true;
        s.labour_advance_drawal_id = 'adv-demo-001';
        migrated = true;
      }
      if (!s.godown_checks_completed_at) {
        const ts = s.created_at || new Date().toISOString();
        s.godown_receipt_checks_json = buildSeedGodownReceiptChecks(ts, 'S. K. Yadav');
        s.godown_checks_completed_by = 'u-gdn-4';
        s.godown_checks_completed_name = 'S. K. Yadav';
        s.godown_checks_completed_at = ts;
      }
    }
    if (s.labour_logged_by_role === undefined) s.labour_logged_by_role = s.labour_logged_by ? 'OPS_MANAGER' : null;
    if (s.labour_paid_from_advance === undefined) s.labour_paid_from_advance = false;
    if (s.labour_advance_drawal_id === undefined) s.labour_advance_drawal_id = null;
    if (s.godown_receipt_checks_json === undefined) s.godown_receipt_checks_json = null;
    if (s.godown_checks_completed_at === undefined) s.godown_checks_completed_at = null;
    if (s.manager_receipt_checks_json === undefined) s.manager_receipt_checks_json = null;
    if (s.manager_checks_completed_at === undefined) s.manager_checks_completed_at = null;
    if (s.manager_receipt_remarks === undefined) s.manager_receipt_remarks = '';
  });
  if (!Array.isArray(parsed.cashAdvanceDrawals) || !parsed.cashAdvanceDrawals.length) {
    const freshAdv = buildInitialDb();
    parsed.cashAdvanceDrawals = freshAdv.cashAdvanceDrawals;
    migrated = true;
  }
  if (!Array.isArray(parsed.agencyExpenses)) {
    const freshExp = buildInitialDb();
    parsed.agencyExpenses = freshExp.agencyExpenses;
    migrated = true;
  } else {
    parsed.agencyExpenses.forEach((e) => {
      if (!e.status) {
        e.status = e.head_action_at
          ? Number(e.amount_inr || 0) > 5000
            ? 'RECOMMENDED_BY_HEAD'
            : 'SANCTIONED_HEAD'
          : e.accounts_verified_at
          ? 'PENDING_HEAD'
          : 'PENDING_ACCOUNTS';
        migrated = true;
      }
      if (e.justification === undefined) e.justification = '';
      if (e.funding_source_type === undefined) e.funding_source_type = e.paid_from_cash_advance ? 'CASH_ADVANCE_5000' : 'OTHER';
      if (e.other_funding_source === undefined) e.other_funding_source = '';
      if (e.accounts_remarks === undefined) e.accounts_remarks = '';
      if (e.accounts_approval_format_name === undefined) e.accounts_approval_format_name = '';
      if (e.accounts_approval_format_path === undefined) e.accounts_approval_format_path = null;
      if (e.accounts_approval_format_data_url === undefined) e.accounts_approval_format_data_url = null;
      if (e.manager_forwarded_by === undefined) e.manager_forwarded_by = null;
      if (e.manager_forwarded_name === undefined) e.manager_forwarded_name = null;
      if (e.manager_forwarded_at === undefined) e.manager_forwarded_at = null;
      if (e.manager_forward_remarks === undefined) e.manager_forward_remarks = '';
      if (e.head_decision === undefined) e.head_decision = null;
      if (e.head_sanction_no === undefined) e.head_sanction_no = '';
      if (e.head_remarks === undefined) e.head_remarks = '';
      if (e.head_action_at === undefined) e.head_action_at = null;
      if (e.rejected_at === undefined) e.rejected_at = null;
      if (e.rejected_reason === undefined) e.rejected_reason = '';
    });
  }
  if (!Array.isArray(parsed.cashAdvanceRequisitions)) {
    parsed.cashAdvanceRequisitions = [];
    migrated = true;
  }
  if (!Array.isArray(parsed.documentPrintFilings)) {
    parsed.documentPrintFilings = [];
    migrated = true;
  }
  if (!Array.isArray(parsed.documentPrintRequests)) {
    parsed.documentPrintRequests = [];
    migrated = true;
  }
  if (parsed.config && parsed.config.upiId === 'vitaran.indane@sbi') {
    delete parsed.config.upiId;
    migrated = true;
  }
  if (!parsed.agencyPrintFormats || typeof parsed.agencyPrintFormats !== 'object') {
    parsed.agencyPrintFormats = JSON.parse(JSON.stringify(DEFAULT_AGENCY_PRINT_FORMATS));
    migrated = true;
  } else {
    Object.keys(DEFAULT_AGENCY_PRINT_FORMATS).forEach((k) => {
      if (!parsed.agencyPrintFormats[k]) {
        parsed.agencyPrintFormats[k] = JSON.parse(JSON.stringify(DEFAULT_AGENCY_PRINT_FORMATS[k]));
        migrated = true;
      } else {
        const f = parsed.agencyPrintFormats[k];
        if (f.template_version === undefined) { f.template_version = 1; migrated = true; }
        if (!f.approval_status) { f.approval_status = 'APPROVED'; migrated = true; }
        if (!Array.isArray(f.approval_history)) { f.approval_history = []; migrated = true; }
        if (f.approved_at && !f.approved_by_role) { f.approved_by_role = 'OPS_MANAGER'; migrated = true; }
        if (f.approval_status === 'PENDING_MANAGER_APPROVAL' && !f.expires_at && f.submitted_at) {
          const subMs = Date.parse(f.submitted_at);
          if (!Number.isNaN(subMs)) {
            f.expires_at = new Date(subMs + 2 * 24 * 60 * 60 * 1000).toISOString();
            migrated = true;
          }
        } else if (f.approval_status !== 'PENDING_MANAGER_APPROVAL' && f.expires_at) {
          f.expires_at = null;
          migrated = true;
        }
      }
    });
  }
  if (Array.isArray(parsed.dssRecords)) {
    parsed.dssRecords.forEach((d) => {
      if (d.website_sales_inr === undefined) { d.website_sales_inr = 0; migrated = true; }
      if (d.counter_pos_sales_inr === undefined) { d.counter_pos_sales_inr = 0; migrated = true; }
      if (d.pos_batch_ref === undefined) { d.pos_batch_ref = ''; migrated = true; }
      if (!d.payment_recon_status) { d.payment_recon_status = 'PAID_CONFIRMED'; migrated = true; }
      if (d.unmatched_txn_count === undefined) { d.unmatched_txn_count = 0; migrated = true; }
      if (!d.bank_settlement_status) { d.bank_settlement_status = 'UNSETTLED'; migrated = true; }
      if (d.bank_settlement_ref === undefined) { d.bank_settlement_ref = ''; migrated = true; }
    });
  }
  if (!parsed.config.selectedLogo) parsed.config.selectedLogo = 'concept-1';
  if (Array.isArray(parsed.staff)) {
    parsed.staff.forEach((s) => {
      if (!s.designation) {
        s.designation =
          s.role === 'AGENCY_HEAD'
            ? 'Agency Head'
            : s.role === 'OPS_MANAGER'
            ? 'Manager'
            : s.role === 'SHIFT_SUPERVISOR'
            ? 'Supervisor'
            : null;
        if (s.designation) migrated = true;
      }
      if (s.assigned_bay === 'Godown Supervising Supervisor') {
        s.assigned_bay = 'Godown Supervisor';
        migrated = true;
      }
    });
  }
  if (Array.isArray(parsed.config.areas)) {
    parsed.config.areas.forEach((a) => {
      if (!a.zone) {
        a.zone = /west|zone\s*b/i.test(String(a.name || ''))
          ? 'WEST'
          : 'EAST';
        migrated = true;
      }
    });
  }
  if (!('accountsExpenseFormat' in parsed.config)) {
    parsed.config.accountsExpenseFormat = null;
    migrated = true;
  }
  if (!parsed.config.areasGovernance) {
    parsed.config.areasGovernance = {
      firstRunConfirmed: false,
      status: 'PENDING_FIRST_RUN',
      pendingAreas: null,
      submittedBy: null,
      submittedByName: null,
      submittedByRole: null,
      submittedAt: null,
      approvedBy: null,
      approvedByName: null,
      approvedByRole: null,
      approvedAt: null,
      remarks: '',
    };
    migrated = true;
  }
  if (!parsed.config.headCapabilities) parsed.config.headCapabilities = { ...DEFAULT_HEAD_CAPABILITIES };
  if (!Array.isArray(parsed.config.disabledRoles)) parsed.config.disabledRoles = [];
  if (!parsed.config.photoMandates) {
    parsed.config.photoMandates = {
      mandate_godown_register_photo: false,
      mandate_driver_logbook_photo: false,
    };
  } else if ('ocrApiKey' in parsed.config.photoMandates) {
    delete parsed.config.photoMandates.ocrApiKey;
    migrated = true;
  }
  const seedUsers = [
    withSeededPinHash({
      user_id: 'u-super-0',
      full_name: 'System Administrator',
      designation: 'System Administration',
      mobile_no: '9845000001',
      role: 'SUPERADMIN',
      role_rank: 0,
      is_app_owner: true,
      must_change_password: true,
      staff_roster_verified: true,
      assigned_bay: 'System Governance',
      is_active: true,
    }),
    withSeededPinHash({
      user_id: 'u-exec-0',
      full_name: 'R. Menon',
      designation: 'Executive Director · Agency Oversight',
      mobile_no: '9845000091',
      role: 'EXECUTIVE_DIRECTOR',
      role_rank: 0,
      is_app_owner: false,
      must_change_password: true,
      staff_roster_verified: true,
      assigned_bay: 'Executive Oversight (Executive Director)',
      is_active: true,
    }),
    withSeededPinHash({
      user_id: 'u-chair-0',
      full_name: 'S. Nair',
      designation: 'Board Chair · VITARAN Management Committee',
      mobile_no: '9845000092',
      role: 'BOARD_CHAIR',
      role_rank: 0,
      is_app_owner: false,
      must_change_password: true,
      staff_roster_verified: true,
      assigned_bay: 'Executive Oversight (Board Chair)',
      is_active: true,
    }),
  ];
  seedUsers.reverse().forEach((su) => {
    const existing = parsed.staff.find((s) => s.user_id === su.user_id || s.role === su.role);
    if (!existing) {
      parsed.staff.unshift(su);
      migrated = true;
    } else if (su.user_id === 'u-super-0' && existing.mobile_no === '9845000000') {
      existing.mobile_no = '9845000001';
      migrated = true;
    }
  });
  parsed.staff.forEach((s) => {
    if (s.pin !== undefined) {
      const salt = s.pin_salt || generateDemoSalt();
      s.pin_salt = salt;
      s.pin_hash = syncSha256Hex(`${salt}:${String(s.pin)}`);
      delete s.pin;
      migrated = true;
    } else if (!s.pin_hash || !s.pin_salt) {
      const hashed = withSeededPinHash(s);
      s.pin_salt = hashed.pin_salt;
      s.pin_hash = hashed.pin_hash;
      migrated = true;
    }
    if (s.must_change_password === undefined) s.must_change_password = true;
    if (s.staff_roster_verified === undefined) {
      s.staff_roster_verified = !['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'].includes(s.role);
    }
    if (s.is_app_owner === undefined) s.is_app_owner = s.role === 'SUPERADMIN';
    if (s.role === 'SUPERADMIN' && s.full_name !== 'System Administrator') {
      s.full_name = 'System Administrator';
      s.designation = 'System Administration';
      s.assigned_bay = 'System Governance';
      migrated = true;
    }
    if (!s.gender) {
      if (['u-bill-8', 'u-acct-9'].includes(s.user_id)) s.gender = 'F';
      else if (s.role === 'SUPERADMIN') s.gender = 'OTHER';
      else s.gender = 'M';
    }
    if (s.avatar_icon_id === undefined) s.avatar_icon_id = null;
    if (s.failed_login_count === undefined) s.failed_login_count = 0;
    if (s.failed_login_date === undefined) s.failed_login_date = null;
    if (s.account_locked_at === undefined) s.account_locked_at = null;
    if (s.account_lock_reason === undefined) s.account_lock_reason = '';
    if (s.last_password_reset_at === undefined) s.last_password_reset_at = null;
    if (!Array.isArray(s.assigned_roles) || !s.assigned_roles.length) s.assigned_roles = [s.role];
    if (!Array.isArray(s.active_roles) || !s.active_roles.length) s.active_roles = [s.role];
    if (!s.pay_role) s.pay_role = s.role;
    const payOrAnySec = requiresSecurityPass(s.pay_role) || s.assigned_roles.some((r) => requiresSecurityPass(r));
    if (!payOrAnySec) {
      s.security_pass_no = null;
      s.security_pass_valid_from = null;
      s.security_pass_valid_till = null;
      s.security_pass_issued_by = null;
    } else if (!s.security_pass_no && s.is_active) {
      s.security_pass_no = `Hub-JLH-SEC-2026-${String(s.mobile_no || '').slice(-3) || '001'}`;
      s.security_pass_valid_from = getIstDateOffset(-90);
      s.security_pass_valid_till = s.user_id === 'u-codrv-7' ? getIstDateOffset(8) : getIstDateOffset(180);
      s.security_pass_issued_by = 'Agency Security & Gate Admin';
    }
  });
  if (!parsed.config.onboardingDelegation) {
    parsed.config.onboardingDelegation = { ...(DEFAULT_AGENCY_CONFIG.onboardingDelegation || { enabled: true, roles: ['DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER', 'BILLING_CLERK'] }) };
    migrated = true;
  }
  if (Array.isArray(parsed.config.onboardingDelegation.roles) && !parsed.config.onboardingDelegation.roles.includes('BILLING_CLERK')) {
    parsed.config.onboardingDelegation.roles = [...parsed.config.onboardingDelegation.roles, 'BILLING_CLERK'];
    migrated = true;
  }
  if (!parsed.supervisedTraining || typeof parsed.supervisedTraining !== 'object') {
    parsed.supervisedTraining = buildSupervisedTrainingSeed(new Date().toISOString(), getIstDateOffset(3));
    migrated = true;
  }
  if (!parsed.config.godownInchargeUserId) {
    parsed.config.godownInchargeUserId = 'u-gdn-4';
    parsed.config.godownInchargeName = 'S. K. Yadav';
    parsed.config.godownInchargeRole = 'GODOWN_KEEPER';
  }
  const handoverCollections = [
    'handoverCases',
    'handoverParticipants',
    'handoverPoints',
    'handoverPointSnapshots',
    'handoverAuthorityTransfers',
    'handoverOnboardingRecords',
    'handoverApprovals',
    'handoverAcknowledgements',
    'handoverDocuments',
    'handoverAuditEvents',
    'activeSessions',
    'padLedger',
    'essentialDataTrackers',
  ];
  handoverCollections.forEach((col) => {
    if (!Array.isArray(parsed[col])) {
      parsed[col] = [];
      migrated = true;
    }
  });
  if (migrated) {
    saveDb(parsed);
  }
  return parsed;
}

export function saveDb(db) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

export function resetDemoDb() {
  const db = buildInitialDb();
  saveDb(db);
  localStorage.removeItem(SESSIONS_REGISTRY_KEY);
  return db;
}

function readSessionsRegistry() {
  try {
    const arr = JSON.parse(localStorage.getItem(SESSIONS_REGISTRY_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function writeSessionsRegistry(arr) {
  localStorage.setItem(SESSIONS_REGISTRY_KEY, JSON.stringify(arr || []));
}

export function getDemoActiveSessions(userId = null) {
  const all = readSessionsRegistry();
  return userId ? all.filter((s) => s.user_id === userId) : all;
}

export function getDemoSessionMeta() {
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
}

let _sessSeq = 0;
export function setDemoSessionMeta(userId, explicitToken = null) {
  const now = Date.now();
  _sessSeq += 1;
  const sessionToken =
    explicitToken ||
    `sess-${now}-${_sessSeq}-${Math.random().toString(36).slice(2, 10)}`;
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({ userId, sessionToken, loginAt: now, lastActivityAt: now })
  );
  let all = readSessionsRegistry().filter((s) => s.session_token !== sessionToken);
  all.push({
    session_token: sessionToken,
    user_id: userId,
    device_id: getDeviceId(),
    created_at: now,
    seq: _sessSeq,
    last_seen_at: now,
  });
  // Max 2 simultaneous logins per user: silently evict oldest beyond 2 (newest first)
  const forUser = all
    .filter((s) => s.user_id === userId)
    .sort((a, b) => Number(b.created_at || 0) - Number(a.created_at || 0) || Number(b.seq || 0) - Number(a.seq || 0));
  const keepTokens = new Set(forUser.slice(0, 2).map((s) => s.session_token));
  all = all.filter((s) => s.user_id !== userId || keepTokens.has(s.session_token));
  writeSessionsRegistry(all);
  return sessionToken;
}

export function revokeDemoSession(userId, sessionToken) {
  if (!userId && !sessionToken) return;
  const all = readSessionsRegistry();
  const next = all.filter((s) => {
    if (sessionToken) return s.session_token !== sessionToken;
    return s.user_id !== userId;
  });
  if (next.length !== all.length) writeSessionsRegistry(next);
}

export function getDemoSessionUser() {
  const meta = getDemoSessionMeta();
  if (!meta?.userId || !Number.isFinite(meta.loginAt) || !Number.isFinite(meta.lastActivityAt)) {
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
  const db = loadDb();
  // Silently invalidate if this session token was evicted by a newer login (> 2 simultaneous logins)
  if (meta.sessionToken) {
    const activeForUser = getDemoActiveSessions(meta.userId);
    if (activeForUser.length > 0 && !activeForUser.some((s) => s.session_token === meta.sessionToken)) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
  }
  const user = db.staff.find((s) => s.user_id === meta.userId);
  const disabledRoles = db.config?.disabledRoles || [];
  if (!user || !user.is_active || user.account_locked_at) {
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
  const activeRoles = (Array.isArray(user.active_roles) && user.active_roles.length ? user.active_roles : [user.role]).filter(
    (r) => r === 'SUPERADMIN' || !disabledRoles.includes(r)
  );
  if (!activeRoles.length) {
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
  const maxHrs = Number(db.config?.antiFraud?.sessionMaxHours || 12);
  const idleMins = Number(db.config?.antiFraud?.idleTimeoutMins || 30);
  const now = Date.now();
  if (now - meta.loginAt > maxHrs * 3600000 || now - meta.lastActivityAt > idleMins * 60000) {
    appendDemoAudit(db, user, 'SESSION_EXPIRED', { maxHrs, idleMins });
    saveDb(db);
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
  meta.lastActivityAt = now;
  localStorage.setItem(SESSION_KEY, JSON.stringify(meta));
  const cleanUser = sanitizeStaffRecord(user);
  const linked = (db.staff || [])
    .filter((s) => s.is_active && !s.account_locked_at && s.mobile_no === user.mobile_no && s.role !== user.role && ['SUPERADMIN', 'AGENCY_HEAD'].includes(user.role) && ['SUPERADMIN', 'AGENCY_HEAD'].includes(s.role))
    .map((s) => ({ user_id: s.user_id, full_name: s.full_name, role: s.role, mobile_no: s.mobile_no }));
  if (linked.length) {
    cleanUser._linkedAccounts = [
      { user_id: cleanUser.user_id, full_name: cleanUser.full_name, role: cleanUser.role, mobile_no: cleanUser.mobile_no },
      ...linked,
    ];
  }
  return cleanUser;
}

export function appendDemoAudit(db, actor, actionType, metadata = {}) {
  const entry = {
    log_id: db.nextLogId++,
    user_id: actor?.user_id || null,
    full_name: actor?.full_name || 'SYSTEM',
    mobile_no: actor?.mobile_no || '0000000000',
    role: actor?.role || 'SYSTEM',
    action_type: actionType,
    metadata_json: metadata,
    ip_or_device: getDeviceId(),
    created_at: new Date().toISOString(),
  };
  db.auditLogs.unshift(entry);
  return entry;
}

export async function runDemoFraudSync(db, trip, actor) {
  const flags = detectTripFraudFlags(trip, db.trips, db.config);
  trip.fraud_flags = flags;
  for (const f of flags) {
    const exists = db.alerts.some((a) => a.trip_id === trip.trip_id && a.alert_type === f.type && !a.acknowledged_at);
    if (!exists) {
      db.alerts.unshift({
        alert_id: `alt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        created_at: new Date().toISOString(),
        severity: f.severity,
        alert_type: f.type,
        doc_type: null,
        vehicle_reg_no: trip.vehicle_reg_no,
        trip_id: trip.trip_id,
        target_roles: ['DRIVER', 'OPS_MANAGER', 'AGENCY_HEAD'],
        message: f.message,
        acknowledged_by: null,
        acknowledged_name: null,
        acknowledged_at: null,
        snoozed_until: null,
        resolution_note: '',
      });
      appendDemoAudit(db, actor, 'ALERT_RAISED', { type: f.type, vehicle: trip.vehicle_reg_no });
    }
  }
  const ev = evaluateTripCorroboration(trip);
  if (!['AUTHENTICATED', 'AUTHENTICATED_WITH_VARIANCE'].includes(trip.corroboration_status)) {
    trip.corroboration_status = ev.computedStatus;
  }
}

export { sha256Hex, ROLE_META, HSSC_ROLE_REQUIREMENTS, SESSION_KEY };
