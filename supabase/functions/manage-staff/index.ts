// Supabase Edge Function: manage-staff
// Zero-trust staff lifecycle administration: ONBOARD, RESET_PIN, UPDATE_STAFF,
// RESOLVE_PHONE_CLASH, ARCHIVE_STAFF, and TOGGLE_ACTIVE.
// Enforces active status, disabledRoles, first-login gates, Agency Head capabilities,
// effectiveRank (Executive Viewers = 9), CSPRNG strong passwords, and auth sync.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const ROLE_TO_RANK: Record<string, number> = {
  SUPERADMIN: 0,
  EXECUTIVE_DIRECTOR: 0,
  BOARD_CHAIR: 0,
  AGENCY_HEAD: 1,
  OPS_MANAGER: 2,
  SHIFT_SUPERVISOR: 3,
  GODOWN_KEEPER: 3,
  DRIVER: 3,
  CO_DRIVER: 3,
  BILLING_CLERK: 3,
  ACCOUNTS: 3,
  MECHANIC: 3,
};

const ALLOWED_SUP_ROLES = [
  'GODOWN_KEEPER',
  'BILLING_CLERK',
  'ACCOUNTS',
  'DRIVER',
  'CO_DRIVER',
  'MECHANIC',
];

const SECURITY_PASS_ROLES = [
  'GODOWN_KEEPER',
  'DRIVER',
  'CO_DRIVER',
  'BILLING_CLERK',
  'ACCOUNTS',
  'MECHANIC',
];

const MANAGER_ASSIGNABLE_ROLES = [
  'SHIFT_SUPERVISOR',
  'GODOWN_KEEPER',
  'BILLING_CLERK',
  'ACCOUNTS',
  'DRIVER',
  'CO_DRIVER',
  'MECHANIC',
];

const HEAD_ASSIGNABLE_ROLES = [
  'EXECUTIVE_DIRECTOR',
  'BOARD_CHAIR',
  ...MANAGER_ASSIGNABLE_ROLES,
];

const ALL_NON_ADMIN_ROLES = [
  'EXECUTIVE_DIRECTOR',
  'BOARD_CHAIR',
  'AGENCY_HEAD',
  'OPS_MANAGER',
  ...HEAD_ASSIGNABLE_ROLES,
];

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_RESET_PASSWORD = 'abcd123@EFG';

function normalizeRoleArray(input: unknown, fallbackRole: string): string[] {
  const arr = Array.isArray(input)
    ? input.map((r) => String(r || '').trim()).filter(Boolean)
    : [];
  const deduped = Array.from(new Set(arr));
  if (deduped.length > 0) return deduped;
  return fallbackRole ? [fallbackRole] : [];
}

function getAssignableRolesForCaller(callerRoleOrRoles: string | string[]): string[] {
  const roles = Array.isArray(callerRoleOrRoles) ? callerRoleOrRoles : [callerRoleOrRoles];
  if (roles.includes('SUPERADMIN')) return ALL_NON_ADMIN_ROLES;
  if (roles.includes('EXECUTIVE_DIRECTOR') || roles.includes('BOARD_CHAIR')) return [];
  if (roles.includes('AGENCY_HEAD')) return HEAD_ASSIGNABLE_ROLES;
  if (roles.includes('OPS_MANAGER')) return MANAGER_ASSIGNABLE_ROLES;
  if (roles.includes('SHIFT_SUPERVISOR')) return ALLOWED_SUP_ROLES;
  return [];
}

function getEnabledActiveRoles(profile: Record<string, unknown>, disabledRoles: string[]): string[] {
  const raw = normalizeRoleArray(profile.active_roles, String(profile.role || ''));
  if (raw.includes('SUPERADMIN')) return raw;
  return raw.filter((r) => !disabledRoles.includes(r));
}

function computePrimaryRank(roles: string[]): { role: string; role_rank: number } {
  const clean = Array.from(new Set(roles.filter((r) => ROLE_TO_RANK[r] !== undefined)));
  const primary = clean[0] || 'DRIVER';
  const hasExec = clean.some((r) => r === 'EXECUTIVE_DIRECTOR' || r === 'BOARD_CHAIR');
  const hasSuper = clean.includes('SUPERADMIN');
  const rank = hasSuper || hasExec ? 0 : Math.min(...clean.map((r) => ROLE_TO_RANK[r] ?? 99));
  return { role: primary, role_rank: rank };
}

function getCallerEffectiveRank(roles: string[]): number {
  const clean = Array.from(new Set(roles.filter((r) => ROLE_TO_RANK[r] !== undefined)));
  if (clean.includes('SUPERADMIN')) return 0;
  if (clean.some((r) => r === 'EXECUTIVE_DIRECTOR' || r === 'BOARD_CHAIR')) return 9;
  return clean.length ? Math.min(...clean.map((r) => ROLE_TO_RANK[r] ?? 99)) : 99;
}

function isSupEditableTarget(profile: Record<string, unknown>): boolean {
  if (Number(profile.role_rank ?? 99) !== 3 || isExecutiveTarget(profile)) return false;
  const allRoles = [
    ...normalizeRoleArray(profile.assigned_roles, String(profile.role || '')),
    ...normalizeRoleArray(profile.active_roles, String(profile.role || '')),
  ];
  return allRoles.length > 0 && allRoles.every((r) => ALLOWED_SUP_ROLES.includes(r));
}

function isExecutiveTarget(profile: Record<string, unknown>): boolean {
  const act = normalizeRoleArray(profile.active_roles, String(profile.role || ''));
  const asg = normalizeRoleArray(profile.assigned_roles, String(profile.role || ''));
  return [...act, ...asg].some((r) => r === 'EXECUTIVE_DIRECTOR' || r === 'BOARD_CHAIR');
}

function isHeadManageableTarget(profile: Record<string, unknown>): boolean {
  if (!profile || profile.is_app_owner) return false;
  const allRoles = new Set(
    [
      String(profile.role || '').trim(),
      ...normalizeRoleArray(profile.assigned_roles, String(profile.role || '')),
      ...normalizeRoleArray(profile.active_roles, String(profile.role || '')),
    ].filter(Boolean)
  );
  return allRoles.size > 0 && [...allRoles].every((r) => HEAD_ASSIGNABLE_ROLES.includes(r));
}

const MOBILE_RE = /^[6-9][0-9]{9}$/;

function getEffectiveRank(role: string, storedRank: number): number {
  if (role === 'EXECUTIVE_DIRECTOR' || role === 'BOARD_CHAIR') return 9;
  return Number(storedRank);
}

function getCorsPolicy(req: Request): { headers: Record<string, string>; allowed: boolean } {
  const configured = (Deno.env.get('ALLOWED_ORIGIN') || Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const siteUrl = (Deno.env.get('SITE_URL') || '').trim();
  const allowedList = [...configured, ...(siteUrl ? [siteUrl] : [])];
  const allowDevLocal =
    Deno.env.get('ALLOW_LOCALHOST_CORS') === 'true' ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(siteUrl);
  const reqOrigin = (req.headers.get('Origin') || '').trim();

  let allowOrigin = '';
  let allowed = false;

  if (reqOrigin) {
    const isAllowedLocal =
      allowDevLocal && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqOrigin);
    if (allowedList.includes(reqOrigin) || isAllowedLocal) {
      allowOrigin = reqOrigin;
      allowed = true;
    }
  } else if (req.method !== 'OPTIONS' && (allowedList.length > 0 || allowDevLocal)) {
    // Non-browser service-to-service POST when origin configuration exists
    allowOrigin = allowedList[0] || '';
    allowed = true;
  }

  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin;
  }

  return { allowed, headers };
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function randomInt(maxExclusive: number): number {
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % maxExclusive;
  }
}

function generateStrongTempPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const specials = '!@#$';
  const all = upper + lower + digits + specials;

  const chars: string[] = [
    upper[randomInt(upper.length)],
    lower[randomInt(lower.length)],
    digits[randomInt(digits.length)],
    specials[randomInt(specials.length)],
  ];
  for (let i = chars.length; i < length; i++) {
    chars.push(all[randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

function validateStrongPassword(pw: string, mobileNo = ''): { valid: boolean; error?: string } {
  const s = String(pw || '');
  const trimmedMobile = String(mobileNo || '').trim();
  if (s.length < 8 || s.length > 128) {
    return { valid: false, error: 'Password must be between 8 and 128 characters long.' };
  }
  if (!/[A-Z]/.test(s) || !/[a-z]/.test(s) || !/[0-9]/.test(s)) {
    return { valid: false, error: 'Password must include uppercase (A-Z), lowercase (a-z), and number (0-9).' };
  }
  if (!/^[A-Za-z0-9!@#$%^&*()_+\-=[\]{};:'",.<>/?\\|`~]+$/.test(s)) {
    return { valid: false, error: 'Password contains unsupported characters or whitespace.' };
  }
  if (s === '123456' || (trimmedMobile && s === trimmedMobile)) {
    return { valid: false, error: 'Cannot reuse default password or mobile number.' };
  }
  return { valid: true };
}

function cleanOptText(v: unknown, maxLen = 160): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, maxLen) : null;
}

function cleanOptDate(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim().slice(0, 10);
  if (!s) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

async function revokeSessionsBestEffort(
  adminClient: ReturnType<typeof createClient>,
  userId: string,
): Promise<void> {
  try {
    await adminClient.rpc('revoke_user_sessions', { p_target_user_id: userId });
  } catch (err) {
    console.error('revoke_user_sessions failed:', err);
  }
}

Deno.serve(async (req) => {
  const cors = getCorsPolicy(req);
  if (!cors.allowed) {
    return jsonResponse({ error: 'Origin not permitted' }, 403, cors.headers);
  }
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: cors.headers });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, cors.headers);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, 401, cors.headers);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const { data: { user: caller }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !caller) {
      return jsonResponse({ error: 'Invalid session' }, 401, cors.headers);
    }

    const { data: callerProfile, error: profErr } = await adminClient
      .from('staff_profiles')
      .select('*')
      .eq('user_id', caller.id)
      .single();

    if (profErr || !callerProfile || !callerProfile.is_active || callerProfile.account_locked_at) {
      return jsonResponse({ error: 'Account inactive, locked, or profile missing' }, 403, cors.headers);
    }

    if (callerProfile.must_change_password === true) {
      return jsonResponse({ error: 'Complete mandatory password change before managing staff' }, 403, cors.headers);
    }

    const { data: cfgRow, error: cfgErr } = await adminClient
      .from('agency_config')
      .select('config_json')
      .eq('config_key', 'main')
      .maybeSingle();

    if (cfgErr) {
      console.error('agency_config read failed:', cfgErr);
      return jsonResponse({ error: 'Unable to load governance configuration' }, 500, cors.headers);
    }

    const cfg = (cfgRow?.config_json || {}) as Record<string, unknown>;
    const rawCfgResetPw = typeof cfg.defaultResetPassword === 'string' ? cfg.defaultResetPassword.trim() : '';
    const configuredDefaultResetPw =
      rawCfgResetPw && validateStrongPassword(rawCfgResetPw).valid ? rawCfgResetPw : DEFAULT_RESET_PASSWORD;
    const disabledRoles = Array.isArray(cfg.disabledRoles) ? (cfg.disabledRoles as string[]) : [];
    const headCaps = (cfg.headCapabilities || {}) as Record<string, unknown>;
    const delegOn = headCaps.delegate_staff_onboarding_to_mgr_sup !== false;
    const headStaffAdminOn = headCaps.cap_staff_lifecycle_admin !== false;
    const headClashOn = headCaps.cap_phone_clash_resolution !== false;

    const callerRoles = getEnabledActiveRoles(callerProfile, disabledRoles);
    const isSuperCaller = callerRoles.includes('SUPERADMIN');
    const isExecCaller = !isSuperCaller && (callerRoles.includes('EXECUTIVE_DIRECTOR') || callerRoles.includes('BOARD_CHAIR'));
    const isHeadCaller = !isExecCaller && callerRoles.includes('AGENCY_HEAD');
    const isMgrCaller = !isExecCaller && callerRoles.includes('OPS_MANAGER');
    const isSupCaller = !isExecCaller && callerRoles.includes('SHIFT_SUPERVISOR');
    const callerTopRole = isSuperCaller
      ? 'SUPERADMIN'
      : isHeadCaller
      ? 'AGENCY_HEAD'
      : isMgrCaller
      ? 'OPS_MANAGER'
      : isSupCaller
      ? 'SHIFT_SUPERVISOR'
      : String(callerProfile.role || '');

    if (isExecCaller) {
      return jsonResponse({ error: 'Read-only Executive accounts cannot manage staff' }, 403, cors.headers);
    }
    if (callerRoles.length === 0) {
      return jsonResponse({ error: 'Role is currently disabled by system policy' }, 403, cors.headers);
    }

    const effectiveRank = getCallerEffectiveRank(callerRoles);
    if (effectiveRank > 2 && !isSupCaller) {
      return jsonResponse(
        { error: 'Forbidden: Only System Administration, Agency Head, Manager, or Supervisor can manage staff' },
        403,
        cors.headers,
      );
    }

    const body = await req.json();
    const action = String(body?.action || '').trim();

    if (
      (isHeadCaller || ((isMgrCaller || isSupCaller) && delegOn)) &&
      callerProfile.staff_roster_verified === false &&
      !['ONBOARD', 'RESET_PIN', 'UPDATE_STAFF', 'UPDATE_ACTIVE_ROLES', 'RESOLVE_PHONE_CLASH'].includes(action)
    ) {
      return jsonResponse({ error: 'Complete first-login staff roster verification first' }, 403, cors.headers);
    }

    // -------------------------------------------------------------------------
    // 1. ONBOARD
    // -------------------------------------------------------------------------
    if (action === 'ONBOARD') {
      const full_name = cleanOptText(body.full_name, 120) || '';
      const mobile_no = String(body.mobile_no || '').trim();
      const baseRoleInput = String(body.role || '').trim();
      const rawAssigned = body.assigned_roles;
      const rawActive = body.active_roles;
      const rawPayRole = body.pay_role !== undefined ? String(body.pay_role || '').trim() : '';

      const callerCanMultiRole = isSuperCaller || isHeadCaller || isMgrCaller;
      const assignableRoles = getAssignableRolesForCaller(callerRoles);

      const assigned_roles = normalizeRoleArray(rawAssigned, baseRoleInput);
      const active_roles = normalizeRoleArray(rawActive, assigned_roles[0] || baseRoleInput);
      const pay_role = rawPayRole || active_roles[0] || assigned_roles[0] || baseRoleInput;

      if (!callerCanMultiRole && (assigned_roles.length > 1 || active_roles.length > 1 || pay_role !== assigned_roles[0])) {
        return jsonResponse(
          { error: 'Only Manager and Agency Head can assign multiple roles, activate dual roles, or set a separate Pay Role.' },
          403,
          cors.headers,
        );
      }

      if (assigned_roles.length === 0 || active_roles.length === 0) {
        return jsonResponse({ error: 'Select at least one Assigned Role and one Active Role.' }, 400, cors.headers);
      }
      if (!active_roles.every((r) => assigned_roles.includes(r))) {
        return jsonResponse({ error: 'Active Roles must be chosen from the person’s Assigned Roles.' }, 400, cors.headers);
      }
      if (!assigned_roles.includes(pay_role)) {
        return jsonResponse({ error: 'Single Pay Role must belong to the person’s Assigned Roles.' }, 400, cors.headers);
      }
      if (assigned_roles.some((r) => ROLE_TO_RANK[r] === undefined || r === 'SUPERADMIN')) {
        return jsonResponse({ error: 'Invalid or protected role' }, 400, cors.headers);
      }
      if (assigned_roles.some((r) => disabledRoles.includes(r))) {
        return jsonResponse({ error: 'One or more target roles are currently disabled by system policy' }, 400, cors.headers);
      }
      if (assigned_roles.some((r) => !assignableRoles.includes(r))) {
        return jsonResponse({ error: 'Requested role assignment exceeds your rank authority.' }, 403, cors.headers);
      }

      const { role, role_rank: targetRank } = computePrimaryRank(active_roles);

      if (full_name.length < 2) {
        return jsonResponse({ error: 'Staff full name must be at least 2 characters' }, 400, cors.headers);
      }
      if (!MOBILE_RE.test(mobile_no)) {
        return jsonResponse({ error: 'Invalid 10-digit Indian mobile number' }, 400, cors.headers);
      }

      if (isSuperCaller) {
        // permitted for all non-SUPERADMIN roles
      } else if (isHeadCaller) {
        if (!headStaffAdminOn) {
          return jsonResponse({ error: 'Staff lifecycle administration is locked by governance policy' }, 403, cors.headers);
        }
        if (assigned_roles.some((r) => !HEAD_ASSIGNABLE_ROLES.includes(r))) {
          return jsonResponse({ error: 'Agency Head cannot provision Agency Head, Manager, or System Admin credentials' }, 403, cors.headers);
        }
      } else if (isMgrCaller) {
        if (!delegOn || targetRank < 3) {
          return jsonResponse({ error: 'Manager can only onboard Operational Staff while delegation is ON' }, 403, cors.headers);
        }
      } else if (isSupCaller) {
        const supDel = (cfg.onboardingDelegation || {}) as Record<string, unknown>;
        const supAllowedRoles = Array.isArray(supDel.roles) && supDel.roles.length
          ? (supDel.roles as string[]).filter((r) => ALLOWED_SUP_ROLES.includes(r))
          : ALLOWED_SUP_ROLES;
        if (!delegOn || supDel.enabled === false || !supAllowedRoles.includes(role)) {
          return jsonResponse({ error: 'Supervisor can only onboard roles delegated by Manager while delegation is ON' }, 403, cors.headers);
        }
      } else {
        return jsonResponse({ error: 'Forbidden' }, 403, cors.headers);
      }

      const { data: existingMob } = await adminClient
        .from('staff_profiles')
        .select('user_id')
        .eq('mobile_no', mobile_no)
        .maybeSingle();
      if (existingMob) {
        return jsonResponse({ error: 'Mobile number is already registered to another staff member' }, 409, cors.headers);
      }

      const providedPin = body.pin !== undefined && body.pin !== null ? String(body.pin).trim() : '';
      let initialPassword: string;
      let tempPassword: string | null = null;
      if (providedPin) {
        const pwCheck = validateStrongPassword(providedPin, mobile_no);
        if (!pwCheck.valid) {
          return jsonResponse({ error: pwCheck.error || 'Password does not meet complexity requirements' }, 400, cors.headers);
        }
        initialPassword = providedPin;
      } else {
        tempPassword = generateStrongTempPassword(12);
        initialPassword = tempPassword;
      }

      const authEmail = `${mobile_no}@vitaran.internal`;
      const { data: createdAuth, error: authCreateErr } = await adminClient.auth.admin.createUser({
        email: authEmail,
        password: initialPassword,
        email_confirm: true,
        user_metadata: { full_name, mobile_no, role },
      });
      if (authCreateErr || !createdAuth?.user) {
        console.error('auth.admin.createUser failed:', authCreateErr);
        return jsonResponse({ error: 'Unable to create authentication account (check if mobile already exists)' }, 400, cors.headers);
      }

      const gender = ['M', 'F', 'OTHER'].includes(String(body.gender || '')) ? String(body.gender) : 'M';
      const ekyc = ['PENDING', 'COMPLETED', 'NOT_REQUIRED'].includes(String(body.sidh_ekyc_status || ''))
        ? String(body.sidh_ekyc_status)
        : 'PENDING';
      const expYears = Math.max(0, Math.min(60, Number(body.experience_years || 0) || 0));
      const usesSecPass = SECURITY_PASS_ROLES.includes(pay_role) || assigned_roles.some((r) => SECURITY_PASS_ROLES.includes(r));
      const isDriverRole = role === 'DRIVER' || assigned_roles.includes('DRIVER') || active_roles.includes('DRIVER');
      const isOfficeCompRole = ['BILLING_CLERK', 'ACCOUNTS'].includes(role) || assigned_roles.some((r) => ['BILLING_CLERK', 'ACCOUNTS'].includes(r));
      const empSince = cleanOptDate(body.employed_since);
      const empCategory = String(body.employment_category || 'CASUAL').toUpperCase() === 'NPF' ? 'NPF' : 'CASUAL';
      const npfSince = empCategory === 'NPF' ? (cleanOptDate(body.npf_since) || empSince) : null;
      const toBool = (v: unknown) => v === true || v === 'true' || v === 'YES' || v === 'yes';

      const { data: insertedProfile, error: insertErr } = await adminClient
        .from('staff_profiles')
        .insert({
          user_id: createdAuth.user.id,
          full_name,
          mobile_no,
          role,
          role_rank: targetRank,
          assigned_roles,
          active_roles,
          pay_role,
          designation: cleanOptText(body.designation, 120),
          email: cleanOptText(body.email, 160),
          gender,
          is_app_owner: false,
          must_change_password: true,
          staff_roster_verified: !active_roles.some((r) => ['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'].includes(r)),
          dl_number: cleanOptText(body.dl_number, 60),
          dl_valid_upto: cleanOptDate(body.dl_valid_upto),
          police_verification_no: cleanOptText(body.police_verification_no, 80),
          police_verification_date: cleanOptDate(body.police_verification_date),
          hssc_qp_code: cleanOptText(body.hssc_qp_code, 80),
          hssc_cert_no: cleanOptText(body.hssc_cert_no, 80),
          safety_training_valid_upto: cleanOptDate(body.safety_training_valid_upto),
          dob: cleanOptDate(body.dob),
          experience_years: expYears,
          sidh_ekyc_status: ekyc,
          assigned_vehicle_reg: isDriverRole ? cleanOptText(body.assigned_vehicle_reg, 40) : null,
          assigned_bay: cleanOptText(body.assigned_bay, 80),
          assigned_pos_id: cleanOptText(body.assigned_pos_id, 40),
          computer_serial_no: isOfficeCompRole ? cleanOptText(body.computer_serial_no, 80) : null,
          employed_since: empSince,
          employment_category: empCategory,
          npf_since: npfSince,
          id_proof_on_file: toBool(body.id_proof_on_file),
          police_verification_available: toBool(body.police_verification_available),
          security_pass_available: toBool(body.security_pass_available),
          avatar_icon_id: cleanOptText(body.avatar_icon_id, 40),
          security_pass_no: usesSecPass ? cleanOptText(body.security_pass_no, 80) : null,
          security_pass_valid_from: usesSecPass ? cleanOptDate(body.security_pass_valid_from) : null,
          security_pass_valid_till: usesSecPass ? cleanOptDate(body.security_pass_valid_till) : null,
          security_pass_issued_by: usesSecPass ? cleanOptText(body.security_pass_issued_by, 120) : null,
          is_active: body.is_active !== false,
          created_by: caller.id,
        })
        .select()
        .single();

      if (insertErr || !insertedProfile) {
        console.error('staff_profiles insert failed:', insertErr);
        await adminClient.auth.admin.deleteUser(createdAuth.user.id);
        return jsonResponse({ error: 'Unable to save staff profile' }, 400, cors.headers);
      }

      await adminClient.from('login_audit_logs').insert({
        user_id: caller.id,
        full_name: callerProfile.full_name,
        mobile_no: callerProfile.mobile_no,
        role: callerProfile.role,
        action_type: ['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD'].includes(role)
          ? 'EXECUTIVE_CREDENTIAL_PROVISIONED'
          : 'USER_ONBOARDED',
        metadata_json: {
          target_user: createdAuth.user.id,
          target_name: full_name,
          target_mobile: mobile_no,
          role,
        },
        ip_or_device: 'edge-function',
      });

      return jsonResponse({ staff: insertedProfile, tempPassword }, 200, cors.headers);
    }

    // -------------------------------------------------------------------------
    // 2. RESET_PIN (1/Week Per Person + Account Unlock + Default Reset abcd123@EFG)
    // -------------------------------------------------------------------------
    if (action === 'RESET_PIN') {
      if (effectiveRank > 2 && !isSuperCaller) {
        return jsonResponse(
          { error: 'Only System Administration, Agency Head, or Manager can unlock or reset passwords' },
          403,
          cors.headers,
        );
      }
      if (!isSuperCaller && isHeadCaller && !headStaffAdminOn) {
        return jsonResponse({ error: 'Password reset is locked by governance policy' }, 403, cors.headers);
      }

      const targetUserId = String(body.target_user_id || '').trim();
      if (!targetUserId) {
        return jsonResponse({ error: 'Target user ID is required' }, 400, cors.headers);
      }

      const { data: targetProfile } = await adminClient
        .from('staff_profiles')
        .select('user_id, full_name, mobile_no, role, role_rank, assigned_roles, active_roles, is_app_owner, account_locked_at, last_password_reset_at')
        .eq('user_id', targetUserId)
        .single();

      if (!targetProfile) {
        return jsonResponse({ error: 'Staff profile not found' }, 404, cors.headers);
      }
      if (targetProfile.is_app_owner && !isSuperCaller) {
        return jsonResponse({ error: 'Protected account cannot be modified' }, 403, cors.headers);
      }
      if (!isSuperCaller && isHeadCaller && !isHeadManageableTarget(targetProfile)) {
        return jsonResponse({ error: 'Agency Head cannot reset peer Agency Head or System Admin accounts' }, 403, cors.headers);
      }
      if (!isSuperCaller && !isHeadCaller && isMgrCaller && (targetProfile.role_rank <= 2 || isExecutiveTarget(targetProfile))) {
        return jsonResponse({ error: 'Manager can only unlock/reset Operational Staff below them' }, 403, cors.headers);
      }

      if (targetProfile.last_password_reset_at) {
        const lastResetMs = new Date(targetProfile.last_password_reset_at).getTime();
        if (Number.isFinite(lastResetMs)) {
          const elapsed = Date.now() - lastResetMs;
          if (elapsed < WEEK_MS) {
            const nextEligible = new Intl.DateTimeFormat('en-IN', {
              timeZone: 'Asia/Kolkata',
              dateStyle: 'medium',
              timeStyle: 'short',
            }).format(new Date(lastResetMs + WEEK_MS));
            return jsonResponse(
              { error: `Weekly Reset Limit Reached: Only 1 password reset per person per week is allowed. Next reset permitted after ${nextEligible} IST.` },
              429,
              cors.headers,
            );
          }
        }
      }

      // Reset-to-Default ONLY policy (no custom temp password on reset)
      const tempPassword: string = configuredDefaultResetPw;
      const passwordToSet: string = configuredDefaultResetPw;

      const { error: resetErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        password: passwordToSet,
        ban_duration: 'none',
      });
      if (resetErr) {
        console.error('auth.admin.updateUserById password reset failed:', resetErr);
        return jsonResponse({ error: 'Unable to reset user password' }, 400, cors.headers);
      }

      const resetIso = new Date().toISOString();
      const wasLocked = Boolean(targetProfile.account_locked_at);

      await adminClient
        .from('staff_profiles')
        .update({
          must_change_password: true,
          account_locked_at: null,
          account_lock_reason: '',
          failed_login_count: 0,
          failed_login_date: null,
          last_password_reset_at: resetIso,
        })
        .eq('user_id', targetUserId);

      await adminClient
        .from('password_reset_requests')
        .update({
          status: 'APPROVED',
          reviewed_by: caller.id,
          reviewed_by_name: callerProfile.full_name,
          reviewed_by_role: callerTopRole,
          reviewed_at: resetIso,
          review_note: 'Approved via direct Password Reset',
        })
        .eq('target_user_id', targetUserId)
        .eq('status', 'PENDING');

      await revokeSessionsBestEffort(adminClient, targetUserId);

      await adminClient.from('login_audit_logs').insert({
        user_id: caller.id,
        full_name: callerProfile.full_name,
        mobile_no: callerProfile.mobile_no,
        role: callerProfile.role,
        action_type: 'PIN_RESET',
        metadata_json: {
          target_user_id: targetUserId,
          target_name: targetProfile.full_name,
          was_locked: wasLocked,
          mode: 'DEFAULT_RESET_PASSWORD',
        },
        ip_or_device: 'edge-function',
      });

      if (wasLocked) {
        await adminClient.from('login_audit_logs').insert({
          user_id: caller.id,
          full_name: callerProfile.full_name,
          mobile_no: callerProfile.mobile_no,
          role: callerProfile.role,
          action_type: 'ACCOUNT_UNLOCKED_RESET',
          metadata_json: {
            target_user_id: targetUserId,
            target_name: targetProfile.full_name,
          },
          ip_or_device: 'edge-function',
        });
      }

      return jsonResponse({ ok: true, tempPassword, unlocked: wasLocked, last_password_reset_at: resetIso }, 200, cors.headers);
    }

    // -------------------------------------------------------------------------
    // 2B. APPROVE_RESET_REQUEST / REJECT_RESET_REQUEST
    // Hierarchy: SUPERADMIN -> any; Agency Head -> rank >= 2; Manager -> rank > 2;
    //            Supervisor (SHIFT_SUPERVISOR) -> ALLOWED_SUP_ROLES frontline staff.
    // Sets password to DEFAULT_RESET_PASSWORD ('abcd123@EFG') & forces change at login.
    // -------------------------------------------------------------------------
    if (action === 'APPROVE_RESET_REQUEST' || action === 'REJECT_RESET_REQUEST') {
      if (!isSuperCaller && !isHeadCaller && !isMgrCaller && !isSupCaller) {
        return jsonResponse({ error: 'Only Supervisor, Manager, Agency Head, or System Administration can review reset requests' }, 403, cors.headers);
      }
      if (!isSuperCaller && isHeadCaller && !headStaffAdminOn) {
        return jsonResponse({ error: 'Password reset approvals are locked by governance policy' }, 403, cors.headers);
      }
      const reqId = String(body.request_id || '').trim();
      if (!reqId) {
        return jsonResponse({ error: 'Reset request ID is required' }, 400, cors.headers);
      }

      const { data: reqRow } = await adminClient
        .from('password_reset_requests')
        .select('*')
        .eq('request_id', reqId)
        .single();

      if (!reqRow || reqRow.status !== 'PENDING') {
        return jsonResponse({ error: 'Reset request not found or already processed' }, 404, cors.headers);
      }

      const { data: targetProfile } = await adminClient
        .from('staff_profiles')
        .select('user_id, full_name, mobile_no, role, role_rank, assigned_roles, active_roles, is_app_owner, account_locked_at, last_password_reset_at')
        .eq('user_id', reqRow.target_user_id)
        .single();

      if (!targetProfile) {
        return jsonResponse({ error: 'Target staff profile not found' }, 404, cors.headers);
      }
      if (targetProfile.is_app_owner && !isSuperCaller) {
        return jsonResponse({ error: 'Protected account cannot be reset by others' }, 403, cors.headers);
      }
      if (!isSuperCaller) {
        if (isHeadCaller) {
          if (!isHeadManageableTarget(targetProfile)) {
            return jsonResponse({ error: 'Agency Head cannot reset peer Agency Head or System Admin accounts' }, 403, cors.headers);
          }
        } else if (isMgrCaller) {
          if (targetProfile.role_rank <= 2 || isExecutiveTarget(targetProfile)) {
            return jsonResponse({ error: 'Manager can only approve resets for roles below Manager' }, 403, cors.headers);
          }
        } else if (isSupCaller) {
          if (!isSupEditableTarget(targetProfile)) {
            return jsonResponse({ error: 'Supervisor can only approve resets for single-rank frontline staff (Godown, Billing, Accounts, Driver, Co-Driver, Mechanic)' }, 403, cors.headers);
          }
        }
      }

      const nowIso = new Date().toISOString();
      if (action === 'REJECT_RESET_REQUEST') {
        const note = cleanOptText(body.review_note, 200) || 'Rejected by approver';
        await adminClient
          .from('password_reset_requests')
          .update({
            status: 'REJECTED',
            reviewed_by: caller.id,
            reviewed_by_name: callerProfile.full_name,
            reviewed_by_role: callerTopRole,
            reviewed_at: nowIso,
            review_note: note,
          })
          .eq('request_id', reqId);

        await adminClient.from('login_audit_logs').insert({
          user_id: caller.id,
          full_name: callerProfile.full_name,
          mobile_no: callerProfile.mobile_no,
          role: callerProfile.role,
          action_type: 'RESET_REQUEST_REJECTED',
          metadata_json: {
            request_id: reqId,
            target_user_id: targetProfile.user_id,
            target_name: targetProfile.full_name,
            note,
          },
          ip_or_device: 'edge-function',
        });
        return jsonResponse({ ok: true, status: 'REJECTED' }, 200, cors.headers);
      }

      const { error: resetErr } = await adminClient.auth.admin.updateUserById(targetProfile.user_id, {
        password: configuredDefaultResetPw,
        ban_duration: 'none',
      });
      if (resetErr) {
        console.error('APPROVE_RESET_REQUEST updateUserById failed:', resetErr);
        return jsonResponse({ error: 'Unable to reset user password to default' }, 400, cors.headers);
      }

      const wasLocked = Boolean(targetProfile.account_locked_at);
      await adminClient
        .from('staff_profiles')
        .update({
          must_change_password: true,
          account_locked_at: null,
          account_lock_reason: '',
          failed_login_count: 0,
          failed_login_date: null,
          last_password_reset_at: nowIso,
        })
        .eq('user_id', targetProfile.user_id);

      await adminClient
        .from('password_reset_requests')
        .update({
          status: 'APPROVED',
          reviewed_by: caller.id,
          reviewed_by_name: callerProfile.full_name,
          reviewed_by_role: callerTopRole,
          reviewed_at: nowIso,
          review_note: 'Approved — reset to default password',
        })
        .eq('request_id', reqId);

      await revokeSessionsBestEffort(adminClient, targetProfile.user_id);

      await adminClient.from('login_audit_logs').insert({
        user_id: caller.id,
        full_name: callerProfile.full_name,
        mobile_no: callerProfile.mobile_no,
        role: callerProfile.role,
        action_type: 'RESET_REQUEST_APPROVED',
        metadata_json: {
          request_id: reqId,
          target_user_id: targetProfile.user_id,
          target_name: targetProfile.full_name,
          was_locked: wasLocked,
        },
        ip_or_device: 'edge-function',
      });

      return jsonResponse({
        ok: true,
        status: 'APPROVED',
        tempPassword: configuredDefaultResetPw,
        target_name: targetProfile.full_name,
        target_mobile: targetProfile.mobile_no,
        unlocked: wasLocked,
      }, 200, cors.headers);
    }

    // -------------------------------------------------------------------------
    // 3. UPDATE_STAFF
    // -------------------------------------------------------------------------
    if (action === 'UPDATE_STAFF') {
      const targetUserId = String(body.target_user_id || '').trim();
      const rawUpdates = (body.updates && typeof body.updates === 'object' ? body.updates : {}) as Record<string, unknown>;
      if (!targetUserId) {
        return jsonResponse({ error: 'Target user ID is required' }, 400, cors.headers);
      }

      const { data: targetProfile } = await adminClient
        .from('staff_profiles')
        .select('*')
        .eq('user_id', targetUserId)
        .single();

      if (!targetProfile) {
        return jsonResponse({ error: 'Staff profile not found' }, 404, cors.headers);
      }
      if (targetProfile.is_app_owner && !isSuperCaller) {
        return jsonResponse({ error: 'Protected account cannot be modified' }, 403, cors.headers);
      }

      if (isSuperCaller) {
        // allowed
      } else if (isHeadCaller) {
        if (!headStaffAdminOn) {
          return jsonResponse({ error: 'Staff lifecycle administration is locked by governance policy' }, 403, cors.headers);
        }
        if (!isHeadManageableTarget(targetProfile)) {
          return jsonResponse({ error: 'Agency Head cannot modify peer Agency Head or System Admin accounts' }, 403, cors.headers);
        }
      } else if (isMgrCaller) {
        if (!delegOn || targetProfile.role_rank < 3 || isExecutiveTarget(targetProfile) || targetUserId === caller.id) {
          return jsonResponse({ error: 'Manager can only edit Operational Staff while delegation is ON' }, 403, cors.headers);
        }
      } else if (isSupCaller) {
        if (!delegOn || !isSupEditableTarget(targetProfile) || targetUserId === caller.id) {
          return jsonResponse({ error: 'Supervisor can only edit single-rank Operational Staff while delegation is ON' }, 403, cors.headers);
        }
      } else {
        return jsonResponse({ error: 'Forbidden' }, 403, cors.headers);
      }

      const patch: Record<string, unknown> = {};
      if (rawUpdates.full_name !== undefined) {
        const nm = cleanOptText(rawUpdates.full_name, 120);
        if (!nm || nm.length < 2) {
          return jsonResponse({ error: 'Staff full name must be at least 2 characters' }, 400, cors.headers);
        }
        patch.full_name = nm;
      }
      if (rawUpdates.designation !== undefined) patch.designation = cleanOptText(rawUpdates.designation, 120);
      if (rawUpdates.email !== undefined) patch.email = cleanOptText(rawUpdates.email, 160);
      if (rawUpdates.gender !== undefined && ['M', 'F', 'OTHER'].includes(String(rawUpdates.gender))) {
        patch.gender = String(rawUpdates.gender);
      }
      if (rawUpdates.dl_number !== undefined) patch.dl_number = cleanOptText(rawUpdates.dl_number, 60);
      if (rawUpdates.dl_valid_upto !== undefined) patch.dl_valid_upto = cleanOptDate(rawUpdates.dl_valid_upto);
      if (rawUpdates.police_verification_no !== undefined) patch.police_verification_no = cleanOptText(rawUpdates.police_verification_no, 80);
      if (rawUpdates.police_verification_date !== undefined) patch.police_verification_date = cleanOptDate(rawUpdates.police_verification_date);
      if (rawUpdates.hssc_qp_code !== undefined) patch.hssc_qp_code = cleanOptText(rawUpdates.hssc_qp_code, 80);
      if (rawUpdates.hssc_cert_no !== undefined) patch.hssc_cert_no = cleanOptText(rawUpdates.hssc_cert_no, 80);
      if (rawUpdates.safety_training_valid_upto !== undefined) patch.safety_training_valid_upto = cleanOptDate(rawUpdates.safety_training_valid_upto);
      if (rawUpdates.dob !== undefined) patch.dob = cleanOptDate(rawUpdates.dob);
      if (rawUpdates.experience_years !== undefined) {
        patch.experience_years = Math.max(0, Math.min(60, Number(rawUpdates.experience_years || 0) || 0));
      }
      if (rawUpdates.sidh_ekyc_status !== undefined && ['PENDING', 'COMPLETED', 'NOT_REQUIRED'].includes(String(rawUpdates.sidh_ekyc_status))) {
        patch.sidh_ekyc_status = String(rawUpdates.sidh_ekyc_status);
      }
      if (rawUpdates.assigned_vehicle_reg !== undefined) patch.assigned_vehicle_reg = cleanOptText(rawUpdates.assigned_vehicle_reg, 40);
      if (rawUpdates.assigned_bay !== undefined) patch.assigned_bay = cleanOptText(rawUpdates.assigned_bay, 80);
      if (rawUpdates.assigned_pos_id !== undefined) patch.assigned_pos_id = cleanOptText(rawUpdates.assigned_pos_id, 40);
      if (rawUpdates.computer_serial_no !== undefined) patch.computer_serial_no = cleanOptText(rawUpdates.computer_serial_no, 80);
      if (rawUpdates.employed_since !== undefined) patch.employed_since = cleanOptDate(rawUpdates.employed_since);
      if (rawUpdates.employment_category !== undefined) {
        patch.employment_category = String(rawUpdates.employment_category || 'CASUAL').toUpperCase() === 'NPF' ? 'NPF' : 'CASUAL';
      }
      if (rawUpdates.npf_since !== undefined) patch.npf_since = cleanOptDate(rawUpdates.npf_since);
      if (rawUpdates.id_proof_on_file !== undefined) patch.id_proof_on_file = rawUpdates.id_proof_on_file === true || rawUpdates.id_proof_on_file === 'true' || rawUpdates.id_proof_on_file === 'YES';
      if (rawUpdates.police_verification_available !== undefined) patch.police_verification_available = rawUpdates.police_verification_available === true || rawUpdates.police_verification_available === 'true' || rawUpdates.police_verification_available === 'YES';
      if (rawUpdates.security_pass_available !== undefined) patch.security_pass_available = rawUpdates.security_pass_available === true || rawUpdates.security_pass_available === 'true' || rawUpdates.security_pass_available === 'YES';
      if (rawUpdates.avatar_icon_id !== undefined) patch.avatar_icon_id = cleanOptText(rawUpdates.avatar_icon_id, 40);

      let effectiveTargetRole = targetProfile.role;
      let rolesChanged = false;
      const callerCanMultiRole = isSuperCaller || isHeadCaller || isMgrCaller;
      const assignableRoles = getAssignableRolesForCaller(callerRoles);

      if (rawUpdates.assigned_roles !== undefined || rawUpdates.active_roles !== undefined || rawUpdates.pay_role !== undefined) {
        if (!callerCanMultiRole) {
          return jsonResponse({ error: 'Only Manager and Agency Head can assign multiple roles, choose active roles, or change Pay Role.' }, 403, cors.headers);
        }
        const curAssigned = normalizeRoleArray(targetProfile.assigned_roles, targetProfile.role);
        const curActive = normalizeRoleArray(targetProfile.active_roles, targetProfile.role);
        const nextAssigned = rawUpdates.assigned_roles !== undefined ? normalizeRoleArray(rawUpdates.assigned_roles, '') : curAssigned;
        const nextActive = rawUpdates.active_roles !== undefined ? normalizeRoleArray(rawUpdates.active_roles, '') : curActive.filter((r) => nextAssigned.includes(r));
        const nextPayRole = rawUpdates.pay_role !== undefined ? String(rawUpdates.pay_role || '').trim() : (targetProfile.pay_role || nextActive[0] || nextAssigned[0] || '');

        if (nextAssigned.length === 0 || nextActive.length === 0) {
          return jsonResponse({ error: 'At least one Assigned Role and one Active Role are required.' }, 400, cors.headers);
        }
        if (!nextActive.every((r) => nextAssigned.includes(r))) {
          return jsonResponse({ error: 'Active Roles must be chosen from Assigned Roles.' }, 400, cors.headers);
        }
        if (!nextAssigned.includes(nextPayRole)) {
          return jsonResponse({ error: 'Single Pay Role must be chosen from Assigned Roles.' }, 400, cors.headers);
        }
        if (nextAssigned.some((r) => ROLE_TO_RANK[r] === undefined || r === 'SUPERADMIN' || targetProfile.is_app_owner)) {
          return jsonResponse({ error: 'Invalid or protected target role' }, 400, cors.headers);
        }
        if (nextAssigned.some((r) => disabledRoles.includes(r))) {
          return jsonResponse({ error: 'One or more target roles are currently disabled by system policy' }, 400, cors.headers);
        }
        if (nextAssigned.some((r) => !assignableRoles.includes(r))) {
          return jsonResponse({ error: 'Requested role assignment exceeds your rank authority.' }, 403, cors.headers);
        }
        const { role: nextPrimary, role_rank: nextRank } = computePrimaryRank(nextActive);
        patch.assigned_roles = nextAssigned;
        patch.active_roles = nextActive;
        patch.pay_role = nextPayRole;
        patch.role = nextPrimary;
        patch.role_rank = nextRank;
        effectiveTargetRole = nextPrimary;
        rolesChanged = true;
      } else if (rawUpdates.role !== undefined && String(rawUpdates.role).trim() !== targetProfile.role) {
        const nextRole = String(rawUpdates.role).trim();
        const nextRank = ROLE_TO_RANK[nextRole];
        if (nextRank === undefined || nextRole === 'SUPERADMIN' || targetProfile.is_app_owner) {
          return jsonResponse({ error: 'Invalid or protected target role' }, 400, cors.headers);
        }
        if (disabledRoles.includes(nextRole)) {
          return jsonResponse({ error: 'Target role is currently disabled by system policy' }, 400, cors.headers);
        }
        if (!isSuperCaller && isHeadCaller && !HEAD_ASSIGNABLE_ROLES.includes(nextRole)) {
          return jsonResponse({ error: 'Agency Head cannot assign Agency Head, Manager, or System Admin roles' }, 403, cors.headers);
        }
        if (!isSuperCaller && !isHeadCaller && isMgrCaller && nextRank !== 3) {
          return jsonResponse({ error: 'Manager can only assign Operational Staff roles' }, 403, cors.headers);
        }
        if (!callerCanMultiRole && isSupCaller && !ALLOWED_SUP_ROLES.includes(nextRole)) {
          return jsonResponse({ error: 'Supervisor cannot assign roles outside subordinate operational roster' }, 403, cors.headers);
        }
        patch.role = nextRole;
        patch.role_rank = nextRank;
        patch.assigned_roles = [nextRole];
        patch.active_roles = [nextRole];
        patch.pay_role = nextRole;
        effectiveTargetRole = nextRole;
        rolesChanged = true;
      }

      const finalAssigned = (patch.assigned_roles as string[] | undefined) || normalizeRoleArray(targetProfile.assigned_roles, effectiveTargetRole);
      const isDriverTarget = effectiveTargetRole === 'DRIVER' || finalAssigned.includes('DRIVER');
      const isCompTarget = ['BILLING_CLERK', 'ACCOUNTS'].includes(effectiveTargetRole) || finalAssigned.some((r) => ['BILLING_CLERK', 'ACCOUNTS'].includes(r));
      if (!isDriverTarget) patch.assigned_vehicle_reg = null;
      if (!isCompTarget) patch.computer_serial_no = null;
      const nextCat = String(patch.employment_category || targetProfile.employment_category || 'CASUAL').toUpperCase();
      if (nextCat !== 'NPF') {
        patch.npf_since = null;
      } else if (!patch.npf_since && !targetProfile.npf_since && (patch.employed_since || targetProfile.employed_since)) {
        patch.npf_since = patch.employed_since || targetProfile.employed_since;
      }
      if (!SECURITY_PASS_ROLES.includes(effectiveTargetRole) && !finalAssigned.some((r) => SECURITY_PASS_ROLES.includes(r))) {
        patch.security_pass_no = null;
        patch.security_pass_valid_from = null;
        patch.security_pass_valid_till = null;
        patch.security_pass_issued_by = null;
      } else {
        if (rawUpdates.security_pass_no !== undefined) patch.security_pass_no = cleanOptText(rawUpdates.security_pass_no, 80);
        if (rawUpdates.security_pass_valid_from !== undefined) patch.security_pass_valid_from = cleanOptDate(rawUpdates.security_pass_valid_from);
        if (rawUpdates.security_pass_valid_till !== undefined) patch.security_pass_valid_till = cleanOptDate(rawUpdates.security_pass_valid_till);
        if (rawUpdates.security_pass_issued_by !== undefined) patch.security_pass_issued_by = cleanOptText(rawUpdates.security_pass_issued_by, 120);
      }

      let mobileChanged = false;
      if (rawUpdates.mobile_no !== undefined) {
        const cleanMob = String(rawUpdates.mobile_no).trim();
        if (!MOBILE_RE.test(cleanMob)) {
          return jsonResponse({ error: 'Invalid 10-digit Indian mobile number' }, 400, cors.headers);
        }
        if (cleanMob !== targetProfile.mobile_no) {
          if (!isSuperCaller && isHeadCaller && !headClashOn) {
            return jsonResponse({ error: 'Phone clash / mobile updates are locked by governance policy' }, 403, cors.headers);
          }
          const { data: conflict } = await adminClient
            .from('staff_profiles')
            .select('user_id')
            .eq('mobile_no', cleanMob)
            .neq('user_id', targetUserId)
            .maybeSingle();
          if (conflict) {
            return jsonResponse({ error: 'Mobile number is already registered to another staff member' }, 409, cors.headers);
          }
          mobileChanged = true;
          patch.mobile_no = cleanMob;
        }
      }

      let activeChanged = false;
      let nextActiveVal = targetProfile.is_active;
      if (rawUpdates.is_active !== undefined && Boolean(rawUpdates.is_active) !== targetProfile.is_active) {
        if (!callerCanMultiRole && isSupCaller) {
          return jsonResponse({ error: 'Supervisor cannot activate or deactivate staff accounts' }, 403, cors.headers);
        }
        if (targetUserId === caller.id || targetProfile.is_app_owner) {
          return jsonResponse({ error: 'Cannot change active status of your own or protected account' }, 403, cors.headers);
        }
        nextActiveVal = Boolean(rawUpdates.is_active);
        if (
          !nextActiveVal &&
          (isHeadCaller || ((isMgrCaller || isSupCaller) && delegOn)) &&
          callerProfile.staff_roster_verified === false
        ) {
          return jsonResponse({ error: 'Complete first-login staff roster verification before deactivating staff' }, 403, cors.headers);
        }
        activeChanged = true;
        patch.is_active = nextActiveVal;
        if (nextActiveVal) {
          patch.archived_at = null;
          patch.archive_reason = null;
          patch.archive_notes = '';
        } else {
          patch.archived_at = new Date().toISOString();
          patch.archive_reason = cleanOptText(rawUpdates.archive_reason, 120) || 'Disabled by Governance Policy';
        }
      }

      if (Object.keys(patch).length === 0) {
        return jsonResponse({ staff: targetProfile }, 200, cors.headers);
      }

      if (mobileChanged) {
        const { error: authMobErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
          email: `${patch.mobile_no}@vitaran.internal`,
          email_confirm: true,
        });
        if (authMobErr) {
          console.error('auth email sync failed:', authMobErr);
          return jsonResponse({ error: 'Unable to update authentication mobile identifier' }, 400, cors.headers);
        }
      }

      const { data: updated, error: updErr } = await adminClient
        .from('staff_profiles')
        .update(patch)
        .eq('user_id', targetUserId)
        .select()
        .single();

      if (updErr || !updated) {
        console.error('staff_profiles update failed:', updErr);
        if (mobileChanged) {
          await adminClient.auth.admin.updateUserById(targetUserId, {
            email: `${targetProfile.mobile_no}@vitaran.internal`,
            email_confirm: true,
          });
        }
        return jsonResponse({ error: 'Unable to update staff profile' }, 400, cors.headers);
      }

      if (activeChanged) {
        const { error: banErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
          ban_duration: nextActiveVal ? 'none' : '876000h',
        });
        if (banErr) {
          console.error('auth ban sync failed:', banErr);
          await adminClient
            .from('staff_profiles')
            .update({
              is_active: targetProfile.is_active,
              archived_at: targetProfile.archived_at,
              archive_reason: targetProfile.archive_reason,
              archive_notes: targetProfile.archive_notes,
            })
            .eq('user_id', targetUserId);
          return jsonResponse({ error: 'Unable to synchronize account status with authentication service' }, 500, cors.headers);
        }
        if (!nextActiveVal) {
          await revokeSessionsBestEffort(adminClient, targetUserId);
        }
      }

      if (rolesChanged) {
        await revokeSessionsBestEffort(adminClient, targetUserId);
        await adminClient.from('login_audit_logs').insert({
          user_id: caller.id,
          full_name: callerProfile.full_name,
          mobile_no: callerProfile.mobile_no,
          role: callerProfile.role,
          action_type: 'ACTIVE_ROLES_UPDATED',
          metadata_json: {
            target_user: targetUserId,
            target_name: updated.full_name,
            assigned_roles: updated.assigned_roles,
            active_roles: updated.active_roles,
            pay_role: updated.pay_role,
          },
          ip_or_device: 'edge-function',
        });
      }

      return jsonResponse({ staff: updated }, 200, cors.headers);
    }

    // -------------------------------------------------------------------------
    // 4. RESOLVE_PHONE_CLASH
    // -------------------------------------------------------------------------
    if (action === 'RESOLVE_PHONE_CLASH') {
      const targetUserId = String(body.target_user_id || '').trim();
      const newMobile = String(body.new_mobile_no || '').trim();
      if (!targetUserId || !MOBILE_RE.test(newMobile)) {
        return jsonResponse({ error: 'Valid target user ID and 10-digit mobile number required' }, 400, cors.headers);
      }

      const { data: targetProfile } = await adminClient
        .from('staff_profiles')
        .select('*')
        .eq('user_id', targetUserId)
        .single();

      if (!targetProfile) {
        return jsonResponse({ error: 'Staff profile not found' }, 404, cors.headers);
      }
      if (targetProfile.is_app_owner && !isSuperCaller) {
        return jsonResponse({ error: 'Protected account mobile cannot be altered' }, 403, cors.headers);
      }

      if (isSuperCaller) {
        // allowed
      } else if (isHeadCaller) {
        if (!headClashOn) {
          return jsonResponse({ error: 'Phone clash resolution is locked by governance policy' }, 403, cors.headers);
        }
        if (!isHeadManageableTarget(targetProfile)) {
          return jsonResponse({ error: 'Cannot modify peer Agency Head or System Admin mobile numbers' }, 403, cors.headers);
        }
      } else if (isMgrCaller) {
        if (!delegOn || targetProfile.role_rank < 3 || isExecutiveTarget(targetProfile) || targetUserId === caller.id) {
          return jsonResponse({ error: 'Manager can only resolve Operational Staff subordinate mobile clashes while delegation is ON' }, 403, cors.headers);
        }
      } else if (isSupCaller) {
        if (!delegOn || !isSupEditableTarget(targetProfile) || targetUserId === caller.id) {
          return jsonResponse({ error: 'Supervisor can only update single-rank subordinate functionary numbers while delegation is ON' }, 403, cors.headers);
        }
      } else {
        return jsonResponse({ error: 'Forbidden' }, 403, cors.headers);
      }

      const { data: conflict } = await adminClient
        .from('staff_profiles')
        .select('user_id, full_name')
        .eq('mobile_no', newMobile)
        .neq('user_id', targetUserId)
        .maybeSingle();

      if (conflict) {
        return jsonResponse({ error: `Mobile ${newMobile} is already registered to another staff member` }, 409, cors.headers);
      }

      const { error: authMobErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        email: `${newMobile}@vitaran.internal`,
        email_confirm: true,
      });
      if (authMobErr) {
        console.error('auth email sync failed on clash resolve:', authMobErr);
        return jsonResponse({ error: 'Unable to update authentication mobile identifier' }, 400, cors.headers);
      }

      const oldMobile = targetProfile.mobile_no;
      const { data: updated, error: updErr } = await adminClient
        .from('staff_profiles')
        .update({ mobile_no: newMobile })
        .eq('user_id', targetUserId)
        .select()
        .single();
      if (updErr || !updated) {
        await adminClient.auth.admin.updateUserById(targetUserId, {
          email: `${oldMobile}@vitaran.internal`,
          email_confirm: true,
        });
        return jsonResponse({ error: 'Unable to update staff mobile number' }, 400, cors.headers);
      }

      await adminClient.from('login_audit_logs').insert({
        user_id: caller.id,
        full_name: callerProfile.full_name,
        mobile_no: callerProfile.mobile_no,
        role: callerProfile.role,
        action_type: 'PHONE_CLASH_RESOLVED',
        metadata_json: {
          target_user: targetUserId,
          target_name: targetProfile.full_name,
          old_mobile: oldMobile,
          new_mobile: newMobile,
        },
        ip_or_device: 'edge-function',
      });

      return jsonResponse({ staff: updated }, 200, cors.headers);
    }

    // -------------------------------------------------------------------------
    // 5. ARCHIVE_STAFF
    // -------------------------------------------------------------------------
    if (action === 'ARCHIVE_STAFF') {
      const targetUserId = String(body.target_user_id || '').trim();
      const reason = cleanOptText(body.reason, 120) || '';
      const notes = cleanOptText(body.notes, 400) || '';

      if (!targetUserId || !reason) {
        return jsonResponse({ error: 'Target user ID and archive reason are mandatory' }, 400, cors.headers);
      }
      if (targetUserId === caller.id) {
        return jsonResponse({ error: 'Cannot archive your own active account' }, 400, cors.headers);
      }

      const { data: targetProfile } = await adminClient
        .from('staff_profiles')
        .select('*')
        .eq('user_id', targetUserId)
        .single();

      if (!targetProfile) {
        return jsonResponse({ error: 'Staff profile not found' }, 404, cors.headers);
      }
      if (targetProfile.is_app_owner) {
        return jsonResponse({ error: 'Protected account cannot be archived' }, 403, cors.headers);
      }

      if (isSuperCaller) {
        // allowed
      } else if (isHeadCaller) {
        if (!headStaffAdminOn) {
          return jsonResponse({ error: 'Staff administration is locked by governance policy' }, 403, cors.headers);
        }
        if (!isHeadManageableTarget(targetProfile)) {
          return jsonResponse({ error: 'Agency Head cannot archive peer Agency Head or System Admin accounts' }, 403, cors.headers);
        }
      } else if (isMgrCaller) {
        if (!delegOn || targetProfile.role_rank < 3 || isExecutiveTarget(targetProfile)) {
          return jsonResponse({ error: 'Manager can only archive Operational Staff when onboarding delegation is ON' }, 403, cors.headers);
        }
      } else {
        return jsonResponse({ error: 'Only System Administration, Agency Head, or delegated Manager can archive staff' }, 403, cors.headers);
      }

      const { data: archived, error: archErr } = await adminClient
        .from('staff_profiles')
        .update({
          is_active: false,
          archived_at: new Date().toISOString(),
          archive_reason: reason,
          archive_notes: notes,
        })
        .eq('user_id', targetUserId)
        .select()
        .single();

      if (archErr || !archived) {
        return jsonResponse({ error: 'Unable to archive staff profile' }, 400, cors.headers);
      }

      const { error: banErr } = await adminClient.auth.admin.updateUserById(targetUserId, { ban_duration: '876000h' });
      if (banErr) {
        console.error('auth ban sync failed on archive:', banErr);
        await adminClient
          .from('staff_profiles')
          .update({
            is_active: targetProfile.is_active,
            archived_at: targetProfile.archived_at,
            archive_reason: targetProfile.archive_reason,
            archive_notes: targetProfile.archive_notes,
          })
          .eq('user_id', targetUserId);
        return jsonResponse({ error: 'Unable to suspend user authentication session' }, 500, cors.headers);
      }
      await revokeSessionsBestEffort(adminClient, targetUserId);

      await adminClient.from('login_audit_logs').insert({
        user_id: caller.id,
        full_name: callerProfile.full_name,
        mobile_no: callerProfile.mobile_no,
        role: callerProfile.role,
        action_type: 'USER_ARCHIVED',
        metadata_json: {
          target_user: targetUserId,
          target_name: targetProfile.full_name,
          reason,
          notes,
        },
        ip_or_device: 'edge-function',
      });

      return jsonResponse({ staff: archived }, 200, cors.headers);
    }

    // -------------------------------------------------------------------------
    // 6. TOGGLE_ACTIVE (SUPERADMIN ONLY)
    // -------------------------------------------------------------------------
    if (action === 'TOGGLE_ACTIVE') {
      if (!isSuperCaller) {
        return jsonResponse({ error: 'Only System Administration can directly enable or disable any account' }, 403, cors.headers);
      }
      const targetUserId = String(body.target_user_id || '').trim();
      const enabled = Boolean(body.enabled);
      if (!targetUserId || targetUserId === caller.id) {
        return jsonResponse({ error: 'Invalid target account' }, 400, cors.headers);
      }

      const { data: targetProfile } = await adminClient
        .from('staff_profiles')
        .select('*')
        .eq('user_id', targetUserId)
        .single();
      if (!targetProfile || targetProfile.is_app_owner) {
        return jsonResponse({ error: 'Target account not found or protected' }, 403, cors.headers);
      }

      const patch = enabled
        ? { is_active: true, archived_at: null, archive_reason: null, archive_notes: '' }
        : {
            is_active: false,
            archived_at: new Date().toISOString(),
            archive_reason: 'Disabled by Governance Policy',
            archive_notes: 'Account access suspended via governance console.',
          };

      const { data: toggled, error: togErr } = await adminClient
        .from('staff_profiles')
        .update(patch)
        .eq('user_id', targetUserId)
        .select()
        .single();
      if (togErr || !toggled) {
        return jsonResponse({ error: 'Unable to update account status' }, 400, cors.headers);
      }

      const { error: banErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        ban_duration: enabled ? 'none' : '876000h',
      });
      if (banErr) {
        console.error('auth ban sync failed on toggle:', banErr);
        await adminClient
          .from('staff_profiles')
          .update({
            is_active: targetProfile.is_active,
            archived_at: targetProfile.archived_at,
            archive_reason: targetProfile.archive_reason,
            archive_notes: targetProfile.archive_notes,
          })
          .eq('user_id', targetUserId);
        return jsonResponse({ error: 'Unable to synchronize account status with authentication service' }, 500, cors.headers);
      }
      if (!enabled) {
        await revokeSessionsBestEffort(adminClient, targetUserId);
      }

      return jsonResponse({ staff: toggled }, 200, cors.headers);
    }

    // -------------------------------------------------------------------------
    // 7. UPDATE_ACTIVE_ROLES (STRICTLY OPS_MANAGER, AGENCY_HEAD, SUPERADMIN ONLY)
    // -------------------------------------------------------------------------
    if (action === 'UPDATE_ACTIVE_ROLES') {
      if (!isSuperCaller && !isHeadCaller && !isMgrCaller) {
        return jsonResponse(
          { error: 'Only Manager and Agency Head can assign multiple roles, choose active roles, or change Pay Role.' },
          403,
          cors.headers,
        );
      }
      if (!isSuperCaller && isHeadCaller && !headStaffAdminOn) {
        return jsonResponse({ error: 'Staff administration is locked by governance policy' }, 403, cors.headers);
      }

      const targetUserId = String(body.target_user_id || '').trim();
      if (!targetUserId) {
        return jsonResponse({ error: 'Target user ID is required' }, 400, cors.headers);
      }

      const { data: targetProfile } = await adminClient
        .from('staff_profiles')
        .select('*')
        .eq('user_id', targetUserId)
        .single();

      if (!targetProfile || targetProfile.is_app_owner) {
        return jsonResponse({ error: 'Target staff profile not found or protected' }, 404, cors.headers);
      }
      if (!isSuperCaller && isHeadCaller && !isHeadManageableTarget(targetProfile)) {
        return jsonResponse({ error: 'Agency Head cannot modify peer Agency Head or System Admin role assignments' }, 403, cors.headers);
      }
      if (!isSuperCaller && !isHeadCaller && isMgrCaller && (targetProfile.role_rank < 3 || isExecutiveTarget(targetProfile) || targetUserId === caller.id)) {
        return jsonResponse({ error: 'Manager can only manage role assignments for Operational Staff' }, 403, cors.headers);
      }

      const assignableRoles = getAssignableRolesForCaller(callerRoles);
      const assigned_roles = normalizeRoleArray(body.assigned_roles ?? targetProfile.assigned_roles, targetProfile.role);
      const active_roles = normalizeRoleArray(body.active_roles ?? targetProfile.active_roles, assigned_roles[0] || targetProfile.role);
      const pay_role = String(body.pay_role || targetProfile.pay_role || active_roles[0] || '').trim();

      if (assigned_roles.length === 0 || active_roles.length === 0) {
        return jsonResponse({ error: 'At least one Assigned Role and one Active Role are required.' }, 400, cors.headers);
      }
      if (!active_roles.every((r) => assigned_roles.includes(r))) {
        return jsonResponse({ error: 'Active Roles must be selected from Assigned Roles.' }, 400, cors.headers);
      }
      if (!assigned_roles.includes(pay_role)) {
        return jsonResponse({ error: 'Single Pay Role must be chosen from Assigned Roles.' }, 400, cors.headers);
      }
      if (assigned_roles.some((r) => ROLE_TO_RANK[r] === undefined || r === 'SUPERADMIN')) {
        return jsonResponse({ error: 'Invalid or protected role in selection' }, 400, cors.headers);
      }
      if (assigned_roles.some((r) => disabledRoles.includes(r))) {
        return jsonResponse({ error: 'One or more target roles are disabled by system policy' }, 400, cors.headers);
      }
      if (assigned_roles.some((r) => !assignableRoles.includes(r))) {
        return jsonResponse({ error: 'Role assignment exceeds your rank authority' }, 403, cors.headers);
      }

      const { role, role_rank } = computePrimaryRank(active_roles);
      const { data: updated, error: roleUpdErr } = await adminClient
        .from('staff_profiles')
        .update({
          role,
          role_rank,
          assigned_roles,
          active_roles,
          pay_role,
        })
        .eq('user_id', targetUserId)
        .select()
        .single();

      if (roleUpdErr || !updated) {
        return jsonResponse({ error: 'Unable to update staff role assignments' }, 400, cors.headers);
      }

      await revokeSessionsBestEffort(adminClient, targetUserId);
      await adminClient.from('login_audit_logs').insert({
        user_id: caller.id,
        full_name: callerProfile.full_name,
        mobile_no: callerProfile.mobile_no,
        role: callerProfile.role,
        action_type: 'ACTIVE_ROLES_UPDATED',
        metadata_json: {
          target_user: targetUserId,
          target_name: targetProfile.full_name,
          assigned_roles,
          active_roles,
          pay_role,
        },
        ip_or_device: 'edge-function',
      });

      return jsonResponse({ staff: updated }, 200, cors.headers);
    }

    return jsonResponse({ error: 'Unsupported action' }, 400, cors.headers);
  } catch (err) {
    console.error('manage-staff unhandled error:', err);
    return jsonResponse({ error: 'Staff management request failed' }, 500, cors.headers);
  }
});
