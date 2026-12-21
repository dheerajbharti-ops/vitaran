-- =============================================================================
-- Vitaran LPG Agency (VITARAN) — ZERO-TRUST POSTGRESQL SCHEMA & RLS
-- Compliant with: OISD-STD-144/150, PESO SMPV/Gas Cylinder Rules (2016),
-- IOCL MDG Section 11, CMVR Rule 9/129/137, Legal Metrology, HSSC NSQF.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 0. TIMEZONE & HELPER FUNCTIONS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ist_now_text()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS "IST"');
$$;

CREATE OR REPLACE FUNCTION public.ist_today()
RETURNS date
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date;
$$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. STAFF PROFILES (3-TIER ROLE HIERARCHY & MOBILE AUTH ATTRIBUTION)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  mobile_no text NOT NULL UNIQUE CHECK (mobile_no ~ '^[6-9][0-9]{9}$'),
  role text NOT NULL CHECK (
    role IN (
      'SUPERADMIN',
      'EXECUTIVE_DIRECTOR',
      'BOARD_CHAIR',
      'AGENCY_HEAD',
      'OPS_MANAGER',
      'SHIFT_SUPERVISOR',
      'GODOWN_KEEPER',
      'DRIVER',
      'CO_DRIVER',
      'BILLING_CLERK',
      'ACCOUNTS',
      'MECHANIC'
    )
  ),
  role_rank smallint NOT NULL CHECK (role_rank IN (0, 1, 2, 3)),
  designation text,
  is_app_owner boolean NOT NULL DEFAULT false,
  must_change_password boolean NOT NULL DEFAULT true,
  staff_roster_verified boolean NOT NULL DEFAULT false,
  gender text NOT NULL DEFAULT 'M' CHECK (gender IN ('M', 'F', 'OTHER')),
  dl_number text,
  dl_valid_upto date,
  police_verification_no text,
  police_verification_date date,
  hssc_qp_code text,
  hssc_cert_no text,
  safety_training_valid_upto date,
  dob date,
  experience_years numeric(4,1) DEFAULT 0,
  sidh_ekyc_status text DEFAULT 'PENDING' CHECK (sidh_ekyc_status IN ('PENDING', 'COMPLETED', 'NOT_REQUIRED')),
  assigned_vehicle_reg text,
  assigned_bay text,
  assigned_pos_id text,
  is_active boolean NOT NULL DEFAULT true,
  email text,
  avatar_url text,
  avatar_icon_id text,
  avatar_captured_at timestamptz,
  security_pass_no text,
  security_pass_valid_from date,
  security_pass_valid_till date,
  security_pass_issued_by text,
  archived_at timestamptz,
  archive_reason text,
  archive_notes text,
  last_login_at timestamptz,
  last_login_device text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT role_rank_consistency CHECK (
    (role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR') AND role_rank = 0) OR
    (role = 'AGENCY_HEAD' AND role_rank = 1) OR
    (role = 'OPS_MANAGER' AND role_rank = 2) OR
    (role IN ('SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC') AND role_rank = 3)
  )
);

DROP TRIGGER IF EXISTS trg_staff_profiles_updated_at ON public.staff_profiles;
CREATE TRIGGER trg_staff_profiles_updated_at
  BEFORE UPDATE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.staff_profiles
  ADD COLUMN IF NOT EXISTS role_training_passed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS failed_login_count smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS failed_login_date date,
  ADD COLUMN IF NOT EXISTS account_locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS account_lock_reason text DEFAULT '',
  ADD COLUMN IF NOT EXISTS last_password_reset_at timestamptz,
  ADD COLUMN IF NOT EXISTS assigned_roles text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS active_roles text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS pay_role text;

UPDATE public.staff_profiles
  SET assigned_roles = ARRAY[role]
  WHERE COALESCE(array_length(assigned_roles, 1), 0) = 0;

UPDATE public.staff_profiles
  SET active_roles = ARRAY[role]
  WHERE COALESCE(array_length(active_roles, 1), 0) = 0;

UPDATE public.staff_profiles
  SET pay_role = role
  WHERE pay_role IS NULL OR trim(pay_role) = '';

-- agency_config table declared before helpers that read disabledRoles & delegation
CREATE TABLE IF NOT EXISTS public.agency_config (
  config_key text PRIMARY KEY,
  config_json jsonb NOT NULL,
  version_no integer NOT NULL DEFAULT 1,
  updated_by uuid REFERENCES auth.users(id),
  updated_by_name text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  pending_manager_ack boolean NOT NULL DEFAULT false,
  manager_acked_by uuid REFERENCES auth.users(id),
  manager_acked_name text,
  manager_acked_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.agency_templates (
  template_key text PRIMARY KEY,
  title text NOT NULL,
  doc_ref text NOT NULL,
  revision_no text NOT NULL DEFAULT 'REV-01',
  effective_date date NOT NULL DEFAULT public.ist_today(),
  template_json jsonb NOT NULL,
  updated_by uuid REFERENCES auth.users(id),
  updated_by_name text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  pending_manager_ack boolean NOT NULL DEFAULT false,
  manager_acked_by uuid REFERENCES auth.users(id),
  manager_acked_name text,
  manager_acked_at timestamptz
);

-- SECURITY DEFINER helpers prevent infinite RLS recursion and enforce disabledRoles & login gates
CREATE OR REPLACE FUNCTION public.is_role_disabled(p_role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_role IS NULL OR p_role = 'SUPERADMIN' THEN false
    ELSE COALESCE(
      (
        SELECT jsonb_typeof(ac.config_json->'disabledRoles') = 'array'
           AND (ac.config_json->'disabledRoles') ? p_role
        FROM public.agency_config ac
        WHERE ac.config_key = 'main'
      ),
      false
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.my_active_roles()
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (
      SELECT COALESCE(
        ARRAY(
          SELECT DISTINCT r
          FROM unnest(
            CASE
              WHEN COALESCE(array_length(sp.active_roles, 1), 0) > 0 THEN sp.active_roles
              ELSE ARRAY[sp.role]
            END
          ) AS r
          WHERE r IS NOT NULL
            AND NOT public.is_role_disabled(r)
        ),
        ARRAY[]::text[]
      )
      FROM public.staff_profiles sp
      WHERE sp.user_id = auth.uid()
        AND sp.is_active = true
        AND sp.account_locked_at IS NULL
    ),
    ARRAY[]::text[]
  );
$$;

CREATE OR REPLACE FUNCTION public.has_any_role(p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(public.my_active_roles() && COALESCE(p_roles, ARRAY[]::text[]), false);
$$;

CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_profiles sp
    WHERE sp.user_id = auth.uid()
      AND sp.is_active = true
      AND sp.account_locked_at IS NULL
      AND COALESCE(array_length(public.my_active_roles(), 1), 0) > 0
  );
$$;

CREATE OR REPLACE FUNCTION public.my_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (
      SELECT CASE
        WHEN sp.role = ANY(public.my_active_roles()) THEN sp.role
        ELSE (public.my_active_roles())[1]
      END
      FROM public.staff_profiles sp
      WHERE sp.user_id = auth.uid()
        AND sp.is_active = true
        AND sp.account_locked_at IS NULL
        AND COALESCE(array_length(public.my_active_roles(), 1), 0) > 0
    ),
    'NONE'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_superadmin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT 'SUPERADMIN' = ANY(public.my_active_roles());
$$;

CREATE OR REPLACE FUNCTION public.is_executive_viewer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT (public.my_active_roles() && ARRAY['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'])
     AND NOT ('SUPERADMIN' = ANY(public.my_active_roles()));
$$;

-- Returns 9 for executive viewers so zero existing operational write policies match <= 2
CREATE OR REPLACE FUNCTION public.my_role_rank()
RETURNS smallint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (
      SELECT CASE
        WHEN COALESCE(array_length(v_roles, 1), 0) = 0 THEN 99::smallint
        WHEN (v_roles && ARRAY['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR']) AND NOT ('SUPERADMIN' = ANY(v_roles)) THEN 9::smallint
        ELSE (
          SELECT MIN(
            CASE
              WHEN r = 'SUPERADMIN' THEN 0::smallint
              WHEN r = 'AGENCY_HEAD' THEN 1::smallint
              WHEN r = 'OPS_MANAGER' THEN 2::smallint
              WHEN r IN ('SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC') THEN 3::smallint
              ELSE 99::smallint
            END
          )
          FROM unnest(v_roles) AS r
        )
      END
      FROM (SELECT public.my_active_roles() AS v_roles) sub
    ),
    99::smallint
  );
$$;

CREATE OR REPLACE FUNCTION public.has_cleared_login_gates()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_profiles sp
    LEFT JOIN public.agency_config ac ON ac.config_key = 'main'
    WHERE sp.user_id = auth.uid()
      AND sp.is_active = true
      AND sp.account_locked_at IS NULL
      AND COALESCE(array_length(public.my_active_roles(), 1), 0) > 0
      AND sp.must_change_password = false
      AND (
        NOT (public.my_active_roles() && ARRAY['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR'])
        OR sp.staff_roster_verified = true
        OR (
          NOT ('AGENCY_HEAD' = ANY(public.my_active_roles()))
          AND (
            COALESCE((ac.config_json->'headCapabilities'->>'delegate_staff_onboarding_to_mgr_sup')::boolean, true) = false
            OR (
              NOT ('OPS_MANAGER' = ANY(public.my_active_roles()))
              AND COALESCE((ac.config_json->'onboardingDelegation'->>'enabled')::boolean, true) = false
            )
          )
        )
      )
  );
$$;

-- Fail-closed access-status RPC callable before agency_config SELECT grants apply
CREATE OR REPLACE FUNCTION public.get_my_access_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_active text[] := ARRAY[]::text[];
  v_enabled_active text[] := ARRAY[]::text[];
  v_role_disabled boolean := true;
  v_eff_rank smallint := 99;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'is_active', false,
      'account_locked', false,
      'account_locked_at', NULL,
      'role_disabled', true,
      'role', 'NONE',
      'role_rank', 99,
      'assigned_roles', '[]'::jsonb,
      'active_roles', '[]'::jsonb,
      'pay_role', 'NONE',
      'must_change_password', true,
      'staff_roster_verified', false
    );
  END IF;

  SELECT sp.role, sp.role_rank, sp.is_active, sp.must_change_password, sp.staff_roster_verified,
         sp.account_locked_at, sp.account_lock_reason, sp.assigned_roles, sp.active_roles, sp.pay_role
    INTO v_prof
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'is_active', false,
      'account_locked', false,
      'account_locked_at', NULL,
      'role_disabled', true,
      'role', 'NONE',
      'role_rank', 99,
      'assigned_roles', '[]'::jsonb,
      'active_roles', '[]'::jsonb,
      'pay_role', 'NONE',
      'must_change_password', true,
      'staff_roster_verified', false
    );
  END IF;

  v_active := CASE
    WHEN COALESCE(array_length(v_prof.active_roles, 1), 0) > 0 THEN v_prof.active_roles
    ELSE ARRAY[v_prof.role]
  END;

  v_enabled_active := COALESCE(
    ARRAY(SELECT DISTINCT r FROM unnest(v_active) AS r WHERE r IS NOT NULL AND NOT public.is_role_disabled(r)),
    ARRAY[]::text[]
  );

  v_role_disabled := COALESCE(array_length(v_enabled_active, 1), 0) = 0;

  IF (v_enabled_active && ARRAY['EXECUTIVE_DIRECTOR', 'BOARD_CHAIR']) AND NOT ('SUPERADMIN' = ANY(v_enabled_active)) THEN
    v_eff_rank := 9;
  ELSIF COALESCE(array_length(v_enabled_active, 1), 0) > 0 THEN
    SELECT MIN(
      CASE
        WHEN r = 'SUPERADMIN' THEN 0::smallint
        WHEN r = 'AGENCY_HEAD' THEN 1::smallint
        WHEN r = 'OPS_MANAGER' THEN 2::smallint
        WHEN r IN ('SHIFT_SUPERVISOR', 'GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC') THEN 3::smallint
        ELSE 99::smallint
      END
    ) INTO v_eff_rank FROM unnest(v_enabled_active) AS r;
  END IF;

  RETURN jsonb_build_object(
    'is_active', COALESCE(v_prof.is_active, false),
    'account_locked', (v_prof.account_locked_at IS NOT NULL),
    'account_locked_at', v_prof.account_locked_at,
    'account_lock_reason', COALESCE(v_prof.account_lock_reason, ''),
    'role_disabled', COALESCE(v_role_disabled, false),
    'role', COALESCE(v_enabled_active[1], v_prof.role),
    'role_rank', COALESCE(v_eff_rank, 99),
    'assigned_roles', to_jsonb(COALESCE(NULLIF(v_prof.assigned_roles, ARRAY[]::text[]), ARRAY[v_prof.role])),
    'active_roles', to_jsonb(v_enabled_active),
    'pay_role', COALESCE(NULLIF(trim(COALESCE(v_prof.pay_role, '')), ''), v_prof.role),
    'must_change_password', COALESCE(v_prof.must_change_password, true),
    'staff_roster_verified', COALESCE(v_prof.staff_roster_verified, false)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_access_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_access_status() TO authenticated;

-- Service-role only session revocation helper used by manage-staff Edge Function
CREATE OR REPLACE FUNCTION public.revoke_user_sessions(p_target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF p_target_user_id IS NULL THEN
    RETURN;
  END IF;
  DELETE FROM auth.refresh_tokens WHERE user_id = p_target_user_id::text;
  DELETE FROM auth.sessions WHERE user_id = p_target_user_id;
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_user_sessions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_user_sessions(uuid) TO service_role;

-- -----------------------------------------------------------------------------
-- 2. IMMUTABLE AUDIT LOGS (UPDATE & DELETE BLOCKED FOR ALL USERS INCL. Agency Head)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.login_audit_logs (
  log_id bigserial PRIMARY KEY,
  user_id uuid,
  full_name text NOT NULL DEFAULT 'SYSTEM',
  mobile_no text NOT NULL DEFAULT '0000000000',
  role text NOT NULL DEFAULT 'SYSTEM',
  action_type text NOT NULL CHECK (
    action_type IN (
      'LOGIN',
      'LOGOUT',
      'LOGIN_BLOCKED_INACTIVE',
      'LOGIN_FAILED',
      'SECURITY_VIOLATION_ATTEMPT',
      'USER_ONBOARDED',
      'USER_STATUS_CHANGED',
      'PIN_RESET',
      'INVOICE_ISSUED',
      'GATE_OUT',
      'PRE_TRIP_STARTED',
      'TRIP_SUBMITTED',
      'GATE_IN',
      'SALES_TALLIED',
      'REPAIR_LOGGED',
      'REPAIR_VERIFIED',
      'TRIP_CORROBORATED',
      'HEAD_TRIP_REVIEWED',
      'VEHICLE_COMPLIANCE_UPDATED',
      'PLANT_RECEIPT_LOGGED',
      'EOD_STOCK_AUTHENTICATED',
      'EOD_STOCK_HEAD_COUNTERSIGNED',
      'LOCK_EOD_STOCK',
      'DSS_PREPARED',
      'DSS_VERIFIED_ACCOUNTS',
      'DSS_COUNTERSIGNED_MANAGER',
      'LOCK_EOD_DSS',
      'GODOWN_CHECKLIST_SUBMITTED',
      'GODOWN_CHECKLIST_VERIFIED',
      'GODOWN_CHECKLIST_AUTHENTICATED',
      'GODOWN_CHECKLIST_MGR_CHECKED',
      'GODOWN_STOCK_MATCH_CONFIRMED',
      'GODOWN_INCHARGE_ASSIGNED',
      'VEHICLE_DOC_UPLOADED',
      'COMPLIANCE_DOC_SAVED',
      'FIRE_AUDIT_LOGGED',
      'CUSTOMER_TRAINING_LOGGED',
      'COMPLAINT_1906_LOGGED',
      'CONFIG_UPDATED',
      'UPDATE_AGENCY_CONFIG',
      'TEMPLATE_UPDATED',
      'UPDATE_TEMPLATE',
      'RESET_TEMPLATE_DEFAULT',
      'CONFIG_CONFIRMED_BY_MANAGER',
      'ALERT_RAISED',
      'ALERT_ACKNOWLEDGED',
      'ALERT_SNOOZED_1D',
      'EXPIRY_RENEWED',
      'USER_ARCHIVED',
      'ARCHIVE_STAFF_CONFIRMED',
      'TASK_ASSIGNED',
      'TASK_COMPLETED',
      'TASK_SUP_AUTHORIZED',
      'TASK_RETURNED_BY_SUP',
      'TASK_MANAGER_FINAL_OK',
      'TASK_SNOOZED_1D',
      'DIRECTIVE_LOGGED',
      'DIRECTIVE_POLICY_REQUESTED',
      'DIRECTIVE_POLICY_RESOLVED',
      'DIRECTIVE_EOD_CONSOLIDATED',
      'SESSION_EXPIRED',
      'OTP_LOGIN',
      'PIN_RESET_VIA_OTP',
      'PASSWORD_CHANGED_FIRST_LOGIN',
      'FIRST_LOGIN_ROSTER_VERIFIED',
      'PHONE_CLASH_RESOLVED',
      'EXECUTIVE_CREDENTIAL_PROVISIONED',
      'HEAD_CAPABILITY_UPDATED',
      'ROLE_ACCESS_TOGGLED',
      'PHOTO_MANDATE_UPDATED',
      'MOBILE_NO_CHANGED_VIA_OTP',
      'PROFILE_ICON_UPDATED',
      'ATTENDANCE_MARKED',
      'ATTENDANCE_3X_LATE_FLAG',
      'MONTHLY_ATTENDANCE_MANAGER_AUTH',
      'MONTHLY_ATTENDANCE_HEAD_COUNTERSIGNED',
      'CREDIT_SALE_LOGGED',
      'CREDIT_SALE_CLEARED',
      'STOCK_INTAKE_PAYMENT_CLEARED',
      'RECEIPT_LABOUR_EXPENDITURE_LOGGED',
      'STOCK_RECEIPT_GODOWN_CHECKED',
      'STOCK_RECEIPT_MANAGER_VERIFIED',
      'IOCL_AUDIT_ACTION_RECORDED',
      'APP_IMPROVEMENT_IDEAS_TOGGLED',
      'APP_IMPROVEMENT_IDEA_LOGGED',
      'DELIVERY_AREAS_UPDATED',
      'SUP_OFFICE_PRE_AUTH',
      'CRITICAL_MISMATCH_CONFIRMED',
      'CRITICAL_MISMATCH_MANAGER_REASON',
      'MANAGER_REPORT_SUBMITTED',
      'HEAD_REPORT_ACKNOWLEDGED',
      'ROLE_TRAINING_QUIZ_COMPLETED',
      'TASK_SNOOZE_LOCKED_3D',
      'PROFILE_CAMERA_PHOTO_UPDATED',
      'ASSIGN_GODOWN_INCHARGE',
      'OFFICE_DOC_FILED',
      'OUTCAMPUS_PENDING_UPDATED',
      'RESET_DEMO_DB',
      'RESET_STAFF_PASSWORD',
      'RESET_STAFF_DEFAULT_PW',
      'CRITICAL_CONFIG_CHANGE',
      'CASH_ADVANCE_DRAWAL_ISSUED',
      'AGENCY_EXPENSE_LOGGED',
      'AGENCY_EXPENSE_VERIFIED',
      'CASH_ADVANCE_CHEQUE_REQUESTED',
      'CASH_ADVANCE_BALANCE_MISMATCH',
      'CASH_ADVANCE_CHEQUE_APPROVED',
      'CASH_ADVANCE_CHEQUE_REJECTED',
      'AGENCY_EXPENSE_HEAD_SANCTIONED',
      'AGENCY_EXPENSE_HEAD_RECOMMENDED',
      'AGENCY_EXPENSE_REJECTED',
      'AGENCY_PRINT_FORMAT_UPDATED',
      'ACCOUNT_LOCKED_3_FAILURES',
      'ACCOUNT_UNLOCKED_RESET',
      'ACTIVE_ROLES_UPDATED',
      'AGENCY_EXPENSE_FORWARDED_HEAD',
      'PRINT_FORMAT_DRAFT_SUBMITTED',
      'PRINT_FORMAT_APPROVED',
      'PRINT_FORMAT_RETURNED',
      'PRINT_FORMAT_EXPIRED',
      'DELIVERY_AREAS_SUBMITTED',
      'DELIVERY_AREAS_APPROVED',
      'DELIVERY_AREAS_RETURNED',
      'ACCOUNTS_EXPENSE_FORMAT_UPDATED',
      'SUPERVISOR_ONBOARDING_DELEGATION_UPDATED',
      'DOCUMENT_PRINTED_FILED',
      'DOCUMENT_SENT_TO_SUPERVISOR_PRINT',
      'FIRST_DEPLOY_SETUP_COMPLETED'
    )
  ),
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_or_device text NOT NULL DEFAULT 'unknown',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Ensure expanded constraint applies if table pre-existed
ALTER TABLE public.login_audit_logs DROP CONSTRAINT IF EXISTS login_audit_logs_action_type_check;
ALTER TABLE public.login_audit_logs ADD CONSTRAINT login_audit_logs_action_type_check CHECK (
  action_type IN (
    'LOGIN',
    'LOGOUT',
    'LOGIN_BLOCKED_INACTIVE',
    'LOGIN_FAILED',
    'SECURITY_VIOLATION_ATTEMPT',
    'USER_ONBOARDED',
    'USER_STATUS_CHANGED',
    'PIN_RESET',
    'INVOICE_ISSUED',
    'GATE_OUT',
    'PRE_TRIP_STARTED',
    'TRIP_SUBMITTED',
    'GATE_IN',
    'SALES_TALLIED',
    'REPAIR_LOGGED',
    'REPAIR_VERIFIED',
    'TRIP_CORROBORATED',
    'HEAD_TRIP_REVIEWED',
    'VEHICLE_COMPLIANCE_UPDATED',
    'PLANT_RECEIPT_LOGGED',
    'EOD_STOCK_AUTHENTICATED',
    'EOD_STOCK_HEAD_COUNTERSIGNED',
    'LOCK_EOD_STOCK',
    'DSS_PREPARED',
    'DSS_VERIFIED_ACCOUNTS',
    'DSS_COUNTERSIGNED_MANAGER',
    'LOCK_EOD_DSS',
    'GODOWN_CHECKLIST_SUBMITTED',
    'GODOWN_CHECKLIST_VERIFIED',
    'GODOWN_CHECKLIST_AUTHENTICATED',
    'GODOWN_CHECKLIST_MGR_CHECKED',
    'GODOWN_STOCK_MATCH_CONFIRMED',
    'GODOWN_INCHARGE_ASSIGNED',
    'VEHICLE_DOC_UPLOADED',
    'COMPLIANCE_DOC_SAVED',
    'FIRE_AUDIT_LOGGED',
    'CUSTOMER_TRAINING_LOGGED',
    'COMPLAINT_1906_LOGGED',
    'CONFIG_UPDATED',
    'UPDATE_AGENCY_CONFIG',
    'TEMPLATE_UPDATED',
    'UPDATE_TEMPLATE',
    'RESET_TEMPLATE_DEFAULT',
    'CONFIG_CONFIRMED_BY_MANAGER',
    'ALERT_RAISED',
    'ALERT_ACKNOWLEDGED',
    'ALERT_SNOOZED_1D',
    'EXPIRY_RENEWED',
    'USER_ARCHIVED',
    'ARCHIVE_STAFF_CONFIRMED',
    'TASK_ASSIGNED',
    'TASK_COMPLETED',
    'TASK_SUP_AUTHORIZED',
    'TASK_RETURNED_BY_SUP',
    'TASK_MANAGER_FINAL_OK',
    'TASK_SNOOZED_1D',
    'DIRECTIVE_LOGGED',
    'DIRECTIVE_POLICY_REQUESTED',
    'DIRECTIVE_POLICY_RESOLVED',
    'DIRECTIVE_EOD_CONSOLIDATED',
    'SESSION_EXPIRED',
    'OTP_LOGIN',
    'PIN_RESET_VIA_OTP',
    'PASSWORD_CHANGED_FIRST_LOGIN',
    'FIRST_LOGIN_ROSTER_VERIFIED',
    'PHONE_CLASH_RESOLVED',
    'EXECUTIVE_CREDENTIAL_PROVISIONED',
    'HEAD_CAPABILITY_UPDATED',
    'ROLE_ACCESS_TOGGLED',
    'PHOTO_MANDATE_UPDATED',
    'MOBILE_NO_CHANGED_VIA_OTP',
    'PROFILE_ICON_UPDATED',
    'ATTENDANCE_MARKED',
    'ATTENDANCE_3X_LATE_FLAG',
    'MONTHLY_ATTENDANCE_MANAGER_AUTH',
    'MONTHLY_ATTENDANCE_HEAD_COUNTERSIGNED',
    'CREDIT_SALE_LOGGED',
    'CREDIT_SALE_CLEARED',
    'STOCK_INTAKE_PAYMENT_CLEARED',
    'RECEIPT_LABOUR_EXPENDITURE_LOGGED',
    'STOCK_RECEIPT_GODOWN_CHECKED',
    'STOCK_RECEIPT_MANAGER_VERIFIED',
    'IOCL_AUDIT_ACTION_RECORDED',
    'APP_IMPROVEMENT_IDEAS_TOGGLED',
    'APP_IMPROVEMENT_IDEA_LOGGED',
    'DELIVERY_AREAS_UPDATED',
    'SUP_OFFICE_PRE_AUTH',
    'CRITICAL_MISMATCH_CONFIRMED',
    'CRITICAL_MISMATCH_MANAGER_REASON',
    'MANAGER_REPORT_SUBMITTED',
    'HEAD_REPORT_ACKNOWLEDGED',
    'ROLE_TRAINING_QUIZ_COMPLETED',
    'TASK_SNOOZE_LOCKED_3D',
    'PROFILE_CAMERA_PHOTO_UPDATED',
    'ASSIGN_GODOWN_INCHARGE',
    'OFFICE_DOC_FILED',
    'OUTCAMPUS_PENDING_UPDATED',
    'RESET_DEMO_DB',
    'RESET_STAFF_PASSWORD',
    'RESET_STAFF_DEFAULT_PW',
    'CRITICAL_CONFIG_CHANGE',
    'CASH_ADVANCE_DRAWAL_ISSUED',
    'AGENCY_EXPENSE_LOGGED',
    'AGENCY_EXPENSE_VERIFIED',
    'CASH_ADVANCE_CHEQUE_REQUESTED',
    'CASH_ADVANCE_BALANCE_MISMATCH',
    'CASH_ADVANCE_CHEQUE_APPROVED',
    'CASH_ADVANCE_CHEQUE_REJECTED',
    'AGENCY_EXPENSE_HEAD_SANCTIONED',
    'AGENCY_EXPENSE_HEAD_RECOMMENDED',
    'AGENCY_EXPENSE_REJECTED',
    'AGENCY_PRINT_FORMAT_UPDATED',
    'ACCOUNT_LOCKED_3_FAILURES',
    'ACCOUNT_UNLOCKED_RESET',
    'ACTIVE_ROLES_UPDATED',
    'AGENCY_EXPENSE_FORWARDED_HEAD',
    'PRINT_FORMAT_DRAFT_SUBMITTED',
    'PRINT_FORMAT_APPROVED',
    'PRINT_FORMAT_RETURNED',
    'PRINT_FORMAT_EXPIRED',
    'DELIVERY_AREAS_SUBMITTED',
    'DELIVERY_AREAS_APPROVED',
    'DELIVERY_AREAS_RETURNED',
    'ACCOUNTS_EXPENSE_FORMAT_UPDATED',
    'SUPERVISOR_ONBOARDING_DELEGATION_UPDATED',
    'DOCUMENT_PRINTED_FILED',
    'DOCUMENT_SENT_TO_SUPERVISOR_PRINT',
    'FIRST_DEPLOY_SETUP_COMPLETED'
  )
);

CREATE INDEX IF NOT EXISTS idx_audit_created_at ON public.login_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action_type ON public.login_audit_logs (action_type);
CREATE INDEX IF NOT EXISTS idx_audit_user_id ON public.login_audit_logs (user_id);

CREATE OR REPLACE FUNCTION public.block_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'SECURITY VIOLATION: login_audit_logs is strictly immutable; UPDATE and DELETE are forbidden for all roles.';
END;
$$;

DROP TRIGGER IF EXISTS trg_block_audit_update_delete ON public.login_audit_logs;
CREATE TRIGGER trg_block_audit_update_delete
  BEFORE UPDATE OR DELETE ON public.login_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.block_audit_mutation();

REVOKE UPDATE, DELETE ON public.login_audit_logs FROM anon, authenticated;

-- Normalize audit inserts so authenticated callers cannot spoof actor attribution
CREATE OR REPLACE FUNCTION public.normalize_audit_log_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_bypass text := current_setting('app.audit_bypass', true);
BEGIN
  NEW.created_at := now();
  IF v_uid IS NOT NULL THEN
    SELECT sp.full_name, sp.mobile_no, sp.role, sp.is_active
      INTO v_prof
      FROM public.staff_profiles sp
      WHERE sp.user_id = v_uid;

    IF v_bypass = 'blocked_login' AND NEW.action_type = 'LOGIN_BLOCKED_INACTIVE' THEN
      IF FOUND THEN
        NEW.user_id := v_uid;
        NEW.full_name := v_prof.full_name;
        NEW.mobile_no := v_prof.mobile_no;
        NEW.role := v_prof.role;
      END IF;
      RETURN NEW;
    END IF;

    IF NOT FOUND OR NOT v_prof.is_active OR COALESCE(array_length(public.my_active_roles(), 1), 0) = 0 THEN
      RAISE EXCEPTION 'ACCESS DENIED: Inactive or suspended staff cannot write audit logs.';
    END IF;

    NEW.user_id := v_uid;
    NEW.full_name := v_prof.full_name;
    NEW.mobile_no := v_prof.mobile_no;
    NEW.role := v_prof.role;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_audit_insert ON public.login_audit_logs;
CREATE TRIGGER trg_normalize_audit_insert
  BEFORE INSERT ON public.login_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.normalize_audit_log_insert();

-- Helper for triggers to write immutable audit entries safely (not callable directly via RPC)
CREATE OR REPLACE FUNCTION public.write_audit_entry(
  p_action text,
  p_metadata jsonb,
  p_device text DEFAULT 'db-trigger'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := 'SYSTEM';
  v_mob text := '0000000000';
  v_role text := 'SYSTEM';
BEGIN
  IF v_uid IS NOT NULL THEN
    SELECT sp.full_name, sp.mobile_no, sp.role
      INTO v_name, v_mob, v_role
      FROM public.staff_profiles sp
      WHERE sp.user_id = v_uid;
  END IF;

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, COALESCE(v_name, 'SYSTEM'), COALESCE(v_mob, '0000000000'), COALESCE(v_role, 'SYSTEM'), p_action, COALESCE(p_metadata, '{}'::jsonb), COALESCE(p_device, 'db-trigger'));
END;
$$;

REVOKE ALL ON FUNCTION public.write_audit_entry(text, jsonb, text) FROM PUBLIC, anon, authenticated;

-- RPC for recording blocked inactive/suspended login attempts cleanly
CREATE OR REPLACE FUNCTION public.log_blocked_inactive_login(p_device text DEFAULT 'unknown')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  SELECT sp.full_name, sp.mobile_no, sp.role, sp.is_active
    INTO v_prof
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  PERFORM set_config('app.audit_bypass', 'blocked_login', true);
  INSERT INTO public.login_audit_logs (
    user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device
  ) VALUES (
    v_uid,
    v_prof.full_name,
    v_prof.mobile_no,
    v_prof.role,
    'LOGIN_BLOCKED_INACTIVE',
    jsonb_build_object('is_active', v_prof.is_active, 'role_disabled', public.is_role_disabled(v_prof.role)),
    left(COALESCE(NULLIF(trim(p_device), ''), 'unknown'), 120)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.log_blocked_inactive_login(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_blocked_inactive_login(text) TO authenticated;

-- 3-Strike Daily Account Lockout RPC (strict anti-enumeration)
CREATE OR REPLACE FUNCTION public.record_failed_login_attempt(
  p_mobile text,
  p_device text DEFAULT 'browser'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_mob text := regexp_replace(COALESCE(p_mobile, ''), '\D', '', 'g');
  v_prof record;
  v_today date := public.ist_today();
  v_count smallint;
BEGIN
  IF length(v_mob) <> 10 THEN
    RETURN jsonb_build_object('locked', false, 'message', 'Invalid mobile number or password.');
  END IF;

  SELECT user_id, full_name, mobile_no, role, is_active, failed_login_count, failed_login_date, account_locked_at
    INTO v_prof
    FROM public.staff_profiles
    WHERE mobile_no = v_mob
    FOR UPDATE;

  IF NOT FOUND OR NOT v_prof.is_active THEN
    RETURN jsonb_build_object('locked', false, 'message', 'Invalid mobile number or password.');
  END IF;

  IF v_prof.account_locked_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'locked', true,
      'message', 'Account locked after 3 failed login attempts today. Contact Manager or Agency Head to unlock and reset your password.'
    );
  END IF;

  v_count := CASE
    WHEN v_prof.failed_login_date IS DISTINCT FROM v_today THEN 1
    ELSE LEAST(10, COALESCE(v_prof.failed_login_count, 0) + 1)
  END;

  UPDATE public.staff_profiles
     SET failed_login_count = v_count,
         failed_login_date = v_today,
         account_locked_at = CASE WHEN v_count >= 3 THEN now() ELSE NULL END,
         account_lock_reason = CASE
           WHEN v_count >= 3 THEN '3 failed login attempts on ' || v_today::text
           ELSE account_lock_reason
         END
   WHERE user_id = v_prof.user_id;

  PERFORM set_config('app.audit_bypass', 'blocked_login', true);
  INSERT INTO public.login_audit_logs (
    user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device
  ) VALUES (
    v_prof.user_id,
    v_prof.full_name,
    v_prof.mobile_no,
    v_prof.role,
    'LOGIN_FAILED',
    jsonb_build_object('attempt_today', v_count, 'ist_date', v_today::text),
    left(COALESCE(NULLIF(trim(p_device), ''), 'browser'), 120)
  );

  IF v_count >= 3 THEN
    INSERT INTO public.login_audit_logs (
      user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device
    ) VALUES (
      v_prof.user_id,
      v_prof.full_name,
      v_prof.mobile_no,
      v_prof.role,
      'ACCOUNT_LOCKED_3_FAILURES',
      jsonb_build_object('attempt_today', v_count, 'ist_date', v_today::text),
      left(COALESCE(NULLIF(trim(p_device), ''), 'browser'), 120)
    );
    RETURN jsonb_build_object(
      'locked', true,
      'message', 'Account locked after 3 failed login attempts today. Contact Manager or Agency Head to unlock and reset your password.'
    );
  END IF;

  RETURN jsonb_build_object('locked', false, 'message', 'Invalid mobile number or password.');
END;
$$;

REVOKE ALL ON FUNCTION public.record_failed_login_attempt(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_failed_login_attempt(text, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.clear_my_failed_logins()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;
  UPDATE public.staff_profiles
     SET failed_login_count = 0,
         failed_login_date = NULL
   WHERE user_id = v_uid
     AND account_locked_at IS NULL
     AND (failed_login_count <> 0 OR failed_login_date IS NOT NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.clear_my_failed_logins() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_my_failed_logins() TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. VEHICLE COMPLIANCE (PUC, INSURANCE, FIRE EXTINGUISHER, LAST ODO)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vehicle_compliance (
  vehicle_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_reg_no text NOT NULL UNIQUE,
  vehicle_type text NOT NULL DEFAULT 'LCV Delivery Truck',
  default_driver_id uuid REFERENCES public.staff_profiles(user_id),
  default_codriver_id uuid REFERENCES public.staff_profiles(user_id),
  default_pos_id text,
  puc_cert_no text NOT NULL,
  puc_valid_upto date NOT NULL,
  puc_doc_path text,
  insurance_policy_no text NOT NULL,
  insurer_name text NOT NULL,
  insurance_valid_upto date NOT NULL,
  insurance_doc_path text,
  fire_extinguisher_due date NOT NULL,
  fitness_valid_upto date,
  last_odometer_km integer NOT NULL DEFAULT 0 CHECK (last_odometer_km >= 0),
  is_active boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 4. UNIFIED 6-STAGE TRIP LOG (BILLING -> GODOWN -> DRIVER -> BILLING -> MANAGER)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.driver_vehicle_logs (
  trip_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_date date NOT NULL DEFAULT public.ist_today(),
  vehicle_reg_no text NOT NULL REFERENCES public.vehicle_compliance(vehicle_reg_no),
  driver_id uuid REFERENCES public.staff_profiles(user_id),
  driver_name text,
  driver_mobile text,
  driver_dl_no text,
  driver_dl_valid_upto date,
  co_driver_id uuid REFERENCES public.staff_profiles(user_id),
  co_driver_name text,
  pos_terminal_id text,

  -- Stage 1: Morning Billing Clerk Invoice Issue
  billing_out_by uuid REFERENCES auth.users(id),
  billing_out_name text,
  billing_out_at timestamptz,
  invoice_issued_14kg integer NOT NULL DEFAULT 0 CHECK (invoice_issued_14kg >= 0),
  invoice_issued_19kg integer NOT NULL DEFAULT 0 CHECK (invoice_issued_19kg >= 0),
  invoice_issued_5kg integer NOT NULL DEFAULT 0 CHECK (invoice_issued_5kg >= 0),
  expected_invoice_value_inr numeric(12,2) NOT NULL DEFAULT 0,

  -- Stage 2: Morning Godown Gate Out
  godown_out_by uuid REFERENCES auth.users(id),
  godown_out_name text,
  godown_out_mobile text,
  godown_out_at timestamptz,
  area_codes smallint[] NOT NULL DEFAULT '{}',
  filled_out_14kg integer NOT NULL DEFAULT 0 CHECK (filled_out_14kg >= 0),
  filled_out_19kg integer NOT NULL DEFAULT 0 CHECK (filled_out_19kg >= 0),
  filled_out_5kg integer NOT NULL DEFAULT 0 CHECK (filled_out_5kg >= 0),
  empty_out_total integer NOT NULL DEFAULT 0 CHECK (empty_out_total >= 0),
  device_id_out text,

  -- Stage 3: Morning Driver 10-Pt Pre-Trip & Chained Odo
  pre_trip_checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
  pre_trip_passed boolean NOT NULL DEFAULT false,
  start_odometer_km integer CHECK (start_odometer_km >= 0),
  odo_gap_flag boolean NOT NULL DEFAULT false,
  odo_gap_reason text,
  fuel_filled_litres numeric(8,2) NOT NULL DEFAULT 0 CHECK (fuel_filled_litres >= 0),
  fuel_cost_inr numeric(10,2) NOT NULL DEFAULT 0 CHECK (fuel_cost_inr >= 0),
  driver_loaded_confirmed integer CHECK (driver_loaded_confirmed >= 0),
  driver_started_at timestamptz,

  -- Stage 4: Evening Driver Close Trip (Blind Dual-Entry + Live Camera Photo)
  end_odometer_km integer CHECK (end_odometer_km >= 0),
  eod_odo_photo_path text,
  driver_areas_covered smallint[] NOT NULL DEFAULT '{}',
  delivered_count integer CHECK (delivered_count >= 0),
  undelivered_count integer CHECK (undelivered_count >= 0),
  rej_not_at_home integer NOT NULL DEFAULT 0 CHECK (rej_not_at_home >= 0),
  rej_no_phone_response integer NOT NULL DEFAULT 0 CHECK (rej_no_phone_response >= 0),
  rej_door_locked integer NOT NULL DEFAULT 0 CHECK (rej_door_locked >= 0),
  rej_payment_issue integer NOT NULL DEFAULT 0 CHECK (rej_payment_issue >= 0),
  rej_other_address integer NOT NULL DEFAULT 0 CHECK (rej_other_address >= 0),
  driver_empty_returned integer CHECK (driver_empty_returned >= 0),
  driver_defective_returned integer NOT NULL DEFAULT 0 CHECK (driver_defective_returned >= 0),
  driver_submitted_at timestamptz,
  device_id_driver text,

  -- Stage 5: Evening Godown Blind Gate In
  godown_in_by uuid REFERENCES auth.users(id),
  godown_in_name text,
  godown_in_mobile text,
  godown_in_at timestamptz,
  godown_empty_returned integer CHECK (godown_empty_returned >= 0),
  godown_undelivered_filled_returned integer CHECK (godown_undelivered_filled_returned >= 0),
  godown_defective_returned integer NOT NULL DEFAULT 0 CHECK (godown_defective_returned >= 0),
  device_id_in text,

  -- Stage 6: Evening Billing Clerk Sales & Payment Tally
  billing_in_by uuid REFERENCES auth.users(id),
  billing_in_name text,
  billing_in_at timestamptz,
  billing_returned_invoices integer CHECK (billing_returned_invoices >= 0),
  iocl_upi_inr numeric(12,2) NOT NULL DEFAULT 0 CHECK (iocl_upi_inr >= 0),
  pos_machine_inr numeric(12,2) NOT NULL DEFAULT 0 CHECK (pos_machine_inr >= 0),
  cash_collected_inr numeric(12,2) NOT NULL DEFAULT 0 CHECK (cash_collected_inr >= 0),
  prepaid_online_inr numeric(12,2) NOT NULL DEFAULT 0 CHECK (prepaid_online_inr >= 0),
  pos_slip_photo_path text,
  payment_variance_inr numeric(12,2) NOT NULL DEFAULT 0,

  -- Stage 7: Manager 4-Way Corroboration & Forward to Agency Head
  corroboration_status text NOT NULL DEFAULT 'PENDING' CHECK (
    corroboration_status IN ('PENDING', 'MATCHED', 'DISCREPANCY', 'AUTHENTICATED', 'AUTHENTICATED_WITH_VARIANCE')
  ),
  discrepancy_notes text,
  fraud_flags jsonb NOT NULL DEFAULT '[]'::jsonb,
  corroborated_by uuid REFERENCES auth.users(id),
  corroborated_name text,
  corroborated_at timestamptz,
  forwarded_to_head boolean NOT NULL DEFAULT false,
  head_reviewed_by uuid REFERENCES auth.users(id),
  head_reviewed_at timestamptz,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT valid_odo_range CHECK (end_odometer_km IS NULL OR start_odometer_km IS NULL OR end_odometer_km >= start_odometer_km),
  CONSTRAINT valid_rejection_sum CHECK (
    driver_submitted_at IS NULL OR (
      (rej_not_at_home + rej_no_phone_response + rej_door_locked + rej_payment_issue + rej_other_address) = COALESCE(undelivered_count, 0)
      AND (COALESCE(delivered_count, 0) + COALESCE(undelivered_count, 0)) = COALESCE(driver_loaded_confirmed, 0)
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_trips_date ON public.driver_vehicle_logs (trip_date DESC);
CREATE INDEX IF NOT EXISTS idx_trips_vehicle ON public.driver_vehicle_logs (vehicle_reg_no);
CREATE INDEX IF NOT EXISTS idx_trips_driver ON public.driver_vehicle_logs (driver_id);

DROP TRIGGER IF EXISTS trg_trips_updated_at ON public.driver_vehicle_logs;
CREATE TRIGGER trg_trips_updated_at
  BEFORE UPDATE ON public.driver_vehicle_logs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. DAILY SALES SUMMARY (3-STAGE DIGITAL AUTH + 2-PAGE A4 PDF)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.daily_sales_summaries (
  dss_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sales_date date NOT NULL UNIQUE,
  dss_ref_no text NOT NULL,
  sold_14kg integer NOT NULL DEFAULT 0,
  sold_19kg integer NOT NULL DEFAULT 0,
  sold_5kg integer NOT NULL DEFAULT 0,
  pr_issued integer NOT NULL DEFAULT 0,
  suraksha_hose_issued integer NOT NULL DEFAULT 0,
  gross_sales_inr numeric(12,2) NOT NULL DEFAULT 0,
  iocl_upi_total_inr numeric(12,2) NOT NULL DEFAULT 0,
  pos_total_inr numeric(12,2) NOT NULL DEFAULT 0,
  cash_total_inr numeric(12,2) NOT NULL DEFAULT 0,
  prepaid_total_inr numeric(12,2) NOT NULL DEFAULT 0,
  net_variance_inr numeric(12,2) NOT NULL DEFAULT 0,
  website_sales_inr numeric(12,2) NOT NULL DEFAULT 0,
  counter_pos_sales_inr numeric(12,2) NOT NULL DEFAULT 0,
  pos_batch_ref text NOT NULL DEFAULT '',
  payment_recon_status text NOT NULL DEFAULT 'PAID_CONFIRMED' CHECK (payment_recon_status IN ('PAID_CONFIRMED', 'PENDING_SETTLEMENT', 'FAILED_REVERSED_FLAGGED')),
  unmatched_txn_count integer NOT NULL DEFAULT 0 CHECK (unmatched_txn_count >= 0),
  bank_settlement_status text NOT NULL DEFAULT 'UNSETTLED' CHECK (bank_settlement_status IN ('UNSETTLED', 'SETTLED', 'DISCREPANCY')),
  bank_settlement_ref text NOT NULL DEFAULT '',
  portal_settlement_ref text,
  remarks text,
  billing_prepared_by uuid REFERENCES auth.users(id),
  billing_prepared_name text,
  billing_prepared_mobile text,
  billing_prepared_at timestamptz,
  accounts_verified_by uuid REFERENCES auth.users(id),
  accounts_verified_name text,
  accounts_verified_mobile text,
  accounts_verified_at timestamptz,
  manager_countersigned_by uuid REFERENCES auth.users(id),
  manager_countersigned_name text,
  manager_countersigned_mobile text,
  manager_countersigned_at timestamptz,
  verification_hash text,
  is_locked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.daily_sales_summaries ADD COLUMN IF NOT EXISTS website_sales_inr numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE public.daily_sales_summaries ADD COLUMN IF NOT EXISTS counter_pos_sales_inr numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE public.daily_sales_summaries ADD COLUMN IF NOT EXISTS pos_batch_ref text NOT NULL DEFAULT '';
ALTER TABLE public.daily_sales_summaries ADD COLUMN IF NOT EXISTS payment_recon_status text NOT NULL DEFAULT 'PAID_CONFIRMED';
ALTER TABLE public.daily_sales_summaries ADD COLUMN IF NOT EXISTS unmatched_txn_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.daily_sales_summaries ADD COLUMN IF NOT EXISTS bank_settlement_status text NOT NULL DEFAULT 'UNSETTLED';
ALTER TABLE public.daily_sales_summaries ADD COLUMN IF NOT EXISTS bank_settlement_ref text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.block_locked_dss_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.is_locked = true THEN
    RAISE EXCEPTION 'DSS % is digitally countersigned and locked; edits/deletes are blocked.', OLD.sales_date;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_lock_dss ON public.daily_sales_summaries;
CREATE TRIGGER trg_lock_dss
  BEFORE UPDATE OR DELETE ON public.daily_sales_summaries
  FOR EACH ROW EXECUTE FUNCTION public.block_locked_dss_mutation();

-- -----------------------------------------------------------------------------
-- 6. VEHICLE REPAIRS LOG
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vehicle_repairs_log (
  repair_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  repair_date date NOT NULL DEFAULT public.ist_today(),
  vehicle_reg_no text NOT NULL REFERENCES public.vehicle_compliance(vehicle_reg_no),
  odometer_km integer NOT NULL CHECK (odometer_km >= 0),
  category text NOT NULL CHECK (
    category IN (
      'Tyre/Puncture',
      'Engine/Oil Service',
      'Brakes/Electrical',
      'Safety Gear/Arrestor',
      'PUC/Insurance Renewal',
      'Other'
    )
  ),
  description text NOT NULL,
  workshop_name text NOT NULL,
  bill_no text NOT NULL,
  cost_inr numeric(10,2) NOT NULL CHECK (cost_inr >= 0),
  bill_photo_path text,
  logged_by uuid NOT NULL REFERENCES auth.users(id),
  logged_by_name text NOT NULL,
  verified_by uuid REFERENCES auth.users(id),
  verified_by_name text,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 7. GODOWN STOCK, PLANT RECEIPTS & SQC/PDI SPOT-CHECK
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.godown_stock_entries (
  entry_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_date date NOT NULL DEFAULT public.ist_today(),
  entry_type text NOT NULL CHECK (entry_type IN ('OPENING_STOCK', 'PLANT_RECEIPT')),
  plant_truck_no text,
  challan_no text,
  filled_14kg integer NOT NULL DEFAULT 0 CHECK (filled_14kg >= 0),
  filled_19kg integer NOT NULL DEFAULT 0 CHECK (filled_19kg >= 0),
  filled_5kg integer NOT NULL DEFAULT 0 CHECK (filled_5kg >= 0),
  empty_total integer NOT NULL DEFAULT 0 CHECK (empty_total >= 0),
  pr_stock_qty integer NOT NULL DEFAULT 0 CHECK (pr_stock_qty >= 0),
  suraksha_hose_qty integer NOT NULL DEFAULT 0 CHECK (suraksha_hose_qty >= 0),
  sqc_cylinders_weighed integer NOT NULL DEFAULT 0 CHECK (sqc_cylinders_weighed >= 0),
  sqc_underweight_count integer NOT NULL DEFAULT 0 CHECK (sqc_underweight_count >= 0),
  sqc_leak_defective_count integer NOT NULL DEFAULT 0 CHECK (sqc_leak_defective_count >= 0),
  sqc_calibrated_scale_ok boolean NOT NULL DEFAULT true,
  payment_status text NOT NULL DEFAULT 'PAID' CHECK (payment_status IN ('PAID', 'CREDIT', 'CLEARED')),
  invoice_amount_inr numeric(12,2) NOT NULL DEFAULT 0 CHECK (invoice_amount_inr >= 0),
  payment_ref text DEFAULT '',
  payment_due_date date,
  payment_cleared_by uuid REFERENCES auth.users(id),
  payment_cleared_name text,
  payment_cleared_at timestamptz,
  payment_clearance_remarks text DEFAULT '',
  labour_charges_inr numeric(10,2) NOT NULL DEFAULT 0 CHECK (labour_charges_inr >= 0),
  labour_remarks text DEFAULT '',
  labour_logged_by uuid REFERENCES auth.users(id),
  labour_logged_by_name text,
  labour_logged_at timestamptz,
  godown_receipt_checks_json jsonb,
  godown_checks_completed_by uuid REFERENCES public.staff_profiles(user_id),
  godown_checks_completed_name text,
  godown_checks_completed_at timestamptz,
  manager_receipt_checks_json jsonb,
  manager_checks_completed_by uuid REFERENCES public.staff_profiles(user_id),
  manager_checks_completed_name text,
  manager_checks_completed_at timestamptz,
  manager_receipt_remarks text,
  entered_by uuid NOT NULL REFERENCES auth.users(id),
  entered_by_name text NOT NULL,
  entered_by_mobile text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.godown_stock_entries ADD COLUMN IF NOT EXISTS payment_clearance_remarks text DEFAULT '';

-- -----------------------------------------------------------------------------
-- 8. EOD PHYSICAL STOCK AUTHENTICATION & LOCK
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.eod_stock_signoffs (
  signoff_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_date date NOT NULL UNIQUE,
  opening_filled_total integer NOT NULL,
  plant_receipts_total integer NOT NULL,
  net_delivered_total integer NOT NULL,
  net_closing_stock integer NOT NULL,
  physical_counted_total integer NOT NULL,
  physical_variance integer NOT NULL,
  breakdown_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  physical_verified_checked boolean NOT NULL CHECK (physical_verified_checked = true),
  verification_hash text NOT NULL,
  is_locked boolean NOT NULL DEFAULT true,
  authenticated_by uuid NOT NULL REFERENCES auth.users(id),
  authenticated_name text NOT NULL,
  authenticated_mobile text NOT NULL,
  authenticated_at timestamptz NOT NULL DEFAULT now(),
  head_countersigned_by uuid REFERENCES auth.users(id),
  head_countersigned_name text,
  head_countersigned_at timestamptz
);

CREATE OR REPLACE FUNCTION public.protect_locked_eod_stock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Locked EOD Stock Signoff % cannot be deleted.', OLD.stock_date;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.is_locked IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'EOD Stock Signoff % must remain locked.', OLD.stock_date;
    END IF;
    IF OLD.is_locked = true AND OLD.head_countersigned_by IS NULL AND NEW.head_countersigned_by IS NOT NULL THEN
      IF v_uid IS NOT NULL THEN
        SELECT sp.full_name, sp.role INTO v_prof FROM public.staff_profiles sp WHERE sp.user_id = v_uid AND sp.is_active = true;
        IF NOT FOUND OR public.is_executive_viewer() OR NOT (public.my_active_roles() && ARRAY['AGENCY_HEAD', 'SUPERADMIN']) THEN
          RAISE EXCEPTION 'Only Agency Head or System Administration can countersign EOD Stock.';
        END IF;
        NEW.head_countersigned_by := v_uid;
        NEW.head_countersigned_name := v_prof.full_name;
        NEW.head_countersigned_at := now();
      END IF;
      IF NEW.signoff_id = OLD.signoff_id
         AND NEW.stock_date = OLD.stock_date
         AND NEW.opening_filled_total = OLD.opening_filled_total
         AND NEW.plant_receipts_total = OLD.plant_receipts_total
         AND NEW.net_delivered_total = OLD.net_delivered_total
         AND NEW.net_closing_stock = OLD.net_closing_stock
         AND NEW.physical_counted_total = OLD.physical_counted_total
         AND NEW.physical_variance = OLD.physical_variance
         AND NEW.breakdown_json = OLD.breakdown_json
         AND NEW.physical_verified_checked = OLD.physical_verified_checked
         AND NEW.verification_hash = OLD.verification_hash
         AND NEW.authenticated_by = OLD.authenticated_by
         AND NEW.authenticated_name = OLD.authenticated_name
         AND NEW.authenticated_mobile = OLD.authenticated_mobile
         AND NEW.authenticated_at = OLD.authenticated_at THEN
        RETURN NEW;
      END IF;
    END IF;
    RAISE EXCEPTION 'Locked EOD Stock Signoff % cannot be modified.', OLD.stock_date;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_eod_stock ON public.eod_stock_signoffs;
CREATE TRIGGER trg_protect_eod_stock
  BEFORE UPDATE OR DELETE ON public.eod_stock_signoffs
  FOR EACH ROW EXECUTE FUNCTION public.protect_locked_eod_stock();

CREATE OR REPLACE FUNCTION public.enforce_eod_stock_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_open integer := 0;
  v_plant integer := 0;
  v_deliv integer := 0;
  v_close integer := 0;
BEGIN
  IF NEW.physical_counted_total < 0 THEN
    RAISE EXCEPTION 'Physical count cannot be negative.';
  END IF;
  SELECT COALESCE(SUM(filled_14kg + filled_19kg + filled_5kg), 0)
    INTO v_open
    FROM public.godown_stock_entries
    WHERE entry_date = NEW.stock_date AND entry_type = 'OPENING_STOCK';

  SELECT COALESCE(SUM(filled_14kg + filled_19kg + filled_5kg), 0)
    INTO v_plant
    FROM public.godown_stock_entries
    WHERE entry_date = NEW.stock_date AND entry_type = 'PLANT_RECEIPT';

  SELECT COALESCE(SUM(
    CASE
      WHEN delivered_count IS NOT NULL THEN delivered_count
      ELSE GREATEST(0, (filled_out_14kg + filled_out_19kg + filled_out_5kg) - COALESCE(godown_undelivered_filled_returned, 0))
    END
  ), 0)
    INTO v_deliv
    FROM public.driver_vehicle_logs
    WHERE trip_date = NEW.stock_date;

  v_close := v_open + v_plant - v_deliv;

  NEW.opening_filled_total := v_open;
  NEW.plant_receipts_total := v_plant;
  NEW.net_delivered_total := v_deliv;
  NEW.net_closing_stock := v_close;
  NEW.physical_variance := NEW.physical_counted_total - v_close;
  NEW.is_locked := true;
  NEW.head_countersigned_by := NULL;
  NEW.head_countersigned_name := NULL;
  NEW.head_countersigned_at := NULL;

  IF v_uid IS NOT NULL THEN
    SELECT sp.full_name, sp.mobile_no, sp.role, sp.role_rank, sp.is_active
      INTO v_prof
      FROM public.staff_profiles sp
      WHERE sp.user_id = v_uid;
    IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() OR public.my_role_rank() > 2 THEN
      RAISE EXCEPTION 'Only Manager or Agency Head can lock EOD stock.';
    END IF;
    NEW.authenticated_by := v_uid;
    NEW.authenticated_name := v_prof.full_name;
    NEW.authenticated_mobile := v_prof.mobile_no;
  END IF;
  NEW.authenticated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_eod_stock_insert ON public.eod_stock_signoffs;
CREATE TRIGGER trg_enforce_eod_stock_insert
  BEFORE INSERT ON public.eod_stock_signoffs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_eod_stock_insert();

-- -----------------------------------------------------------------------------
-- 9. STAGGERED GODOWN SAFETY CHECKLISTS (GODOWN IC -> Supervisor IC -> Manager)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.godown_safety_checklists (
  checklist_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  check_date date NOT NULL DEFAULT public.ist_today(),
  cadence text NOT NULL CHECK (
    cadence IN ('DAILY', 'WEEKLY', 'MONTHLY_W1', 'MONTHLY_W2', 'MONTHLY_W3', 'MONTHLY_W4', 'QUARTERLY', 'ANNUAL_Q1', 'ANNUAL_Q2', 'ANNUAL_Q3', 'ANNUAL_Q4')
  ),
  period_key text NOT NULL,
  items_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  overall_status text NOT NULL DEFAULT 'PASS' CHECK (overall_status IN ('PASS', 'ACTION_REQUIRED')),
  remarks text,
  godown_ic_by uuid NOT NULL REFERENCES auth.users(id),
  godown_ic_name text NOT NULL,
  godown_ic_at timestamptz NOT NULL DEFAULT now(),
  sup_verified_by uuid REFERENCES auth.users(id),
  sup_verified_name text,
  sup_verified_at timestamptz,
  mgr_authenticated_by uuid REFERENCES auth.users(id),
  mgr_authenticated_name text,
  mgr_authenticated_at timestamptz,
  verification_hash text,
  is_locked boolean NOT NULL DEFAULT false,
  UNIQUE (cadence, period_key)
);

-- -----------------------------------------------------------------------------
-- 10. STATUTORY COMPLIANCE DOCS (PHYSICAL FOLDER + PDF VAULT)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agency_compliance_docs (
  doc_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_category text NOT NULL,
  doc_title text NOT NULL,
  doc_number text NOT NULL,
  issue_date date NOT NULL,
  valid_from date NOT NULL,
  valid_to date NOT NULL,
  next_due_date date NOT NULL,
  physical_folder_ref text NOT NULL,
  filed_in_physical_folder boolean NOT NULL DEFAULT true,
  pdf_doc_path text,
  notes text,
  updated_by uuid REFERENCES auth.users(id),
  updated_by_name text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 11. FIRE SAFETY POINTS, EQUIPMENT & Fire & Safety Section AUDITS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fire_safety_equipment (
  equip_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  point_code text NOT NULL,
  location_name text NOT NULL,
  equipment_type text NOT NULL,
  capacity text NOT NULL,
  serial_no text NOT NULL,
  last_refill_date date NOT NULL,
  valid_upto date NOT NULL,
  hydro_test_due date,
  pressure_gauge_ok boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fire_section_audits (
  audit_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audit_date date NOT NULL,
  audited_by_section text NOT NULL,
  auditor_name text NOT NULL,
  total_points_inspected integer NOT NULL DEFAULT 0,
  observations text NOT NULL,
  next_audit_due date NOT NULL,
  report_pdf_path text,
  logged_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 12. CUSTOMER FIRE SAFETY TRAININGS / LPG SAFETY CLINICS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_safety_trainings (
  training_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  training_date date NOT NULL,
  area_code smallint,
  location_name text NOT NULL,
  conducted_by text NOT NULL,
  attendance_total integer NOT NULL CHECK (attendance_total >= 1),
  topics_covered text NOT NULL,
  photo_paths text[] NOT NULL DEFAULT '{}',
  attendance_pdf_path text,
  logged_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 13. CONSUMER COMPLAINTS & 1906 EMERGENCY LEAK ATTENDANCE REGISTER
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.complaints_1906_log (
  complaint_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  received_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL CHECK (source IN ('1906_HELPLINE', 'IOCL_PORTAL', 'WALK_IN_SHOWROOM', 'PHONE')),
  complaint_type text NOT NULL CHECK (complaint_type IN ('GAS_LEAK_EMERGENCY', 'DELAYED_DELIVERY', 'SHORT_WEIGHT', 'REGULATOR_HOSE', 'STAFF_BEHAVIOR', 'OTHER')),
  consumer_name_ref text NOT NULL,
  area_code smallint,
  assigned_staff_name text NOT NULL,
  resolution_notes text,
  resolved_at timestamptz,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED')),
  logged_by uuid REFERENCES auth.users(id)
);

-- -----------------------------------------------------------------------------
-- 14. STAFF HSSC CERTIFICATIONS, OPERATIONAL ALERTS, DIRECTIVES & TASKS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_training_certs (
  cert_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id) ON DELETE CASCADE,
  cert_type text NOT NULL,
  qp_code text,
  assessment_body text NOT NULL,
  cert_no text,
  issue_date date,
  is_lifetime boolean NOT NULL DEFAULT false,
  retest_due_date date,
  doc_path text,
  updated_by uuid REFERENCES auth.users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.operational_alerts (
  alert_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  severity text NOT NULL CHECK (severity IN ('CRITICAL', 'WARNING', 'INFO')),
  alert_type text NOT NULL,
  doc_type text,
  vehicle_reg_no text,
  trip_id uuid REFERENCES public.driver_vehicle_logs(trip_id) ON DELETE CASCADE,
  target_roles text[] NOT NULL DEFAULT ARRAY['DRIVER', 'OPS_MANAGER', 'AGENCY_HEAD'],
  message text NOT NULL,
  acknowledged_by uuid REFERENCES auth.users(id),
  acknowledged_name text,
  acknowledged_at timestamptz,
  snoozed_until timestamptz,
  resolution_note text
);

ALTER TABLE public.operational_alerts ADD COLUMN IF NOT EXISTS doc_type text;
ALTER TABLE public.operational_alerts DROP CONSTRAINT IF EXISTS operational_alerts_severity_check;
ALTER TABLE public.operational_alerts ADD CONSTRAINT operational_alerts_severity_check CHECK (severity IN ('CRITICAL', 'WARNING', 'INFO'));

-- Agency Head <-> Manager Directives & Policy Log (Strictly hidden from Operational Staff!)
CREATE TABLE IF NOT EXISTS public.head_directives (
  directive_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  discussion_notes text,
  directive_type text NOT NULL DEFAULT 'TASK' CHECK (directive_type IN ('TASK', 'POLICY_ONLY')),
  policy_change_requested boolean NOT NULL DEFAULT false,
  policy_change_reason text,
  due_date date,
  status text NOT NULL DEFAULT 'OPEN' CHECK (
    status IN ('OPEN', 'IN_PROGRESS', 'READY_FOR_EOD', 'REPORTED_TO_HEAD', 'POLICY_ACTIVE')
  ),
  suggested_assignee_user_id uuid REFERENCES public.staff_profiles(user_id),
  suggested_assignee_name text,
  suggested_assignee_role text,
  manager_completion_remarks text,
  reported_eod_date date,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_by_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.head_directives ADD COLUMN IF NOT EXISTS suggested_assignee_user_id uuid REFERENCES public.staff_profiles(user_id);
ALTER TABLE public.head_directives ADD COLUMN IF NOT EXISTS suggested_assignee_name text;
ALTER TABLE public.head_directives ADD COLUMN IF NOT EXISTS suggested_assignee_role text;

CREATE TABLE IF NOT EXISTS public.delegated_tasks (
  task_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  assigned_to_user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id),
  assigned_to_name text NOT NULL,
  assigned_to_role text NOT NULL,
  created_date date NOT NULL DEFAULT public.ist_today(),
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (
    status IN ('PENDING', 'AWAITING_SUP_AUTH', 'AWAITING_MANAGER_OK', 'MANAGER_OK_FOR_EOD', 'REPORTED_TO_HEAD')
  ),
  snoozed_until timestamptz,
  snooze_count integer NOT NULL DEFAULT 0 CHECK (snooze_count >= 0 AND snooze_count <= 3),
  completion_note text,
  sup_auth_by uuid REFERENCES auth.users(id),
  sup_auth_name text,
  sup_auth_at timestamptz,
  manager_ok_by uuid REFERENCES auth.users(id),
  manager_ok_name text,
  manager_ok_at timestamptz,
  manager_ok_remarks text,
  included_in_eod_date date,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_by_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT max_5_day_due CHECK (due_date >= created_date AND due_date <= (created_date + 5))
);

-- Isolated join table so parent_directive_id is NEVER exposed on delegated_tasks to Operational Staff
CREATE TABLE IF NOT EXISTS public.directive_task_links (
  task_id uuid PRIMARY KEY REFERENCES public.delegated_tasks(task_id) ON DELETE CASCADE,
  directive_id uuid NOT NULL REFERENCES public.head_directives(directive_id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'delegated_tasks' AND column_name = 'parent_directive_id'
  ) THEN
    INSERT INTO public.directive_task_links (task_id, directive_id, created_by)
    SELECT dt.task_id, dt.parent_directive_id, dt.created_by
    FROM public.delegated_tasks dt
    WHERE dt.parent_directive_id IS NOT NULL
    ON CONFLICT (task_id) DO NOTHING;
    ALTER TABLE public.delegated_tasks DROP COLUMN parent_directive_id;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 15. OFFICE FILINGS, OUTCAMPUS PENDING, QUIZ ATTEMPTS, REPORTS, MISMATCHES,
--     ATTENDANCE, CREDIT SALES, IOCL AUDITS & APP IMPROVEMENT IDEAS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.office_doc_filings (
  filing_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_name text NOT NULL,
  folder_ref text NOT NULL,
  filing_date date NOT NULL DEFAULT public.ist_today(),
  remarks text,
  filed_by uuid NOT NULL REFERENCES auth.users(id),
  filed_by_name text NOT NULL,
  filed_by_role text NOT NULL,
  filed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.evening_outcampus_pending (
  pending_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_date date NOT NULL UNIQUE DEFAULT public.ist_today(),
  band_0_6_count integer NOT NULL DEFAULT 0 CHECK (band_0_6_count >= 0),
  band_7_9_count integer NOT NULL DEFAULT 0 CHECK (band_7_9_count >= 0),
  band_gt_9_count integer NOT NULL DEFAULT 0 CHECK (band_gt_9_count >= 0),
  reason_7_9 text NOT NULL DEFAULT '',
  reason_gt_9 text NOT NULL DEFAULT '',
  updated_by uuid NOT NULL REFERENCES auth.users(id),
  updated_by_name text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_outcampus_reason_7_9 CHECK (band_7_9_count = 0 OR length(trim(reason_7_9)) >= 8),
  CONSTRAINT chk_outcampus_reason_gt_9 CHECK (band_gt_9_count = 0 OR length(trim(reason_gt_9)) >= 8)
);

CREATE TABLE IF NOT EXISTS public.role_training_attempts (
  attempt_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id) ON DELETE CASCADE,
  full_name text NOT NULL,
  role text NOT NULL,
  role_rank smallint NOT NULL,
  score integer NOT NULL CHECK (score >= 0),
  total integer NOT NULL CHECK (total >= 1),
  percent integer NOT NULL CHECK (percent >= 0 AND percent <= 100),
  passed boolean NOT NULL DEFAULT false,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_rta_score_le_total CHECK (score <= total)
);

ALTER TABLE public.role_training_attempts DROP CONSTRAINT IF EXISTS chk_rta_score_le_total;
ALTER TABLE public.role_training_attempts ADD CONSTRAINT chk_rta_score_le_total CHECK (score <= total);

-- Server-only authoritative quiz answer keys (RLS enabled with zero client policies)
CREATE TABLE IF NOT EXISTS public.role_training_answer_keys (
  role text PRIMARY KEY,
  pass_percent integer NOT NULL DEFAULT 75 CHECK (pass_percent BETWEEN 1 AND 100),
  answer_indices integer[] NOT NULL
);

ALTER TABLE public.role_training_answer_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.role_training_answer_keys FROM PUBLIC, anon, authenticated;

INSERT INTO public.role_training_answer_keys (role, pass_percent, answer_indices) VALUES
  ('DRIVER', 75, ARRAY[1,0,1,0]),
  ('CO_DRIVER', 75, ARRAY[1,2,1,1]),
  ('GODOWN_KEEPER', 75, ARRAY[1,1,1,1]),
  ('SHIFT_SUPERVISOR', 75, ARRAY[0,1,1,0]),
  ('BILLING_CLERK', 75, ARRAY[1,1,0,0]),
  ('ACCOUNTS', 75, ARRAY[0,1,1,1]),
  ('OPS_MANAGER', 75, ARRAY[0,1,1,1]),
  ('AGENCY_HEAD', 75, ARRAY[1,1,0,1]),
  ('MECHANIC', 75, ARRAY[1,1,1,0]),
  ('SUPERADMIN', 75, ARRAY[0]),
  ('EXECUTIVE_DIRECTOR', 75, ARRAY[0]),
  ('BOARD_CHAIR', 75, ARRAY[0])
ON CONFLICT (role) DO UPDATE
  SET pass_percent = EXCLUDED.pass_percent,
      answer_indices = EXCLUDED.answer_indices;

CREATE TABLE IF NOT EXISTS public.manager_daily_reports (
  report_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_date date NOT NULL DEFAULT public.ist_today(),
  report_type text NOT NULL CHECK (report_type IN ('MORNING', 'EVENING', 'ADDITIONAL')),
  title text NOT NULL,
  summary_notes text DEFAULT '',
  report_payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  photos_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  submitted_by uuid NOT NULL REFERENCES auth.users(id),
  submitted_by_name text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  head_acknowledged_by uuid REFERENCES auth.users(id),
  head_acknowledged_name text,
  head_acknowledged_at timestamptz,
  head_remarks text DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.sup_office_pre_auths (
  auth_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_date date NOT NULL UNIQUE DEFAULT public.ist_today(),
  checked_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  remarks text DEFAULT '',
  auth_by uuid NOT NULL REFERENCES auth.users(id),
  auth_by_name text NOT NULL,
  auth_by_role text NOT NULL,
  auth_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.critical_data_mismatches (
  mismatch_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_date date NOT NULL DEFAULT public.ist_today(),
  domain text NOT NULL CHECK (domain IN ('GODOWN', 'ACCOUNTS')),
  entity_ref text NOT NULL,
  expected_summary text NOT NULL,
  entered_summary text NOT NULL,
  variance_text text NOT NULL,
  staff_remarks text NOT NULL CHECK (length(trim(staff_remarks)) >= 8),
  logged_by uuid NOT NULL REFERENCES auth.users(id),
  logged_by_name text NOT NULL,
  logged_by_role text NOT NULL,
  logged_at timestamptz NOT NULL DEFAULT now(),
  manager_reason text DEFAULT '',
  resolved_by uuid REFERENCES auth.users(id),
  resolved_by_name text,
  resolved_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.staff_attendance_register (
  attendance_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attendance_date date NOT NULL DEFAULT public.ist_today(),
  user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('PRESENT', 'PRESENT_LATE', 'ABSENT')),
  remarks text DEFAULT '',
  marked_by uuid NOT NULL REFERENCES auth.users(id),
  marked_by_name text NOT NULL,
  marked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (attendance_date, user_id)
);

CREATE TABLE IF NOT EXISTS public.monthly_attendance_signoffs (
  signoff_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  month_key text NOT NULL UNIQUE CHECK (month_key ~ '^[0-9]{4}-[0-9]{2}$'),
  summary_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'MANAGER_AUTHENTICATED' CHECK (status IN ('MANAGER_AUTHENTICATED', 'HEAD_COUNTERSIGNED')),
  manager_authenticated_by uuid REFERENCES auth.users(id),
  manager_authenticated_name text,
  manager_authenticated_at timestamptz,
  head_countersigned_by uuid REFERENCES auth.users(id),
  head_countersigned_name text,
  head_countersigned_at timestamptz,
  remarks text DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.credit_sales (
  credit_sale_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_date date NOT NULL DEFAULT public.ist_today(),
  party_name text NOT NULL,
  destination_type text NOT NULL DEFAULT 'LGS',
  cylinders_14kg integer NOT NULL DEFAULT 0 CHECK (cylinders_14kg >= 0),
  cylinders_19kg integer NOT NULL DEFAULT 0 CHECK (cylinders_19kg >= 0),
  cylinders_5kg integer NOT NULL DEFAULT 0 CHECK (cylinders_5kg >= 0),
  amount_inr numeric(12,2) NOT NULL CHECK (amount_inr >= 0),
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'CREDIT_PENDING' CHECK (status IN ('CREDIT_PENDING', 'CLEARED')),
  payment_ref text DEFAULT '',
  remarks text DEFAULT '',
  logged_by uuid NOT NULL REFERENCES auth.users(id),
  logged_by_name text NOT NULL,
  logged_at timestamptz NOT NULL DEFAULT now(),
  cleared_by uuid REFERENCES auth.users(id),
  cleared_by_name text,
  cleared_at timestamptz,
  CONSTRAINT chk_cs_total_cyl_ge_1 CHECK (cylinders_14kg + cylinders_19kg + cylinders_5kg >= 1)
);

ALTER TABLE public.credit_sales DROP CONSTRAINT IF EXISTS chk_cs_total_cyl_ge_1;
ALTER TABLE public.credit_sales ADD CONSTRAINT chk_cs_total_cyl_ge_1 CHECK (cylinders_14kg + cylinders_19kg + cylinders_5kg >= 1);

CREATE TABLE IF NOT EXISTS public.iocl_audit_schedules (
  schedule_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audit_code text UNIQUE NOT NULL,
  audit_title text NOT NULL,
  authority_standard text NOT NULL,
  periodicity_label text NOT NULL,
  periodicity_days integer NOT NULL CHECK (periodicity_days > 0),
  remind_before_days integer NOT NULL DEFAULT 15,
  last_action_date date,
  next_due_date date NOT NULL,
  last_action_taken text DEFAULT '',
  last_action_ref_no text DEFAULT '',
  last_action_by uuid REFERENCES auth.users(id),
  last_action_by_name text,
  last_recorded_at timestamptz,
  action_history_json jsonb NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS public.app_improvement_ideas (
  idea_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL DEFAULT 'Workflow / Speed' CHECK (
    category IN ('Workflow / Speed', 'Mobile UX', 'Reports / PDF', 'Safety / IOCL Compliance', 'Other')
  ),
  idea_text text NOT NULL CHECK (length(trim(idea_text)) BETWEEN 8 AND 500),
  submitted_by uuid NOT NULL REFERENCES auth.users(id),
  submitted_by_name text NOT NULL,
  submitted_by_role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.app_improvement_ideas DROP CONSTRAINT IF EXISTS app_improvement_ideas_category_check;
ALTER TABLE public.app_improvement_ideas ADD CONSTRAINT app_improvement_ideas_category_check CHECK (
  category IN ('Workflow / Speed', 'Mobile UX', 'Reports / PDF', 'Safety / IOCL Compliance', 'Other')
);
ALTER TABLE public.app_improvement_ideas DROP CONSTRAINT IF EXISTS app_improvement_ideas_idea_text_check;
ALTER TABLE public.app_improvement_ideas ADD CONSTRAINT app_improvement_ideas_idea_text_check CHECK (
  length(trim(idea_text)) BETWEEN 8 AND 500
);

-- -----------------------------------------------------------------------------
-- 15F. MANAGER ₹5,000 CASH ADVANCE (IMPREST), EXPENSES & CHEQUE CORROBORATION
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cash_advance_drawals (
  drawal_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  drawal_code text NOT NULL UNIQUE,
  drawal_date date NOT NULL DEFAULT public.ist_today(),
  cheque_no text NOT NULL,
  bank_ref text DEFAULT '',
  amount_inr numeric(10,2) NOT NULL CHECK (amount_inr > 0 AND amount_inr <= 100000),
  opening_carry_forward_inr numeric(10,2) NOT NULL DEFAULT 0 CHECK (opening_carry_forward_inr >= 0 AND opening_carry_forward_inr <= 100000),
  total_available_inr numeric(10,2) NOT NULL CHECK (total_available_inr > 0 AND total_available_inr <= 200000),
  holder_user_id uuid REFERENCES public.staff_profiles(user_id),
  holder_name text NOT NULL,
  issued_by uuid NOT NULL REFERENCES public.staff_profiles(user_id),
  issued_by_name text NOT NULL,
  issued_by_role text NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CLOSED')),
  closing_balance_inr numeric(10,2),
  closed_at timestamptz,
  remarks text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_cash_advance_single_active
  ON public.cash_advance_drawals ((true))
  WHERE status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS public.agency_expenses (
  expense_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_date date NOT NULL DEFAULT public.ist_today(),
  category text NOT NULL CHECK (
    category IN (
      'UNLOADING_LABOUR',
      'STATIONERY_OFFICE',
      'GODOWN_MAINT',
      'VEHICLE_PETTY',
      'REFRESHMENT_MISC',
      'SAFETY_SUNDRIES',
      'OTHER'
    )
  ),
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 4 AND 300),
  amount_inr numeric(10,2) NOT NULL CHECK (amount_inr > 0 AND amount_inr <= 1000000),
  bill_voucher_no text DEFAULT '',
  justification text DEFAULT '',
  paid_from_cash_advance boolean NOT NULL DEFAULT true,
  advance_drawal_id uuid REFERENCES public.cash_advance_drawals(drawal_id),
  status text NOT NULL DEFAULT 'PENDING_ACCOUNTS' CHECK (
    status IN ('PENDING_ACCOUNTS', 'ACCOUNTS_VERIFIED', 'PENDING_HEAD', 'SANCTIONED_HEAD', 'RECOMMENDED_BY_HEAD', 'REJECTED')
  ),
  logged_by uuid NOT NULL REFERENCES public.staff_profiles(user_id),
  logged_by_name text NOT NULL,
  logged_by_role text NOT NULL,
  accounts_verified_by uuid REFERENCES public.staff_profiles(user_id),
  accounts_verified_name text,
  accounts_verified_at timestamptz,
  accounts_remarks text DEFAULT '',
  manager_forwarded_by uuid REFERENCES public.staff_profiles(user_id),
  manager_forwarded_name text,
  manager_forwarded_at timestamptz,
  manager_forward_remarks text DEFAULT '',
  head_decision text CHECK (head_decision IS NULL OR head_decision IN ('SANCTIONED', 'RECOMMENDED_HIGHER_AUTH', 'REJECTED')),
  head_sanction_no text DEFAULT '',
  head_remarks text DEFAULT '',
  head_action_by uuid REFERENCES public.staff_profiles(user_id),
  head_action_name text,
  head_action_at timestamptz,
  rejected_by uuid REFERENCES public.staff_profiles(user_id),
  rejected_by_name text,
  rejected_reason text DEFAULT '',
  rejected_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.agency_expenses DROP CONSTRAINT IF EXISTS agency_expenses_amount_inr_check;
ALTER TABLE public.agency_expenses ADD CONSTRAINT agency_expenses_amount_inr_check CHECK (amount_inr > 0 AND amount_inr <= 1000000);
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS justification text DEFAULT '';
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'PENDING_ACCOUNTS';
ALTER TABLE public.agency_expenses DROP CONSTRAINT IF EXISTS agency_expenses_status_check;
ALTER TABLE public.agency_expenses ADD CONSTRAINT agency_expenses_status_check CHECK (status IN ('PENDING_ACCOUNTS', 'ACCOUNTS_VERIFIED', 'PENDING_HEAD', 'SANCTIONED_HEAD', 'RECOMMENDED_BY_HEAD', 'REJECTED'));
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS accounts_remarks text DEFAULT '';
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS accounts_approval_format_name text NOT NULL DEFAULT '';
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS accounts_approval_format_path text;
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS accounts_approval_format_data_url text;
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS manager_forwarded_by uuid REFERENCES public.staff_profiles(user_id);
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS manager_forwarded_name text;
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS manager_forwarded_at timestamptz;
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS manager_forward_remarks text DEFAULT '';
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS head_decision text;
ALTER TABLE public.agency_expenses DROP CONSTRAINT IF EXISTS agency_expenses_head_decision_check;
ALTER TABLE public.agency_expenses ADD CONSTRAINT agency_expenses_head_decision_check CHECK (head_decision IS NULL OR head_decision IN ('SANCTIONED', 'RECOMMENDED_HIGHER_AUTH', 'REJECTED'));
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS head_sanction_no text DEFAULT '';
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS head_remarks text DEFAULT '';
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS head_action_by uuid REFERENCES public.staff_profiles(user_id);
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS head_action_name text;
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS head_action_at timestamptz;
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS rejected_by uuid REFERENCES public.staff_profiles(user_id);
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS rejected_by_name text;
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS rejected_reason text DEFAULT '';
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS rejected_at timestamptz;
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS funding_source_type text NOT NULL DEFAULT 'CASH_ADVANCE_5000';
ALTER TABLE public.agency_expenses DROP CONSTRAINT IF EXISTS agency_expenses_funding_source_type_check;
ALTER TABLE public.agency_expenses ADD CONSTRAINT agency_expenses_funding_source_type_check CHECK (funding_source_type IN ('CASH_ADVANCE_5000', 'OTHER'));
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS other_funding_source text DEFAULT '';
ALTER TABLE public.agency_expenses DROP CONSTRAINT IF EXISTS agency_expenses_other_funding_source_check;
ALTER TABLE public.agency_expenses ADD CONSTRAINT agency_expenses_other_funding_source_check CHECK (length(COALESCE(other_funding_source, '')) <= 120);
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS source_ref_type text;
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS source_ref_id text;
ALTER TABLE public.agency_expenses ADD COLUMN IF NOT EXISTS auto_routed_from_stock boolean NOT NULL DEFAULT false;
UPDATE public.agency_expenses
  SET funding_source_type = CASE WHEN paid_from_cash_advance THEN 'CASH_ADVANCE_5000' ELSE 'OTHER' END
  WHERE funding_source_type IS NULL;

CREATE TABLE IF NOT EXISTS public.cash_advance_requisitions (
  requisition_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  req_date date NOT NULL DEFAULT public.ist_today(),
  previous_drawal_id uuid NOT NULL REFERENCES public.cash_advance_drawals(drawal_id),
  requested_amount_inr numeric(10,2) NOT NULL CHECK (requested_amount_inr > 0 AND requested_amount_inr <= 100000),
  purpose_remarks text NOT NULL CHECK (length(trim(purpose_remarks)) BETWEEN 4 AND 300),
  manager_declared_balance_inr numeric(10,2) NOT NULL CHECK (manager_declared_balance_inr >= 0 AND manager_declared_balance_inr <= 200000),
  system_prev_drawal_total_inr numeric(10,2) NOT NULL,
  system_tagged_expenses_inr numeric(10,2) NOT NULL,
  system_corroborated_balance_inr numeric(10,2) NOT NULL,
  balance_variance_inr numeric(10,2) NOT NULL,
  corroboration_status text NOT NULL CHECK (corroboration_status IN ('MATCHED', 'MISMATCH')),
  variance_explanation text DEFAULT '',
  requested_by uuid NOT NULL REFERENCES public.staff_profiles(user_id),
  requested_by_name text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING_ACCOUNTS' CHECK (status IN ('PENDING_ACCOUNTS', 'APPROVED_CHEQUE_ISSUED', 'REJECTED')),
  reviewed_by uuid REFERENCES public.staff_profiles(user_id),
  reviewed_by_name text,
  reviewed_by_role text,
  reviewed_at timestamptz,
  review_remarks text DEFAULT '',
  new_cheque_no text,
  new_drawal_id uuid REFERENCES public.cash_advance_drawals(drawal_id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.agency_print_formats (
  format_key text PRIMARY KEY CHECK (
    format_key IN (
      'SANCTION_UPTO_5000',
      'RECOMMEND_ABOVE_5000',
      'DSS_2PAGE',
      'IOCL_RECEIPT_CHECK',
      'MONTHLY_ATTENDANCE',
      'DRIVER_GATE_PASS',
      'DAILY_CLOSING_REGISTERS',
      'CUSTOM_AGENCY_FORM'
    )
  ),
  format_title text NOT NULL,
  form_code text NOT NULL,
  header_line_1 text NOT NULL,
  header_line_2 text NOT NULL,
  subject_prefix text NOT NULL DEFAULT '',
  authority_clause text NOT NULL DEFAULT '',
  table_columns jsonb NOT NULL DEFAULT '[]'::jsonb,
  body_notes_format text NOT NULL DEFAULT '',
  signatory_1_label text NOT NULL,
  signatory_2_label text NOT NULL,
  signatory_3_label text NOT NULL,
  signatory_4_label text NOT NULL DEFAULT '',
  footer_note text NOT NULL DEFAULT '',
  sample_photo_data_url text CHECK (
    sample_photo_data_url IS NULL
    OR (
      length(sample_photo_data_url) <= 500000
      AND sample_photo_data_url ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'
    )
  ),
  extraction_source text NOT NULL DEFAULT 'MANUAL',
  template_version integer NOT NULL DEFAULT 1 CHECK (template_version >= 0),
  approval_status text NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('DRAFT', 'PENDING_MANAGER_APPROVAL', 'APPROVED', 'RETURNED', 'REJECTED', 'EXPIRED')),
  draft_payload jsonb,
  submitted_by uuid REFERENCES public.staff_profiles(user_id),
  submitted_by_name text,
  submitted_by_role text,
  submitted_at timestamptz,
  expires_at timestamptz,
  approved_by uuid REFERENCES public.staff_profiles(user_id),
  approved_by_name text,
  approved_by_role text,
  approved_at timestamptz,
  approval_remarks text NOT NULL DEFAULT '',
  approval_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_by uuid REFERENCES public.staff_profiles(user_id),
  updated_by_name text,
  updated_by_role text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.agency_print_formats DROP CONSTRAINT IF EXISTS agency_print_formats_format_key_check;
ALTER TABLE public.agency_print_formats ADD CONSTRAINT agency_print_formats_format_key_check CHECK (
  format_key IN (
    'SANCTION_UPTO_5000',
    'RECOMMEND_ABOVE_5000',
    'DSS_2PAGE',
    'IOCL_RECEIPT_CHECK',
    'MONTHLY_ATTENDANCE',
    'DRIVER_GATE_PASS',
    'DAILY_CLOSING_REGISTERS',
    'CUSTOM_AGENCY_FORM'
  )
);
ALTER TABLE public.agency_print_formats DROP CONSTRAINT IF EXISTS agency_print_formats_approval_status_check;
ALTER TABLE public.agency_print_formats ADD CONSTRAINT agency_print_formats_approval_status_check CHECK (
  approval_status IN ('DRAFT', 'PENDING_MANAGER_APPROVAL', 'APPROVED', 'RETURNED', 'REJECTED', 'EXPIRED')
);
ALTER TABLE public.agency_print_formats ADD COLUMN IF NOT EXISTS template_version integer NOT NULL DEFAULT 1;
ALTER TABLE public.agency_print_formats ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'APPROVED';
ALTER TABLE public.agency_print_formats ADD COLUMN IF NOT EXISTS draft_payload jsonb;
ALTER TABLE public.agency_print_formats ADD COLUMN IF NOT EXISTS submitted_by uuid REFERENCES public.staff_profiles(user_id);
ALTER TABLE public.agency_print_formats ADD COLUMN IF NOT EXISTS submitted_by_name text;
ALTER TABLE public.agency_print_formats ADD COLUMN IF NOT EXISTS submitted_by_role text;
ALTER TABLE public.agency_print_formats ADD COLUMN IF NOT EXISTS submitted_at timestamptz;
ALTER TABLE public.agency_print_formats ADD COLUMN IF NOT EXISTS expires_at timestamptz;
ALTER TABLE public.agency_print_formats ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES public.staff_profiles(user_id);
ALTER TABLE public.agency_print_formats ADD COLUMN IF NOT EXISTS approved_by_name text;
ALTER TABLE public.agency_print_formats ADD COLUMN IF NOT EXISTS approved_by_role text;
ALTER TABLE public.agency_print_formats ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE public.agency_print_formats ADD COLUMN IF NOT EXISTS approval_remarks text NOT NULL DEFAULT '';
ALTER TABLE public.agency_print_formats ADD COLUMN IF NOT EXISTS approval_history jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Extend godown_stock_entries for explicit Supervisor IC / Manager labour attribution & Cash Advance tagging
ALTER TABLE public.godown_stock_entries ADD COLUMN IF NOT EXISTS labour_logged_by_role text;
ALTER TABLE public.godown_stock_entries ADD COLUMN IF NOT EXISTS labour_paid_from_advance boolean NOT NULL DEFAULT false;
ALTER TABLE public.godown_stock_entries ADD COLUMN IF NOT EXISTS labour_advance_drawal_id uuid REFERENCES public.cash_advance_drawals(drawal_id);

-- -----------------------------------------------------------------------------
-- 16. HARDENED SECURITY, STATE-MACHINE & IMMUTABILITY TRIGGERS
-- -----------------------------------------------------------------------------

-- 16A. staff_profiles column protection
CREATE OR REPLACE FUNCTION public.protect_staff_profile_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller record;
BEGIN
  IF v_uid IS NULL OR current_setting('app.daily_role_rpc', true) = '1' THEN
    RETURN NEW; -- service_role / Edge Function manage-staff / assign_daily_role_override RPC
  END IF;

  -- Authoritative quiz RPC setting role_training_passed on self only
  IF current_setting('app.quiz_rpc', true) = '1'
     AND OLD.user_id = v_uid
     AND NEW.user_id = OLD.user_id
     AND NEW.role = OLD.role
     AND NEW.role_rank = OLD.role_rank
     AND NEW.assigned_roles IS NOT DISTINCT FROM OLD.assigned_roles
     AND NEW.active_roles IS NOT DISTINCT FROM OLD.active_roles
     AND NEW.pay_role IS NOT DISTINCT FROM OLD.pay_role
     AND NEW.account_locked_at IS NOT DISTINCT FROM OLD.account_locked_at
     AND NEW.failed_login_count IS NOT DISTINCT FROM OLD.failed_login_count
     AND NEW.last_password_reset_at IS NOT DISTINCT FROM OLD.last_password_reset_at
     AND NEW.is_active = OLD.is_active
     AND NEW.mobile_no = OLD.mobile_no
     AND NEW.must_change_password = OLD.must_change_password
     AND NEW.staff_roster_verified = OLD.staff_roster_verified THEN
    RETURN NEW;
  END IF;

  SELECT sp.role, sp.role_rank, sp.active_roles, sp.is_active, sp.account_locked_at, sp.must_change_password, sp.staff_roster_verified
    INTO v_caller
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;

  IF NOT FOUND OR NOT v_caller.is_active OR v_caller.account_locked_at IS NOT NULL OR COALESCE(array_length(public.my_active_roles(), 1), 0) = 0 THEN
    RAISE EXCEPTION 'Inactive, locked, or suspended caller cannot update staff profiles.';
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.role_training_passed IS DISTINCT FROM OLD.role_training_passed
     OR NEW.failed_login_count IS DISTINCT FROM OLD.failed_login_count
     OR NEW.failed_login_date IS DISTINCT FROM OLD.failed_login_date
     OR NEW.account_locked_at IS DISTINCT FROM OLD.account_locked_at
     OR NEW.account_lock_reason IS DISTINCT FROM OLD.account_lock_reason
     OR NEW.last_password_reset_at IS DISTINCT FROM OLD.last_password_reset_at
     OR NEW.assigned_roles IS DISTINCT FROM OLD.assigned_roles
     OR NEW.active_roles IS DISTINCT FROM OLD.active_roles
     OR NEW.pay_role IS DISTINCT FROM OLD.pay_role THEN
    RAISE EXCEPTION 'Immutable or server-managed staff profile columns cannot be modified directly.';
  END IF;

  IF public.is_superadmin() THEN
    IF OLD.user_id <> v_uid THEN
      IF v_caller.must_change_password = true THEN
        RAISE EXCEPTION 'Complete mandatory first-login password change before modifying other staff profiles.';
      END IF;
      IF NEW.is_active IS DISTINCT FROM OLD.is_active
         OR NEW.role IS DISTINCT FROM OLD.role
         OR NEW.role_rank IS DISTINCT FROM OLD.role_rank
         OR NEW.archived_at IS DISTINCT FROM OLD.archived_at
         OR NEW.archive_reason IS DISTINCT FROM OLD.archive_reason
         OR NEW.archive_notes IS DISTINCT FROM OLD.archive_notes
         OR NEW.mobile_no IS DISTINCT FROM OLD.mobile_no
         OR NEW.must_change_password IS DISTINCT FROM OLD.must_change_password
         OR NEW.staff_roster_verified IS DISTINCT FROM OLD.staff_roster_verified THEN
        RAISE EXCEPTION 'Role, activation, archival, and mobile changes must use the Staff Lifecycle Admin endpoint.';
      END IF;
      IF (NEW.avatar_url IS DISTINCT FROM OLD.avatar_url OR NEW.avatar_captured_at IS DISTINCT FROM OLD.avatar_captured_at)
         AND COALESCE(OLD.assigned_roles, ARRAY[OLD.role]) && ARRAY['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'] THEN
        RAISE EXCEPTION 'Camera photo uploads are restricted for leadership/supervisory roles.';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.is_app_owner IS DISTINCT FROM OLD.is_app_owner OR OLD.is_app_owner = true THEN
    RAISE EXCEPTION 'App Owner profile attributes are protected.';
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role AND NEW.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR') THEN
    RAISE EXCEPTION 'Privilege escalation blocked: cannot assign Executive Leadership roles.';
  END IF;

  -- Executive Viewers: strictly read-only except own first-login password flag, icon preset, and login stamp
  IF public.is_executive_viewer() THEN
    IF OLD.user_id <> v_uid THEN
      RAISE EXCEPTION 'Executive accounts are read-only and cannot modify other profiles.';
    END IF;
    IF NEW.full_name IS DISTINCT FROM OLD.full_name
       OR NEW.mobile_no IS DISTINCT FROM OLD.mobile_no
       OR NEW.role IS DISTINCT FROM OLD.role
       OR NEW.role_rank IS DISTINCT FROM OLD.role_rank
       OR NEW.designation IS DISTINCT FROM OLD.designation
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.gender IS DISTINCT FROM OLD.gender
       OR NEW.dob IS DISTINCT FROM OLD.dob
       OR NEW.experience_years IS DISTINCT FROM OLD.experience_years
       OR NEW.sidh_ekyc_status IS DISTINCT FROM OLD.sidh_ekyc_status
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.archived_at IS DISTINCT FROM OLD.archived_at
       OR NEW.archive_reason IS DISTINCT FROM OLD.archive_reason
       OR NEW.archive_notes IS DISTINCT FROM OLD.archive_notes
       OR NEW.staff_roster_verified IS DISTINCT FROM OLD.staff_roster_verified
       OR NEW.avatar_url IS DISTINCT FROM OLD.avatar_url
       OR NEW.avatar_captured_at IS DISTINCT FROM OLD.avatar_captured_at
       OR NEW.dl_number IS DISTINCT FROM OLD.dl_number
       OR NEW.dl_valid_upto IS DISTINCT FROM OLD.dl_valid_upto
       OR NEW.police_verification_no IS DISTINCT FROM OLD.police_verification_no
       OR NEW.police_verification_date IS DISTINCT FROM OLD.police_verification_date
       OR NEW.hssc_qp_code IS DISTINCT FROM OLD.hssc_qp_code
       OR NEW.hssc_cert_no IS DISTINCT FROM OLD.hssc_cert_no
       OR NEW.safety_training_valid_upto IS DISTINCT FROM OLD.safety_training_valid_upto
       OR NEW.security_pass_no IS DISTINCT FROM OLD.security_pass_no
       OR NEW.security_pass_valid_from IS DISTINCT FROM OLD.security_pass_valid_from
       OR NEW.security_pass_valid_till IS DISTINCT FROM OLD.security_pass_valid_till
       OR NEW.security_pass_issued_by IS DISTINCT FROM OLD.security_pass_issued_by
       OR NEW.assigned_vehicle_reg IS DISTINCT FROM OLD.assigned_vehicle_reg
       OR NEW.assigned_bay IS DISTINCT FROM OLD.assigned_bay
       OR NEW.assigned_pos_id IS DISTINCT FROM OLD.assigned_pos_id
       OR (NEW.must_change_password IS DISTINCT FROM OLD.must_change_password AND NOT (OLD.must_change_password = true AND NEW.must_change_password = false)) THEN
      RAISE EXCEPTION 'Executive accounts may only clear first-login password requirement and choose an avatar icon.';
    END IF;
    IF NEW.avatar_icon_id IS DISTINCT FROM OLD.avatar_icon_id AND NEW.must_change_password = true THEN
      RAISE EXCEPTION 'Complete mandatory first-login password change before customizing profile.';
    END IF;
    RETURN NEW;
  END IF;

  -- Self-update guard
  IF OLD.user_id = v_uid THEN
    IF NEW.full_name IS DISTINCT FROM OLD.full_name
       OR NEW.mobile_no IS DISTINCT FROM OLD.mobile_no
       OR NEW.role IS DISTINCT FROM OLD.role
       OR NEW.role_rank IS DISTINCT FROM OLD.role_rank
       OR NEW.designation IS DISTINCT FROM OLD.designation
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.archived_at IS DISTINCT FROM OLD.archived_at
       OR NEW.archive_reason IS DISTINCT FROM OLD.archive_reason
       OR NEW.archive_notes IS DISTINCT FROM OLD.archive_notes
       OR NEW.dl_number IS DISTINCT FROM OLD.dl_number
       OR NEW.dl_valid_upto IS DISTINCT FROM OLD.dl_valid_upto
       OR NEW.police_verification_no IS DISTINCT FROM OLD.police_verification_no
       OR NEW.police_verification_date IS DISTINCT FROM OLD.police_verification_date
       OR NEW.hssc_qp_code IS DISTINCT FROM OLD.hssc_qp_code
       OR NEW.hssc_cert_no IS DISTINCT FROM OLD.hssc_cert_no
       OR NEW.safety_training_valid_upto IS DISTINCT FROM OLD.safety_training_valid_upto
       OR NEW.security_pass_no IS DISTINCT FROM OLD.security_pass_no
       OR NEW.security_pass_valid_from IS DISTINCT FROM OLD.security_pass_valid_from
       OR NEW.security_pass_valid_till IS DISTINCT FROM OLD.security_pass_valid_till
       OR NEW.security_pass_issued_by IS DISTINCT FROM OLD.security_pass_issued_by
       OR NEW.assigned_vehicle_reg IS DISTINCT FROM OLD.assigned_vehicle_reg
       OR NEW.assigned_bay IS DISTINCT FROM OLD.assigned_bay
       OR NEW.assigned_pos_id IS DISTINCT FROM OLD.assigned_pos_id THEN
      RAISE EXCEPTION 'Self-modification of role, active status, mobile, DL, HSSC, or security pass is blocked.';
    END IF;

    IF NEW.must_change_password IS DISTINCT FROM OLD.must_change_password AND NOT (OLD.must_change_password = true AND NEW.must_change_password = false) THEN
      RAISE EXCEPTION 'Invalid password gate transition.';
    END IF;

    IF (NEW.avatar_icon_id IS DISTINCT FROM OLD.avatar_icon_id
        OR NEW.avatar_url IS DISTINCT FROM OLD.avatar_url
        OR NEW.avatar_captured_at IS DISTINCT FROM OLD.avatar_captured_at
        OR NEW.staff_roster_verified IS DISTINCT FROM OLD.staff_roster_verified)
       AND NEW.must_change_password = true THEN
      RAISE EXCEPTION 'Complete mandatory first-login password change before modifying profile settings.';
    END IF;

    IF NEW.staff_roster_verified IS DISTINCT FROM OLD.staff_roster_verified THEN
      IF NOT (public.my_active_roles() && ARRAY['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']) OR NOT (OLD.staff_roster_verified = false AND NEW.staff_roster_verified = true) THEN
        RAISE EXCEPTION 'Unauthorized roster verification change.';
      END IF;
      IF 'AGENCY_HEAD' = ANY(public.my_active_roles()) AND NOT (
        EXISTS (
          SELECT 1 FROM public.staff_profiles x
          WHERE x.is_active = true AND ('OPS_MANAGER' = x.role OR 'OPS_MANAGER' = ANY(COALESCE(x.active_roles, ARRAY[x.role])))
        )
        AND EXISTS (
          SELECT 1 FROM public.staff_profiles x
          WHERE x.is_active = true AND ('SHIFT_SUPERVISOR' = x.role OR 'SHIFT_SUPERVISOR' = ANY(COALESCE(x.active_roles, ARRAY[x.role])))
        )
      ) THEN
        RAISE EXCEPTION 'Agency Head must onboard both an active Manager and an active Supervisor before completing first-login setup.';
      END IF;
    END IF;

    IF (NEW.avatar_url IS DISTINCT FROM OLD.avatar_url OR NEW.avatar_captured_at IS DISTINCT FROM OLD.avatar_captured_at)
       AND COALESCE(OLD.assigned_roles, ARRAY[OLD.role]) && ARRAY['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'] THEN
      RAISE EXCEPTION 'Camera photo uploads are restricted for leadership/supervisory roles.';
    END IF;

    RETURN NEW;
  END IF;

  -- Cross-user update guard
  IF v_caller.must_change_password = true THEN
    RAISE EXCEPTION 'Complete mandatory first-login password change before modifying other staff profiles.';
  END IF;
  IF NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.role_rank IS DISTINCT FROM OLD.role_rank
     OR NEW.archived_at IS DISTINCT FROM OLD.archived_at
     OR NEW.archive_reason IS DISTINCT FROM OLD.archive_reason
     OR NEW.archive_notes IS DISTINCT FROM OLD.archive_notes
     OR NEW.mobile_no IS DISTINCT FROM OLD.mobile_no
     OR NEW.must_change_password IS DISTINCT FROM OLD.must_change_password
     OR NEW.staff_roster_verified IS DISTINCT FROM OLD.staff_roster_verified THEN
    RAISE EXCEPTION 'Role, activation, archival, and mobile changes must use the Staff Lifecycle Admin endpoint.';
  END IF;
  IF (NEW.avatar_url IS DISTINCT FROM OLD.avatar_url OR NEW.avatar_captured_at IS DISTINCT FROM OLD.avatar_captured_at)
     AND COALESCE(OLD.assigned_roles, ARRAY[OLD.role]) && ARRAY['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'] THEN
    RAISE EXCEPTION 'Camera photo uploads are restricted for leadership/supervisory roles.';
  END IF;

  IF 'AGENCY_HEAD' = ANY(public.my_active_roles()) THEN
    IF OLD.role_rank < 2 THEN
      RAISE EXCEPTION 'Agency Head cannot modify Executive Leadership or peer Agency Head profiles.';
    END IF;
  ELSIF 'OPS_MANAGER' = ANY(public.my_active_roles()) THEN
    IF OLD.role_rank <= 2 THEN
      RAISE EXCEPTION 'Manager cannot modify Executive Leadership, Agency Head, or peer Manager profiles.';
    END IF;
  ELSIF 'SHIFT_SUPERVISOR' = ANY(public.my_active_roles()) THEN
    IF OLD.role_rank < 3
       OR COALESCE(OLD.assigned_roles, ARRAY[OLD.role]) && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']
       OR COALESCE(OLD.active_roles, ARRAY[OLD.role]) && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']
       OR NOT (COALESCE(OLD.assigned_roles, ARRAY[OLD.role]) <@ ARRAY['GODOWN_KEEPER', 'BILLING_CLERK', 'ACCOUNTS', 'DRIVER', 'CO_DRIVER', 'MECHANIC']) THEN
      RAISE EXCEPTION 'Supervisor can only edit single-rank subordinate Operational Staff.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Forbidden: insufficient privileges to update other staff profiles.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_staff_columns ON public.staff_profiles;
CREATE TRIGGER trg_protect_staff_columns
  BEFORE UPDATE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_staff_profile_columns();

CREATE OR REPLACE FUNCTION public.assign_daily_role_override(
  p_target_user_id uuid,
  p_role_for_today text,
  p_remarks text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller record;
  v_target record;
  v_role text := upper(trim(COALESCE(p_role_for_today, '')));
  v_rem text := left(trim(COALESCE(p_remarks, '')), 240);
  v_today date := (timezone('Asia/Kolkata', now()))::date;
  v_pay_role text;
  v_next_active text[];
  v_is_mgr_or_above boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;

  SELECT sp.full_name, sp.mobile_no, sp.role, sp.role_rank, sp.is_active
    INTO v_caller
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid AND sp.is_active = true;

  IF NOT FOUND OR public.is_executive_viewer() OR NOT (public.my_active_roles() && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']) THEN
    RAISE EXCEPTION 'Only Manager, Supervisor, Agency Head, or Platform Admin can assign daily secondary department coverage.';
  END IF;

  IF v_role NOT IN ('OPS_MANAGER', 'SHIFT_SUPERVISOR', 'ACCOUNTS', 'BILLING_CLERK', 'GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'MECHANIC') THEN
    RAISE EXCEPTION 'Invalid department secondary cover role.';
  END IF;

  v_is_mgr_or_above := public.my_active_roles() && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER'];
  IF NOT v_is_mgr_or_above AND v_role = 'OPS_MANAGER' THEN
    RAISE EXCEPTION 'Only Manager, Agency Head, or Platform Admin can assign Manager acting cover.';
  END IF;

  SELECT * INTO v_target FROM public.staff_profiles WHERE user_id = p_target_user_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active staff member not found.';
  END IF;
  IF v_target.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD') THEN
    RAISE EXCEPTION 'Cannot assign daily operational secondary cover onto Executive/Agency Head/Admin accounts.';
  END IF;

  v_pay_role := COALESCE(NULLIF(trim(v_target.pay_role), ''), v_target.role);
  SELECT ARRAY(
    SELECT DISTINCT r FROM unnest(ARRAY[v_pay_role, v_role]) AS r WHERE r IS NOT NULL AND length(trim(r)) > 0
  ) INTO v_next_active;

  PERFORM set_config('app.daily_role_rpc', '1', true);
  UPDATE public.staff_profiles
     SET daily_role_override_date = v_today,
         daily_role_override_role = v_role,
         active_roles = v_next_active
   WHERE user_id = p_target_user_id
   RETURNING * INTO v_target;
  PERFORM set_config('app.daily_role_rpc', '0', true);

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (
    v_uid,
    v_caller.full_name,
    v_caller.mobile_no,
    v_caller.role,
    'DAILY_ROLE_CHANGED',
    jsonb_build_object(
      'target_user_id', p_target_user_id,
      'target_name', v_target.full_name,
      'pay_role', v_pay_role,
      'role_for_today', v_role,
      'date', v_today::text,
      'remarks', v_rem
    ),
    'rpc'
  );

  RETURN to_jsonb(v_target);
END;
$$;
REVOKE ALL ON FUNCTION public.assign_daily_role_override(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_daily_role_override(uuid, text, text) TO authenticated;

-- 16B. agency_config & agency_templates protection + dedicated RPCs
CREATE OR REPLACE FUNCTION public.protect_agency_config_and_templates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller record;
  v_old_cfg jsonb;
  v_caps jsonb;
  v_logo text;
  v_rates jsonb;
  v_af jsonb;
  v_old_pm jsonb;
BEGIN
  IF v_uid IS NULL OR current_setting('app.cfg_rpc', true) = '1' THEN
    IF NEW.config_json ? 'photoMandates' THEN
      NEW.config_json := jsonb_set(NEW.config_json, '{photoMandates}', (NEW.config_json->'photoMandates') - 'ocrApiKey', true);
    END IF;
    RETURN NEW;
  END IF;

  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active
    INTO v_caller
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;

  IF NOT FOUND OR NOT v_caller.is_active OR public.is_executive_viewer() OR public.my_role_rank() > 1 THEN
    RAISE EXCEPTION 'Only Agency Head or System Administration may modify governance config/templates.';
  END IF;

  SELECT ac.config_json INTO v_old_cfg FROM public.agency_config ac WHERE ac.config_key = 'main';
  v_caps := COALESCE(v_old_cfg->'headCapabilities', '{}'::jsonb);

  -- Strip ocrApiKey from photoMandates
  IF NEW.config_json ? 'photoMandates' THEN
    NEW.config_json := jsonb_set(NEW.config_json, '{photoMandates}', (NEW.config_json->'photoMandates') - 'ocrApiKey', true);
  END IF;

  -- Freeze RPC-controlled subkeys on direct PostgREST agency_config updates
  IF TG_OP = 'UPDATE' AND COALESCE(current_setting('app.cfg_rpc', true), '0') <> '1' THEN
    IF OLD.config_json ? 'areas' THEN
      NEW.config_json := jsonb_set(NEW.config_json, '{areas}', OLD.config_json->'areas', true);
    ELSE
      NEW.config_json := NEW.config_json - 'areas';
    END IF;
    IF OLD.config_json ? 'areasGovernance' THEN
      NEW.config_json := jsonb_set(NEW.config_json, '{areasGovernance}', OLD.config_json->'areasGovernance', true);
    ELSE
      NEW.config_json := NEW.config_json - 'areasGovernance';
    END IF;
    IF OLD.config_json ? 'accountsExpenseFormat' THEN
      NEW.config_json := jsonb_set(NEW.config_json, '{accountsExpenseFormat}', OLD.config_json->'accountsExpenseFormat', true);
    ELSE
      NEW.config_json := NEW.config_json - 'accountsExpenseFormat';
    END IF;
    IF OLD.config_json ? 'onboardingDelegation' THEN
      NEW.config_json := jsonb_set(NEW.config_json, '{onboardingDelegation}', OLD.config_json->'onboardingDelegation', true);
    ELSE
      NEW.config_json := NEW.config_json - 'onboardingDelegation';
    END IF;
  END IF;

  -- Validate logo ID & numeric bounds
  v_logo := COALESCE(NEW.config_json->>'selectedLogo', 'concept-1');
  IF v_logo NOT IN ('concept-1', 'concept-2', 'concept-3') THEN
    RAISE EXCEPTION 'Invalid selectedLogo identifier.';
  END IF;

  v_rates := NEW.config_json->'rspRates';
  IF v_rates IS NOT NULL THEN
    IF COALESCE((v_rates->>'kg14')::numeric, 0) <= 0 OR COALESCE((v_rates->>'kg14')::numeric, 0) > 10000
       OR COALESCE((v_rates->>'kg19')::numeric, 0) <= 0 OR COALESCE((v_rates->>'kg19')::numeric, 0) > 10000
       OR COALESCE((v_rates->>'kg5')::numeric, 0) <= 0 OR COALESCE((v_rates->>'kg5')::numeric, 0) > 10000
       OR COALESCE((v_rates->>'pr')::numeric, 0) < 0 OR COALESCE((v_rates->>'pr')::numeric, 0) > 10000
       OR COALESCE((v_rates->>'hose')::numeric, 0) < 0 OR COALESCE((v_rates->>'hose')::numeric, 0) > 10000 THEN
      RAISE EXCEPTION 'RSP pricing rates out of valid bounds.';
    END IF;
  END IF;

  v_af := NEW.config_json->'antiFraud';
  IF v_af IS NOT NULL THEN
    IF (v_af ? 'odoGapToleranceKm' AND ((v_af->>'odoGapToleranceKm')::numeric < 0 OR (v_af->>'odoGapToleranceKm')::numeric > 50))
       OR (v_af ? 'mileageAnomalyPct' AND ((v_af->>'mileageAnomalyPct')::numeric < 5 OR (v_af->>'mileageAnomalyPct')::numeric > 100))
       OR (v_af ? 'sessionMaxHours' AND ((v_af->>'sessionMaxHours')::numeric < 1 OR (v_af->>'sessionMaxHours')::numeric > 24))
       OR (v_af ? 'idleTimeoutMins' AND ((v_af->>'idleTimeoutMins')::numeric < 5 OR (v_af->>'idleTimeoutMins')::numeric > 240)) THEN
      RAISE EXCEPTION 'Anti-fraud / session parameters out of valid bounds.';
    END IF;
  END IF;

  IF NEW.config_json ? 'activeConsumers'
     AND ((NEW.config_json->>'activeConsumers')::numeric < 0 OR (NEW.config_json->>'activeConsumers')::numeric > 1000000) THEN
    RAISE EXCEPTION 'Active consumers count out of valid range (0–1,000,000).';
  END IF;

  IF TG_OP = 'UPDATE' AND NOT public.is_superadmin() THEN
    IF NEW.config_json->>'agencyName' IS DISTINCT FROM OLD.config_json->>'agencyName'
       OR NEW.config_json->>'selectedLogo' IS DISTINCT FROM OLD.config_json->>'selectedLogo' THEN
      RAISE EXCEPTION 'Only Platform Admin (System Admin) can modify Agency Name or Agency Icon/Emblem.';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND (NEW.config_json->'rspRates') IS DISTINCT FROM (OLD.config_json->'rspRates')
     AND NOT ('AGENCY_HEAD' = ANY(public.my_active_roles())) THEN
    RAISE EXCEPTION 'Only Agency Head (Agency Head) can modify Indane Cylinder RSP rates.';
  END IF;

  IF NOT public.is_superadmin() AND 'AGENCY_HEAD' = ANY(public.my_active_roles()) AND TG_OP = 'UPDATE' THEN
    IF (NEW.config_json->'disabledRoles') IS DISTINCT FROM (OLD.config_json->'disabledRoles') THEN
      RAISE EXCEPTION 'Only System Administration can toggle disabled roles.';
    END IF;
    IF (NEW.config_json->'appImprovementIdeasEnabled') IS DISTINCT FROM (OLD.config_json->'appImprovementIdeasEnabled') THEN
      RAISE EXCEPTION 'Only System Administration can toggle App Improvement Ideas.';
    END IF;
    IF ((NEW.config_json->'headCapabilities') - 'delegate_staff_onboarding_to_mgr_sup') IS DISTINCT FROM ((OLD.config_json->'headCapabilities') - 'delegate_staff_onboarding_to_mgr_sup') THEN
      RAISE EXCEPTION 'Only System Administration can alter Agency Head capability switches.';
    END IF;
    IF (NEW.config_json->'headCapabilities'->>'delegate_staff_onboarding_to_mgr_sup') IS DISTINCT FROM (OLD.config_json->'headCapabilities'->>'delegate_staff_onboarding_to_mgr_sup')
       AND COALESCE((v_caps->>'cap_staff_lifecycle_admin')::boolean, true) = false THEN
      RAISE EXCEPTION 'Staff lifecycle delegation is locked by governance policy.';
    END IF;

    IF COALESCE((v_caps->>'cap_agency_identity_branding')::boolean, true) = false THEN
      IF NEW.config_json->>'agencyName' IS DISTINCT FROM OLD.config_json->>'agencyName'
         OR NEW.config_json->>'sapCode' IS DISTINCT FROM OLD.config_json->>'sapCode'
         OR NEW.config_json->>'activeConsumers' IS DISTINCT FROM OLD.config_json->>'activeConsumers'
         OR NEW.config_json->>'upiId' IS DISTINCT FROM OLD.config_json->>'upiId'
         OR NEW.config_json->>'selectedLogo' IS DISTINCT FROM OLD.config_json->>'selectedLogo'
         OR NEW.config_json->>'address' IS DISTINCT FROM OLD.config_json->>'address'
         OR NEW.config_json->>'fieldOfficerEmail' IS DISTINCT FROM OLD.config_json->>'fieldOfficerEmail' THEN
        RAISE EXCEPTION 'Policy Restriction: Agency Identity & Branding is locked.';
      END IF;
    END IF;
    IF COALESCE((v_caps->>'cap_rsp_rates')::boolean, true) = false
       AND (NEW.config_json->'rspRates') IS DISTINCT FROM (OLD.config_json->'rspRates') THEN
      RAISE EXCEPTION 'Policy Restriction: RSP Pricing is locked.';
    END IF;
    IF COALESCE((v_caps->>'cap_antifraud_policy')::boolean, true) = false
       AND (NEW.config_json->'antiFraud') IS DISTINCT FROM (OLD.config_json->'antiFraud') THEN
      RAISE EXCEPTION 'Policy Restriction: Anti-Fraud policy is locked.';
    END IF;
    IF COALESCE((v_caps->>'cap_delivery_areas')::boolean, true) = false
       AND (NEW.config_json->'areas') IS DISTINCT FROM (OLD.config_json->'areas') THEN
      RAISE EXCEPTION 'Policy Restriction: Delivery Areas master is locked.';
    END IF;
  END IF;

  NEW.updated_by := v_uid;
  NEW.updated_by_name := CASE WHEN public.is_superadmin() THEN 'Station Governance Policy' ELSE v_caller.full_name END;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.protect_agency_templates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller record;
  v_old_cfg jsonb;
  v_caps jsonb;
BEGIN
  IF v_uid IS NULL OR current_setting('app.cfg_rpc', true) = '1' THEN
    RETURN NEW;
  END IF;

  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active
    INTO v_caller
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;

  IF NOT FOUND OR NOT v_caller.is_active OR public.is_executive_viewer() OR public.my_role_rank() > 1 THEN
    RAISE EXCEPTION 'Only Agency Head or System Administration may modify governance templates.';
  END IF;

  SELECT ac.config_json INTO v_old_cfg FROM public.agency_config ac WHERE ac.config_key = 'main';
  v_caps := COALESCE(v_old_cfg->'headCapabilities', '{}'::jsonb);

  IF NOT public.is_superadmin() AND 'AGENCY_HEAD' = ANY(public.my_active_roles()) AND COALESCE((v_caps->>'cap_compliance_templates')::boolean, true) = false THEN
    RAISE EXCEPTION 'Policy Restriction: Compliance templates are locked by governance policy.';
  END IF;

  NEW.updated_by := v_uid;
  NEW.updated_by_name := CASE WHEN public.is_superadmin() THEN 'Station Governance Policy' ELSE v_caller.full_name END;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_agency_config ON public.agency_config;
CREATE TRIGGER trg_protect_agency_config
  BEFORE INSERT OR UPDATE ON public.agency_config
  FOR EACH ROW EXECUTE FUNCTION public.protect_agency_config_and_templates();

DROP TRIGGER IF EXISTS trg_protect_agency_templates ON public.agency_templates;
CREATE TRIGGER trg_protect_agency_templates
  BEFORE INSERT OR UPDATE ON public.agency_templates
  FOR EACH ROW EXECUTE FUNCTION public.protect_agency_templates();

CREATE OR REPLACE FUNCTION public.assign_godown_incharge(p_target_user_id uuid, p_notes text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller record;
  v_target record;
  v_cfg jsonb;
  v_now text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_clean_notes text := left(trim(COALESCE(p_notes, '')), 250);
  v_actor_label text;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT sp.full_name, sp.mobile_no, sp.role, sp.role_rank INTO v_caller
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid AND sp.is_active = true;
  IF NOT FOUND OR public.is_executive_viewer() OR public.my_role_rank() > 2 THEN
    RAISE EXCEPTION 'Only Manager or Agency Head can assign Godown Incharge.';
  END IF;
  v_actor_label := CASE WHEN public.is_superadmin() THEN 'Station Governance Policy' ELSE v_caller.full_name END;

  SELECT sp.user_id, sp.full_name, sp.role INTO v_target
    FROM public.staff_profiles sp
    WHERE sp.user_id = p_target_user_id AND sp.is_active = true
      AND NOT (COALESCE(sp.assigned_roles, ARRAY[sp.role]) && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR']);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Select an active operational staff member.';
  END IF;

  SELECT COALESCE(config_json, '{}'::jsonb) INTO v_cfg FROM public.agency_config WHERE config_key = 'main';
  v_cfg := v_cfg || jsonb_build_object(
    'godownInchargeUserId', v_target.user_id,
    'godownInchargeName', v_target.full_name,
    'godownInchargeRole', v_target.role,
    'godownInchargeAssignedBy', v_actor_label,
    'godownInchargeAssignedAt', v_now
  );

  PERFORM set_config('app.cfg_rpc', '1', true);
  INSERT INTO public.agency_config (config_key, config_json, updated_by, updated_by_name, updated_at)
  VALUES ('main', v_cfg, v_uid, v_actor_label, now())
  ON CONFLICT (config_key) DO UPDATE
    SET config_json = EXCLUDED.config_json,
        updated_by = v_uid,
        updated_by_name = v_actor_label,
        updated_at = now();
  PERFORM set_config('app.cfg_rpc', '0', true);

  INSERT INTO public.operational_alerts (severity, alert_type, target_roles, message)
  VALUES (
    'INFO',
    'GODOWN_INCHARGE_ASSIGNED',
    ARRAY['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'GODOWN_KEEPER'],
    format('Godown Incharge Assigned: %s (%s) by %s%s (Info to Agency Head).',
      v_target.full_name, v_target.role, v_actor_label,
      CASE WHEN v_clean_notes <> '' THEN ' — ' || v_clean_notes ELSE '' END)
  );

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (
    v_uid, v_caller.full_name, v_caller.mobile_no, v_caller.role, 'ASSIGN_GODOWN_INCHARGE',
    jsonb_build_object('assigned_to', v_target.full_name, 'role', v_target.role, 'notes', v_clean_notes),
    'rpc'
  );

  RETURN v_cfg;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_delivery_areas(p_areas jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller record;
  v_cfg jsonb;
  v_clean jsonb;
  v_gov jsonb;
  v_is_manager boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT sp.full_name, sp.mobile_no, sp.role, sp.role_rank INTO v_caller
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid AND sp.is_active = true;
  IF NOT FOUND OR public.is_executive_viewer() OR NOT (public.my_active_roles() && ARRAY['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']) THEN
    RAISE EXCEPTION 'Delivery Areas are configurable by Agency Head and Manager (or fed by Supervisor for approval).';
  END IF;

  SELECT COALESCE(config_json, '{}'::jsonb) INTO v_cfg FROM public.agency_config WHERE config_key = 'main';
  IF COALESCE((v_cfg->'headCapabilities'->>'cap_delivery_areas')::boolean, true) = false THEN
    RAISE EXCEPTION 'Policy Restriction: Delivery Areas master is locked by station governance policy.';
  END IF;

  IF p_areas IS NULL OR jsonb_typeof(p_areas) <> 'array' THEN
    RAISE EXCEPTION 'Delivery Areas payload must be a JSON array.';
  END IF;

  SELECT jsonb_agg(
    jsonb_build_object(
      'code', GREATEST(1, LEAST(999, COALESCE((elem->>'code')::integer, ord::integer))),
      'zone', CASE WHEN upper(trim(COALESCE(elem->>'zone', ''))) = 'WEST' THEN 'WEST' ELSE 'EAST' END,
      'name', left(trim(elem->>'name'), 160)
    )
    ORDER BY GREATEST(1, LEAST(999, COALESCE((elem->>'code')::integer, ord::integer)))
  )
    INTO v_clean
    FROM jsonb_array_elements(p_areas) WITH ORDINALITY AS t(elem, ord)
    WHERE length(trim(COALESCE(elem->>'name', ''))) >= 2;

  IF v_clean IS NULL OR jsonb_array_length(v_clean) = 0 THEN
    RAISE EXCEPTION 'At least one valid Delivery Area (code + name) is required.';
  END IF;

  v_is_manager := public.my_active_roles() && ARRAY['AGENCY_HEAD', 'OPS_MANAGER'];
  v_gov := COALESCE(v_cfg->'areasGovernance', '{}'::jsonb);

  IF v_is_manager THEN
    v_gov := jsonb_build_object(
      'firstRunConfirmed', true,
      'status', 'APPROVED',
      'pendingAreas', NULL,
      'submittedBy', COALESCE(v_gov->>'submittedBy', v_uid::text),
      'submittedByName', COALESCE(v_gov->>'submittedByName', v_caller.full_name),
      'submittedByRole', COALESCE(v_gov->>'submittedByRole', v_caller.role),
      'submittedAt', COALESCE(v_gov->>'submittedAt', now()::text),
      'approvedBy', v_uid,
      'approvedByName', v_caller.full_name,
      'approvedByRole', v_caller.role,
      'approvedAt', now(),
      'remarks', CASE WHEN 'AGENCY_HEAD' = ANY(public.my_active_roles()) THEN 'Entered & approved directly by Agency Head' ELSE 'Entered & approved directly by Manager' END
    );
    v_cfg := jsonb_set(v_cfg, '{areas}', v_clean, true);
    v_cfg := jsonb_set(v_cfg, '{areasGovernance}', v_gov, true);
  ELSE
    v_gov := jsonb_build_object(
      'firstRunConfirmed', COALESCE((v_gov->>'firstRunConfirmed')::boolean, false),
      'status', 'PENDING_MANAGER_APPROVAL',
      'pendingAreas', v_clean,
      'submittedBy', v_uid,
      'submittedByName', v_caller.full_name,
      'submittedByRole', 'SHIFT_SUPERVISOR',
      'submittedAt', now(),
      'approvedBy', v_gov->'approvedBy',
      'approvedByName', v_gov->'approvedByName',
      'approvedByRole', v_gov->'approvedByRole',
      'approvedAt', v_gov->'approvedAt',
      'remarks', 'Fed by Supervisor — awaiting Manager approval'
    );
    v_cfg := jsonb_set(v_cfg, '{areasGovernance}', v_gov, true);
  END IF;

  PERFORM set_config('app.cfg_rpc', '1', true);
  INSERT INTO public.agency_config (config_key, config_json, updated_by, updated_by_name, updated_at)
  VALUES ('main', v_cfg, v_uid, v_caller.full_name, now())
  ON CONFLICT (config_key) DO UPDATE
    SET config_json = EXCLUDED.config_json,
        updated_by = v_uid,
        updated_by_name = v_caller.full_name,
        updated_at = now();
  PERFORM set_config('app.cfg_rpc', '0', true);

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_caller.full_name, v_caller.mobile_no, v_caller.role,
    CASE WHEN v_is_manager THEN 'DELIVERY_AREAS_APPROVED' ELSE 'DELIVERY_AREAS_SUBMITTED' END,
    jsonb_build_object('actor_role', v_caller.role, 'area_count', jsonb_array_length(v_clean), 'direct', v_is_manager), 'rpc');

  RETURN jsonb_build_object(
    'status', v_gov->>'status',
    'areas', COALESCE(v_cfg->'areas', '[]'::jsonb),
    'areasGovernance', v_gov
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.review_delivery_areas(p_action text, p_remarks text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller record;
  v_cfg jsonb;
  v_gov jsonb;
  v_pending jsonb;
  v_act text := upper(trim(COALESCE(p_action, 'APPROVE')));
  v_rem text := left(trim(COALESCE(p_remarks, '')), 300);
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT sp.full_name, sp.mobile_no, sp.role, sp.role_rank INTO v_caller
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid AND sp.is_active = true;
  IF NOT FOUND OR public.is_executive_viewer() OR NOT (public.my_active_roles() && ARRAY['AGENCY_HEAD', 'OPS_MANAGER']) THEN
    RAISE EXCEPTION 'Only Agency Head or Manager can approve or return Delivery Areas fed by Supervisor.';
  END IF;
  IF v_act NOT IN ('APPROVE', 'RETURN') THEN
    RAISE EXCEPTION 'Invalid delivery pocket review action.';
  END IF;
  IF v_act = 'RETURN' AND length(v_rem) < 4 THEN
    RAISE EXCEPTION 'Enter brief remarks (>= 4 chars) when returning Delivery Pockets to Supervisor.';
  END IF;

  SELECT COALESCE(config_json, '{}'::jsonb) INTO v_cfg FROM public.agency_config WHERE config_key = 'main';
  IF COALESCE((v_cfg->'headCapabilities'->>'cap_delivery_areas')::boolean, true) = false THEN
    RAISE EXCEPTION 'Policy Restriction: Delivery Areas master is locked by station governance policy.';
  END IF;
  v_gov := COALESCE(v_cfg->'areasGovernance', '{}'::jsonb);
  IF COALESCE(v_gov->>'status', '') <> 'PENDING_MANAGER_APPROVAL' THEN
    RAISE EXCEPTION 'No pending Delivery Pockets submission from Supervisor found.';
  END IF;
  v_pending := v_gov->'pendingAreas';
  IF v_pending IS NULL OR jsonb_typeof(v_pending) <> 'array' OR jsonb_array_length(v_pending) = 0 THEN
    RAISE EXCEPTION 'Pending Delivery Pockets list is empty.';
  END IF;

  IF v_act = 'APPROVE' THEN
    v_gov := v_gov || jsonb_build_object(
      'firstRunConfirmed', true,
      'status', 'APPROVED',
      'pendingAreas', NULL,
      'approvedBy', v_uid,
      'approvedByName', v_caller.full_name,
      'approvedByRole', v_caller.role,
      'approvedAt', now(),
      'remarks', COALESCE(NULLIF(v_rem, ''), 'Supervisor delivery pockets approved by Manager')
    );
    v_cfg := jsonb_set(v_cfg, '{areas}', v_pending, true);
    v_cfg := jsonb_set(v_cfg, '{areasGovernance}', v_gov, true);
  ELSE
    v_gov := v_gov || jsonb_build_object(
      'status', 'RETURNED',
      'remarks', v_rem
    );
    v_cfg := jsonb_set(v_cfg, '{areasGovernance}', v_gov, true);
  END IF;

  PERFORM set_config('app.cfg_rpc', '1', true);
  UPDATE public.agency_config
     SET config_json = v_cfg,
         updated_by = v_uid,
         updated_by_name = v_caller.full_name,
         updated_at = now()
   WHERE config_key = 'main';
  PERFORM set_config('app.cfg_rpc', '0', true);

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_caller.full_name, v_caller.mobile_no, v_caller.role,
    CASE WHEN v_act = 'APPROVE' THEN 'DELIVERY_AREAS_APPROVED' ELSE 'DELIVERY_AREAS_RETURNED' END,
    jsonb_build_object('approved_by_role', v_caller.role, 'remarks', v_rem), 'rpc');

  RETURN jsonb_build_object(
    'status', v_gov->>'status',
    'areas', COALESCE(v_cfg->'areas', '[]'::jsonb),
    'areasGovernance', v_gov
  );
END;
$$;
REVOKE ALL ON FUNCTION public.review_delivery_areas(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_delivery_areas(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_accounts_expense_format(
  p_name text,
  p_path text DEFAULT NULL,
  p_data_url text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller record;
  v_cfg jsonb;
  v_clean_path text := NULLIF(trim(COALESCE(p_path, '')), '');
  v_clean_data text := NULLIF(trim(COALESCE(p_data_url, '')), '');
  v_fmt jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT sp.full_name, sp.mobile_no, sp.role INTO v_caller
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid AND sp.is_active = true;
  IF NOT FOUND OR public.is_executive_viewer() OR NOT (public.my_active_roles() && ARRAY['ACCOUNTS', 'OPS_MANAGER', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Accounts or Manager can upload the Station Expense Approval Format.';
  END IF;
  IF v_clean_path IS NULL AND v_clean_data IS NULL THEN
    RAISE EXCEPTION 'Expense Approval Format file (Image or PDF) is required.';
  END IF;
  IF v_clean_path IS NOT NULL AND (
    v_clean_path !~ '^expense-formats/[A-Za-z0-9._/-]+$'
    OR v_clean_path ~ '\.\.'
    OR v_clean_path ~ '//'
  ) THEN
    RAISE EXCEPTION 'Invalid Expense Approval Format storage path.';
  END IF;
  IF v_clean_data IS NOT NULL AND (
    length(v_clean_data) > 500000
    OR v_clean_data !~ '^data:(image/(jpeg|jpg|png|webp)|application/pdf);base64,[A-Za-z0-9+/=]+$'
  ) THEN
    RAISE EXCEPTION 'Expense Approval Format must be a valid JPEG/PNG/WebP image or PDF (<= 375 KB base64).';
  END IF;

  v_fmt := jsonb_build_object(
    'name', left(trim(COALESCE(NULLIF(p_name, ''), 'Expense_Approval_Format')), 140),
    'path', v_clean_path,
    'dataUrl', v_clean_data,
    'uploadedBy', v_uid,
    'uploadedByName', v_caller.full_name,
    'uploadedAt', now()
  );

  SELECT COALESCE(config_json, '{}'::jsonb) INTO v_cfg FROM public.agency_config WHERE config_key = 'main';
  v_cfg := jsonb_set(v_cfg, '{accountsExpenseFormat}', v_fmt, true);
  PERFORM set_config('app.cfg_rpc', '1', true);
  INSERT INTO public.agency_config (config_key, config_json, updated_by, updated_by_name, updated_at)
  VALUES ('main', v_cfg, v_uid, v_caller.full_name, now())
  ON CONFLICT (config_key) DO UPDATE
    SET config_json = EXCLUDED.config_json,
        updated_by = v_uid,
        updated_by_name = v_caller.full_name,
        updated_at = now();
  PERFORM set_config('app.cfg_rpc', '0', true);

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_caller.full_name, v_caller.mobile_no, v_caller.role, 'ACCOUNTS_EXPENSE_FORMAT_UPDATED',
    jsonb_build_object('format_name', v_fmt->>'name'), 'rpc');

  RETURN v_fmt;
END;
$$;
REVOKE ALL ON FUNCTION public.save_accounts_expense_format(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_accounts_expense_format(text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_supervisor_onboarding_delegation(
  p_enabled boolean,
  p_roles text[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller record;
  v_cfg jsonb;
  v_allowed_sub_roles text[] := ARRAY['GODOWN_KEEPER', 'BILLING_CLERK', 'ACCOUNTS', 'DRIVER', 'CO_DRIVER', 'MECHANIC'];
  v_clean_roles text[] := ARRAY[]::text[];
  v_del jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  SELECT sp.full_name, sp.mobile_no, sp.role, sp.is_active, sp.account_locked_at, sp.must_change_password
    INTO v_caller
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  IF NOT FOUND OR NOT v_caller.is_active OR v_caller.account_locked_at IS NOT NULL OR v_caller.must_change_password = true THEN
    RAISE EXCEPTION 'Complete login password gate on an active account first.';
  END IF;
  IF public.is_executive_viewer() OR NOT (public.my_active_roles() && ARRAY['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Manager, Agency Head, or System Administration can configure Supervisor onboarding delegation.';
  END IF;

  IF p_roles IS NOT NULL THEN
    SELECT COALESCE(array_agg(DISTINCT r), ARRAY[]::text[])
      INTO v_clean_roles
      FROM unnest(p_roles) AS r
      WHERE r = ANY(v_allowed_sub_roles);
  ELSE
    v_clean_roles := ARRAY['DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER'];
  END IF;
  IF COALESCE(p_enabled, false) AND COALESCE(array_length(v_clean_roles, 1), 0) = 0 THEN
    v_clean_roles := ARRAY['DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER'];
  END IF;

  SELECT COALESCE(config_json, '{}'::jsonb) INTO v_cfg FROM public.agency_config WHERE config_key = 'main';
  IF COALESCE(p_enabled, false) AND COALESCE((v_cfg->'headCapabilities'->>'delegate_staff_onboarding_to_mgr_sup')::boolean, true) = false THEN
    RAISE EXCEPTION 'Policy Restriction: Operational onboarding delegation is disabled at station level.';
  END IF;

  v_del := jsonb_build_object(
    'enabled', COALESCE(p_enabled, false),
    'roles', to_jsonb(v_clean_roles),
    'delegatedBy', v_uid,
    'delegatedByName', v_caller.full_name,
    'updatedAt', now()
  );
  v_cfg := jsonb_set(v_cfg, '{onboardingDelegation}', v_del, true);

  PERFORM set_config('app.cfg_rpc', '1', true);
  INSERT INTO public.agency_config (config_key, config_json, updated_by, updated_by_name, updated_at)
  VALUES ('main', v_cfg, v_uid, v_caller.full_name, now())
  ON CONFLICT (config_key) DO UPDATE
    SET config_json = EXCLUDED.config_json,
        updated_by = v_uid,
        updated_by_name = v_caller.full_name,
        updated_at = now();
  PERFORM set_config('app.cfg_rpc', '0', true);

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_caller.full_name, v_caller.mobile_no, v_caller.role, 'SUPERVISOR_ONBOARDING_DELEGATION_UPDATED', v_del, 'rpc');

  RETURN v_del;
END;
$$;
REVOKE ALL ON FUNCTION public.update_supervisor_onboarding_delegation(boolean, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_supervisor_onboarding_delegation(boolean, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_photo_mandates(p_mandate_gdn boolean, p_mandate_drv boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller record;
  v_cfg jsonb;
  v_mandates jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT sp.full_name, sp.mobile_no, sp.role, sp.role_rank INTO v_caller
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid AND sp.is_active = true;
  IF NOT FOUND OR public.is_executive_viewer() OR NOT (public.my_active_roles() && ARRAY['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Manager, Agency Head, or System Admin can update photo mandates.';
  END IF;

  SELECT COALESCE(config_json, '{}'::jsonb) INTO v_cfg FROM public.agency_config WHERE config_key = 'main';
  v_mandates := jsonb_build_object(
    'mandate_godown_register_photo', COALESCE(p_mandate_gdn, false),
    'mandate_driver_logbook_photo', COALESCE(p_mandate_drv, false)
  );
  v_cfg := jsonb_set(v_cfg, '{photoMandates}', v_mandates, true);

  PERFORM set_config('app.cfg_rpc', '1', true);
  INSERT INTO public.agency_config (config_key, config_json, updated_by, updated_by_name, updated_at)
  VALUES ('main', v_cfg, v_uid, v_caller.full_name, now())
  ON CONFLICT (config_key) DO UPDATE
    SET config_json = EXCLUDED.config_json,
        updated_by = v_uid,
        updated_by_name = v_caller.full_name,
        updated_at = now();
  PERFORM set_config('app.cfg_rpc', '0', true);

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_caller.full_name, v_caller.mobile_no, v_caller.role, 'PHOTO_MANDATE_UPDATED', v_mandates, 'rpc');

  RETURN v_mandates;
END;
$$;

CREATE OR REPLACE FUNCTION public.acknowledge_agency_config()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller record;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT sp.full_name, sp.mobile_no, sp.role, sp.role_rank INTO v_caller
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid AND sp.is_active = true;
  IF NOT FOUND OR public.is_executive_viewer() OR public.my_role_rank() > 2 THEN
    RAISE EXCEPTION 'Only Manager or Agency Head can acknowledge config updates.';
  END IF;

  PERFORM set_config('app.cfg_rpc', '1', true);
  UPDATE public.agency_config
    SET pending_manager_ack = false,
        manager_acked_by = v_uid,
        manager_acked_name = v_caller.full_name,
        manager_acked_at = now()
    WHERE config_key = 'main';

  UPDATE public.agency_templates
    SET pending_manager_ack = false,
        manager_acked_by = v_uid,
        manager_acked_name = v_caller.full_name,
        manager_acked_at = now()
    WHERE pending_manager_ack = true;
  PERFORM set_config('app.cfg_rpc', '0', true);

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_caller.full_name, v_caller.mobile_no, v_caller.role, 'CONFIG_CONFIRMED_BY_MANAGER', '{}'::jsonb, 'rpc');

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_godown_incharge(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_godown_incharge(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.update_delivery_areas(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_delivery_areas(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.update_photo_mandates(boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_photo_mandates(boolean, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.acknowledge_agency_config() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acknowledge_agency_config() TO authenticated;

-- 16C. driver_vehicle_logs workflow, Maker-Checker & vehicle odometer sync
CREATE OR REPLACE FUNCTION public.enforce_trip_workflow_and_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_cfg jsonb;
  v_rates jsonb;
  v_req_odo_photo boolean := false;
  v_loaded integer;
  v_bill_tot integer;
  v_gdn_tot integer;
  v_deliv_val numeric;
  v_collected numeric;
  v_has_discrepancy boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT sp.full_name, sp.mobile_no, sp.role, sp.role_rank, sp.is_active
    INTO v_prof
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;

  IF NOT FOUND OR NOT v_prof.is_active OR v_prof.role IN ('EXECUTIVE_DIRECTOR', 'BOARD_CHAIR') THEN
    RAISE EXCEPTION 'Unauthorized actor for trip modifications.';
  END IF;

  SELECT COALESCE(config_json, '{}'::jsonb) INTO v_cfg FROM public.agency_config WHERE config_key = 'main';
  v_rates := COALESCE(v_cfg->'rspRates', '{}'::jsonb);
  v_req_odo_photo := COALESCE((v_cfg->'antiFraud'->>'requireEodOdoPhoto')::boolean, false);

  -- Strict 100% cashless enforcement
  NEW.cash_collected_inr := 0;

  IF TG_OP = 'INSERT' THEN
    NEW.corroboration_status := 'PENDING';
    NEW.corroborated_by := NULL;
    NEW.corroborated_name := NULL;
    NEW.corroborated_at := NULL;
    NEW.forwarded_to_head := false;
    NEW.head_reviewed_by := NULL;
    NEW.head_reviewed_at := NULL;
    NEW.driver_started_at := NULL;
    NEW.driver_submitted_at := NULL;
    NEW.godown_in_at := NULL;
    NEW.billing_in_at := NULL;

    IF NEW.billing_out_at IS NOT NULL THEN
      IF NOT (public.my_active_roles() && ARRAY['BILLING_CLERK', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
        RAISE EXCEPTION 'Only Billing Clerk, Manager, or Agency Head can issue morning invoices.';
      END IF;
      NEW.billing_out_by := v_uid;
      NEW.billing_out_name := v_prof.full_name;
      NEW.billing_out_at := now();
      NEW.expected_invoice_value_inr :=
        NEW.invoice_issued_14kg * COALESCE((v_rates->>'kg14')::numeric, 805.5) +
        NEW.invoice_issued_19kg * COALESCE((v_rates->>'kg19')::numeric, 1732) +
        NEW.invoice_issued_5kg * COALESCE((v_rates->>'kg5')::numeric, 304.5);
    END IF;

    IF NEW.godown_out_at IS NOT NULL THEN
      IF NOT (public.my_active_roles() && ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
        RAISE EXCEPTION 'Only Godown Keeper, Supervisor, Manager, or Agency Head can execute Gate Out.';
      END IF;
      NEW.godown_out_by := v_uid;
      NEW.godown_out_name := v_prof.full_name;
      NEW.godown_out_mobile := v_prof.mobile_no;
      NEW.godown_out_at := now();
    END IF;

    RETURN NEW;
  END IF;

  -- UPDATE path: lock after final corroboration (except single Agency Head review stamp)
  IF OLD.corroboration_status IN ('AUTHENTICATED', 'AUTHENTICATED_WITH_VARIANCE') THEN
    IF NOT public.is_executive_viewer() AND (public.my_active_roles() && ARRAY['AGENCY_HEAD', 'SUPERADMIN'])
       AND OLD.head_reviewed_at IS NULL
       AND NEW.head_reviewed_at IS NOT NULL
       AND NEW.invoice_issued_14kg = OLD.invoice_issued_14kg
       AND NEW.filled_out_14kg = OLD.filled_out_14kg
       AND NEW.delivered_count IS NOT DISTINCT FROM OLD.delivered_count
       AND NEW.godown_empty_returned IS NOT DISTINCT FROM OLD.godown_empty_returned
       AND NEW.iocl_upi_inr = OLD.iocl_upi_inr
       AND NEW.pos_machine_inr = OLD.pos_machine_inr
       AND NEW.prepaid_online_inr = OLD.prepaid_online_inr
       AND NEW.corroboration_status = OLD.corroboration_status THEN
      NEW.head_reviewed_by := v_uid;
      NEW.head_reviewed_at := now();
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Trip % is authenticated and locked against modification.', OLD.trip_id;
  END IF;

  -- Preserve Stage 1 once stamped
  IF OLD.billing_out_at IS NOT NULL THEN
    NEW.billing_out_by := OLD.billing_out_by;
    NEW.billing_out_name := OLD.billing_out_name;
    NEW.billing_out_at := OLD.billing_out_at;
    NEW.invoice_issued_14kg := OLD.invoice_issued_14kg;
    NEW.invoice_issued_19kg := OLD.invoice_issued_19kg;
    NEW.invoice_issued_5kg := OLD.invoice_issued_5kg;
    NEW.expected_invoice_value_inr := OLD.expected_invoice_value_inr;
  END IF;

  -- Stage 2: Godown Gate Out
  IF OLD.godown_out_at IS NOT NULL THEN
    NEW.godown_out_by := OLD.godown_out_by;
    NEW.godown_out_name := OLD.godown_out_name;
    NEW.godown_out_mobile := OLD.godown_out_mobile;
    NEW.godown_out_at := OLD.godown_out_at;
    NEW.filled_out_14kg := OLD.filled_out_14kg;
    NEW.filled_out_19kg := OLD.filled_out_19kg;
    NEW.filled_out_5kg := OLD.filled_out_5kg;
    NEW.empty_out_total := OLD.empty_out_total;
    NEW.area_codes := OLD.area_codes;
  ELSIF NEW.godown_out_at IS NOT NULL THEN
    IF NOT (public.my_active_roles() && ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Only Godown Keeper, Supervisor, Manager, or Agency Head can execute Gate Out.';
    END IF;
    NEW.godown_out_by := v_uid;
    NEW.godown_out_name := v_prof.full_name;
    NEW.godown_out_mobile := v_prof.mobile_no;
    NEW.godown_out_at := now();
  END IF;

  -- Stage 3: Driver Pre-Trip Start
  IF OLD.driver_started_at IS NOT NULL THEN
    NEW.pre_trip_checklist := OLD.pre_trip_checklist;
    NEW.pre_trip_passed := OLD.pre_trip_passed;
    NEW.start_odometer_km := OLD.start_odometer_km;
    NEW.odo_gap_flag := OLD.odo_gap_flag;
    NEW.odo_gap_reason := OLD.odo_gap_reason;
    NEW.fuel_filled_litres := OLD.fuel_filled_litres;
    NEW.fuel_cost_inr := OLD.fuel_cost_inr;
    NEW.driver_loaded_confirmed := OLD.driver_loaded_confirmed;
    NEW.driver_started_at := OLD.driver_started_at;
  ELSIF NEW.driver_started_at IS NOT NULL THEN
    IF OLD.godown_out_at IS NULL THEN
      RAISE EXCEPTION 'Godown Gate Out must be recorded before Driver Start Trip.';
    END IF;
    IF NOT (public.my_active_roles() && ARRAY['DRIVER', 'CO_DRIVER', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Unauthorized role for Driver Start Trip.';
    ELSIF NOT (public.my_active_roles() && ARRAY['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) AND v_uid <> OLD.driver_id AND v_uid IS DISTINCT FROM OLD.co_driver_id THEN
      RAISE EXCEPTION 'Drivers may only start trips assigned to them.';
    END IF;
    IF NEW.pre_trip_passed IS DISTINCT FROM true OR NEW.start_odometer_km IS NULL OR NEW.driver_loaded_confirmed IS NULL THEN
      RAISE EXCEPTION '10-point Pre-Trip check, Start Odometer, and Loaded Confirmation are required.';
    END IF;
    NEW.driver_started_at := now();
  END IF;

  -- Stage 4: Driver Close Trip
  IF OLD.driver_submitted_at IS NOT NULL THEN
    NEW.end_odometer_km := OLD.end_odometer_km;
    NEW.eod_odo_photo_path := OLD.eod_odo_photo_path;
    NEW.driver_areas_covered := OLD.driver_areas_covered;
    NEW.delivered_count := OLD.delivered_count;
    NEW.undelivered_count := OLD.undelivered_count;
    NEW.rej_not_at_home := OLD.rej_not_at_home;
    NEW.rej_no_phone_response := OLD.rej_no_phone_response;
    NEW.rej_door_locked := OLD.rej_door_locked;
    NEW.rej_payment_issue := OLD.rej_payment_issue;
    NEW.rej_other_address := OLD.rej_other_address;
    NEW.driver_empty_returned := OLD.driver_empty_returned;
    NEW.driver_defective_returned := OLD.driver_defective_returned;
    NEW.driver_submitted_at := OLD.driver_submitted_at;
  ELSIF NEW.driver_submitted_at IS NOT NULL THEN
    IF OLD.driver_started_at IS NULL THEN
      RAISE EXCEPTION 'Driver Start Trip must be completed before Close Trip.';
    END IF;
    IF NOT (public.my_active_roles() && ARRAY['DRIVER', 'CO_DRIVER', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Unauthorized role for Driver Close Trip.';
    ELSIF NOT (public.my_active_roles() && ARRAY['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) AND v_uid <> OLD.driver_id AND v_uid IS DISTINCT FROM OLD.co_driver_id THEN
      RAISE EXCEPTION 'Drivers may only close trips assigned to them.';
    END IF;
    IF NEW.end_odometer_km IS NULL OR NEW.end_odometer_km < OLD.start_odometer_km THEN
      RAISE EXCEPTION 'End Odometer must be >= Start Odometer.';
    END IF;
    IF v_req_odo_photo AND COALESCE(trim(NEW.eod_odo_photo_path), '') = '' THEN
      RAISE EXCEPTION 'EOD Odometer camera photo is required by agency policy.';
    END IF;
    NEW.driver_submitted_at := now();
  END IF;

  -- Stage 5: Godown Gate In
  IF OLD.godown_in_at IS NOT NULL THEN
    NEW.godown_in_by := OLD.godown_in_by;
    NEW.godown_in_name := OLD.godown_in_name;
    NEW.godown_in_mobile := OLD.godown_in_mobile;
    NEW.godown_in_at := OLD.godown_in_at;
    NEW.godown_empty_returned := OLD.godown_empty_returned;
    NEW.godown_undelivered_filled_returned := OLD.godown_undelivered_filled_returned;
    NEW.godown_defective_returned := OLD.godown_defective_returned;
  ELSIF NEW.godown_in_at IS NOT NULL THEN
    IF OLD.godown_out_at IS NULL THEN
      RAISE EXCEPTION 'Godown Gate Out must occur before Gate In.';
    END IF;
    IF NOT (public.my_active_roles() && ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Only Godown Keeper, Supervisor, Manager, or Agency Head can execute Gate In.';
    END IF;
    NEW.godown_in_by := v_uid;
    NEW.godown_in_name := v_prof.full_name;
    NEW.godown_in_mobile := v_prof.mobile_no;
    NEW.godown_in_at := now();
  END IF;

  -- Stage 6: Billing Sales Tally
  IF OLD.billing_in_at IS NOT NULL THEN
    NEW.billing_in_by := OLD.billing_in_by;
    NEW.billing_in_name := OLD.billing_in_name;
    NEW.billing_in_at := OLD.billing_in_at;
    NEW.billing_returned_invoices := OLD.billing_returned_invoices;
    NEW.iocl_upi_inr := OLD.iocl_upi_inr;
    NEW.pos_machine_inr := OLD.pos_machine_inr;
    NEW.prepaid_online_inr := OLD.prepaid_online_inr;
    NEW.pos_slip_photo_path := OLD.pos_slip_photo_path;
    NEW.payment_variance_inr := OLD.payment_variance_inr;
  ELSIF NEW.billing_in_at IS NOT NULL THEN
    IF OLD.godown_out_at IS NULL THEN
      RAISE EXCEPTION 'Godown Gate Out required before Billing Sales Tally.';
    END IF;
    IF NOT (public.my_active_roles() && ARRAY['BILLING_CLERK', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Only Billing Clerk, Manager, or Agency Head can tally evening sales.';
    END IF;
    v_deliv_val := GREATEST(0, COALESCE(NEW.expected_invoice_value_inr, 0) - COALESCE(NEW.billing_returned_invoices, 0) * COALESCE((v_rates->>'kg14')::numeric, 805.5));
    v_collected := COALESCE(NEW.iocl_upi_inr, 0) + COALESCE(NEW.pos_machine_inr, 0) + COALESCE(NEW.prepaid_online_inr, 0);
    NEW.payment_variance_inr := v_collected - v_deliv_val;
    NEW.billing_in_by := v_uid;
    NEW.billing_in_name := v_prof.full_name;
    NEW.billing_in_at := now();
  END IF;

  -- Stage 7: Manager/Agency Head 4-way corroboration & forward
  IF NEW.corroborated_at IS NOT NULL OR NEW.forwarded_to_head = true OR NEW.corroboration_status IN ('AUTHENTICATED', 'AUTHENTICATED_WITH_VARIANCE') THEN
    IF public.is_executive_viewer() OR public.my_role_rank() > 2 THEN
      RAISE EXCEPTION 'Only Manager or Agency Head can authenticate trips.';
    END IF;
    IF NEW.driver_submitted_at IS NULL OR NEW.godown_in_at IS NULL THEN
      RAISE EXCEPTION 'Driver Close Trip and Godown Gate In must both be completed before corroboration.';
    END IF;
    v_bill_tot := NEW.invoice_issued_14kg + NEW.invoice_issued_19kg + NEW.invoice_issued_5kg;
    v_gdn_tot := NEW.filled_out_14kg + NEW.filled_out_19kg + NEW.filled_out_5kg;
    v_loaded := COALESCE(NEW.driver_loaded_confirmed, 0);

    IF (v_bill_tot > 0 AND v_bill_tot <> v_gdn_tot)
       OR v_gdn_tot <> v_loaded
       OR (COALESCE(NEW.driver_empty_returned, 0) + COALESCE(NEW.undelivered_count, 0)) <> (COALESCE(NEW.godown_empty_returned, 0) + COALESCE(NEW.godown_undelivered_filled_returned, 0))
       OR COALESCE(NEW.godown_undelivered_filled_returned, 0) <> COALESCE(NEW.undelivered_count, 0)
       OR (NEW.billing_returned_invoices IS NOT NULL AND NEW.billing_returned_invoices <> COALESCE(NEW.undelivered_count, 0))
       OR (NEW.billing_in_at IS NOT NULL AND abs(COALESCE(NEW.payment_variance_inr, 0)) > 1) THEN
      v_has_discrepancy := true;
    END IF;

    IF v_has_discrepancy AND length(trim(COALESCE(NEW.discrepancy_notes, ''))) < 10 THEN
      RAISE EXCEPTION 'Discrepancy trip requires a resolution note of at least 10 characters.';
    END IF;

    NEW.corroboration_status := CASE WHEN v_has_discrepancy THEN 'AUTHENTICATED_WITH_VARIANCE' ELSE 'AUTHENTICATED' END;
    NEW.corroborated_by := v_uid;
    NEW.corroborated_name := v_prof.full_name;
    NEW.corroborated_at := now();
    NEW.forwarded_to_head := true;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_trip_workflow ON public.driver_vehicle_logs;
CREATE TRIGGER trg_enforce_trip_workflow
  BEFORE INSERT OR UPDATE ON public.driver_vehicle_logs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_trip_workflow_and_immutability();

CREATE OR REPLACE FUNCTION public.sync_vehicle_odometer_on_close()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.driver_submitted_at IS NULL AND NEW.driver_submitted_at IS NOT NULL AND NEW.end_odometer_km IS NOT NULL THEN
    UPDATE public.vehicle_compliance
      SET last_odometer_km = GREATEST(last_odometer_km, NEW.end_odometer_km),
          updated_at = now()
      WHERE vehicle_reg_no = NEW.vehicle_reg_no;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_vehicle_odo ON public.driver_vehicle_logs;
CREATE TRIGGER trg_sync_vehicle_odo
  AFTER UPDATE ON public.driver_vehicle_logs
  FOR EACH ROW EXECUTE FUNCTION public.sync_vehicle_odometer_on_close();

-- 16D. daily_sales_summaries workflow & Maker-Checker
CREATE OR REPLACE FUNCTION public.enforce_dss_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT sp.full_name, sp.mobile_no, sp.role, sp.role_rank, sp.is_active
    INTO v_prof
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;

  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor for DSS modifications.';
  END IF;

  IF NEW.sold_14kg < 0 OR NEW.sold_19kg < 0 OR NEW.sold_5kg < 0
     OR NEW.pr_issued < 0 OR NEW.suraksha_hose_issued < 0
     OR NEW.gross_sales_inr < 0 OR NEW.iocl_upi_total_inr < 0
     OR NEW.pos_total_inr < 0 OR NEW.prepaid_total_inr < 0
     OR COALESCE(NEW.website_sales_inr, 0) < 0 OR COALESCE(NEW.counter_pos_sales_inr, 0) < 0
     OR COALESCE(NEW.unmatched_txn_count, 0) < 0 THEN
    RAISE EXCEPTION 'DSS counts and amounts must be non-negative.';
  END IF;

  NEW.cash_total_inr := 0;
  NEW.net_variance_inr := (NEW.iocl_upi_total_inr + NEW.pos_total_inr + NEW.prepaid_total_inr) - NEW.gross_sales_inr;
  NEW.pos_batch_ref := left(trim(COALESCE(NEW.pos_batch_ref, '')), 80);
  NEW.payment_recon_status := COALESCE(NULLIF(trim(NEW.payment_recon_status), ''), 'PAID_CONFIRMED');
  NEW.bank_settlement_status := COALESCE(NULLIF(trim(NEW.bank_settlement_status), ''), 'UNSETTLED');
  NEW.bank_settlement_ref := left(trim(COALESCE(NEW.bank_settlement_ref, '')), 80);

  IF TG_OP = 'INSERT' THEN
    IF NOT (public.my_active_roles() && ARRAY['BILLING_CLERK', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Only Billing Clerk, Manager, or Agency Head can prepare DSS Stage 1.';
    END IF;
    NEW.bank_settlement_status := 'UNSETTLED';
    NEW.bank_settlement_ref := '';
    NEW.billing_prepared_by := v_uid;
    NEW.billing_prepared_name := v_prof.full_name;
    NEW.billing_prepared_mobile := v_prof.mobile_no;
    NEW.billing_prepared_at := now();
    NEW.accounts_verified_by := NULL;
    NEW.accounts_verified_name := NULL;
    NEW.accounts_verified_mobile := NULL;
    NEW.accounts_verified_at := NULL;
    NEW.manager_countersigned_by := NULL;
    NEW.manager_countersigned_name := NULL;
    NEW.manager_countersigned_mobile := NULL;
    NEW.manager_countersigned_at := NULL;
    NEW.verification_hash := NULL;
    NEW.is_locked := false;
    RETURN NEW;
  END IF;

  -- UPDATE path
  IF OLD.accounts_verified_at IS NULL AND NEW.accounts_verified_at IS NULL AND NEW.manager_countersigned_at IS NULL AND NEW.is_locked = false THEN
    IF NOT (public.my_active_roles() && ARRAY['BILLING_CLERK', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Only Billing Clerk, Manager, or Agency Head can update DSS Stage 1.';
    END IF;
    NEW.bank_settlement_status := OLD.bank_settlement_status;
    NEW.bank_settlement_ref := OLD.bank_settlement_ref;
    NEW.billing_prepared_by := v_uid;
    NEW.billing_prepared_name := v_prof.full_name;
    NEW.billing_prepared_mobile := v_prof.mobile_no;
    NEW.billing_prepared_at := now();
    RETURN NEW;
  END IF;

  -- Stage 2: Accounts verification
  IF OLD.accounts_verified_at IS NULL AND NEW.accounts_verified_at IS NOT NULL THEN
    IF NOT (public.my_active_roles() && ARRAY['ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Only Accounts or Agency Head can verify Billing Clerk DSS.';
    END IF;
    IF OLD.billing_prepared_at IS NULL THEN
      RAISE EXCEPTION 'Stage 1 Billing DSS must be prepared first.';
    END IF;
    IF OLD.billing_prepared_by = v_uid THEN
      RAISE EXCEPTION 'Maker-Checker Violation: Same user cannot prepare and verify DSS.';
    END IF;
    IF length(trim(COALESCE(NEW.portal_settlement_ref, ''))) < 4 THEN
      RAISE EXCEPTION 'Enter valid IOCL SDMS / Bank Portal Settlement Reference.';
    END IF;

    NEW.sold_14kg := OLD.sold_14kg;
    NEW.sold_19kg := OLD.sold_19kg;
    NEW.sold_5kg := OLD.sold_5kg;
    NEW.pr_issued := OLD.pr_issued;
    NEW.suraksha_hose_issued := OLD.suraksha_hose_issued;
    NEW.gross_sales_inr := OLD.gross_sales_inr;
    NEW.iocl_upi_total_inr := OLD.iocl_upi_total_inr;
    NEW.pos_total_inr := OLD.pos_total_inr;
    NEW.prepaid_total_inr := OLD.prepaid_total_inr;
    NEW.net_variance_inr := OLD.net_variance_inr;
    NEW.website_sales_inr := OLD.website_sales_inr;
    NEW.counter_pos_sales_inr := OLD.counter_pos_sales_inr;
    NEW.pos_batch_ref := OLD.pos_batch_ref;
    NEW.payment_recon_status := OLD.payment_recon_status;
    NEW.unmatched_txn_count := OLD.unmatched_txn_count;
    NEW.billing_prepared_by := OLD.billing_prepared_by;
    NEW.billing_prepared_name := OLD.billing_prepared_name;
    NEW.billing_prepared_mobile := OLD.billing_prepared_mobile;
    NEW.billing_prepared_at := OLD.billing_prepared_at;

    NEW.accounts_verified_by := v_uid;
    NEW.accounts_verified_name := v_prof.full_name;
    NEW.accounts_verified_mobile := v_prof.mobile_no;
    NEW.accounts_verified_at := now();
    NEW.is_locked := false;
    NEW.manager_countersigned_by := NULL;
    NEW.manager_countersigned_name := NULL;
    NEW.manager_countersigned_mobile := NULL;
    NEW.manager_countersigned_at := NULL;
    RETURN NEW;
  END IF;

  -- Stage 3: Manager countersign & lock
  IF NEW.is_locked = true OR NEW.manager_countersigned_at IS NOT NULL THEN
    IF public.is_executive_viewer() OR public.my_role_rank() > 2 THEN
      RAISE EXCEPTION 'Only Manager or Agency Head can countersign DSS.';
    END IF;
    IF OLD.accounts_verified_at IS NULL THEN
      RAISE EXCEPTION 'Accounts verification must be completed before Manager countersignature.';
    END IF;
    IF COALESCE(trim(NEW.verification_hash), '') = '' THEN
      RAISE EXCEPTION 'Verification hash required to lock DSS.';
    END IF;

    NEW.sold_14kg := OLD.sold_14kg;
    NEW.sold_19kg := OLD.sold_19kg;
    NEW.sold_5kg := OLD.sold_5kg;
    NEW.pr_issued := OLD.pr_issued;
    NEW.suraksha_hose_issued := OLD.suraksha_hose_issued;
    NEW.gross_sales_inr := OLD.gross_sales_inr;
    NEW.iocl_upi_total_inr := OLD.iocl_upi_total_inr;
    NEW.pos_total_inr := OLD.pos_total_inr;
    NEW.prepaid_total_inr := OLD.prepaid_total_inr;
    NEW.net_variance_inr := OLD.net_variance_inr;
    NEW.website_sales_inr := OLD.website_sales_inr;
    NEW.counter_pos_sales_inr := OLD.counter_pos_sales_inr;
    NEW.pos_batch_ref := OLD.pos_batch_ref;
    NEW.payment_recon_status := OLD.payment_recon_status;
    NEW.unmatched_txn_count := OLD.unmatched_txn_count;
    NEW.bank_settlement_status := OLD.bank_settlement_status;
    NEW.bank_settlement_ref := OLD.bank_settlement_ref;
    NEW.portal_settlement_ref := OLD.portal_settlement_ref;
    NEW.billing_prepared_by := OLD.billing_prepared_by;
    NEW.billing_prepared_name := OLD.billing_prepared_name;
    NEW.billing_prepared_mobile := OLD.billing_prepared_mobile;
    NEW.billing_prepared_at := OLD.billing_prepared_at;
    NEW.accounts_verified_by := OLD.accounts_verified_by;
    NEW.accounts_verified_name := OLD.accounts_verified_name;
    NEW.accounts_verified_mobile := OLD.accounts_verified_mobile;
    NEW.accounts_verified_at := OLD.accounts_verified_at;

    NEW.manager_countersigned_by := v_uid;
    NEW.manager_countersigned_name := v_prof.full_name;
    NEW.manager_countersigned_mobile := v_prof.mobile_no;
    NEW.manager_countersigned_at := now();
    NEW.is_locked := true;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Invalid DSS workflow state transition.';
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_dss_workflow ON public.daily_sales_summaries;
CREATE TRIGGER trg_enforce_dss_workflow
  BEFORE INSERT OR UPDATE ON public.daily_sales_summaries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_dss_workflow();

-- 16E. godown_stock_entries workflow, Stage 1->2 Maker-Checker & UTR clearance
CREATE OR REPLACE FUNCTION public.enforce_godown_stock_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_ref text;
  v_active_drawal_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT sp.full_name, sp.mobile_no, sp.role, sp.role_rank, sp.is_active
    INTO v_prof
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;

  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor for stock ledger modifications.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.entered_by := v_uid;
    NEW.entered_by_name := v_prof.full_name;
    NEW.entered_by_mobile := v_prof.mobile_no;
    NEW.created_at := now();
    NEW.payment_cleared_by := NULL;
    NEW.payment_cleared_name := NULL;
    NEW.payment_cleared_at := NULL;
    NEW.manager_receipt_checks_json := NULL;
    NEW.manager_checks_completed_by := NULL;
    NEW.manager_checks_completed_name := NULL;
    NEW.manager_checks_completed_at := NULL;

    IF NEW.entry_type = 'OPENING_STOCK' THEN
      NEW.payment_status := 'PAID';
      NEW.payment_due_date := NULL;
      NEW.labour_charges_inr := 0;
      NEW.labour_remarks := '';
      NEW.labour_logged_by := NULL;
      NEW.labour_logged_by_name := NULL;
      NEW.labour_logged_by_role := NULL;
      NEW.labour_logged_at := NULL;
      NEW.labour_paid_from_advance := false;
      NEW.labour_advance_drawal_id := NULL;
      NEW.godown_receipt_checks_json := NULL;
      NEW.godown_checks_completed_by := NULL;
      NEW.godown_checks_completed_name := NULL;
      NEW.godown_checks_completed_at := NULL;
    ELSE
      IF NEW.payment_status = 'CLEARED' THEN
        NEW.payment_status := 'CREDIT';
      END IF;
      NEW.labour_paid_from_advance := COALESCE(NEW.labour_paid_from_advance, false);
      IF COALESCE(NEW.labour_charges_inr, 0) > 0 AND NOT (public.my_active_roles() && ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
        NEW.labour_charges_inr := 0;
        NEW.labour_remarks := '';
        NEW.labour_logged_by := NULL;
        NEW.labour_logged_by_name := NULL;
        NEW.labour_logged_by_role := NULL;
        NEW.labour_logged_at := NULL;
        NEW.labour_paid_from_advance := false;
        NEW.labour_advance_drawal_id := NULL;
      ELSIF COALESCE(NEW.labour_charges_inr, 0) > 0 THEN
        IF NEW.labour_charges_inr > 100000 THEN
          RAISE EXCEPTION 'Unloading labour charges cannot exceed ₹1,00,000.';
        END IF;
        IF length(trim(COALESCE(NEW.labour_remarks, ''))) < 3 THEN
          RAISE EXCEPTION 'Brief labour remarks are required for non-zero unloading charges.';
        END IF;
        IF NEW.labour_paid_from_advance = true THEN
          SELECT d.drawal_id INTO v_active_drawal_id
            FROM public.cash_advance_drawals d
            WHERE d.status = 'ACTIVE'
            LIMIT 1;
          IF NOT FOUND THEN
            RAISE EXCEPTION 'No ACTIVE Manager Cash Advance drawal exists. Accounts must issue an advance drawal first or mark Direct Paid.';
          END IF;
          NEW.labour_advance_drawal_id := v_active_drawal_id;
        ELSE
          NEW.labour_advance_drawal_id := NULL;
        END IF;
        NEW.labour_logged_by := v_uid;
        NEW.labour_logged_by_name := v_prof.full_name;
        NEW.labour_logged_by_role := CASE WHEN 'SHIFT_SUPERVISOR' = ANY(public.my_active_roles()) THEN 'SHIFT_SUPERVISOR' ELSE v_prof.role END;
        NEW.labour_logged_at := now();
      ELSE
        NEW.labour_charges_inr := 0;
        NEW.labour_remarks := '';
        NEW.labour_logged_by := NULL;
        NEW.labour_logged_by_name := NULL;
        NEW.labour_logged_by_role := NULL;
        NEW.labour_logged_at := NULL;
        NEW.labour_paid_from_advance := false;
        NEW.labour_advance_drawal_id := NULL;
      END IF;
      IF NEW.godown_checks_completed_at IS NOT NULL THEN
        NEW.godown_checks_completed_by := v_uid;
        NEW.godown_checks_completed_name := v_prof.full_name;
        NEW.godown_checks_completed_at := now();
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- UPDATE: immutable core stock fields
  IF NEW.entry_id <> OLD.entry_id
     OR NEW.entry_date <> OLD.entry_date
     OR NEW.entry_type <> OLD.entry_type
     OR NEW.plant_truck_no IS DISTINCT FROM OLD.plant_truck_no
     OR NEW.challan_no IS DISTINCT FROM OLD.challan_no
     OR NEW.filled_14kg <> OLD.filled_14kg
     OR NEW.filled_19kg <> OLD.filled_19kg
     OR NEW.filled_5kg <> OLD.filled_5kg
     OR NEW.empty_total <> OLD.empty_total
     OR NEW.pr_stock_qty <> OLD.pr_stock_qty
     OR NEW.suraksha_hose_qty <> OLD.suraksha_hose_qty
     OR NEW.sqc_cylinders_weighed <> OLD.sqc_cylinders_weighed
     OR NEW.sqc_underweight_count <> OLD.sqc_underweight_count
     OR NEW.sqc_leak_defective_count <> OLD.sqc_leak_defective_count
     OR NEW.sqc_calibrated_scale_ok <> OLD.sqc_calibrated_scale_ok
     OR NEW.invoice_amount_inr <> OLD.invoice_amount_inr
     OR NEW.entered_by <> OLD.entered_by
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Core stock receipt quantities and identity fields are immutable.';
  END IF;

  -- Stage 1 checks
  IF OLD.godown_checks_completed_at IS NOT NULL THEN
    IF NEW.godown_receipt_checks_json IS DISTINCT FROM OLD.godown_receipt_checks_json
       OR NEW.godown_checks_completed_by IS DISTINCT FROM OLD.godown_checks_completed_by
       OR NEW.godown_checks_completed_at IS DISTINCT FROM OLD.godown_checks_completed_at THEN
      RAISE EXCEPTION 'Stage 1 Godown receipt checks are already locked.';
    END IF;
  ELSIF NEW.godown_checks_completed_at IS NOT NULL THEN
    IF OLD.entry_type <> 'PLANT_RECEIPT' OR NOT (public.my_active_roles() && ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Unauthorized or invalid Stage 1 Plant Receipt check.';
    END IF;
    NEW.godown_checks_completed_by := v_uid;
    NEW.godown_checks_completed_name := v_prof.full_name;
    NEW.godown_checks_completed_at := now();
  END IF;

  -- Stage 2 checks (Maker-Checker & Sequential)
  IF OLD.manager_checks_completed_at IS NOT NULL THEN
    IF NEW.manager_receipt_checks_json IS DISTINCT FROM OLD.manager_receipt_checks_json
       OR NEW.manager_checks_completed_by IS DISTINCT FROM OLD.manager_checks_completed_by
       OR NEW.manager_checks_completed_at IS DISTINCT FROM OLD.manager_checks_completed_at
       OR NEW.labour_charges_inr IS DISTINCT FROM OLD.labour_charges_inr
       OR NEW.labour_remarks IS DISTINCT FROM OLD.labour_remarks
       OR NEW.labour_paid_from_advance IS DISTINCT FROM OLD.labour_paid_from_advance
       OR NEW.labour_advance_drawal_id IS DISTINCT FROM OLD.labour_advance_drawal_id THEN
      RAISE EXCEPTION 'Stage 2 Manager receipt verification and labour charges are locked.';
    END IF;
  ELSIF NEW.manager_checks_completed_at IS NOT NULL THEN
    IF OLD.entry_type <> 'PLANT_RECEIPT' OR public.is_executive_viewer() OR NOT (public.my_active_roles() && ARRAY['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Only Manager or Agency Head can complete Stage 2 verification.';
    END IF;
    IF COALESCE(NEW.godown_checks_completed_at, OLD.godown_checks_completed_at) IS NULL THEN
      RAISE EXCEPTION 'Stage 1 Godown Keeper checks must be completed before Stage 2.';
    END IF;
    IF COALESCE(NEW.godown_checks_completed_by, OLD.godown_checks_completed_by) = v_uid THEN
      RAISE EXCEPTION 'Maker-Checker Violation: Same person cannot perform Stage 1 and Stage 2 receipt checks.';
    END IF;
    NEW.manager_checks_completed_by := v_uid;
    NEW.manager_checks_completed_name := v_prof.full_name;
    NEW.manager_checks_completed_at := now();
  END IF;

  -- Labour charges update (Supervisor IC, Manager, or Agency Head prior to Stage 2 lock)
  IF NEW.labour_charges_inr IS DISTINCT FROM OLD.labour_charges_inr
     OR NEW.labour_remarks IS DISTINCT FROM OLD.labour_remarks
     OR NEW.labour_paid_from_advance IS DISTINCT FROM OLD.labour_paid_from_advance
     OR NEW.labour_advance_drawal_id IS DISTINCT FROM OLD.labour_advance_drawal_id THEN
    IF OLD.entry_type <> 'PLANT_RECEIPT' THEN
      RAISE EXCEPTION 'Unloading labour charges can only be recorded on PLANT_RECEIPT entries.';
    END IF;
    IF NOT (public.my_active_roles() && ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Only Manager, Supervisor, or Agency Head can record labour expenditure.';
    END IF;
    IF OLD.labour_advance_drawal_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.cash_advance_drawals d WHERE d.drawal_id = OLD.labour_advance_drawal_id AND d.status = 'CLOSED'
    ) THEN
      RAISE EXCEPTION 'Cannot edit labour charges linked to an already-closed Cash Advance drawal.';
    END IF;
    IF COALESCE(NEW.labour_charges_inr, 0) < 0 OR COALESCE(NEW.labour_charges_inr, 0) > 100000 THEN
      RAISE EXCEPTION 'Unloading labour charges must be between ₹0 and ₹1,00,000.';
    END IF;
    IF COALESCE(NEW.labour_charges_inr, 0) > 0 AND length(trim(COALESCE(NEW.labour_remarks, ''))) < 3 THEN
      RAISE EXCEPTION 'Brief labour remarks are required for non-zero unloading charges.';
    END IF;
    NEW.labour_paid_from_advance := COALESCE(NEW.labour_paid_from_advance, false);
    IF COALESCE(NEW.labour_charges_inr, 0) = 0 THEN
      NEW.labour_remarks := '';
      NEW.labour_logged_by := NULL;
      NEW.labour_logged_by_name := NULL;
      NEW.labour_logged_by_role := NULL;
      NEW.labour_logged_at := NULL;
      NEW.labour_paid_from_advance := false;
      NEW.labour_advance_drawal_id := NULL;
    ELSE
      IF NEW.labour_paid_from_advance = true THEN
        IF OLD.labour_advance_drawal_id IS NOT NULL AND OLD.labour_paid_from_advance = true THEN
          v_active_drawal_id := OLD.labour_advance_drawal_id;
        ELSE
          SELECT d.drawal_id INTO v_active_drawal_id
            FROM public.cash_advance_drawals d
            WHERE d.status = 'ACTIVE'
            LIMIT 1;
          IF NOT FOUND THEN
            RAISE EXCEPTION 'No ACTIVE Manager Cash Advance drawal exists. Accounts must issue an advance drawal first or mark Direct Paid.';
          END IF;
        END IF;
        NEW.labour_advance_drawal_id := v_active_drawal_id;
      ELSE
        NEW.labour_advance_drawal_id := NULL;
      END IF;
      NEW.labour_logged_by := v_uid;
      NEW.labour_logged_by_name := v_prof.full_name;
      NEW.labour_logged_by_role := CASE WHEN 'SHIFT_SUPERVISOR' = ANY(public.my_active_roles()) THEN 'SHIFT_SUPERVISOR' ELSE v_prof.role END;
      NEW.labour_logged_at := now();
    END IF;
  ELSE
    NEW.labour_logged_by := OLD.labour_logged_by;
    NEW.labour_logged_by_name := OLD.labour_logged_by_name;
    NEW.labour_logged_by_role := OLD.labour_logged_by_role;
    NEW.labour_logged_at := OLD.labour_logged_at;
    NEW.labour_paid_from_advance := OLD.labour_paid_from_advance;
    NEW.labour_advance_drawal_id := OLD.labour_advance_drawal_id;
  END IF;

  -- Credit intake payment clearance
  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status OR NEW.payment_cleared_at IS DISTINCT FROM OLD.payment_cleared_at THEN
    IF OLD.payment_status <> 'CREDIT' OR NEW.payment_status <> 'CLEARED' THEN
      RAISE EXCEPTION 'Only CREDIT plant stock entries can be cleared once.';
    END IF;
    IF NOT (public.my_active_roles() && ARRAY['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Only Accounts, Manager, or Agency Head can clear stock intake payment.';
    END IF;
    IF OLD.entered_by = v_uid THEN
      RAISE EXCEPTION 'Maker-Checker Violation: Stock entry creator cannot self-clear payment.';
    END IF;
    v_ref := trim(COALESCE(NEW.payment_ref, ''));
    IF NOT (v_ref ~ '^[A-Za-z0-9/_-]{6,40}$') THEN
      RAISE EXCEPTION 'Enter a valid UTR / RTGS / IOCL Portal Payment Reference (6-40 chars).';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.godown_stock_entries g
      WHERE g.entry_id <> OLD.entry_id
        AND g.entry_type = 'PLANT_RECEIPT'
        AND g.payment_status IN ('PAID', 'CLEARED')
        AND upper(trim(COALESCE(g.payment_ref, ''))) = upper(v_ref)
    ) THEN
      RAISE EXCEPTION 'Duplicate payment reference: this UTR/Ref is already recorded.';
    END IF;
    NEW.payment_ref := v_ref;
    NEW.payment_cleared_by := v_uid;
    NEW.payment_cleared_name := v_prof.full_name;
    NEW.payment_cleared_at := now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_godown_stock ON public.godown_stock_entries;
CREATE TRIGGER trg_enforce_godown_stock
  BEFORE INSERT OR UPDATE ON public.godown_stock_entries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_godown_stock_workflow();

-- 16F. godown_safety_checklists workflow & lock
CREATE OR REPLACE FUNCTION public.enforce_godown_checklist_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_prof
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF jsonb_typeof(NEW.items_json) <> 'array' OR jsonb_array_length(NEW.items_json) = 0 THEN
      RAISE EXCEPTION 'Checklist items_json must be a non-empty array.';
    END IF;
    NEW.godown_ic_by := v_uid;
    NEW.godown_ic_name := v_prof.full_name;
    NEW.godown_ic_at := now();
    NEW.sup_verified_by := NULL;
    NEW.sup_verified_name := NULL;
    NEW.sup_verified_at := NULL;
    NEW.mgr_authenticated_by := NULL;
    NEW.mgr_authenticated_name := NULL;
    NEW.mgr_authenticated_at := NULL;
    NEW.verification_hash := NULL;
    NEW.is_locked := false;
    RETURN NEW;
  END IF;

  IF OLD.is_locked = true THEN
    RAISE EXCEPTION 'Locked Godown Safety Checklist cannot be modified.';
  END IF;
  IF NEW.checklist_id <> OLD.checklist_id
     OR NEW.check_date <> OLD.check_date
     OR NEW.cadence <> OLD.cadence
     OR NEW.period_key <> OLD.period_key
     OR NEW.items_json <> OLD.items_json
     OR NEW.overall_status <> OLD.overall_status
     OR NEW.remarks IS DISTINCT FROM OLD.remarks
     OR NEW.godown_ic_by <> OLD.godown_ic_by THEN
    RAISE EXCEPTION 'Submitted checklist content cannot be altered.';
  END IF;

  IF OLD.sup_verified_at IS NULL AND NEW.sup_verified_at IS NOT NULL THEN
    IF NOT (public.my_active_roles() && ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Only Supervisor, Manager, or Agency Head can verify checklists.';
    END IF;
    IF NOT (public.my_active_roles() && ARRAY['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) AND OLD.godown_ic_by = v_uid THEN
      RAISE EXCEPTION 'Maker-Checker Violation: Submit & Verify cannot be by same person.';
    END IF;
    NEW.sup_verified_by := v_uid;
    NEW.sup_verified_name := v_prof.full_name;
    NEW.sup_verified_at := now();
  END IF;

  IF NEW.is_locked = true OR NEW.mgr_authenticated_at IS NOT NULL THEN
    IF public.is_executive_viewer() OR public.my_role_rank() > 2 THEN
      RAISE EXCEPTION 'Only Manager or Agency Head can lock Godown safety checks.';
    END IF;
    IF jsonb_array_length(OLD.items_json) = 0 THEN
      RAISE EXCEPTION 'Cannot lock empty checklist.';
    END IF;
    NEW.mgr_authenticated_by := v_uid;
    NEW.mgr_authenticated_name := v_prof.full_name;
    NEW.mgr_authenticated_at := now();
    NEW.is_locked := true;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_godown_checklist ON public.godown_safety_checklists;
CREATE TRIGGER trg_enforce_godown_checklist
  BEFORE INSERT OR UPDATE ON public.godown_safety_checklists
  FOR EACH ROW EXECUTE FUNCTION public.enforce_godown_checklist_workflow();

-- 16G. credit_sales workflow, Maker-Checker & UTR uniqueness
CREATE OR REPLACE FUNCTION public.enforce_credit_sales_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_ref text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_prof
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF length(trim(COALESCE(NEW.party_name, ''))) < 3 OR NEW.amount_inr <= 0 THEN
      RAISE EXCEPTION 'Valid party name and positive credit amount required.';
    END IF;
    NEW.due_date := NEW.sale_date + 5;
    NEW.status := 'CREDIT_PENDING';
    NEW.payment_ref := '';
    NEW.logged_by := v_uid;
    NEW.logged_by_name := v_prof.full_name;
    NEW.logged_at := now();
    NEW.cleared_by := NULL;
    NEW.cleared_by_name := NULL;
    NEW.cleared_at := NULL;
    RETURN NEW;
  END IF;

  IF OLD.status = 'CLEARED' THEN
    RAISE EXCEPTION 'Credit sale is already cleared and locked.';
  END IF;
  IF NEW.status <> 'CLEARED' THEN
    RAISE EXCEPTION 'Invalid credit sale status transition.';
  END IF;
  IF NOT (public.my_active_roles() && ARRAY['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Accounts, Manager, or Agency Head can clear credit sales.';
  END IF;
  IF OLD.logged_by = v_uid THEN
    RAISE EXCEPTION 'Maker-Checker Violation: Credit sale creator cannot self-clear payment.';
  END IF;
  IF NEW.credit_sale_id <> OLD.credit_sale_id
     OR NEW.sale_date <> OLD.sale_date
     OR NEW.party_name <> OLD.party_name
     OR NEW.amount_inr <> OLD.amount_inr
     OR NEW.due_date <> OLD.due_date
     OR NEW.logged_by <> OLD.logged_by THEN
    RAISE EXCEPTION 'Credit sale invoice fields are immutable.';
  END IF;

  v_ref := trim(COALESCE(NEW.payment_ref, ''));
  IF NOT (v_ref ~ '^[A-Za-z0-9/_-]{6,40}$') THEN
    RAISE EXCEPTION 'Enter a valid UTR / RTGS / UPI reference (6-40 alphanumeric chars).';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.credit_sales c
    WHERE c.credit_sale_id <> OLD.credit_sale_id
      AND c.status = 'CLEARED'
      AND upper(trim(COALESCE(c.payment_ref, ''))) = upper(v_ref)
  ) THEN
    RAISE EXCEPTION 'Duplicate payment reference: this UTR/reference is already cleared on another credit sale.';
  END IF;

  NEW.payment_ref := v_ref;
  NEW.cleared_by := v_uid;
  NEW.cleared_by_name := v_prof.full_name;
  NEW.cleared_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_credit_sales ON public.credit_sales;
CREATE TRIGGER trg_enforce_credit_sales
  BEFORE INSERT OR UPDATE ON public.credit_sales
  FOR EACH ROW EXECUTE FUNCTION public.enforce_credit_sales_workflow();

-- 16H. vehicle_repairs_log Maker-Checker & lock
CREATE OR REPLACE FUNCTION public.enforce_repairs_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_prof
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.logged_by := v_uid;
    NEW.logged_by_name := v_prof.full_name;
    NEW.verified_by := NULL;
    NEW.verified_by_name := NULL;
    NEW.verified_at := NULL;
    RETURN NEW;
  END IF;

  IF OLD.verified_at IS NOT NULL THEN
    RAISE EXCEPTION 'Verified repair bill is locked.';
  END IF;
  IF public.my_role_rank() > 2 THEN
    RAISE EXCEPTION 'Only Manager or Agency Head can verify repair bills.';
  END IF;
  IF OLD.logged_by = v_uid THEN
    RAISE EXCEPTION 'Maker-Checker Violation: Repair logger cannot self-verify repair bill.';
  END IF;
  IF NEW.repair_id <> OLD.repair_id
     OR NEW.repair_date <> OLD.repair_date
     OR NEW.vehicle_reg_no <> OLD.vehicle_reg_no
     OR NEW.odometer_km <> OLD.odometer_km
     OR NEW.category <> OLD.category
     OR NEW.description <> OLD.description
     OR NEW.workshop_name <> OLD.workshop_name
     OR NEW.bill_no <> OLD.bill_no
     OR NEW.cost_inr <> OLD.cost_inr
     OR NEW.logged_by <> OLD.logged_by THEN
    RAISE EXCEPTION 'Repair bill fields are immutable during verification.';
  END IF;
  NEW.verified_by := v_uid;
  NEW.verified_by_name := v_prof.full_name;
  NEW.verified_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_repairs ON public.vehicle_repairs_log;
CREATE TRIGGER trg_enforce_repairs
  BEFORE INSERT OR UPDATE ON public.vehicle_repairs_log
  FOR EACH ROW EXECUTE FUNCTION public.enforce_repairs_workflow();

-- 16I. operational_alerts snooze bound & STATUTORY_EXPIRY lock
CREATE OR REPLACE FUNCTION public.enforce_operational_alert_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_renewed boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_prof
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() OR public.my_role_rank() > 2 THEN
    RAISE EXCEPTION 'Only Manager or Agency Head can update alerts.';
  END IF;

  IF OLD.acknowledged_at IS NOT NULL THEN
    RAISE EXCEPTION 'Alert already acknowledged and closed.';
  END IF;

  IF NEW.alert_id <> OLD.alert_id
     OR NEW.created_at <> OLD.created_at
     OR NEW.severity <> OLD.severity
     OR NEW.alert_type <> OLD.alert_type
     OR NEW.vehicle_reg_no IS DISTINCT FROM OLD.vehicle_reg_no
     OR NEW.trip_id IS DISTINCT FROM OLD.trip_id
     OR NEW.target_roles <> OLD.target_roles
     OR NEW.message <> OLD.message THEN
    RAISE EXCEPTION 'Alert core metadata cannot be modified.';
  END IF;

  IF NEW.snoozed_until IS DISTINCT FROM OLD.snoozed_until AND NEW.snoozed_until IS NOT NULL THEN
    IF NEW.snoozed_until > now() + interval '25 hours' OR NEW.snoozed_until < now() - interval '5 minutes' THEN
      RAISE EXCEPTION 'Alert snooze cannot exceed 25 hours.';
    END IF;
  END IF;

  IF NEW.acknowledged_at IS NOT NULL THEN
    IF OLD.alert_type = 'STATUTORY_EXPIRY' THEN
      IF OLD.vehicle_reg_no IS NOT NULL THEN
        SELECT EXISTS (
          SELECT 1 FROM public.vehicle_compliance vc
          WHERE vc.vehicle_reg_no = OLD.vehicle_reg_no
            AND vc.updated_at >= now() - interval '10 minutes'
            AND (
              (UPPER(COALESCE(OLD.doc_type, '')) = 'PUC' AND vc.puc_valid_upto > public.ist_today() + 15)
              OR (UPPER(COALESCE(OLD.doc_type, '')) = 'INSURANCE' AND vc.insurance_valid_upto > public.ist_today() + 15)
              OR (UPPER(COALESCE(OLD.doc_type, '')) IN ('FIRE', 'FIRE_EXTINGUISHER') AND vc.fire_extinguisher_due > public.ist_today() + 15)
              OR (COALESCE(OLD.doc_type, '') = '' AND (
                (OLD.message ILIKE '%PUC%' AND vc.puc_valid_upto > public.ist_today() + 15)
                OR (OLD.message ILIKE '%Insurance%' AND vc.insurance_valid_upto > public.ist_today() + 15)
                OR (OLD.message ILIKE '%Fire%' AND vc.fire_extinguisher_due > public.ist_today() + 15)
              ))
            )
        ) INTO v_renewed;
      END IF;
      IF NOT v_renewed THEN
        RAISE EXCEPTION 'STATUTORY_EXPIRY alerts cannot be acknowledged without renewing the expired document (>15 days valid).';
      END IF;
    END IF;
    NEW.acknowledged_by := v_uid;
    NEW.acknowledged_name := v_prof.full_name;
    NEW.acknowledged_at := now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_alert_update ON public.operational_alerts;
CREATE TRIGGER trg_enforce_alert_update
  BEFORE UPDATE ON public.operational_alerts
  FOR EACH ROW EXECUTE FUNCTION public.enforce_operational_alert_update();

-- 16J. head_directives & delegated_tasks workflows
CREATE OR REPLACE FUNCTION public.enforce_head_directives_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_prof
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() OR public.my_role_rank() > 2 THEN
    RAISE EXCEPTION 'Unauthorized actor for directives.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF public.my_role_rank() > 1 THEN
      RAISE EXCEPTION 'Only Agency Head or System Administration can issue top-level directives.';
    END IF;
    NEW.created_by := v_uid;
    NEW.created_by_name := CASE WHEN public.is_superadmin() THEN 'Station Governance Policy' ELSE v_prof.full_name END;
    NEW.created_at := now();
    NEW.policy_change_requested := false;
    NEW.manager_completion_remarks := '';
    NEW.reported_eod_date := NULL;
    NEW.status := CASE WHEN NEW.directive_type = 'POLICY_ONLY' THEN 'POLICY_ACTIVE' ELSE 'OPEN' END;
    RETURN NEW;
  END IF;

  IF OLD.status IN ('REPORTED_TO_HEAD', 'POLICY_ACTIVE') THEN
    RAISE EXCEPTION 'Completed or active policy directives cannot be edited.';
  END IF;

  IF public.my_role_rank() >= 2 THEN
    IF NEW.title <> OLD.title
       OR NEW.discussion_notes IS DISTINCT FROM OLD.discussion_notes
       OR NEW.due_date IS DISTINCT FROM OLD.due_date
       OR NEW.created_by <> OLD.created_by
       OR NEW.suggested_assignee_user_id IS DISTINCT FROM OLD.suggested_assignee_user_id THEN
      RAISE EXCEPTION 'Manager cannot alter Agency Head directive text or origin metadata.';
    END IF;
    IF NEW.directive_type IS DISTINCT FROM OLD.directive_type OR NEW.status = 'POLICY_ACTIVE' THEN
      RAISE EXCEPTION 'Only Agency Head can approve Policy reclassification.';
    END IF;
  END IF;

  IF NEW.status = 'READY_FOR_EOD' AND length(trim(COALESCE(NEW.manager_completion_remarks, ''))) < 8 THEN
    RAISE EXCEPTION 'Mandatory completion remarks (>= 8 chars) required before EOD reporting.';
  END IF;
  IF NEW.status = 'REPORTED_TO_HEAD' AND OLD.status <> 'READY_FOR_EOD' THEN
    RAISE EXCEPTION 'Directive must be marked READY_FOR_EOD before EOD reporting.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_head_directives ON public.head_directives;
CREATE TRIGGER trg_enforce_head_directives
  BEFORE INSERT OR UPDATE ON public.head_directives
  FOR EACH ROW EXECUTE FUNCTION public.enforce_head_directives_workflow();

CREATE OR REPLACE FUNCTION public.enforce_delegated_task_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_assignee record;
  v_today date := public.ist_today();
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_prof
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() OR public.my_role_rank() > 2 THEN
    RAISE EXCEPTION 'Only Manager or Agency Head can assign tasks.';
  END IF;

  SELECT sp.user_id, sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_assignee
    FROM public.staff_profiles sp WHERE sp.user_id = NEW.assigned_to_user_id;
  IF NOT FOUND OR NOT v_assignee.is_active OR v_assignee.role_rank <> 3 THEN
    RAISE EXCEPTION 'Tasks can only be assigned to active Operational Staff members.';
  END IF;

  SELECT COUNT(*) INTO v_count
    FROM public.delegated_tasks dt
    WHERE dt.created_date = v_today AND dt.created_by = v_uid;
  IF v_count >= 2 THEN
    RAISE EXCEPTION 'Daily Limit Reached: maximum 2 delegated tasks per day.';
  END IF;

  NEW.created_date := v_today;
  NEW.assigned_to_name := v_assignee.full_name;
  NEW.assigned_to_role := v_assignee.role;
  NEW.status := 'PENDING';
  NEW.snoozed_until := NULL;
  NEW.snooze_count := 0;
  NEW.sup_auth_by := NULL;
  NEW.sup_auth_name := NULL;
  NEW.sup_auth_at := NULL;
  NEW.manager_ok_by := NULL;
  NEW.manager_ok_name := NULL;
  NEW.manager_ok_at := NULL;
  NEW.included_in_eod_date := NULL;
  NEW.completed_at := NULL;
  NEW.created_by := v_uid;
  NEW.created_by_name := CASE WHEN public.is_superadmin() THEN 'Station Governance Policy' ELSE v_prof.full_name END;
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_delegated_task_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_rank smallint := 99;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_prof
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor for task update.';
  END IF;
  v_rank := public.my_role_rank();

  IF OLD.status = 'REPORTED_TO_HEAD' THEN
    RAISE EXCEPTION 'Reported EOD task is locked.';
  END IF;

  IF NEW.task_id <> OLD.task_id
     OR NEW.title <> OLD.title
     OR NEW.assigned_to_user_id <> OLD.assigned_to_user_id
     OR NEW.assigned_to_name <> OLD.assigned_to_name
     OR NEW.assigned_to_role <> OLD.assigned_to_role
     OR NEW.created_date <> OLD.created_date
     OR NEW.due_date <> OLD.due_date
     OR NEW.created_by <> OLD.created_by
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Task assignment metadata is immutable.';
  END IF;

  -- Snooze handling
  IF NEW.snooze_count IS DISTINCT FROM OLD.snooze_count OR NEW.snoozed_until IS DISTINCT FROM OLD.snoozed_until THEN
    IF v_rank > 2 AND OLD.assigned_to_user_id <> v_uid THEN
      RAISE EXCEPTION 'Only Manager/Agency Head or the assigned staff member may snooze a task.';
    END IF;
    IF OLD.status <> 'PENDING' THEN
      RAISE EXCEPTION 'Only PENDING tasks can be snoozed.';
    END IF;
    IF OLD.snooze_count >= 3 THEN
      RAISE EXCEPTION 'SNOOZE LOCKED: Task snoozed 3 continuous days.';
    END IF;
    NEW.snooze_count := OLD.snooze_count + 1;
    IF NEW.snooze_count >= 3 THEN
      NEW.snoozed_until := NULL;
    ELSE
      IF NEW.snoozed_until IS NULL OR NEW.snoozed_until > now() + interval '25 hours' THEN
        RAISE EXCEPTION 'Task snooze cannot exceed 25 hours.';
      END IF;
    END IF;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'PENDING' AND NEW.status = 'AWAITING_SUP_AUTH' THEN
      IF v_rank > 2 AND OLD.assigned_to_user_id <> v_uid THEN
        RAISE EXCEPTION 'Only the assigned user or Manager/Agency Head can mark task completed.';
      END IF;
      NEW.completed_at := now();
    ELSIF OLD.status = 'AWAITING_SUP_AUTH' AND NEW.status = 'AWAITING_MANAGER_OK' THEN
      IF NOT (public.my_active_roles() && ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
        RAISE EXCEPTION 'Only Supervisor or Manager/Agency Head can authorize completed tasks.';
      END IF;
      NEW.sup_auth_by := v_uid;
      NEW.sup_auth_name := v_prof.full_name;
      NEW.sup_auth_at := now();
    ELSIF OLD.status = 'AWAITING_SUP_AUTH' AND NEW.status = 'PENDING' THEN
      IF NOT (public.my_active_roles() && ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
        RAISE EXCEPTION 'Only Supervisor or Manager/Agency Head can return incomplete tasks.';
      END IF;
      NEW.completed_at := NULL;
    ELSIF OLD.status = 'AWAITING_MANAGER_OK' AND NEW.status = 'MANAGER_OK_FOR_EOD' THEN
      IF v_rank > 2 THEN
        RAISE EXCEPTION 'Only Manager or Agency Head can give Final OK.';
      END IF;
      IF length(trim(COALESCE(NEW.manager_ok_remarks, ''))) < 6 THEN
        RAISE EXCEPTION 'Mandatory verification remarks (>= 6 chars) required before Final OK.';
      END IF;
      NEW.manager_ok_by := v_uid;
      NEW.manager_ok_name := v_prof.full_name;
      NEW.manager_ok_at := now();
    ELSIF OLD.status = 'MANAGER_OK_FOR_EOD' AND NEW.status = 'REPORTED_TO_HEAD' THEN
      IF v_rank > 2 THEN
        RAISE EXCEPTION 'Only Manager or Agency Head can consolidate EOD report.';
      END IF;
      NEW.included_in_eod_date := public.ist_today();
    ELSE
      RAISE EXCEPTION 'Invalid delegated task state transition: % -> %', OLD.status, NEW.status;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_task_insert ON public.delegated_tasks;
CREATE TRIGGER trg_enforce_task_insert
  BEFORE INSERT ON public.delegated_tasks
  FOR EACH ROW EXECUTE FUNCTION public.enforce_delegated_task_insert();

DROP TRIGGER IF EXISTS trg_enforce_task_update ON public.delegated_tasks;
CREATE TRIGGER trg_enforce_task_update
  BEFORE UPDATE ON public.delegated_tasks
  FOR EACH ROW EXECUTE FUNCTION public.enforce_delegated_task_update();

-- 16K. critical_data_mismatches, attendance, monthly signoffs, reports, complaints, iocl audits, quiz, ideas
CREATE OR REPLACE FUNCTION public.enforce_critical_mismatch_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_prof
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.logged_by := v_uid;
    NEW.logged_by_name := v_prof.full_name;
    NEW.logged_by_role := v_prof.role;
    NEW.logged_at := now();
    NEW.manager_reason := '';
    NEW.resolved_by := NULL;
    NEW.resolved_by_name := NULL;
    NEW.resolved_at := NULL;
    RETURN NEW;
  END IF;

  IF OLD.resolved_at IS NOT NULL THEN
    RAISE EXCEPTION 'Critical mismatch already resolved and locked.';
  END IF;
  IF public.my_role_rank() > 2 THEN
    RAISE EXCEPTION 'Only Manager or Agency Head can resolve critical mismatches.';
  END IF;
  IF length(trim(COALESCE(NEW.manager_reason, ''))) < 8 THEN
    RAISE EXCEPTION 'Mandatory Manager Reason (>= 8 chars) required.';
  END IF;
  IF NEW.mismatch_id <> OLD.mismatch_id
     OR NEW.domain <> OLD.domain
     OR NEW.entity_ref <> OLD.entity_ref
     OR NEW.expected_summary <> OLD.expected_summary
     OR NEW.entered_summary <> OLD.entered_summary
     OR NEW.variance_text <> OLD.variance_text
     OR NEW.staff_remarks <> OLD.staff_remarks
     OR NEW.logged_by <> OLD.logged_by THEN
    RAISE EXCEPTION 'Mismatch core records are immutable.';
  END IF;
  NEW.resolved_by := v_uid;
  NEW.resolved_by_name := v_prof.full_name;
  NEW.resolved_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_mismatch ON public.critical_data_mismatches;
CREATE TRIGGER trg_enforce_mismatch
  BEFORE INSERT OR UPDATE ON public.critical_data_mismatches
  FOR EACH ROW EXECUTE FUNCTION public.enforce_critical_mismatch_workflow();

CREATE OR REPLACE FUNCTION public.enforce_attendance_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_emp record;
  v_mk text := to_char(NEW.attendance_date, 'YYYY-MM');
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.monthly_attendance_signoffs mas
    WHERE mas.month_key = v_mk AND mas.status = 'HEAD_COUNTERSIGNED'
  ) THEN
    RAISE EXCEPTION 'Monthly attendance register for % is Agency Head countersigned and locked.', v_mk;
  END IF;

  SELECT sp.role, sp.pay_role, sp.is_active INTO v_emp FROM public.staff_profiles sp WHERE sp.user_id = NEW.user_id;
  IF NOT FOUND OR NOT v_emp.is_active OR COALESCE(NULLIF(trim(COALESCE(v_emp.pay_role, '')), ''), v_emp.role) NOT IN ('GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC') THEN
    RAISE EXCEPTION 'Attendance register tracks active agency security-pass pay-role employees only (Single Pay Rule).';
  END IF;

  IF v_uid IS NOT NULL THEN
    SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_prof
      FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
    IF NOT FOUND OR NOT v_prof.is_active OR (public.my_role_rank() > 2 AND NOT ('SHIFT_SUPERVISOR' = ANY(public.my_active_roles()))) THEN
      RAISE EXCEPTION 'Only Manager, Supervisor, or Agency Head can mark attendance.';
    END IF;
    NEW.marked_by := v_uid;
    NEW.marked_by_name := v_prof.full_name;
  END IF;
  NEW.marked_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_attendance ON public.staff_attendance_register;
CREATE TRIGGER trg_enforce_attendance
  BEFORE INSERT OR UPDATE ON public.staff_attendance_register
  FOR EACH ROW EXECUTE FUNCTION public.enforce_attendance_workflow();

CREATE OR REPLACE FUNCTION public.enforce_monthly_attendance_signoff()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_prof
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() OR public.my_role_rank() > 2 THEN
    RAISE EXCEPTION 'Unauthorized actor for monthly attendance signoff.';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'HEAD_COUNTERSIGNED' THEN
    RAISE EXCEPTION 'Monthly attendance signoff % is Agency Head countersigned and locked.', OLD.month_key;
  END IF;

  IF NEW.status = 'HEAD_COUNTERSIGNED' THEN
    IF public.my_role_rank() > 1 THEN
      RAISE EXCEPTION 'Only Agency Head or System Admin can countersign monthly attendance.';
    END IF;
    NEW.head_countersigned_by := v_uid;
    NEW.head_countersigned_name := v_prof.full_name;
    NEW.head_countersigned_at := now();
  ELSE
    NEW.status := 'MANAGER_AUTHENTICATED';
    NEW.manager_authenticated_by := v_uid;
    NEW.manager_authenticated_name := v_prof.full_name;
    NEW.manager_authenticated_at := now();
    NEW.head_countersigned_by := NULL;
    NEW.head_countersigned_name := NULL;
    NEW.head_countersigned_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_monthly_signoff ON public.monthly_attendance_signoffs;
CREATE TRIGGER trg_enforce_monthly_signoff
  BEFORE INSERT OR UPDATE ON public.monthly_attendance_signoffs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_monthly_attendance_signoff();

CREATE OR REPLACE FUNCTION public.enforce_manager_report_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_prof
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() OR public.my_role_rank() > 2 THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.submitted_by := v_uid;
    NEW.submitted_by_name := v_prof.full_name;
    NEW.submitted_at := now();
    NEW.head_acknowledged_by := NULL;
    NEW.head_acknowledged_name := NULL;
    NEW.head_acknowledged_at := NULL;
    NEW.head_remarks := '';
    RETURN NEW;
  END IF;

  IF OLD.head_acknowledged_at IS NOT NULL THEN
    RAISE EXCEPTION 'Acknowledged Manager report is locked.';
  END IF;
  IF public.my_role_rank() > 1 THEN
    RAISE EXCEPTION 'Only Agency Head or System Admin can acknowledge Manager reports.';
  END IF;
  IF NEW.report_id <> OLD.report_id
     OR NEW.report_date <> OLD.report_date
     OR NEW.report_type <> OLD.report_type
     OR NEW.title <> OLD.title
     OR NEW.summary_notes IS DISTINCT FROM OLD.summary_notes
     OR NEW.report_payload_json <> OLD.report_payload_json
     OR NEW.photos_json <> OLD.photos_json
     OR NEW.submitted_by <> OLD.submitted_by THEN
    RAISE EXCEPTION 'Submitted report body cannot be modified during acknowledgement.';
  END IF;
  NEW.head_acknowledged_by := v_uid;
  NEW.head_acknowledged_name := v_prof.full_name;
  NEW.head_acknowledged_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_manager_report ON public.manager_daily_reports;
CREATE TRIGGER trg_enforce_manager_report
  BEFORE INSERT OR UPDATE ON public.manager_daily_reports
  FOR EACH ROW EXECUTE FUNCTION public.enforce_manager_report_workflow();

CREATE OR REPLACE FUNCTION public.enforce_complaint_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_uid IS NOT NULL THEN
      NEW.logged_by := v_uid;
    END IF;
    NEW.received_at := now();
    IF NEW.status = 'RESOLVED' THEN
      NEW.resolved_at := now();
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'RESOLVED' THEN
    RAISE EXCEPTION 'Resolved 1906 complaint record is locked.';
  END IF;
  IF NEW.status = 'RESOLVED' AND OLD.resolved_at IS NULL THEN
    NEW.resolved_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_complaint ON public.complaints_1906_log;
CREATE TRIGGER trg_enforce_complaint
  BEFORE INSERT OR UPDATE ON public.complaints_1906_log
  FOR EACH ROW EXECUTE FUNCTION public.enforce_complaint_workflow();

CREATE OR REPLACE FUNCTION public.enforce_iocl_audit_schedule_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
BEGIN
  IF v_uid IS NOT NULL THEN
    SELECT sp.full_name, sp.role_rank, sp.is_active INTO v_prof
      FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
    IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() OR public.my_role_rank() > 2 THEN
      RAISE EXCEPTION 'Only Manager or Agency Head can record IOCL audit actions.';
    END IF;
    NEW.last_action_by := v_uid;
    NEW.last_action_by_name := v_prof.full_name;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF jsonb_typeof(NEW.action_history_json) <> 'array'
       OR jsonb_array_length(NEW.action_history_json) < jsonb_array_length(OLD.action_history_json) THEN
      RAISE EXCEPTION 'IOCL audit action_history_json is append-only.';
    END IF;
    IF NEW.schedule_id <> OLD.schedule_id OR NEW.audit_code <> OLD.audit_code THEN
      RAISE EXCEPTION 'Audit schedule identifier is immutable.';
    END IF;
    NEW.periodicity_days := OLD.periodicity_days;
    IF NEW.last_action_date IS NULL THEN
      RAISE EXCEPTION 'Date of Action is required.';
    END IF;
    -- Always ignore client-supplied next_due_date and recompute authoritatively
    NEW.next_due_date := (NEW.last_action_date + (OLD.periodicity_days || ' days')::interval)::date;
  END IF;
  NEW.last_recorded_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_iocl_audit ON public.iocl_audit_schedules;
CREATE TRIGGER trg_enforce_iocl_audit
  BEFORE UPDATE ON public.iocl_audit_schedules
  FOR EACH ROW EXECUTE FUNCTION public.enforce_iocl_audit_schedule_update();

CREATE OR REPLACE FUNCTION public.normalize_quiz_attempt_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
BEGIN
  IF v_uid IS NOT NULL THEN
    IF current_setting('app.quiz_rpc', true) <> '1' THEN
      RAISE EXCEPTION 'Quiz attempts must be submitted via submit_role_quiz_attempt RPC.';
    END IF;
    SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_prof
      FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
    IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
      RAISE EXCEPTION 'Active operational staff profile required.';
    END IF;
    NEW.user_id := v_uid;
    NEW.full_name := v_prof.full_name;
    NEW.role := v_prof.role;
    NEW.role_rank := v_prof.role_rank;
  END IF;
  IF NEW.score > NEW.total OR NEW.total < 1 THEN
    RAISE EXCEPTION 'Quiz score cannot exceed total questions.';
  END IF;
  NEW.percent := round((NEW.score::numeric / NEW.total::numeric) * 100)::integer;
  NEW.passed := NEW.percent >= 75;
  NEW.submitted_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_quiz_insert ON public.role_training_attempts;
CREATE TRIGGER trg_normalize_quiz_insert
  BEFORE INSERT ON public.role_training_attempts
  FOR EACH ROW EXECUTE FUNCTION public.normalize_quiz_attempt_insert();

CREATE OR REPLACE FUNCTION public.submit_role_quiz_attempt(p_answers integer[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_key record;
  v_total integer;
  v_correct integer := 0;
  v_percent integer := 0;
  v_passed boolean := false;
  v_idx integer;
  v_attempt record;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates before submitting knowledge tests.';
  END IF;

  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active
    INTO v_prof
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;

  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Active operational staff profile required to submit role quiz.';
  END IF;

  SELECT rk.pass_percent, rk.answer_indices
    INTO v_key
    FROM public.role_training_answer_keys rk
    WHERE rk.role = v_prof.role;

  IF NOT FOUND OR array_length(v_key.answer_indices, 1) IS NULL THEN
    RAISE EXCEPTION 'No quiz answer key configured for your role.';
  END IF;

  v_total := array_length(v_key.answer_indices, 1);
  IF p_answers IS NULL OR array_length(p_answers, 1) IS DISTINCT FROM v_total THEN
    RAISE EXCEPTION 'All % quiz questions must be answered.', v_total;
  END IF;

  FOR v_idx IN 1..v_total LOOP
    IF p_answers[v_idx] IS NULL THEN
      RAISE EXCEPTION 'Please answer question % before submitting.', v_idx;
    END IF;
    IF p_answers[v_idx] = v_key.answer_indices[v_idx] THEN
      v_correct := v_correct + 1;
    END IF;
  END LOOP;

  v_percent := round((v_correct::numeric / v_total::numeric) * 100)::integer;
  v_passed := v_percent >= COALESCE(v_key.pass_percent, 75);

  PERFORM set_config('app.quiz_rpc', '1', true);

  INSERT INTO public.role_training_attempts (user_id, full_name, role, role_rank, score, total, percent, passed)
  VALUES (v_uid, v_prof.full_name, v_prof.role, v_prof.role_rank, v_correct, v_total, v_percent, v_passed)
  RETURNING * INTO v_attempt;

  IF v_passed THEN
    UPDATE public.staff_profiles
      SET role_training_passed = true
      WHERE user_id = v_uid;
  END IF;

  PERFORM public.write_audit_entry(
    'ROLE_TRAINING_QUIZ_COMPLETED',
    jsonb_build_object('role', v_prof.role, 'score', format('%s/%s', v_correct, v_total), 'percent', v_percent, 'passed', v_passed)
  );

  RETURN jsonb_build_object(
    'attempt_id', v_attempt.attempt_id,
    'user_id', v_attempt.user_id,
    'full_name', v_attempt.full_name,
    'role', v_attempt.role,
    'role_rank', v_attempt.role_rank,
    'score', v_attempt.score,
    'total', v_attempt.total,
    'percent', v_attempt.percent,
    'passed', v_attempt.passed,
    'score_pct', v_attempt.percent,
    'correct_count', v_attempt.score,
    'total_count', v_attempt.total,
    'submitted_at', v_attempt.submitted_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_role_quiz_attempt(integer[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_role_quiz_attempt(integer[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.normalize_app_improvement_idea_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_enabled boolean := true;
  v_prof record;
BEGIN
  SELECT COALESCE((ac.config_json->>'appImprovementIdeasEnabled')::boolean, true)
    INTO v_enabled
    FROM public.agency_config ac
    WHERE ac.config_key = 'main';
  IF NOT COALESCE(v_enabled, true) THEN
    RAISE EXCEPTION 'App Improvement Ideas feature is currently switched OFF.';
  END IF;

  IF auth.uid() IS NOT NULL THEN
    SELECT sp.full_name, sp.role, sp.is_active
      INTO v_prof
      FROM public.staff_profiles sp
      WHERE sp.user_id = auth.uid();
    IF NOT FOUND OR NOT v_prof.is_active THEN
      RAISE EXCEPTION 'Active staff profile required.';
    END IF;
    NEW.submitted_by := auth.uid();
    NEW.submitted_by_name := v_prof.full_name;
    NEW.submitted_by_role := v_prof.role;
  END IF;

  NEW.idea_text := trim(NEW.idea_text);
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_idea_insert ON public.app_improvement_ideas;
CREATE TRIGGER trg_normalize_idea_insert
  BEFORE INSERT ON public.app_improvement_ideas
  FOR EACH ROW EXECUTE FUNCTION public.normalize_app_improvement_idea_insert();

-- -----------------------------------------------------------------------------
-- 17. AUTOMATIC IMMUTABLE AUDIT TRIGGERS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_staff_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.write_audit_entry('USER_ONBOARDED', jsonb_build_object('target_user', NEW.user_id, 'target_name', NEW.full_name, 'target_mobile', NEW.mobile_no, 'role', NEW.role, 'role_rank', NEW.role_rank));
  ELSIF TG_OP = 'UPDATE' AND OLD.is_active IS DISTINCT FROM NEW.is_active THEN
    PERFORM public.write_audit_entry('USER_STATUS_CHANGED', jsonb_build_object('target_user', NEW.user_id, 'target_name', NEW.full_name, 'target_mobile', NEW.mobile_no, 'is_active', NEW.is_active));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_staff ON public.staff_profiles;
CREATE TRIGGER trg_audit_staff
  AFTER INSERT OR UPDATE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION public.audit_staff_changes();

CREATE OR REPLACE FUNCTION public.audit_trip_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.billing_out_at IS NOT NULL THEN
    PERFORM public.write_audit_entry('INVOICE_ISSUED', jsonb_build_object('trip_id', NEW.trip_id, 'vehicle', NEW.vehicle_reg_no));
  END IF;
  IF (TG_OP = 'INSERT' AND NEW.godown_out_at IS NOT NULL) OR (TG_OP = 'UPDATE' AND OLD.godown_out_at IS NULL AND NEW.godown_out_at IS NOT NULL) THEN
    PERFORM public.write_audit_entry('GATE_OUT', jsonb_build_object('trip_id', NEW.trip_id, 'vehicle', NEW.vehicle_reg_no, 'filled_14kg', NEW.filled_out_14kg));
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.driver_started_at IS NULL AND NEW.driver_started_at IS NOT NULL THEN
    PERFORM public.write_audit_entry('PRE_TRIP_STARTED', jsonb_build_object('trip_id', NEW.trip_id, 'vehicle', NEW.vehicle_reg_no, 'start_km', NEW.start_odometer_km));
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.driver_submitted_at IS NULL AND NEW.driver_submitted_at IS NOT NULL THEN
    PERFORM public.write_audit_entry('TRIP_SUBMITTED', jsonb_build_object('trip_id', NEW.trip_id, 'vehicle', NEW.vehicle_reg_no, 'delivered', NEW.delivered_count, 'undelivered', NEW.undelivered_count));
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.godown_in_at IS NULL AND NEW.godown_in_at IS NOT NULL THEN
    PERFORM public.write_audit_entry('GATE_IN', jsonb_build_object('trip_id', NEW.trip_id, 'vehicle', NEW.vehicle_reg_no, 'empties', NEW.godown_empty_returned, 'undelivered_filled', NEW.godown_undelivered_filled_returned));
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.billing_in_at IS NULL AND NEW.billing_in_at IS NOT NULL THEN
    PERFORM public.write_audit_entry('SALES_TALLIED', jsonb_build_object('trip_id', NEW.trip_id, 'vehicle', NEW.vehicle_reg_no, 'variance', NEW.payment_variance_inr));
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.corroborated_at IS NULL AND NEW.corroborated_at IS NOT NULL THEN
    PERFORM public.write_audit_entry('TRIP_CORROBORATED', jsonb_build_object('trip_id', NEW.trip_id, 'status', NEW.corroboration_status, 'forwarded_to_head', NEW.forwarded_to_head));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_trips ON public.driver_vehicle_logs;
CREATE TRIGGER trg_audit_trips
  AFTER INSERT OR UPDATE ON public.driver_vehicle_logs
  FOR EACH ROW EXECUTE FUNCTION public.audit_trip_changes();

CREATE OR REPLACE FUNCTION public.audit_repairs_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.write_audit_entry('REPAIR_LOGGED', jsonb_build_object('repair_id', NEW.repair_id, 'vehicle', NEW.vehicle_reg_no, 'cost_inr', NEW.cost_inr));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_repairs ON public.vehicle_repairs_log;
CREATE TRIGGER trg_audit_repairs
  AFTER INSERT ON public.vehicle_repairs_log
  FOR EACH ROW EXECUTE FUNCTION public.audit_repairs_insert();

CREATE OR REPLACE FUNCTION public.audit_eod_stock_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.write_audit_entry('EOD_STOCK_AUTHENTICATED', jsonb_build_object('stock_date', NEW.stock_date, 'closing_stock', NEW.net_closing_stock, 'physical_count', NEW.physical_counted_total, 'hash', NEW.verification_hash));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_eod_stock ON public.eod_stock_signoffs;
CREATE TRIGGER trg_audit_eod_stock
  AFTER INSERT ON public.eod_stock_signoffs
  FOR EACH ROW EXECUTE FUNCTION public.audit_eod_stock_insert();

-- 16O. Manager ₹5,000 Cash Advance (Imprest), Petty Expenses & Cheque Corroboration
CREATE OR REPLACE FUNCTION public.enforce_cash_advance_drawal_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_is_rpc boolean := (current_setting('app.cash_advance_rpc', true) = '1');
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active
    INTO v_prof
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;

  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() OR NOT (public.my_active_roles() && ARRAY['ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Accounts, Agency Head, or Administrator can issue or close Cash Advance drawals.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NOT v_is_rpc THEN
      RAISE EXCEPTION 'Cash advance drawals cannot be edited directly; use approve_cash_advance_requisition RPC.';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT v_is_rpc THEN
    IF EXISTS (SELECT 1 FROM public.cash_advance_drawals d WHERE d.status = 'ACTIVE') THEN
      RAISE EXCEPTION 'An ACTIVE Cash Advance drawal already exists. Use Next Cheque Requisition & Approval to roll forward.';
    END IF;
    IF NOT (trim(COALESCE(NEW.cheque_no, '')) ~ '^[A-Za-z0-9/_-]{4,40}$') THEN
      RAISE EXCEPTION 'Enter a valid Cheque No / Bank Ref (4-40 alphanumeric chars).';
    END IF;
    NEW.cheque_no := trim(NEW.cheque_no);
    NEW.drawal_code := COALESCE(NULLIF(trim(NEW.drawal_code), ''), 'ADV-' || to_char(public.ist_today(), 'YYYYMMDD') || '-' || substr(gen_random_uuid()::text, 1, 6));
    NEW.opening_carry_forward_inr := 0;
    NEW.total_available_inr := ROUND(NEW.amount_inr, 2);
    NEW.status := 'ACTIVE';
    NEW.closing_balance_inr := NULL;
    NEW.closed_at := NULL;
    NEW.issued_by := v_uid;
    NEW.issued_by_name := v_prof.full_name;
    NEW.issued_by_role := v_prof.role;
    NEW.created_at := now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_cash_advance_drawal ON public.cash_advance_drawals;
CREATE TRIGGER trg_enforce_cash_advance_drawal
  BEFORE INSERT OR UPDATE ON public.cash_advance_drawals
  FOR EACH ROW EXECUTE FUNCTION public.enforce_cash_advance_drawal_write();

CREATE OR REPLACE FUNCTION public.enforce_agency_expense_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_active_drawal_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT sp.full_name, sp.role, sp.active_roles, sp.role_rank, sp.is_active
    INTO v_prof
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;

  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor for agency expense modifications.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT (
      public.my_active_roles() && ARRAY['OPS_MANAGER', 'SUPERADMIN']
      OR (
        NEW.source_ref_type IS NOT NULL
        AND public.my_active_roles() && ARRAY['DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'AGENCY_HEAD']
      )
    ) THEN
      RAISE EXCEPTION 'Only Manager may initiate agency expenses (routed to Accounts -> Agency Head), or operational logs may auto-route fuel/repair/labour.';
    END IF;
    NEW.description := trim(COALESCE(NEW.description, ''));
    NEW.bill_voucher_no := trim(COALESCE(NEW.bill_voucher_no, ''));
    NEW.justification := trim(COALESCE(NEW.justification, ''));
    NEW.funding_source_type := upper(trim(COALESCE(NEW.funding_source_type, '')));
    IF NEW.funding_source_type NOT IN ('CASH_ADVANCE_5000', 'OTHER') THEN
      NEW.funding_source_type := CASE WHEN COALESCE(NEW.paid_from_cash_advance, false) = true THEN 'CASH_ADVANCE_5000' ELSE 'OTHER' END;
    END IF;
    NEW.paid_from_cash_advance := (NEW.funding_source_type = 'CASH_ADVANCE_5000');
    IF NEW.funding_source_type = 'OTHER' THEN
      NEW.other_funding_source := left(trim(COALESCE(NEW.other_funding_source, '')), 120);
    ELSE
      NEW.other_funding_source := '';
    END IF;
    IF NEW.paid_from_cash_advance = true THEN
      IF NEW.amount_inr > 5000 THEN
        RAISE EXCEPTION 'Expenses exceeding ₹5,000 cannot be booked against the ₹5,000 Cash Advance; select Other.';
      END IF;
      SELECT d.drawal_id INTO v_active_drawal_id
        FROM public.cash_advance_drawals d
        WHERE d.status = 'ACTIVE'
        LIMIT 1;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'No ACTIVE Manager Cash Advance drawal exists. Accounts must issue a cash advance drawal first or select Other.';
      END IF;
      NEW.advance_drawal_id := v_active_drawal_id;
    ELSE
      NEW.advance_drawal_id := NULL;
    END IF;
    NEW.status := 'PENDING_ACCOUNTS';
    NEW.logged_by := v_uid;
    NEW.logged_by_name := v_prof.full_name;
    NEW.logged_by_role := v_prof.role;
    NEW.accounts_approval_format_name := '';
    NEW.accounts_approval_format_path := NULL;
    NEW.accounts_approval_format_data_url := NULL;
    NEW.accounts_verified_by := NULL;
    NEW.accounts_verified_name := NULL;
    NEW.accounts_verified_at := NULL;
    NEW.accounts_remarks := '';
    NEW.manager_forwarded_by := NULL;
    NEW.manager_forwarded_name := NULL;
    NEW.manager_forwarded_at := NULL;
    NEW.manager_forward_remarks := '';
    NEW.head_decision := NULL;
    NEW.head_sanction_no := '';
    NEW.head_remarks := '';
    NEW.head_action_by := NULL;
    NEW.head_action_name := NULL;
    NEW.head_action_at := NULL;
    NEW.rejected_by := NULL;
    NEW.rejected_by_name := NULL;
    NEW.rejected_reason := '';
    NEW.rejected_at := NULL;
    NEW.created_at := now();
    RETURN NEW;
  END IF;

  -- UPDATE: Core initiation fields are always immutable
  IF NEW.expense_id <> OLD.expense_id
     OR NEW.expense_date <> OLD.expense_date
     OR NEW.category <> OLD.category
     OR NEW.description <> OLD.description
     OR NEW.amount_inr <> OLD.amount_inr
     OR NEW.bill_voucher_no IS DISTINCT FROM OLD.bill_voucher_no
     OR NEW.justification IS DISTINCT FROM OLD.justification
     OR NEW.funding_source_type IS DISTINCT FROM OLD.funding_source_type
     OR NEW.other_funding_source IS DISTINCT FROM OLD.other_funding_source
     OR NEW.paid_from_cash_advance <> OLD.paid_from_cash_advance
     OR NEW.advance_drawal_id IS DISTINCT FROM OLD.advance_drawal_id
     OR NEW.logged_by <> OLD.logged_by
     OR NEW.logged_by_name <> OLD.logged_by_name
     OR NEW.logged_by_role <> OLD.logged_by_role
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Core agency expense amounts, categories, and funding source fields are immutable.';
  END IF;

  IF OLD.status IN ('SANCTIONED_HEAD', 'RECOMMENDED_BY_HEAD', 'REJECTED') THEN
    RAISE EXCEPTION 'Expense % is already finalized (%) and locked.', OLD.expense_id, OLD.status;
  END IF;

  IF OLD.status = 'PENDING_ACCOUNTS' THEN
    IF public.is_executive_viewer() OR NOT (public.my_active_roles() && ARRAY['ACCOUNTS', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Stage 2 Cross-Verification requires Accounts Clerk.';
    END IF;
    IF OLD.logged_by = v_uid AND NOT public.is_superadmin() THEN
      RAISE EXCEPTION 'Maker-Checker Violation: Initiator cannot cross-verify their own expense.';
    END IF;
    NEW.manager_forwarded_by := NULL;
    NEW.manager_forwarded_name := NULL;
    NEW.manager_forwarded_at := NULL;
    NEW.manager_forward_remarks := '';
    NEW.head_decision := NULL;
    NEW.head_sanction_no := '';
    NEW.head_remarks := '';
    NEW.head_action_by := NULL;
    NEW.head_action_name := NULL;
    NEW.head_action_at := NULL;
    IF NEW.status = 'ACCOUNTS_VERIFIED' THEN
      DECLARE
        v_cfg_fmt jsonb;
        v_fmt_path text;
        v_fmt_data text;
      BEGIN
        SELECT (ac.config_json->'accountsExpenseFormat') INTO v_cfg_fmt
          FROM public.agency_config ac WHERE ac.config_key = 'main';
        v_fmt_path := NULLIF(trim(COALESCE(v_cfg_fmt->>'path', '')), '');
        v_fmt_data := NULLIF(trim(COALESCE(v_cfg_fmt->>'dataUrl', '')), '');
        IF v_cfg_fmt IS NULL OR (v_fmt_path IS NULL AND v_fmt_data IS NULL) THEN
          RAISE EXCEPTION 'Upload the Station Expense Approval Format once in Accounts before cross-verifying and returning to Manager.';
        END IF;
        IF v_fmt_path IS NOT NULL AND (v_fmt_path !~ '^expense-formats/[A-Za-z0-9._/-]+$' OR v_fmt_path ~ '\.\.' OR v_fmt_path ~ '//') THEN
          RAISE EXCEPTION 'Station Expense Approval Format storage path is invalid.';
        END IF;
        IF v_fmt_data IS NOT NULL AND (
          length(v_fmt_data) > 500000
          OR v_fmt_data !~* '^data:(image/(jpeg|jpg|png|webp)|application/pdf);base64,[A-Za-z0-9+/=]+$'
        ) THEN
          RAISE EXCEPTION 'Station Expense Approval Format file must be a valid JPEG/PNG/WebP image or PDF.';
        END IF;
        NEW.accounts_approval_format_name := left(trim(COALESCE(NULLIF(v_cfg_fmt->>'name', ''), 'Expense_Approval_Format')), 140);
        NEW.accounts_approval_format_path := v_fmt_path;
        NEW.accounts_approval_format_data_url := v_fmt_data;
      END;
      NEW.accounts_verified_by := v_uid;
      NEW.accounts_verified_name := v_prof.full_name;
      NEW.accounts_verified_at := now();
      NEW.accounts_remarks := trim(COALESCE(NEW.accounts_remarks, ''));
      NEW.rejected_by := NULL;
      NEW.rejected_by_name := NULL;
      NEW.rejected_reason := '';
      NEW.rejected_at := NULL;
    ELSIF NEW.status = 'REJECTED' THEN
      IF length(trim(COALESCE(NEW.rejected_reason, ''))) < 5 THEN
        RAISE EXCEPTION 'Enter rejection reason (>= 5 chars) when returning/rejecting an expense.';
      END IF;
      NEW.accounts_approval_format_name := '';
      NEW.accounts_approval_format_path := NULL;
      NEW.accounts_approval_format_data_url := NULL;
      NEW.rejected_reason := trim(NEW.rejected_reason);
      NEW.rejected_by := v_uid;
      NEW.rejected_by_name := v_prof.full_name;
      NEW.rejected_at := now();
    ELSE
      RAISE EXCEPTION 'Accounts stage must return verified expenses to Manager (PENDING_ACCOUNTS -> ACCOUNTS_VERIFIED or REJECTED; never directly to Agency Head).';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'ACCOUNTS_VERIFIED' THEN
    IF public.is_executive_viewer() OR NOT (public.my_active_roles() && ARRAY['OPS_MANAGER', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Stage 3 Review & Forward to Agency Head requires Manager (Accounts cannot send directly to Agency Head).';
    END IF;
    NEW.accounts_verified_by := OLD.accounts_verified_by;
    NEW.accounts_verified_name := OLD.accounts_verified_name;
    NEW.accounts_verified_at := OLD.accounts_verified_at;
    NEW.accounts_remarks := OLD.accounts_remarks;
    NEW.accounts_approval_format_name := OLD.accounts_approval_format_name;
    NEW.accounts_approval_format_path := OLD.accounts_approval_format_path;
    NEW.accounts_approval_format_data_url := OLD.accounts_approval_format_data_url;
    NEW.head_decision := NULL;
    NEW.head_sanction_no := '';
    NEW.head_remarks := '';
    NEW.head_action_by := NULL;
    NEW.head_action_name := NULL;
    NEW.head_action_at := NULL;
    IF NEW.status = 'PENDING_HEAD' THEN
      NEW.manager_forwarded_by := v_uid;
      NEW.manager_forwarded_name := v_prof.full_name;
      NEW.manager_forwarded_at := now();
      NEW.manager_forward_remarks := trim(COALESCE(NEW.manager_forward_remarks, ''));
      NEW.rejected_by := NULL;
      NEW.rejected_by_name := NULL;
      NEW.rejected_reason := '';
      NEW.rejected_at := NULL;
    ELSIF NEW.status = 'REJECTED' THEN
      IF length(trim(COALESCE(NEW.rejected_reason, ''))) < 5 THEN
        RAISE EXCEPTION 'Enter rejection reason (>= 5 chars) when rejecting an expense.';
      END IF;
      NEW.rejected_reason := trim(NEW.rejected_reason);
      NEW.rejected_by := v_uid;
      NEW.rejected_by_name := v_prof.full_name;
      NEW.rejected_at := now();
    ELSE
      RAISE EXCEPTION 'Manager review stage may only transition ACCOUNTS_VERIFIED -> PENDING_HEAD or REJECTED.';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'PENDING_HEAD' THEN
    IF NOT (public.my_active_roles() && ARRAY['AGENCY_HEAD', 'SUPERADMIN']) THEN
      RAISE EXCEPTION 'Stage 4 Sanction / Recommendation requires Agency Head.';
    END IF;
    IF (OLD.logged_by = v_uid OR OLD.accounts_verified_by = v_uid OR OLD.manager_forwarded_by = v_uid) AND NOT ('SUPERADMIN' = ANY(public.my_active_roles())) THEN
      RAISE EXCEPTION 'Maker-Checker Violation: Agency Head cannot approve self-initiated, self-verified, or self-forwarded expense.';
    END IF;
    NEW.accounts_verified_by := OLD.accounts_verified_by;
    NEW.accounts_verified_name := OLD.accounts_verified_name;
    NEW.accounts_verified_at := OLD.accounts_verified_at;
    NEW.accounts_remarks := OLD.accounts_remarks;
    NEW.accounts_approval_format_name := OLD.accounts_approval_format_name;
    NEW.accounts_approval_format_path := OLD.accounts_approval_format_path;
    NEW.accounts_approval_format_data_url := OLD.accounts_approval_format_data_url;
    NEW.manager_forwarded_by := OLD.manager_forwarded_by;
    NEW.manager_forwarded_name := OLD.manager_forwarded_name;
    NEW.manager_forwarded_at := OLD.manager_forwarded_at;
    NEW.manager_forward_remarks := OLD.manager_forward_remarks;
    NEW.head_remarks := trim(COALESCE(NEW.head_remarks, ''));
    NEW.head_action_by := v_uid;
    NEW.head_action_name := v_prof.full_name;
    NEW.head_action_at := now();

    IF NEW.status = 'SANCTIONED_HEAD' THEN
      IF OLD.amount_inr > 5000 THEN
        RAISE EXCEPTION 'Agency Head financial power is limited to ₹5,000 only; expenses above ₹5,000 must be RECOMMENDED_BY_HEAD to Higher Authority.';
      END IF;
      NEW.head_decision := 'SANCTIONED';
      NEW.head_sanction_no := 'VITARAN/SANC/' || to_char(public.ist_today(), 'YYYYMMDD') || '/' || upper(substr(OLD.expense_id::text, 1, 4));
      NEW.rejected_by := NULL;
      NEW.rejected_by_name := NULL;
      NEW.rejected_reason := '';
      NEW.rejected_at := NULL;
    ELSIF NEW.status = 'RECOMMENDED_BY_HEAD' THEN
      IF OLD.amount_inr <= 5000 THEN
        RAISE EXCEPTION 'Expenses up to ₹5,000 are within Agency Head sanctioning power; use SANCTIONED_HEAD.';
      END IF;
      NEW.head_decision := 'RECOMMENDED_HIGHER_AUTH';
      NEW.head_sanction_no := 'VITARAN/REC/' || to_char(public.ist_today(), 'YYYYMMDD') || '/' || upper(substr(OLD.expense_id::text, 1, 4));
      NEW.rejected_by := NULL;
      NEW.rejected_by_name := NULL;
      NEW.rejected_reason := '';
      NEW.rejected_at := NULL;
    ELSIF NEW.status = 'REJECTED' THEN
      IF length(trim(COALESCE(NEW.rejected_reason, ''))) < 5 THEN
        RAISE EXCEPTION 'Enter rejection reason (>= 5 chars) when rejecting an expense.';
      END IF;
      NEW.head_decision := 'REJECTED';
      NEW.head_sanction_no := '';
      NEW.rejected_reason := trim(NEW.rejected_reason);
      NEW.rejected_by := v_uid;
      NEW.rejected_by_name := v_prof.full_name;
      NEW.rejected_at := now();
    ELSE
      RAISE EXCEPTION 'Agency Head stage may only transition PENDING_HEAD -> SANCTIONED_HEAD, RECOMMENDED_BY_HEAD, or REJECTED.';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_agency_expense ON public.agency_expenses;
CREATE TRIGGER trg_enforce_agency_expense
  BEFORE INSERT OR UPDATE ON public.agency_expenses
  FOR EACH ROW EXECUTE FUNCTION public.enforce_agency_expense_write();

CREATE OR REPLACE FUNCTION public.enforce_cash_advance_requisition_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_drawal record;
  v_pool numeric(10,2);
  v_petty numeric(10,2);
  v_labour numeric(10,2);
  v_spent numeric(10,2);
  v_corrob numeric(10,2);
  v_var numeric(10,2);
  v_is_rpc boolean := (current_setting('app.cash_advance_rpc', true) = '1');
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active
    INTO v_prof
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;

  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor for cash advance requisition modifications.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NOT v_is_rpc THEN
      RAISE EXCEPTION 'Cash advance requisitions must be reviewed via approve_cash_advance_requisition RPC.';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT (public.my_active_roles() && ARRAY['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Manager or Agency Head can place Next Cheque Cash Advance requisitions.';
  END IF;

  SELECT * INTO v_drawal
    FROM public.cash_advance_drawals d
    WHERE d.drawal_id = NEW.previous_drawal_id AND d.status = 'ACTIVE';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Previous drawal is invalid or already closed.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.cash_advance_requisitions r
    WHERE r.previous_drawal_id = v_drawal.drawal_id AND r.status = 'PENDING_ACCOUNTS'
  ) THEN
    RAISE EXCEPTION 'A cheque requisition for the current active drawal is already pending Accounts review.';
  END IF;

  v_pool := ROUND(v_drawal.amount_inr + COALESCE(v_drawal.opening_carry_forward_inr, 0), 2);
  SELECT COALESCE(SUM(e.amount_inr), 0) INTO v_petty
    FROM public.agency_expenses e
    WHERE e.advance_drawal_id = v_drawal.drawal_id AND e.paid_from_cash_advance = true AND e.status <> 'REJECTED';
  SELECT COALESCE(SUM(g.labour_charges_inr), 0) INTO v_labour
    FROM public.godown_stock_entries g
    WHERE g.labour_advance_drawal_id = v_drawal.drawal_id AND g.labour_paid_from_advance = true;

  v_spent := ROUND(v_petty + v_labour, 2);
  v_corrob := ROUND(v_pool - v_spent, 2);
  v_var := ROUND(NEW.manager_declared_balance_inr - v_corrob, 2);

  NEW.system_prev_drawal_total_inr := v_pool;
  NEW.system_tagged_expenses_inr := v_spent;
  NEW.system_corroborated_balance_inr := v_corrob;
  NEW.balance_variance_inr := v_var;
  NEW.corroboration_status := CASE WHEN ABS(v_var) <= 1 THEN 'MATCHED' ELSE 'MISMATCH' END;
  NEW.variance_explanation := trim(COALESCE(NEW.variance_explanation, ''));
  NEW.purpose_remarks := trim(COALESCE(NEW.purpose_remarks, ''));

  IF NEW.corroboration_status = 'MISMATCH' AND length(NEW.variance_explanation) < 8 THEN
    RAISE EXCEPTION 'Variance explanation (>= 8 chars) is mandatory when declared balance differs from app-corroborated balance (₹%).', v_corrob;
  END IF;

  NEW.status := 'PENDING_ACCOUNTS';
  NEW.requested_by := v_uid;
  NEW.requested_by_name := v_prof.full_name;
  NEW.reviewed_by := NULL;
  NEW.reviewed_by_name := NULL;
  NEW.reviewed_by_role := NULL;
  NEW.reviewed_at := NULL;
  NEW.review_remarks := '';
  NEW.new_cheque_no := NULL;
  NEW.new_drawal_id := NULL;
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_cash_advance_requisition ON public.cash_advance_requisitions;
CREATE TRIGGER trg_enforce_cash_advance_requisition
  BEFORE INSERT OR UPDATE ON public.cash_advance_requisitions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_cash_advance_requisition_write();

CREATE OR REPLACE FUNCTION public.approve_cash_advance_requisition(
  p_requisition_id uuid,
  p_action text,
  p_cheque_no text DEFAULT '',
  p_approved_amount_inr numeric DEFAULT NULL,
  p_review_remarks text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_req record;
  v_prev_drawal record;
  v_act text := upper(trim(COALESCE(p_action, '')));
  v_chq text := trim(COALESCE(p_cheque_no, ''));
  v_rem text := trim(COALESCE(p_review_remarks, ''));
  v_amt numeric(10,2);
  v_pool numeric(10,2);
  v_petty numeric(10,2);
  v_labour numeric(10,2);
  v_spent numeric(10,2);
  v_corrob numeric(10,2);
  v_carry numeric(10,2);
  v_new_code text;
  v_new_drawal public.cash_advance_drawals%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized: clear security gates before reviewing cash advance requisitions.';
  END IF;

  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active
    INTO v_prof
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;

  IF NOT FOUND OR NOT v_prof.is_active OR NOT (public.my_active_roles() && ARRAY['ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Accounts, Agency Head, or Administrator can approve or reject Cash Advance cheque requisitions.';
  END IF;

  IF v_act NOT IN ('APPROVE', 'REJECT') THEN
    RAISE EXCEPTION 'Action must be APPROVE or REJECT.';
  END IF;

  SELECT * INTO v_req
    FROM public.cash_advance_requisitions r
    WHERE r.requisition_id = p_requisition_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cash Advance requisition not found.';
  END IF;
  IF v_req.status <> 'PENDING_ACCOUNTS' THEN
    RAISE EXCEPTION 'Cash Advance requisition is already processed (%).', v_req.status;
  END IF;
  IF v_req.requested_by = v_uid AND NOT ('SUPERADMIN' = ANY(public.my_active_roles())) THEN
    RAISE EXCEPTION 'Maker-Checker Violation: Requisitioner cannot approve or reject their own Cash Advance cheque request.';
  END IF;

  PERFORM set_config('app.cash_advance_rpc', '1', true);
  BEGIN
    IF v_act = 'REJECT' THEN
      IF length(v_rem) < 5 THEN
        RAISE EXCEPTION 'Provide rejection remarks (>= 5 chars) for audit trail.';
      END IF;
      UPDATE public.cash_advance_requisitions
         SET status = 'REJECTED',
             reviewed_by = v_uid,
             reviewed_by_name = v_prof.full_name,
             reviewed_by_role = v_prof.role,
             reviewed_at = now(),
             review_remarks = v_rem
       WHERE requisition_id = p_requisition_id;

      PERFORM public.write_audit_entry(
        'CASH_ADVANCE_CHEQUE_REJECTED',
        jsonb_build_object('requisition_id', p_requisition_id, 'remarks', v_rem),
        'rpc-cash-advance'
      );
      PERFORM set_config('app.cash_advance_rpc', '0', true);
      RETURN jsonb_build_object('requisition_id', p_requisition_id, 'status', 'REJECTED');
    END IF;

    IF NOT (v_chq ~ '^[A-Za-z0-9/_-]{4,40}$') THEN
      RAISE EXCEPTION 'Enter a valid new Cheque No / Bank Instrument Reference (4-40 chars).';
    END IF;
    v_amt := ROUND(COALESCE(p_approved_amount_inr, v_req.requested_amount_inr), 2);
    IF v_amt <= 0 OR v_amt > 100000 THEN
      RAISE EXCEPTION 'Approved cheque amount must be between ₹1 and ₹1,00,000.';
    END IF;

    SELECT * INTO v_prev_drawal
      FROM public.cash_advance_drawals d
      WHERE d.drawal_id = v_req.previous_drawal_id
      FOR UPDATE;
    IF NOT FOUND OR v_prev_drawal.status <> 'ACTIVE' THEN
      RAISE EXCEPTION 'Linked previous Cash Advance drawal is no longer ACTIVE.';
    END IF;

    v_pool := ROUND(v_prev_drawal.amount_inr + COALESCE(v_prev_drawal.opening_carry_forward_inr, 0), 2);
    SELECT COALESCE(SUM(e.amount_inr), 0) INTO v_petty
      FROM public.agency_expenses e
      WHERE e.advance_drawal_id = v_prev_drawal.drawal_id AND e.paid_from_cash_advance = true AND e.status <> 'REJECTED';
    SELECT COALESCE(SUM(g.labour_charges_inr), 0) INTO v_labour
      FROM public.godown_stock_entries g
      WHERE g.labour_advance_drawal_id = v_prev_drawal.drawal_id AND g.labour_paid_from_advance = true;

    v_spent := ROUND(v_petty + v_labour, 2);
    v_corrob := ROUND(v_pool - v_spent, 2);
    v_carry := GREATEST(0, v_corrob);

    UPDATE public.cash_advance_drawals
       SET status = 'CLOSED',
           closing_balance_inr = v_corrob,
           closed_at = now()
     WHERE drawal_id = v_prev_drawal.drawal_id;

    v_new_code := 'ADV-' || to_char(public.ist_today(), 'YYYYMMDD') || '-' || upper(substr(gen_random_uuid()::text, 1, 6));
    INSERT INTO public.cash_advance_drawals (
      drawal_code, drawal_date, cheque_no, bank_ref, amount_inr, opening_carry_forward_inr,
      total_available_inr, holder_user_id, holder_name, issued_by, issued_by_name, issued_by_role,
      status, remarks
    ) VALUES (
      v_new_code, public.ist_today(), v_chq, v_rem, v_amt, v_carry,
      ROUND(v_amt + v_carry, 2), v_req.requested_by, v_req.requested_by_name, v_uid, v_prof.full_name, v_prof.role,
      'ACTIVE', COALESCE(NULLIF(v_rem, ''), v_req.purpose_remarks)
    )
    RETURNING * INTO v_new_drawal;

    UPDATE public.cash_advance_requisitions
       SET status = 'APPROVED_CHEQUE_ISSUED',
           reviewed_by = v_uid,
           reviewed_by_name = v_prof.full_name,
           reviewed_by_role = v_prof.role,
           reviewed_at = now(),
           review_remarks = v_rem,
           new_cheque_no = v_chq,
           new_drawal_id = v_new_drawal.drawal_id
     WHERE requisition_id = p_requisition_id;

    PERFORM public.write_audit_entry(
      'CASH_ADVANCE_CHEQUE_APPROVED',
      jsonb_build_object(
        'requisition_id', p_requisition_id,
        'prev_drawal_id', v_prev_drawal.drawal_id,
        'prev_closing_balance_inr', v_corrob,
        'new_drawal_id', v_new_drawal.drawal_id,
        'new_cheque_no', v_chq,
        'approved_amount_inr', v_amt
      ),
      'rpc-cash-advance'
    );
    PERFORM set_config('app.cash_advance_rpc', '0', true);
    RETURN jsonb_build_object(
      'requisition_id', p_requisition_id,
      'status', 'APPROVED_CHEQUE_ISSUED',
      'new_drawal_id', v_new_drawal.drawal_id,
      'new_cheque_no', v_chq,
      'closing_balance_inr', v_corrob,
      'total_available_inr', v_new_drawal.total_available_inr
    );
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.cash_advance_rpc', '0', true);
    RAISE;
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_cash_advance_requisition(uuid, text, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_cash_advance_requisition(uuid, text, text, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.enforce_agency_print_format_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_is_approver boolean := false;
  v_is_expiry_rpc boolean := false;
  v_exp_cutoff timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  v_is_expiry_rpc := (TG_OP = 'UPDATE' AND NEW.approval_status = 'EXPIRED' AND COALESCE(current_setting('app.pf_expiry_rpc', true), '0') = '1');
  IF NOT v_is_expiry_rpc AND (NOT public.has_cleared_login_gates() OR public.is_executive_viewer()) THEN
    RAISE EXCEPTION 'Complete login gates on an authorized operational account before editing print formats.';
  END IF;

  SELECT sp.full_name, sp.role, sp.is_active
    INTO v_prof
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;

  IF NOT v_is_expiry_rpc AND (NOT FOUND OR NOT v_prof.is_active OR NOT (public.my_active_roles() && ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN'])) THEN
    RAISE EXCEPTION 'Only Supervisor, Manager, Accounts, or Agency Head may edit print formats.';
  END IF;

  v_is_approver := NOT v_is_expiry_rpc AND (public.my_active_roles() && ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER']);

  NEW.format_title := left(trim(COALESCE(NEW.format_title, '')), 160);
  NEW.form_code := left(trim(COALESCE(NEW.form_code, '')), 80);
  NEW.header_line_1 := left(trim(COALESCE(NEW.header_line_1, '')), 200);
  NEW.header_line_2 := left(trim(COALESCE(NEW.header_line_2, '')), 220);
  NEW.subject_prefix := left(trim(COALESCE(NEW.subject_prefix, '')), 200);
  NEW.authority_clause := left(trim(COALESCE(NEW.authority_clause, '')), 800);
  NEW.body_notes_format := left(trim(COALESCE(NEW.body_notes_format, '')), 2500);
  NEW.signatory_1_label := left(trim(COALESCE(NEW.signatory_1_label, '')), 120);
  NEW.signatory_2_label := left(trim(COALESCE(NEW.signatory_2_label, '')), 120);
  NEW.signatory_3_label := left(trim(COALESCE(NEW.signatory_3_label, '')), 120);
  NEW.signatory_4_label := left(trim(COALESCE(NEW.signatory_4_label, '')), 120);
  NEW.footer_note := left(trim(COALESCE(NEW.footer_note, '')), 400);
  NEW.extraction_source := left(trim(COALESCE(NEW.extraction_source, 'MANUAL')), 60);
  NEW.approval_remarks := left(trim(COALESCE(NEW.approval_remarks, '')), 300);

  IF NEW.sample_photo_data_url IS NOT NULL AND (
    length(NEW.sample_photo_data_url) > 5500000
    OR NEW.sample_photo_data_url !~* '^data:image/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$'
  ) THEN
    RAISE EXCEPTION 'Sample format image must be a valid JPEG, PNG, or WebP data URI.';
  END IF;

  IF jsonb_typeof(COALESCE(NEW.table_columns, '[]'::jsonb)) <> 'array' OR jsonb_array_length(COALESCE(NEW.table_columns, '[]'::jsonb)) > 12 THEN
    RAISE EXCEPTION 'table_columns must be a JSON array with at most 12 column headers.';
  END IF;

  -- Terminal states (EXPIRED / REJECTED) cannot approve stale drafts without a fresh submission; approvers may save/reset clean new fields
  IF TG_OP = 'UPDATE' AND OLD.approval_status IN ('EXPIRED', 'REJECTED')
     AND (NOT v_is_approver OR OLD.draft_payload IS NOT NULL)
     AND COALESCE(NEW.approval_status, 'PENDING_MANAGER_APPROVAL') NOT IN ('DRAFT', 'PENDING_MANAGER_APPROVAL') THEN
    RAISE EXCEPTION 'Expired or rejected format requests must be freshly submitted before Supervisor/Manager approval.';
  END IF;

  -- Auto-expiry transition when a pending/draft format request exceeds 2 days unapproved
  IF TG_OP = 'UPDATE' AND NEW.approval_status = 'EXPIRED' THEN
    v_exp_cutoff := COALESCE(OLD.expires_at, OLD.submitted_at + interval '2 days');
    IF OLD.approval_status NOT IN ('DRAFT', 'PENDING_MANAGER_APPROVAL') OR v_exp_cutoff IS NULL OR (v_exp_cutoff > now() AND COALESCE(current_setting('app.pf_expiry_rpc', true), '0') <> '1') THEN
      RAISE EXCEPTION 'Format request can only expire after 2 days without Supervisor/Manager approval.';
    END IF;
    NEW.format_title := OLD.format_title;
    NEW.form_code := OLD.form_code;
    NEW.header_line_1 := OLD.header_line_1;
    NEW.header_line_2 := OLD.header_line_2;
    NEW.subject_prefix := OLD.subject_prefix;
    NEW.authority_clause := OLD.authority_clause;
    NEW.table_columns := OLD.table_columns;
    NEW.body_notes_format := OLD.body_notes_format;
    NEW.signatory_1_label := OLD.signatory_1_label;
    NEW.signatory_2_label := OLD.signatory_2_label;
    NEW.signatory_3_label := OLD.signatory_3_label;
    NEW.signatory_4_label := OLD.signatory_4_label;
    NEW.footer_note := OLD.footer_note;
    NEW.sample_photo_data_url := OLD.sample_photo_data_url;
    NEW.extraction_source := OLD.extraction_source;
    NEW.template_version := OLD.template_version;
    NEW.submitted_by := OLD.submitted_by;
    NEW.submitted_by_name := OLD.submitted_by_name;
    NEW.submitted_by_role := OLD.submitted_by_role;
    NEW.submitted_at := OLD.submitted_at;
    NEW.approved_by := OLD.approved_by;
    NEW.approved_by_name := OLD.approved_by_name;
    NEW.approved_by_role := OLD.approved_by_role;
    NEW.approved_at := OLD.approved_at;
    NEW.draft_payload := NULL;
    NEW.expires_at := v_exp_cutoff;
    NEW.approval_history := COALESCE(OLD.approval_history, '[]'::jsonb) || jsonb_build_array(
      jsonb_build_object(
        'version', OLD.template_version,
        'action', 'EXPIRED',
        'by_name', 'System Auto-Expiry (2 Days)',
        'by_role', 'SYSTEM',
        'at', now(),
        'remarks', 'Unapproved format request expired automatically after 2 days.'
      )
    );
  -- Drafts & pending submissions (including by an approver staging a draft): never overwrite live template until APPROVED
  ELSIF COALESCE(NEW.approval_status, 'PENDING_MANAGER_APPROVAL') IN ('DRAFT', 'PENDING_MANAGER_APPROVAL') THEN
    NEW.approval_status := COALESCE(NULLIF(NEW.approval_status, ''), 'PENDING_MANAGER_APPROVAL');
    NEW.submitted_by := v_uid;
    NEW.submitted_by_name := v_prof.full_name;
    NEW.submitted_by_role := v_prof.role;
    NEW.submitted_at := now();
    NEW.expires_at := now() + interval '2 days';
    IF TG_OP = 'UPDATE' THEN
      NEW.format_title := OLD.format_title;
      NEW.form_code := OLD.form_code;
      NEW.header_line_1 := OLD.header_line_1;
      NEW.header_line_2 := OLD.header_line_2;
      NEW.subject_prefix := OLD.subject_prefix;
      NEW.authority_clause := OLD.authority_clause;
      NEW.table_columns := OLD.table_columns;
      NEW.body_notes_format := OLD.body_notes_format;
      NEW.signatory_1_label := OLD.signatory_1_label;
      NEW.signatory_2_label := OLD.signatory_2_label;
      NEW.signatory_3_label := OLD.signatory_3_label;
      NEW.signatory_4_label := OLD.signatory_4_label;
      NEW.footer_note := OLD.footer_note;
      NEW.sample_photo_data_url := OLD.sample_photo_data_url;
      NEW.extraction_source := OLD.extraction_source;
      NEW.template_version := OLD.template_version;
      NEW.approved_by := OLD.approved_by;
      NEW.approved_by_name := OLD.approved_by_name;
      NEW.approved_by_role := OLD.approved_by_role;
      NEW.approved_at := OLD.approved_at;
      NEW.approval_history := OLD.approval_history;
    ELSE
      NEW.template_version := 0;
      NEW.approved_by := NULL;
      NEW.approved_by_name := NULL;
      NEW.approved_by_role := NULL;
      NEW.approved_at := NULL;
      NEW.approval_history := '[]'::jsonb;
    END IF;
  ELSIF NOT v_is_approver THEN
    RAISE EXCEPTION 'Supervisor or Manager approval is mandatory before activating, returning, or rejecting a print format.';
  ELSIF COALESCE(NEW.approval_status, 'APPROVED') = 'APPROVED' THEN
    IF TG_OP = 'UPDATE' AND OLD.approval_status = 'PENDING_MANAGER_APPROVAL' THEN
      v_exp_cutoff := COALESCE(OLD.expires_at, OLD.submitted_at + interval '2 days');
      IF v_exp_cutoff IS NOT NULL AND v_exp_cutoff <= now() THEN
        RAISE EXCEPTION 'Format approval request expired after 2 days without Supervisor/Manager approval. Submit a fresh request.';
      END IF;
    END IF;
    IF TG_OP = 'UPDATE' THEN
      NEW.template_version := GREATEST(1, COALESCE(OLD.template_version, 0) + 1);
      NEW.submitted_by := COALESCE(OLD.submitted_by, v_uid);
      NEW.submitted_by_name := COALESCE(OLD.submitted_by_name, v_prof.full_name);
      NEW.submitted_by_role := COALESCE(OLD.submitted_by_role, v_prof.role);
      NEW.submitted_at := COALESCE(OLD.submitted_at, now());
      NEW.approval_history := COALESCE(OLD.approval_history, '[]'::jsonb) || jsonb_build_array(
        jsonb_build_object(
          'version', NEW.template_version,
          'action', 'APPROVED',
          'by_name', v_prof.full_name,
          'by_role', v_prof.role,
          'at', now(),
          'remarks', NEW.approval_remarks
        )
      );
    ELSE
      NEW.template_version := GREATEST(1, COALESCE(NEW.template_version, 1));
    END IF;
    NEW.approved_by := v_uid;
    NEW.approved_by_name := v_prof.full_name;
    NEW.approved_by_role := v_prof.role;
    NEW.approved_at := now();
    NEW.expires_at := NULL;
    NEW.draft_payload := NULL;
  ELSIF NEW.approval_status IN ('RETURNED', 'REJECTED') THEN
    IF TG_OP <> 'UPDATE' OR OLD.approval_status <> 'PENDING_MANAGER_APPROVAL' THEN
      RAISE EXCEPTION 'Only pending format requests awaiting Supervisor/Manager review can be returned or rejected.';
    END IF;
    IF length(NEW.approval_remarks) < 4 THEN
      RAISE EXCEPTION 'Enter brief remarks (>= 4 chars) when returning or rejecting a print format.';
    END IF;
    NEW.expires_at := NULL;
    IF TG_OP = 'UPDATE' THEN
      NEW.format_title := OLD.format_title;
      NEW.form_code := OLD.form_code;
      NEW.header_line_1 := OLD.header_line_1;
      NEW.header_line_2 := OLD.header_line_2;
      NEW.subject_prefix := OLD.subject_prefix;
      NEW.authority_clause := OLD.authority_clause;
      NEW.table_columns := OLD.table_columns;
      NEW.body_notes_format := OLD.body_notes_format;
      NEW.signatory_1_label := OLD.signatory_1_label;
      NEW.signatory_2_label := OLD.signatory_2_label;
      NEW.signatory_3_label := OLD.signatory_3_label;
      NEW.signatory_4_label := OLD.signatory_4_label;
      NEW.footer_note := OLD.footer_note;
      NEW.sample_photo_data_url := OLD.sample_photo_data_url;
      NEW.extraction_source := OLD.extraction_source;
      NEW.template_version := OLD.template_version;
      NEW.submitted_by := OLD.submitted_by;
      NEW.submitted_by_name := OLD.submitted_by_name;
      NEW.submitted_by_role := OLD.submitted_by_role;
      NEW.submitted_at := OLD.submitted_at;
      NEW.approved_by := OLD.approved_by;
      NEW.approved_by_name := OLD.approved_by_name;
      NEW.approved_by_role := OLD.approved_by_role;
      NEW.approved_at := OLD.approved_at;
      NEW.draft_payload := CASE WHEN NEW.approval_status = 'REJECTED' THEN NULL ELSE COALESCE(NEW.draft_payload, OLD.draft_payload) END;
      NEW.approval_history := COALESCE(OLD.approval_history, '[]'::jsonb) || jsonb_build_array(
        jsonb_build_object(
          'version', OLD.template_version,
          'action', NEW.approval_status,
          'by_name', v_prof.full_name,
          'by_role', v_prof.role,
          'at', now(),
          'remarks', NEW.approval_remarks
        )
      );
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported print format approval status.';
  END IF;

  NEW.updated_by := v_uid;
  NEW.updated_by_name := v_prof.full_name;
  NEW.updated_by_role := v_prof.role;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.expire_stale_print_format_requests()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_cnt integer := 0;
  v_keys text[] := ARRAY[]::text[];
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RETURN 0;
  END IF;
  SELECT sp.full_name, sp.mobile_no, sp.role INTO v_prof
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid AND sp.is_active = true;
  PERFORM set_config('app.pf_expiry_rpc', '1', true);
  WITH expired_rows AS (
    UPDATE public.agency_print_formats
       SET approval_status = 'EXPIRED',
           draft_payload = NULL
     WHERE approval_status IN ('DRAFT', 'PENDING_MANAGER_APPROVAL')
       AND COALESCE(expires_at, submitted_at + interval '2 days') <= now()
    RETURNING format_key
  )
  SELECT COALESCE(array_agg(format_key), ARRAY[]::text[]) INTO v_keys FROM expired_rows;
  PERFORM set_config('app.pf_expiry_rpc', '0', true);
  v_cnt := COALESCE(array_length(v_keys, 1), 0);
  IF v_cnt > 0 THEN
    INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
    VALUES (
      v_uid,
      COALESCE(v_prof.full_name, 'System'),
      COALESCE(v_prof.mobile_no, '0000000000'),
      COALESCE(v_prof.role, 'SYSTEM'),
      'PRINT_FORMAT_EXPIRED',
      jsonb_build_object('expired_count', v_cnt, 'format_keys', to_jsonb(v_keys)),
      'rpc'
    );
  END IF;
  RETURN v_cnt;
END;
$$;
REVOKE ALL ON FUNCTION public.expire_stale_print_format_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.expire_stale_print_format_requests() TO authenticated;

DROP TRIGGER IF EXISTS trg_enforce_agency_print_format ON public.agency_print_formats;
CREATE TRIGGER trg_enforce_agency_print_format
  BEFORE INSERT OR UPDATE ON public.agency_print_formats
  FOR EACH ROW EXECUTE FUNCTION public.enforce_agency_print_format_write();

-- -----------------------------------------------------------------------------
-- 18. ENABLE ROW-LEVEL SECURITY (RLS) ON EVERY TABLE
-- -----------------------------------------------------------------------------
ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_compliance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_vehicle_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_sales_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_repairs_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.godown_stock_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eod_stock_signoffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.godown_safety_checklists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_compliance_docs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fire_safety_equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fire_section_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_safety_trainings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaints_1906_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_training_certs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operational_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.head_directives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delegated_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.directive_task_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_doc_filings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evening_outcampus_pending ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_training_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manager_daily_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sup_office_pre_auths ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.critical_data_mismatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_attendance_register ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_attendance_signoffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iocl_audit_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_improvement_ideas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_advance_drawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_advance_requisitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agency_print_formats ENABLE ROW LEVEL SECURITY;

-- STAFF PROFILES RLS: Strict Rank + Stealth Superadmin Isolation
DROP POLICY IF EXISTS staff_select_policy ON public.staff_profiles;
CREATE POLICY staff_select_policy ON public.staff_profiles FOR SELECT TO authenticated
USING (
  user_id = auth.uid()
  OR (
    public.is_active_staff() AND (
      public.is_superadmin()
      OR (public.is_executive_viewer() AND role <> 'SUPERADMIN')
      OR (public.my_role_rank() = 1 AND role_rank >= 1)
      OR (public.my_role_rank() = 2 AND role_rank >= 2)
      OR (public.my_role_rank() = 3 AND role_rank = 3)
    )
  )
);

DROP POLICY IF EXISTS staff_insert_policy ON public.staff_profiles;
CREATE POLICY staff_insert_policy ON public.staff_profiles FOR INSERT TO authenticated
WITH CHECK (public.is_superadmin());

DROP POLICY IF EXISTS staff_update_policy ON public.staff_profiles;
CREATE POLICY staff_update_policy ON public.staff_profiles FOR UPDATE TO authenticated
USING (
  public.is_active_staff() AND (
    public.is_superadmin()
    OR user_id = auth.uid()
    OR (
      NOT public.is_executive_viewer() AND (
        (public.my_role_rank() = 1 AND role_rank >= 2 AND NOT is_app_owner)
        OR (public.my_role_rank() = 2 AND role_rank = 3 AND NOT is_app_owner)
        OR (
          public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
          AND role_rank = 3
          AND NOT is_app_owner
          AND COALESCE(assigned_roles, ARRAY[role]) <@ ARRAY['GODOWN_KEEPER', 'BILLING_CLERK', 'ACCOUNTS', 'DRIVER', 'CO_DRIVER', 'MECHANIC']
        )
      )
    )
  )
)
WITH CHECK (
  public.is_active_staff() AND (
    public.is_superadmin()
    OR user_id = auth.uid()
    OR (
      NOT public.is_executive_viewer() AND (
        (public.my_role_rank() = 1 AND role_rank >= 2 AND NOT is_app_owner)
        OR (public.my_role_rank() = 2 AND role_rank = 3 AND NOT is_app_owner)
        OR (
          public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
          AND role_rank = 3
          AND NOT is_app_owner
          AND COALESCE(assigned_roles, ARRAY[role]) <@ ARRAY['GODOWN_KEEPER', 'BILLING_CLERK', 'ACCOUNTS', 'DRIVER', 'CO_DRIVER', 'MECHANIC']
        )
      )
    )
  )
);

-- AUDIT LOGS RLS: Append-Only, Stealth Scoped (including SYSTEM actor metadata filtering)
DROP POLICY IF EXISTS audit_select_policy ON public.login_audit_logs;
CREATE POLICY audit_select_policy ON public.login_audit_logs FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.is_superadmin()
    OR (
      public.is_executive_viewer()
      AND role <> 'SUPERADMIN'
      AND NOT (
        role = 'SYSTEM' AND (
          metadata_json->>'role' = 'SUPERADMIN'
          OR (metadata_json->>'role' IS NULL AND metadata_json->>'role_rank' = '0')
        )
      )
    )
    OR (
      public.my_role_rank() = 1
      AND role <> 'SUPERADMIN'
      AND NOT (
        role = 'SYSTEM' AND (
          metadata_json->>'role' IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR')
          OR metadata_json->>'role_rank' = '0'
        )
      )
    )
    OR (
      public.my_role_rank() = 2
      AND role NOT IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR')
      AND NOT (
        role = 'SYSTEM' AND (
          metadata_json->>'role' IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR')
          OR metadata_json->>'role_rank' = '0'
        )
      )
    )
  )
);

DROP POLICY IF EXISTS audit_insert_policy ON public.login_audit_logs;
CREATE POLICY audit_insert_policy ON public.login_audit_logs FOR INSERT TO authenticated
WITH CHECK (public.is_active_staff() AND user_id = auth.uid());

-- VEHICLE COMPLIANCE RLS (No DELETE)
DROP POLICY IF EXISTS vehicle_select_policy ON public.vehicle_compliance;
CREATE POLICY vehicle_select_policy ON public.vehicle_compliance FOR SELECT TO authenticated
USING (public.has_cleared_login_gates());

DROP POLICY IF EXISTS vehicle_write_policy ON public.vehicle_compliance;
DROP POLICY IF EXISTS vehicle_insert_policy ON public.vehicle_compliance;
DROP POLICY IF EXISTS vehicle_update_policy ON public.vehicle_compliance;
CREATE POLICY vehicle_insert_policy ON public.vehicle_compliance FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

CREATE POLICY vehicle_update_policy ON public.vehicle_compliance FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

-- TRIPS RLS (Maker-Checker, Exec Read, No ACCOUNTS write, Multi-Role aware)
DROP POLICY IF EXISTS trips_select_policy ON public.driver_vehicle_logs;
CREATE POLICY trips_select_policy ON public.driver_vehicle_logs FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.my_role_rank() <= 2
    OR public.is_executive_viewer()
    OR public.has_any_role(ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'BILLING_CLERK', 'ACCOUNTS'])
    OR driver_id = auth.uid()
    OR co_driver_id = auth.uid()
  )
);

DROP POLICY IF EXISTS trips_insert_policy ON public.driver_vehicle_logs;
CREATE POLICY trips_insert_policy ON public.driver_vehicle_logs FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2
    OR public.has_any_role(ARRAY['BILLING_CLERK', 'GODOWN_KEEPER', 'SHIFT_SUPERVISOR'])
  )
);

DROP POLICY IF EXISTS trips_update_policy ON public.driver_vehicle_logs;
CREATE POLICY trips_update_policy ON public.driver_vehicle_logs FOR UPDATE TO authenticated
USING (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2
    OR public.has_any_role(ARRAY['BILLING_CLERK', 'GODOWN_KEEPER', 'SHIFT_SUPERVISOR'])
    OR (public.has_any_role(ARRAY['DRIVER', 'CO_DRIVER']) AND (driver_id = auth.uid() OR co_driver_id = auth.uid()))
  )
)
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2
    OR public.has_any_role(ARRAY['BILLING_CLERK', 'GODOWN_KEEPER', 'SHIFT_SUPERVISOR'])
    OR (public.has_any_role(ARRAY['DRIVER', 'CO_DRIVER']) AND (driver_id = auth.uid() OR co_driver_id = auth.uid()))
  )
);

-- DAILY SALES SUMMARIES RLS
DROP POLICY IF EXISTS dss_select_policy ON public.daily_sales_summaries;
CREATE POLICY dss_select_policy ON public.daily_sales_summaries FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.my_role_rank() <= 2
    OR public.is_executive_viewer()
    OR public.has_any_role(ARRAY['BILLING_CLERK', 'ACCOUNTS', 'SHIFT_SUPERVISOR'])
  )
);

DROP POLICY IF EXISTS dss_insert_policy ON public.daily_sales_summaries;
CREATE POLICY dss_insert_policy ON public.daily_sales_summaries FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['BILLING_CLERK'])
  )
);

DROP POLICY IF EXISTS dss_update_policy ON public.daily_sales_summaries;
CREATE POLICY dss_update_policy ON public.daily_sales_summaries FOR UPDATE TO authenticated
USING (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['BILLING_CLERK', 'ACCOUNTS'])
  )
)
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['BILLING_CLERK', 'ACCOUNTS'])
  )
);

-- REPAIRS RLS
DROP POLICY IF EXISTS repairs_select_policy ON public.vehicle_repairs_log;
CREATE POLICY repairs_select_policy ON public.vehicle_repairs_log FOR SELECT TO authenticated
USING (public.has_cleared_login_gates());

DROP POLICY IF EXISTS repairs_insert_policy ON public.vehicle_repairs_log;
CREATE POLICY repairs_insert_policy ON public.vehicle_repairs_log FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['DRIVER', 'CO_DRIVER', 'MECHANIC'])
  )
);

DROP POLICY IF EXISTS repairs_update_policy ON public.vehicle_repairs_log;
CREATE POLICY repairs_update_policy ON public.vehicle_repairs_log FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

-- GODOWN STOCK & EOD SIGNOFFS RLS
DROP POLICY IF EXISTS stock_select_policy ON public.godown_stock_entries;
CREATE POLICY stock_select_policy ON public.godown_stock_entries FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.my_role_rank() <= 2
    OR public.is_executive_viewer()
    OR public.has_any_role(ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'ACCOUNTS', 'BILLING_CLERK'])
  )
);

DROP POLICY IF EXISTS stock_insert_policy ON public.godown_stock_entries;
CREATE POLICY stock_insert_policy ON public.godown_stock_entries FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR'])
  )
);

DROP POLICY IF EXISTS stock_update_policy ON public.godown_stock_entries;
CREATE POLICY stock_update_policy ON public.godown_stock_entries FOR UPDATE TO authenticated
USING (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'ACCOUNTS'])
  )
)
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'ACCOUNTS'])
  )
);

DROP POLICY IF EXISTS eod_select_policy ON public.eod_stock_signoffs;
CREATE POLICY eod_select_policy ON public.eod_stock_signoffs FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.my_role_rank() <= 2
    OR public.is_executive_viewer()
    OR public.has_any_role(ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'ACCOUNTS'])
  )
);

DROP POLICY IF EXISTS eod_insert_policy ON public.eod_stock_signoffs;
CREATE POLICY eod_insert_policy ON public.eod_stock_signoffs FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

DROP POLICY IF EXISTS eod_update_policy ON public.eod_stock_signoffs;
CREATE POLICY eod_update_policy ON public.eod_stock_signoffs FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 1)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 1);

-- STAGGERED GODOWN SAFETY CHECKLISTS
DROP POLICY IF EXISTS chk_select_policy ON public.godown_safety_checklists;
CREATE POLICY chk_select_policy ON public.godown_safety_checklists FOR SELECT TO authenticated
USING (public.has_cleared_login_gates());

DROP POLICY IF EXISTS chk_insert_policy ON public.godown_safety_checklists;
CREATE POLICY chk_insert_policy ON public.godown_safety_checklists FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR'])
  )
);

DROP POLICY IF EXISTS chk_update_policy ON public.godown_safety_checklists;
CREATE POLICY chk_update_policy ON public.godown_safety_checklists FOR UPDATE TO authenticated
USING (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
  )
)
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
  )
);

-- COMPLIANCE DOCS, FIRE SAFETY, CUSTOMER TRAININGS, 1906 COMPLAINTS, STAFF CERTS (No DELETE / FOR ALL)
DROP POLICY IF EXISTS compliance_read_all ON public.agency_compliance_docs;
DROP POLICY IF EXISTS compliance_write_mgr ON public.agency_compliance_docs;
DROP POLICY IF EXISTS compliance_insert_mgr ON public.agency_compliance_docs;
DROP POLICY IF EXISTS compliance_update_mgr ON public.agency_compliance_docs;
CREATE POLICY compliance_read_all ON public.agency_compliance_docs FOR SELECT TO authenticated USING (public.has_cleared_login_gates());
CREATE POLICY compliance_insert_mgr ON public.agency_compliance_docs FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);
CREATE POLICY compliance_update_mgr ON public.agency_compliance_docs FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

DROP POLICY IF EXISTS fire_equip_read_all ON public.fire_safety_equipment;
DROP POLICY IF EXISTS fire_equip_write_mgr ON public.fire_safety_equipment;
DROP POLICY IF EXISTS fire_equip_insert_mgr ON public.fire_safety_equipment;
DROP POLICY IF EXISTS fire_equip_update_mgr ON public.fire_safety_equipment;
CREATE POLICY fire_equip_read_all ON public.fire_safety_equipment FOR SELECT TO authenticated USING (public.has_cleared_login_gates());
CREATE POLICY fire_equip_insert_mgr ON public.fire_safety_equipment FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);
CREATE POLICY fire_equip_update_mgr ON public.fire_safety_equipment FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

DROP POLICY IF EXISTS fire_audit_read_all ON public.fire_section_audits;
DROP POLICY IF EXISTS fire_audit_write_mgr ON public.fire_section_audits;
DROP POLICY IF EXISTS fire_audit_insert_mgr ON public.fire_section_audits;
DROP POLICY IF EXISTS fire_audit_update_mgr ON public.fire_section_audits;
CREATE POLICY fire_audit_read_all ON public.fire_section_audits FOR SELECT TO authenticated USING (public.has_cleared_login_gates());
CREATE POLICY fire_audit_insert_mgr ON public.fire_section_audits FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);
CREATE POLICY fire_audit_update_mgr ON public.fire_section_audits FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

DROP POLICY IF EXISTS training_read_all ON public.customer_safety_trainings;
DROP POLICY IF EXISTS training_write_mgr ON public.customer_safety_trainings;
DROP POLICY IF EXISTS training_insert_mgr ON public.customer_safety_trainings;
DROP POLICY IF EXISTS training_update_mgr ON public.customer_safety_trainings;
CREATE POLICY training_read_all ON public.customer_safety_trainings FOR SELECT TO authenticated USING (public.has_cleared_login_gates());
CREATE POLICY training_insert_mgr ON public.customer_safety_trainings FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);
CREATE POLICY training_update_mgr ON public.customer_safety_trainings FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

DROP POLICY IF EXISTS complaints_read_all ON public.complaints_1906_log;
DROP POLICY IF EXISTS complaints_write_staff ON public.complaints_1906_log;
DROP POLICY IF EXISTS complaints_insert_staff ON public.complaints_1906_log;
DROP POLICY IF EXISTS complaints_update_staff ON public.complaints_1906_log;
CREATE POLICY complaints_read_all ON public.complaints_1906_log FOR SELECT TO authenticated USING (public.has_cleared_login_gates());
CREATE POLICY complaints_insert_staff ON public.complaints_1906_log FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['MECHANIC', 'BILLING_CLERK'])
  )
);
CREATE POLICY complaints_update_staff ON public.complaints_1906_log FOR UPDATE TO authenticated
USING (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['MECHANIC', 'BILLING_CLERK'])
  )
)
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['MECHANIC', 'BILLING_CLERK'])
  )
);

DROP POLICY IF EXISTS certs_read_policy ON public.staff_training_certs;
DROP POLICY IF EXISTS certs_write_mgr ON public.staff_training_certs;
DROP POLICY IF EXISTS certs_insert_mgr ON public.staff_training_certs;
DROP POLICY IF EXISTS certs_update_mgr ON public.staff_training_certs;
CREATE POLICY certs_read_policy ON public.staff_training_certs FOR SELECT TO authenticated
USING (public.has_cleared_login_gates() AND (public.my_role_rank() <= 2 OR public.is_executive_viewer() OR user_id = auth.uid()));
CREATE POLICY certs_insert_mgr ON public.staff_training_certs FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);
CREATE POLICY certs_update_mgr ON public.staff_training_certs FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

-- OPERATIONAL ALERTS
DROP POLICY IF EXISTS alerts_select_policy ON public.operational_alerts;
CREATE POLICY alerts_select_policy ON public.operational_alerts FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.my_role_rank() <= 2
    OR public.is_executive_viewer()
    OR (public.my_active_roles() && target_roles)
  )
);

DROP POLICY IF EXISTS alerts_insert_policy ON public.operational_alerts;
CREATE POLICY alerts_insert_policy ON public.operational_alerts FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer());

DROP POLICY IF EXISTS alerts_update_policy ON public.operational_alerts;
CREATE POLICY alerts_update_policy ON public.operational_alerts FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

-- Agency Head DIRECTIVES & DELEGATED TASKS & DIRECTIVE LINKS
DROP POLICY IF EXISTS directives_select_policy ON public.head_directives;
CREATE POLICY directives_select_policy ON public.head_directives FOR SELECT TO authenticated
USING (public.has_cleared_login_gates() AND (public.my_role_rank() <= 2 OR public.is_executive_viewer() OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])));

DROP POLICY IF EXISTS directives_insert_head ON public.head_directives;
CREATE POLICY directives_insert_head ON public.head_directives FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 1);

DROP POLICY IF EXISTS directives_update_policy ON public.head_directives;
CREATE POLICY directives_update_policy ON public.head_directives FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

DROP POLICY IF EXISTS tasks_select_policy ON public.delegated_tasks;
CREATE POLICY tasks_select_policy ON public.delegated_tasks FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.my_role_rank() <= 2
    OR public.is_executive_viewer()
    OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
    OR assigned_to_user_id = auth.uid()
  )
);

DROP POLICY IF EXISTS tasks_insert_policy ON public.delegated_tasks;
CREATE POLICY tasks_insert_policy ON public.delegated_tasks FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

DROP POLICY IF EXISTS tasks_update_policy ON public.delegated_tasks;
CREATE POLICY tasks_update_policy ON public.delegated_tasks FOR UPDATE TO authenticated
USING (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2
    OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
    OR assigned_to_user_id = auth.uid()
  )
)
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2
    OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
    OR assigned_to_user_id = auth.uid()
  )
);

DROP POLICY IF EXISTS dtl_select_mgr_head ON public.directive_task_links;
CREATE POLICY dtl_select_mgr_head ON public.directive_task_links FOR SELECT TO authenticated
USING (public.has_cleared_login_gates() AND (public.my_role_rank() <= 2 OR public.is_executive_viewer()));

DROP POLICY IF EXISTS dtl_insert_mgr_head ON public.directive_task_links;
CREATE POLICY dtl_insert_mgr_head ON public.directive_task_links FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2 AND created_by = auth.uid());

-- Agency Head CONFIG & EDITABLE TEMPLATES (Direct edits restricted to Rank <= 1; Manager uses RPCs)
DROP POLICY IF EXISTS cfg_select_all ON public.agency_config;
DROP POLICY IF EXISTS cfg_insert_head ON public.agency_config;
DROP POLICY IF EXISTS cfg_update_policy ON public.agency_config;
CREATE POLICY cfg_select_all ON public.agency_config FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY cfg_insert_head ON public.agency_config FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 1);
CREATE POLICY cfg_update_policy ON public.agency_config FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 1)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 1);

DROP POLICY IF EXISTS tpl_select_all ON public.agency_templates;
DROP POLICY IF EXISTS tpl_insert_head ON public.agency_templates;
DROP POLICY IF EXISTS tpl_update_policy ON public.agency_templates;
CREATE POLICY tpl_select_all ON public.agency_templates FOR SELECT TO authenticated USING (public.is_active_staff());
CREATE POLICY tpl_insert_head ON public.agency_templates FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 1);
CREATE POLICY tpl_update_policy ON public.agency_templates FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 1)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 1);

-- OFFICE FILINGS, OUTCAMPUS, QUIZ, REPORTS, Supervisor PRE-AUTH, MISMATCHES
DROP POLICY IF EXISTS office_filings_read_all ON public.office_doc_filings;
DROP POLICY IF EXISTS office_filings_write_sup ON public.office_doc_filings;
CREATE POLICY office_filings_read_all ON public.office_doc_filings FOR SELECT TO authenticated USING (public.has_cleared_login_gates());
CREATE POLICY office_filings_write_sup ON public.office_doc_filings FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (public.has_any_role(ARRAY['SHIFT_SUPERVISOR']) OR public.my_role_rank() <= 2));

DROP POLICY IF EXISTS outcampus_read_mgr_head ON public.evening_outcampus_pending;
DROP POLICY IF EXISTS outcampus_write_mgr_head ON public.evening_outcampus_pending;
DROP POLICY IF EXISTS outcampus_insert_mgr_head ON public.evening_outcampus_pending;
DROP POLICY IF EXISTS outcampus_update_mgr_head ON public.evening_outcampus_pending;
CREATE POLICY outcampus_read_mgr_head ON public.evening_outcampus_pending FOR SELECT TO authenticated
USING (public.has_cleared_login_gates() AND (public.my_role_rank() <= 2 OR public.is_executive_viewer() OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])));
CREATE POLICY outcampus_insert_mgr_head ON public.evening_outcampus_pending FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);
CREATE POLICY outcampus_update_mgr_head ON public.evening_outcampus_pending FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

DROP POLICY IF EXISTS rta_select_scoped ON public.role_training_attempts;
CREATE POLICY rta_select_scoped ON public.role_training_attempts FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.is_superadmin()
    OR ((public.is_executive_viewer() OR public.my_role_rank() = 1) AND role <> 'SUPERADMIN')
    OR (public.my_role_rank() = 2 AND role_rank >= 2)
    OR (user_id = auth.uid() AND role = ANY(public.my_active_roles()))
  )
);

-- Direct client INSERT dropped; quiz scores are graded & inserted exclusively via submit_role_quiz_attempt() RPC
DROP POLICY IF EXISTS rta_insert_own ON public.role_training_attempts;

DROP POLICY IF EXISTS mdr_select_mgr_head ON public.manager_daily_reports;
CREATE POLICY mdr_select_mgr_head ON public.manager_daily_reports FOR SELECT TO authenticated
USING (public.has_cleared_login_gates() AND (public.my_role_rank() <= 2 OR public.is_executive_viewer()));

DROP POLICY IF EXISTS mdr_insert_mgr_head ON public.manager_daily_reports;
CREATE POLICY mdr_insert_mgr_head ON public.manager_daily_reports FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

DROP POLICY IF EXISTS mdr_update_head ON public.manager_daily_reports;
CREATE POLICY mdr_update_head ON public.manager_daily_reports FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 1)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 1);

DROP POLICY IF EXISTS sup_auth_read_all ON public.sup_office_pre_auths;
DROP POLICY IF EXISTS sup_auth_write ON public.sup_office_pre_auths;
DROP POLICY IF EXISTS sup_auth_insert ON public.sup_office_pre_auths;
DROP POLICY IF EXISTS sup_auth_update ON public.sup_office_pre_auths;
CREATE POLICY sup_auth_read_all ON public.sup_office_pre_auths FOR SELECT TO authenticated USING (public.has_cleared_login_gates());
CREATE POLICY sup_auth_insert ON public.sup_office_pre_auths FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (public.has_any_role(ARRAY['SHIFT_SUPERVISOR']) OR public.my_role_rank() <= 2));
CREATE POLICY sup_auth_update ON public.sup_office_pre_auths FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (public.has_any_role(ARRAY['SHIFT_SUPERVISOR']) OR public.my_role_rank() <= 2))
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (public.has_any_role(ARRAY['SHIFT_SUPERVISOR']) OR public.my_role_rank() <= 2));

DROP POLICY IF EXISTS cm_read_all ON public.critical_data_mismatches;
DROP POLICY IF EXISTS cm_insert_ops ON public.critical_data_mismatches;
DROP POLICY IF EXISTS cm_update_mgr ON public.critical_data_mismatches;
CREATE POLICY cm_read_all ON public.critical_data_mismatches FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.my_role_rank() <= 2
    OR public.is_executive_viewer()
    OR (domain = 'ACCOUNTS' AND public.has_any_role(ARRAY['ACCOUNTS', 'BILLING_CLERK']))
    OR (domain = 'GODOWN' AND public.has_any_role(ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR']))
  )
);
CREATE POLICY cm_insert_ops ON public.critical_data_mismatches FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'ACCOUNTS'])
  )
);
CREATE POLICY cm_update_mgr ON public.critical_data_mismatches FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

-- STAFF ATTENDANCE & MONTHLY SIGNOFFS
DROP POLICY IF EXISTS att_read_scoped ON public.staff_attendance_register;
DROP POLICY IF EXISTS att_write_mgr ON public.staff_attendance_register;
DROP POLICY IF EXISTS att_insert_mgr ON public.staff_attendance_register;
DROP POLICY IF EXISTS att_update_mgr ON public.staff_attendance_register;
CREATE POLICY att_read_scoped ON public.staff_attendance_register FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.my_role_rank() <= 2
    OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
    OR public.is_executive_viewer()
    OR user_id = auth.uid()
  )
);
CREATE POLICY att_insert_mgr ON public.staff_attendance_register FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])));
CREATE POLICY att_update_mgr ON public.staff_attendance_register FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])))
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])));

DROP POLICY IF EXISTS mas_read_scoped ON public.monthly_attendance_signoffs;
DROP POLICY IF EXISTS mas_write_mgr_head ON public.monthly_attendance_signoffs;
DROP POLICY IF EXISTS mas_insert_mgr_head ON public.monthly_attendance_signoffs;
DROP POLICY IF EXISTS mas_update_mgr_head ON public.monthly_attendance_signoffs;
CREATE POLICY mas_read_scoped ON public.monthly_attendance_signoffs FOR SELECT TO authenticated
USING (public.has_cleared_login_gates() AND (public.my_role_rank() <= 2 OR public.is_executive_viewer()));
CREATE POLICY mas_insert_mgr_head ON public.monthly_attendance_signoffs FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);
CREATE POLICY mas_update_mgr_head ON public.monthly_attendance_signoffs FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

-- CREDIT SALES, IOCL AUDITS, APP IMPROVEMENT IDEAS
DROP POLICY IF EXISTS cs_read_all ON public.credit_sales;
DROP POLICY IF EXISTS cs_insert_ops ON public.credit_sales;
DROP POLICY IF EXISTS cs_clear_acct ON public.credit_sales;
CREATE POLICY cs_read_all ON public.credit_sales FOR SELECT TO authenticated USING (public.has_cleared_login_gates());
CREATE POLICY cs_insert_ops ON public.credit_sales FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['BILLING_CLERK', 'ACCOUNTS', 'SHIFT_SUPERVISOR', 'GODOWN_KEEPER'])
  )
);
CREATE POLICY cs_clear_acct ON public.credit_sales FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['ACCOUNTS'])))
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['ACCOUNTS'])));

DROP POLICY IF EXISTS ias_read_all ON public.iocl_audit_schedules;
DROP POLICY IF EXISTS ias_write_mgr_head ON public.iocl_audit_schedules;
DROP POLICY IF EXISTS ias_insert_mgr_head ON public.iocl_audit_schedules;
DROP POLICY IF EXISTS ias_update_mgr_head ON public.iocl_audit_schedules;
CREATE POLICY ias_read_all ON public.iocl_audit_schedules FOR SELECT TO authenticated USING (public.has_cleared_login_gates());
CREATE POLICY ias_insert_mgr_head ON public.iocl_audit_schedules FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);
CREATE POLICY ias_update_mgr_head ON public.iocl_audit_schedules FOR UPDATE TO authenticated
USING (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2)
WITH CHECK (public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.my_role_rank() <= 2);

DROP POLICY IF EXISTS aii_read_all ON public.app_improvement_ideas;
DROP POLICY IF EXISTS aii_insert_all ON public.app_improvement_ideas;
CREATE POLICY aii_read_all ON public.app_improvement_ideas FOR SELECT TO authenticated USING (public.has_cleared_login_gates());
CREATE POLICY aii_insert_all ON public.app_improvement_ideas FOR INSERT TO authenticated
WITH CHECK (public.has_cleared_login_gates() AND submitted_by = auth.uid());

CREATE OR REPLACE FUNCTION public.block_idea_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE LOG: App Improvement Ideas are append-only; edit and delete are forbidden.';
END;
$$;

DROP TRIGGER IF EXISTS trg_block_idea_update_delete ON public.app_improvement_ideas;
CREATE TRIGGER trg_block_idea_update_delete
  BEFORE UPDATE OR DELETE ON public.app_improvement_ideas
  FOR EACH ROW EXECUTE FUNCTION public.block_idea_mutation();

REVOKE UPDATE, DELETE ON public.app_improvement_ideas FROM anon, authenticated;

-- CASH ADVANCE (₹5,000 IMPREST), AGENCY EXPENSES & CHEQUE REQUISITIONS RLS
DROP POLICY IF EXISTS cad_read_scoped ON public.cash_advance_drawals;
DROP POLICY IF EXISTS cad_insert_acct ON public.cash_advance_drawals;
CREATE POLICY cad_read_scoped ON public.cash_advance_drawals FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.my_role_rank() <= 2 OR public.is_executive_viewer() OR public.has_any_role(ARRAY['ACCOUNTS', 'SHIFT_SUPERVISOR'])
  )
);
CREATE POLICY cad_insert_acct ON public.cash_advance_drawals FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.has_any_role(ARRAY['ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN'])
  )
);

DROP POLICY IF EXISTS aexp_read_scoped ON public.agency_expenses;
DROP POLICY IF EXISTS aexp_insert_ops ON public.agency_expenses;
DROP POLICY IF EXISTS aexp_verify_acct ON public.agency_expenses;
CREATE POLICY aexp_read_scoped ON public.agency_expenses FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.my_role_rank() <= 2 OR public.is_executive_viewer() OR public.has_any_role(ARRAY['ACCOUNTS', 'SHIFT_SUPERVISOR'])
  )
);
CREATE POLICY aexp_insert_ops ON public.agency_expenses FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.has_any_role(ARRAY['OPS_MANAGER', 'SUPERADMIN'])
    OR (source_ref_type IS NOT NULL AND public.has_any_role(ARRAY['DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'AGENCY_HEAD']))
  )
);
CREATE POLICY aexp_verify_acct ON public.agency_expenses FOR UPDATE TO authenticated
USING (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.has_any_role(ARRAY['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])
  )
)
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.has_any_role(ARRAY['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])
  )
);

DROP POLICY IF EXISTS careq_read_scoped ON public.cash_advance_requisitions;
DROP POLICY IF EXISTS careq_insert_mgr ON public.cash_advance_requisitions;
CREATE POLICY careq_read_scoped ON public.cash_advance_requisitions FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.my_role_rank() <= 2 OR public.is_executive_viewer() OR public.has_any_role(ARRAY['ACCOUNTS', 'SHIFT_SUPERVISOR'])
  )
);
CREATE POLICY careq_insert_mgr ON public.cash_advance_requisitions FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.has_any_role(ARRAY['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])
  )
);

DROP POLICY IF EXISTS apf_read_scoped ON public.agency_print_formats;
DROP POLICY IF EXISTS apf_insert_ops ON public.agency_print_formats;
DROP POLICY IF EXISTS apf_update_ops ON public.agency_print_formats;
CREATE POLICY apf_read_scoped ON public.agency_print_formats FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.my_role_rank() <= 2 OR public.is_executive_viewer() OR public.has_any_role(ARRAY['ACCOUNTS', 'SHIFT_SUPERVISOR', 'BILLING_CLERK'])
  )
);
CREATE POLICY apf_insert_ops ON public.agency_print_formats FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN'])
  )
);
CREATE POLICY apf_update_ops ON public.agency_print_formats FOR UPDATE TO authenticated
USING (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN'])
  )
)
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND (
    public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'ACCOUNTS', 'AGENCY_HEAD', 'SUPERADMIN'])
  )
);

REVOKE DELETE, TRUNCATE ON public.cash_advance_drawals, public.agency_expenses, public.cash_advance_requisitions, public.agency_print_formats FROM anon, authenticated;

-- PRINT & PHYSICAL FILING TRACKER + >3-DAY BACKLOG REGISTRY
CREATE TABLE IF NOT EXISTS public.document_print_filing_log (
  filing_log_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_key text NOT NULL UNIQUE,
  doc_type text NOT NULL,
  doc_title text NOT NULL,
  doc_date date NOT NULL,
  folder_ref text NOT NULL DEFAULT 'Folder 8',
  printed_by uuid REFERENCES public.staff_profiles(user_id),
  printed_by_name text NOT NULL DEFAULT '',
  printed_by_role text NOT NULL DEFAULT '',
  printed_at timestamptz NOT NULL DEFAULT now(),
  filing_remarks text NOT NULL DEFAULT ''
);

CREATE OR REPLACE FUNCTION public.enforce_document_print_filing_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    RAISE EXCEPTION 'Physical print filing log rows are append-only and immutable.';
  END IF;
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  IF NOT public.has_cleared_login_gates() OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Complete login gates on an authorized Supervisor or Manager account first.';
  END IF;
  SELECT sp.full_name, sp.role, sp.is_active
    INTO v_prof
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR NOT (public.my_active_roles() && ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER']) THEN
    RAISE EXCEPTION 'Only Supervisor or Manager can print and log physical filing of documents.';
  END IF;
  NEW.doc_key := left(trim(COALESCE(NEW.doc_key, '')), 120);
  NEW.doc_type := left(trim(COALESCE(NEW.doc_type, 'OTHER')), 60);
  NEW.doc_title := left(trim(COALESCE(NEW.doc_title, '')), 200);
  IF length(NEW.doc_key) = 0 OR length(NEW.doc_title) = 0 THEN
    RAISE EXCEPTION 'Document key and title are required for physical filing logs.';
  END IF;
  NEW.folder_ref := left(trim(COALESCE(NEW.folder_ref, 'Folder 8')), 80);
  NEW.filing_remarks := left(trim(COALESCE(NEW.filing_remarks, '')), 300);
  NEW.printed_by := v_uid;
  NEW.printed_by_name := v_prof.full_name;
  NEW.printed_by_role := v_prof.role;
  NEW.printed_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_doc_print_filing ON public.document_print_filing_log;
CREATE TRIGGER trg_enforce_doc_print_filing
  BEFORE INSERT OR UPDATE OR DELETE ON public.document_print_filing_log
  FOR EACH ROW EXECUTE FUNCTION public.enforce_document_print_filing_write();

ALTER TABLE public.document_print_filing_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS dpfl_read_scoped ON public.document_print_filing_log;
DROP POLICY IF EXISTS dpfl_insert_mgr_sup ON public.document_print_filing_log;
DROP POLICY IF EXISTS dpfl_update_mgr_sup ON public.document_print_filing_log;
CREATE POLICY dpfl_read_scoped ON public.document_print_filing_log FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'])
  )
);
CREATE POLICY dpfl_insert_mgr_sup ON public.document_print_filing_log FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER'])
);

REVOKE UPDATE, DELETE, TRUNCATE ON public.document_print_filing_log FROM anon, authenticated;

-- SUPERVISOR PRINT QUEUE (ALL PRINT ACTIONS ROUTE HERE; >2 DAYS PENDING FLAGS MANAGER)
CREATE TABLE IF NOT EXISTS public.document_print_requests (
  request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_key text NOT NULL,
  doc_type text NOT NULL DEFAULT 'AGENCY_DOCUMENT',
  doc_title text NOT NULL,
  doc_date date NOT NULL DEFAULT public.ist_today(),
  folder_ref text NOT NULL DEFAULT 'Folder 8 — Agency Print Queue',
  landscape boolean NOT NULL DEFAULT false,
  html_content text NOT NULL,
  requested_by uuid REFERENCES public.staff_profiles(user_id),
  requested_by_name text NOT NULL DEFAULT '',
  requested_by_role text NOT NULL DEFAULT '',
  requested_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'PENDING_PRINT' CHECK (status IN ('PENDING_PRINT', 'PRINTED_FILED')),
  printed_by uuid REFERENCES public.staff_profiles(user_id),
  printed_by_name text,
  printed_by_role text,
  printed_at timestamptz,
  filing_remarks text NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_dpr_status_requested ON public.document_print_requests (status, requested_at);
CREATE INDEX IF NOT EXISTS idx_dpr_doc_key ON public.document_print_requests (doc_key);

CREATE OR REPLACE FUNCTION public.enforce_document_print_request_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Supervisor print queue requests cannot be deleted.';
  END IF;

  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT public.has_cleared_login_gates() OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Complete login gates on an authorized operational account first.';
  END IF;

  SELECT sp.full_name, sp.role, sp.is_active
    INTO v_prof
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid;

  IF NOT FOUND OR NOT v_prof.is_active THEN
    RAISE EXCEPTION 'Active operational profile required for Supervisor print queue.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.doc_key := left(trim(COALESCE(NEW.doc_key, '')), 120);
    NEW.doc_type := left(trim(COALESCE(NEW.doc_type, 'AGENCY_DOCUMENT')), 60);
    NEW.doc_title := left(trim(COALESCE(NEW.doc_title, '')), 200);
    NEW.folder_ref := left(trim(COALESCE(NEW.folder_ref, 'Folder 8 — Agency Print Queue')), 80);
    NEW.filing_remarks := left(trim(COALESCE(NEW.filing_remarks, '')), 300);
    NEW.html_content := trim(COALESCE(NEW.html_content, ''));
    IF length(NEW.doc_key) = 0 OR length(NEW.doc_title) = 0 THEN
      RAISE EXCEPTION 'Document key and title are required to queue a print.';
    END IF;
    IF length(NEW.html_content) = 0 OR length(NEW.html_content) > 200000 THEN
      RAISE EXCEPTION 'Sanitized printable HTML body (1..200000 chars) is required.';
    END IF;
    IF NEW.html_content ~* '<\s*(script|iframe|object|embed|meta|base|link|style|form|animate|set|use|foreignobject)\b|\bsrcdoc\s*=|\bon[a-z]+\s*=|(?:javascript|vbscript|data\s*:\s*text\/html)\s*:' THEN
      RAISE EXCEPTION 'Unsafe HTML rejected from printable queue payload.';
    END IF;
    NEW.requested_by := v_uid;
    NEW.requested_by_name := v_prof.full_name;
    NEW.requested_by_role := COALESCE(public.my_role(), v_prof.role);
    NEW.requested_at := now();
    NEW.status := 'PENDING_PRINT';
    NEW.printed_by := NULL;
    NEW.printed_by_name := NULL;
    NEW.printed_by_role := NULL;
    NEW.printed_at := NULL;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NOT (public.my_active_roles() && ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER']) THEN
      RAISE EXCEPTION 'Only Supervisor or Manager can mark queued documents as Printed & Filed.';
    END IF;
    IF OLD.status <> 'PENDING_PRINT' OR NEW.status <> 'PRINTED_FILED' THEN
      RAISE EXCEPTION 'Invalid print queue status transition (expected PENDING_PRINT -> PRINTED_FILED).';
    END IF;
    NEW.request_id := OLD.request_id;
    NEW.doc_key := OLD.doc_key;
    NEW.doc_type := OLD.doc_type;
    NEW.doc_title := OLD.doc_title;
    NEW.doc_date := OLD.doc_date;
    NEW.folder_ref := OLD.folder_ref;
    NEW.landscape := OLD.landscape;
    NEW.html_content := OLD.html_content;
    NEW.requested_by := OLD.requested_by;
    NEW.requested_by_name := OLD.requested_by_name;
    NEW.requested_by_role := OLD.requested_by_role;
    NEW.requested_at := OLD.requested_at;
    NEW.printed_by := v_uid;
    NEW.printed_by_name := v_prof.full_name;
    NEW.printed_by_role := COALESCE(public.my_role(), v_prof.role);
    NEW.printed_at := now();
    NEW.filing_remarks := left(trim(COALESCE(NEW.filing_remarks, '')), 300);
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_doc_print_request ON public.document_print_requests;
CREATE TRIGGER trg_enforce_doc_print_request
  BEFORE INSERT OR UPDATE OR DELETE ON public.document_print_requests
  FOR EACH ROW EXECUTE FUNCTION public.enforce_document_print_request_write();

ALTER TABLE public.document_print_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS dpr_read_scoped ON public.document_print_requests;
DROP POLICY IF EXISTS dpr_insert_ops ON public.document_print_requests;
DROP POLICY IF EXISTS dpr_update_sup_mgr ON public.document_print_requests;
CREATE POLICY dpr_read_scoped ON public.document_print_requests FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'])
    OR requested_by = auth.uid()
  )
);
CREATE POLICY dpr_insert_ops ON public.document_print_requests FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer()
);
CREATE POLICY dpr_update_sup_mgr ON public.document_print_requests FOR UPDATE TO authenticated
USING (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER'])
)
WITH CHECK (
  public.has_cleared_login_gates() AND NOT public.is_executive_viewer() AND public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER'])
);

REVOKE DELETE, TRUNCATE ON public.document_print_requests FROM anon, authenticated;

-- -----------------------------------------------------------------------------
-- 19. PRIVATE STORAGE BUCKET (`vehicle-docs`) HARDENED WITH MIME, SIZE & PATH ACL
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'vehicle-docs',
  'vehicle-docs',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = 5242880,
      allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

DROP POLICY IF EXISTS vdocs_read_active ON storage.objects;
CREATE POLICY vdocs_read_active ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'vehicle-docs'
  AND public.has_cleared_login_gates()
  AND name NOT LIKE '%..%'
  AND (
    (
      (public.my_role_rank() <= 2 OR public.is_executive_viewer())
      AND (storage.foldername(name))[1] IN ('puc', 'insurance', 'odo-photos', 'pos-slips', 'repair-bills', 'compliance-docs', 'expense-formats')
    )
    OR (
      public.has_any_role(ARRAY['DRIVER', 'CO_DRIVER', 'MECHANIC'])
      AND (storage.foldername(name))[1] IN ('puc', 'insurance', 'odo-photos', 'repair-bills')
    )
    OR (
      public.has_any_role(ARRAY['BILLING_CLERK'])
      AND (storage.foldername(name))[1] = 'pos-slips'
    )
    OR (
      public.has_any_role(ARRAY['ACCOUNTS'])
      AND (storage.foldername(name))[1] IN ('pos-slips', 'expense-formats')
    )
    OR (
      public.has_any_role(ARRAY['GODOWN_KEEPER'])
      AND (storage.foldername(name))[1] IN ('puc', 'insurance', 'compliance-docs')
    )
    OR (
      public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
      AND (storage.foldername(name))[1] IN ('puc', 'insurance', 'compliance-docs', 'expense-formats')
    )
  )
);

DROP POLICY IF EXISTS vdocs_upload_active ON storage.objects;
CREATE POLICY vdocs_upload_active ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'vehicle-docs'
  AND public.has_cleared_login_gates()
  AND NOT public.is_executive_viewer()
  AND name NOT LIKE '%..%'
  AND name !~ '^/'
  AND (
    (
      public.my_role_rank() <= 2
      AND (storage.foldername(name))[1] IN ('puc', 'insurance', 'compliance-docs', 'odo-photos', 'pos-slips', 'repair-bills', 'expense-formats')
    )
    OR (
      public.has_any_role(ARRAY['DRIVER', 'CO_DRIVER', 'MECHANIC'])
      AND (storage.foldername(name))[1] IN ('odo-photos', 'repair-bills', 'puc', 'insurance')
    )
    OR (
      public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
      AND (storage.foldername(name))[1] IN ('puc', 'insurance', 'compliance-docs')
    )
    OR (
      public.has_any_role(ARRAY['BILLING_CLERK'])
      AND (storage.foldername(name))[1] = 'pos-slips'
    )
    OR (
      public.has_any_role(ARRAY['ACCOUNTS'])
      AND (storage.foldername(name))[1] = 'expense-formats'
    )
  )
);

DROP POLICY IF EXISTS vdocs_delete_mgr ON storage.objects;
CREATE POLICY vdocs_delete_mgr ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'vehicle-docs' AND public.is_superadmin());

-- -----------------------------------------------------------------------------
-- 20. GLOBAL DESTRUCTIVE REVOKE (BLOCK TRUNCATE & BULK DELETE FOR CLIENT ROLES)
-- -----------------------------------------------------------------------------
REVOKE DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

-- -----------------------------------------------------------------------------
-- 21. SELF-SERVICE PASSWORD RESET REQUESTS (DEFAULT RESET -> MANAGER / SUP / AGENCY HEAD / SUPERADMIN APPROVAL)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.password_reset_requests (
  request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id) ON DELETE CASCADE,
  target_name text NOT NULL,
  target_mobile text NOT NULL,
  target_role text NOT NULL,
  target_role_rank int NOT NULL DEFAULT 3,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  requested_device text,
  reviewed_by uuid REFERENCES public.staff_profiles(user_id),
  reviewed_by_name text,
  reviewed_by_role text,
  reviewed_at timestamptz,
  review_note text
);

CREATE INDEX IF NOT EXISTS idx_pwd_reset_req_status ON public.password_reset_requests(status, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_pwd_reset_req_target ON public.password_reset_requests(target_user_id, status);

ALTER TABLE public.password_reset_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pwd_reset_req_select ON public.password_reset_requests;
CREATE POLICY pwd_reset_req_select ON public.password_reset_requests
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
        )
    )
  );

CREATE OR REPLACE FUNCTION public.request_default_password_reset(p_mobile text, p_device text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mob text := regexp_replace(coalesce(p_mobile, ''), '\D+', '', 'g');
  v_prof record;
  v_existing_id uuid;
BEGIN
  IF length(v_mob) > 10 THEN
    v_mob := right(v_mob, 10);
  END IF;
  IF v_mob !~ '^[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION 'Enter a valid 10-digit Indian mobile number.';
  END IF;

  SELECT user_id, full_name, mobile_no, role, role_rank, is_active
    INTO v_prof
    FROM public.staff_profiles
    WHERE mobile_no = v_mob
    LIMIT 1;

  IF v_prof IS NOT NULL AND v_prof.is_active = true THEN
    SELECT request_id INTO v_existing_id
      FROM public.password_reset_requests
      WHERE target_user_id = v_prof.user_id AND status = 'PENDING'
      ORDER BY requested_at DESC
      LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      UPDATE public.password_reset_requests
         SET requested_at = now(),
             requested_device = left(coalesce(nullif(trim(p_device), ''), 'web'), 120),
             target_name = v_prof.full_name,
             target_role = v_prof.role,
             target_role_rank = v_prof.role_rank
       WHERE request_id = v_existing_id;
    ELSE
      INSERT INTO public.password_reset_requests (
        target_user_id, target_name, target_mobile, target_role, target_role_rank, status, requested_device
      ) VALUES (
        v_prof.user_id, v_prof.full_name, v_prof.mobile_no, v_prof.role, v_prof.role_rank, 'PENDING',
        left(coalesce(nullif(trim(p_device), ''), 'web'), 120)
      );
    END IF;

    INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json)
    VALUES (
      v_prof.user_id, v_prof.full_name, v_prof.mobile_no, v_prof.role, 'PASSWORD_RESET_REQUESTED',
      jsonb_build_object('device', left(coalesce(nullif(trim(p_device), ''), 'web'), 120))
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'message', 'Reset request submitted. Ask your Manager or Supervisor (or Agency Head / Platform Admin) to approve, then sign in with the default reset password.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.request_default_password_reset(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_default_password_reset(text, text) TO anon, authenticated;
REVOKE DELETE, TRUNCATE ON public.password_reset_requests FROM anon, authenticated;

ALTER TABLE public.staff_profiles
  ADD COLUMN IF NOT EXISTS employed_since date,
  ADD COLUMN IF NOT EXISTS employment_category text NOT NULL DEFAULT 'CASUAL' CHECK (employment_category IN ('CASUAL', 'NPF')),
  ADD COLUMN IF NOT EXISTS npf_since date,
  ADD COLUMN IF NOT EXISTS id_proof_on_file boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS police_verification_available boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS security_pass_available boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS computer_serial_no text,
  ADD COLUMN IF NOT EXISTS linked_mobile_no text,
  ADD COLUMN IF NOT EXISTS head_approval_status text NOT NULL DEFAULT 'APPROVED' CHECK (head_approval_status IN ('APPROVED', 'PENDING_HEAD_2D', 'REJECTED')),
  ADD COLUMN IF NOT EXISTS head_approval_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS head_approved_by uuid REFERENCES public.staff_profiles(user_id),
  ADD COLUMN IF NOT EXISTS head_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS daily_role_override_date date,
  ADD COLUMN IF NOT EXISTS daily_role_override_role text;

ALTER TABLE public.driver_vehicle_logs
  ADD COLUMN IF NOT EXISTS gate_out_authorized_by uuid REFERENCES public.staff_profiles(user_id),
  ADD COLUMN IF NOT EXISTS gate_out_authorized_name text,
  ADD COLUMN IF NOT EXISTS gate_out_authorized_at timestamptz,
  ADD COLUMN IF NOT EXISTS start_odo_photo_path text,
  ADD COLUMN IF NOT EXISTS start_odo_verified_by uuid REFERENCES public.staff_profiles(user_id),
  ADD COLUMN IF NOT EXISTS start_odo_verified_name text,
  ADD COLUMN IF NOT EXISTS start_odo_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS end_odo_verified_by uuid REFERENCES public.staff_profiles(user_id),
  ADD COLUMN IF NOT EXISTS end_odo_verified_name text,
  ADD COLUMN IF NOT EXISTS end_odo_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS driver_receipt_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS driver_return_confirmed boolean NOT NULL DEFAULT false;

ALTER TABLE public.monthly_attendance_signoffs
  ADD COLUMN IF NOT EXISTS late_override_recommendations_json jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ============================================================================
-- DAILY IOCL SURPRISE CHECKS (Agency Head approves 1 of 3 daily; Manager & Supervisor
-- submit EOD reports in separate domains)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.daily_surprise_checks (
  check_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  check_date date NOT NULL,
  target_domain text NOT NULL CHECK (target_domain IN ('MANAGER', 'SUPERVISOR')),
  candidates_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  selected_check_code text NOT NULL,
  selected_check_title text NOT NULL,
  selected_check_category text NOT NULL DEFAULT '',
  selected_metric_label text NOT NULL DEFAULT 'Items Checked',
  selected_instructions text NOT NULL DEFAULT '',
  approved_by uuid REFERENCES public.staff_profiles(user_id),
  approved_by_name text NOT NULL DEFAULT '',
  approved_at timestamptz NOT NULL DEFAULT now(),
  head_note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'ASSIGNED' CHECK (status IN ('ASSIGNED', 'SUBMITTED_EOD', 'REVIEWED_HEAD')),
  submitted_by uuid REFERENCES public.staff_profiles(user_id),
  submitted_by_name text,
  submitted_at timestamptz,
  items_checked_count integer,
  defects_found_count integer,
  outcome text CHECK (outcome IS NULL OR outcome IN ('PASS', 'DEFECT_FOUND')),
  findings_remarks text NOT NULL DEFAULT '',
  head_reviewed_by uuid REFERENCES public.staff_profiles(user_id),
  head_reviewed_name text,
  head_reviewed_at timestamptz,
  head_review_remarks text NOT NULL DEFAULT '',
  UNIQUE (check_date, target_domain)
);

ALTER TABLE public.daily_surprise_checks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS surprise_checks_select ON public.daily_surprise_checks;
CREATE POLICY surprise_checks_select ON public.daily_surprise_checks
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
        )
    )
  );

DROP POLICY IF EXISTS surprise_checks_insert_head ON public.daily_surprise_checks;
CREATE POLICY surprise_checks_insert_head ON public.daily_surprise_checks
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (me.role IN ('AGENCY_HEAD', 'SUPERADMIN') OR me.active_roles && ARRAY['AGENCY_HEAD', 'SUPERADMIN']::text[])
    )
  );

DROP POLICY IF EXISTS surprise_checks_update_roles ON public.daily_surprise_checks;
CREATE POLICY surprise_checks_update_roles ON public.daily_surprise_checks
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('AGENCY_HEAD', 'SUPERADMIN')
          OR me.active_roles && ARRAY['AGENCY_HEAD', 'SUPERADMIN']::text[]
          OR (
            target_domain = 'MANAGER'
            AND (me.role = 'OPS_MANAGER' OR me.active_roles && ARRAY['OPS_MANAGER']::text[])
          )
          OR (
            target_domain = 'SUPERVISOR'
            AND (me.role = 'SHIFT_SUPERVISOR' OR me.active_roles && ARRAY['SHIFT_SUPERVISOR']::text[])
          )
        )
    )
  )
  WITH CHECK (true);

REVOKE DELETE, TRUNCATE ON public.daily_surprise_checks FROM anon, authenticated;

-- ============================================================================
-- EMPLOYEE TRAINING RECORDS (Maintained by Manager, Reported & Acked by Agency Head)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.employee_training_records (
  record_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  training_date date NOT NULL,
  training_type text NOT NULL,
  training_topic text NOT NULL,
  trainer_name text NOT NULL,
  duration_mins integer NOT NULL DEFAULT 30 CHECK (duration_mins BETWEEN 5 AND 480),
  attendee_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  attendee_names text[] NOT NULL DEFAULT ARRAY[]::text[],
  attendee_count integer NOT NULL DEFAULT 0,
  remarks text NOT NULL DEFAULT '',
  reported_by uuid REFERENCES public.staff_profiles(user_id),
  reported_by_name text NOT NULL DEFAULT '',
  reported_to_head_at timestamptz NOT NULL DEFAULT now(),
  head_acknowledged_by uuid REFERENCES public.staff_profiles(user_id),
  head_acknowledged_name text,
  head_acknowledged_at timestamptz,
  head_remarks text NOT NULL DEFAULT ''
);

ALTER TABLE public.employee_training_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS emp_training_select ON public.employee_training_records;
CREATE POLICY emp_training_select ON public.employee_training_records
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
        )
    )
  );

DROP POLICY IF EXISTS emp_training_insert_mgr ON public.employee_training_records;
CREATE POLICY emp_training_insert_mgr ON public.employee_training_records
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN')
          OR me.active_roles && ARRAY['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']::text[]
        )
    )
  );

DROP POLICY IF EXISTS emp_training_update_head ON public.employee_training_records;
CREATE POLICY emp_training_update_head ON public.employee_training_records
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (me.role IN ('AGENCY_HEAD', 'SUPERADMIN') OR me.active_roles && ARRAY['AGENCY_HEAD', 'SUPERADMIN']::text[])
    )
  );

REVOKE DELETE, TRUNCATE ON public.employee_training_records FROM anon, authenticated;

-- ============================================================================
-- SUPERVISOR IT SECURITY & LEAST-PRIVILEGE COMPUTER / IOCL LOGS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.it_security_logs (
  log_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  log_date date NOT NULL DEFAULT public.ist_today(),
  log_type text NOT NULL,
  workstation_name text NOT NULL,
  profile_or_account text NOT NULL DEFAULT 'Standard Low-Privilege User',
  summary text NOT NULL,
  findings text NOT NULL DEFAULT '',
  lower_priv_verified boolean NOT NULL DEFAULT true,
  endorsed_by uuid REFERENCES public.staff_profiles(user_id),
  endorsed_by_name text NOT NULL DEFAULT '',
  endorsed_by_role text NOT NULL DEFAULT 'SHIFT_SUPERVISOR',
  endorsed_at timestamptz NOT NULL DEFAULT now(),
  head_reviewed_by uuid REFERENCES public.staff_profiles(user_id),
  head_reviewed_name text,
  head_reviewed_at timestamptz,
  head_remarks text NOT NULL DEFAULT ''
);

ALTER TABLE public.it_security_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS itsec_select ON public.it_security_logs;
CREATE POLICY itsec_select ON public.it_security_logs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
        )
    )
  );

DROP POLICY IF EXISTS itsec_insert ON public.it_security_logs;
CREATE POLICY itsec_insert ON public.it_security_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN')
          OR me.active_roles && ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']::text[]
        )
    )
  );

DROP POLICY IF EXISTS itsec_update_head ON public.it_security_logs;
CREATE POLICY itsec_update_head ON public.it_security_logs
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (me.role IN ('AGENCY_HEAD', 'SUPERADMIN') OR me.active_roles && ARRAY['AGENCY_HEAD', 'SUPERADMIN']::text[])
    )
  );

REVOKE DELETE, TRUNCATE ON public.it_security_logs FROM anon, authenticated;

-- ============================================================================
-- MANAGER REPORT SNOOZE / EXEMPTION REQUESTS -> Agency Head APPROVAL & FD OFFR PACK
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.report_snooze_requests (
  snooze_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_type text NOT NULL CHECK (report_type IN ('MORNING', 'EVENING', 'DSS', 'ATTENDANCE', 'OTHER')),
  target_date date NOT NULL DEFAULT public.ist_today(),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING_HEAD' CHECK (status IN ('PENDING_HEAD', 'APPROVED_BY_HEAD', 'DECLINED_BY_HEAD')),
  requested_by uuid REFERENCES public.staff_profiles(user_id),
  requested_by_name text NOT NULL DEFAULT '',
  requested_at timestamptz NOT NULL DEFAULT now(),
  head_by uuid REFERENCES public.staff_profiles(user_id),
  head_by_name text,
  head_at timestamptz,
  head_remarks text NOT NULL DEFAULT ''
);

ALTER TABLE public.report_snooze_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rsnooze_select ON public.report_snooze_requests;
CREATE POLICY rsnooze_select ON public.report_snooze_requests
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER']::text[]
        )
    )
  );

DROP POLICY IF EXISTS rsnooze_insert ON public.report_snooze_requests;
CREATE POLICY rsnooze_insert ON public.report_snooze_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN')
          OR me.active_roles && ARRAY['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']::text[]
        )
    )
  );

DROP POLICY IF EXISTS rsnooze_update_head ON public.report_snooze_requests;
CREATE POLICY rsnooze_update_head ON public.report_snooze_requests
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (me.role IN ('AGENCY_HEAD', 'SUPERADMIN') OR me.active_roles && ARRAY['AGENCY_HEAD', 'SUPERADMIN']::text[])
    )
  );

REVOKE DELETE, TRUNCATE ON public.report_snooze_requests FROM anon, authenticated;

-- ============================================================================
-- HANDING / TAKING OVER CHARGE WORKFLOW (Agency Head / MANAGER / Supervisor)
-- 10 Normalized Tables, Immutable Snapshots, Documents & Audit Trail
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.handover_cases (
  handover_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_code text NOT NULL UNIQUE,
  handover_level text NOT NULL CHECK (handover_level IN ('MANAGER', 'Supervisor', 'AGENCY_HEAD')),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (
    status IN (
      'DRAFT',
      'AWAITING_REVIEW',
      'RETURNED_FOR_CLARIFICATION',
      'ONBOARDING_PENDING',
      'AWAITING_INCOMING_ACK',
      'AWAITING_APPROVAL',
      'APPROVED',
      'COMPLETED',
      'CANCELLED'
    )
  ),
  outgoing_user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id),
  outgoing_name text NOT NULL DEFAULT '',
  outgoing_role text NOT NULL DEFAULT '',
  incoming_user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id),
  incoming_name text NOT NULL DEFAULT '',
  incoming_role text NOT NULL DEFAULT '',
  next_higher_authority_role text NOT NULL CHECK (
    next_higher_authority_role IN ('OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN')
  ),
  next_higher_authority_user_id uuid REFERENCES public.staff_profiles(user_id),
  next_higher_authority_name text,
  initiated_by uuid NOT NULL REFERENCES public.staff_profiles(user_id),
  initiated_by_name text NOT NULL DEFAULT '',
  initiated_by_role text NOT NULL DEFAULT '',
  initiated_at timestamptz NOT NULL DEFAULT now(),
  effective_at timestamptz,
  scope_summary text NOT NULL DEFAULT '',
  outgoing_remarks text NOT NULL DEFAULT '',
  incoming_remarks text NOT NULL DEFAULT '',
  nha_remarks text NOT NULL DEFAULT '',
  cancellation_reason text NOT NULL DEFAULT '',
  cancelled_by uuid REFERENCES public.staff_profiles(user_id),
  cancelled_at timestamptz,
  submitted_at timestamptz,
  onboarding_completed_at timestamptz,
  incoming_ack_submitted_at timestamptz,
  approved_by uuid REFERENCES public.staff_profiles(user_id),
  approved_by_name text,
  approved_at timestamptz,
  completed_at timestamptz,
  locked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_handover_distinct_users CHECK (outgoing_user_id <> incoming_user_id)
);

CREATE INDEX IF NOT EXISTS idx_handover_cases_status ON public.handover_cases (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_handover_cases_level ON public.handover_cases (handover_level, status);
CREATE INDEX IF NOT EXISTS idx_handover_cases_outgoing ON public.handover_cases (outgoing_user_id);
CREATE INDEX IF NOT EXISTS idx_handover_cases_incoming ON public.handover_cases (incoming_user_id);

DROP TRIGGER IF EXISTS trg_handover_cases_updated_at ON public.handover_cases;
CREATE TRIGGER trg_handover_cases_updated_at
  BEFORE UPDATE ON public.handover_cases
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.handover_participants (
  participant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handover_id uuid NOT NULL REFERENCES public.handover_cases(handover_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id),
  full_name text NOT NULL DEFAULT '',
  staff_role text NOT NULL DEFAULT '',
  participant_role text NOT NULL CHECK (
    participant_role IN ('OUTGOING', 'INCOMING', 'NEXT_HIGHER_AUTHORITY', 'ONBOARDING_CONDUCTOR')
  ),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (handover_id, user_id, participant_role)
);

CREATE INDEX IF NOT EXISTS idx_handover_participants_case ON public.handover_participants (handover_id);

CREATE TABLE IF NOT EXISTS public.handover_points (
  point_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handover_id uuid NOT NULL REFERENCES public.handover_cases(handover_id) ON DELETE CASCADE,
  category_code text NOT NULL CHECK (category_code IN ('A','B','C','D','E','F','G','H','I','J')),
  source_origin text NOT NULL DEFAULT 'AUTO' CHECK (source_origin IN ('AUTO', 'MANUAL')),
  source_table text NOT NULL DEFAULT '',
  source_record_id text NOT NULL DEFAULT '',
  title text NOT NULL CHECK (length(trim(title)) >= 3),
  description text NOT NULL DEFAULT '',
  matter_state text NOT NULL DEFAULT 'ACTIVE' CHECK (
    matter_state IN ('ACTIVE', 'PENDING', 'UNRESOLVED', 'RETAINED')
  ),
  pending_action text NOT NULL DEFAULT '',
  transfer_group text NOT NULL DEFAULT 'HANDOVER' CHECK (
    transfer_group IN ('HANDOVER', 'RETAIN_OR_REASSIGN', 'OUTSTANDING')
  ),
  proposed_receiver_user_id uuid REFERENCES public.staff_profiles(user_id),
  proposed_receiver_name text,
  exclusion_reason text NOT NULL DEFAULT '',
  discrepancy_flag boolean NOT NULL DEFAULT false,
  discrepancy_note text NOT NULL DEFAULT '',
  attachments_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_newly_added boolean NOT NULL DEFAULT false,
  added_by uuid REFERENCES public.staff_profiles(user_id),
  added_by_name text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_hp_exclusion_reason CHECK (
    transfer_group <> 'RETAIN_OR_REASSIGN' OR length(trim(exclusion_reason)) >= 4
  )
);

CREATE INDEX IF NOT EXISTS idx_handover_points_case_cat ON public.handover_points (handover_id, category_code, sort_order);
CREATE INDEX IF NOT EXISTS idx_handover_points_case_grp ON public.handover_points (handover_id, transfer_group);

DROP TRIGGER IF EXISTS trg_handover_points_updated_at ON public.handover_points;
CREATE TRIGGER trg_handover_points_updated_at
  BEFORE UPDATE ON public.handover_points
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.handover_point_snapshots (
  snapshot_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handover_id uuid NOT NULL REFERENCES public.handover_cases(handover_id) ON DELETE CASCADE,
  point_id uuid NOT NULL REFERENCES public.handover_points(point_id) ON DELETE CASCADE,
  snapshot_version integer NOT NULL DEFAULT 1 CHECK (snapshot_version >= 1),
  immutable_payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  snapshot_sha256 text NOT NULL CHECK (length(snapshot_sha256) = 64),
  captured_by uuid REFERENCES public.staff_profiles(user_id),
  captured_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (point_id, snapshot_version)
);

CREATE INDEX IF NOT EXISTS idx_handover_snapshots_case ON public.handover_point_snapshots (handover_id, point_id);

CREATE TABLE IF NOT EXISTS public.handover_authority_transfers (
  authority_transfer_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handover_id uuid NOT NULL REFERENCES public.handover_cases(handover_id) ON DELETE CASCADE,
  authority_key text NOT NULL,
  authority_title text NOT NULL,
  authority_scope text NOT NULL DEFAULT '',
  source_config_path text NOT NULL DEFAULT '',
  current_holder_user_id uuid REFERENCES public.staff_profiles(user_id),
  current_holder_name text,
  current_state_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  proposed_action text NOT NULL DEFAULT 'CONTINUE' CHECK (
    proposed_action IN ('CONTINUE', 'MODIFY', 'WITHDRAW', 'ASSIGN_NEW', 'RETAIN_PENDING')
  ),
  proposed_receiver_user_id uuid REFERENCES public.staff_profiles(user_id),
  proposed_receiver_name text,
  proposed_modification_note text NOT NULL DEFAULT '',
  effective_date date,
  approved_action text CHECK (
    approved_action IS NULL OR approved_action IN ('CONTINUE', 'MODIFY', 'WITHDRAW', 'ASSIGN_NEW', 'RETAIN_PENDING')
  ),
  approved_receiver_user_id uuid REFERENCES public.staff_profiles(user_id),
  approved_receiver_name text,
  approval_status text NOT NULL DEFAULT 'PENDING' CHECK (
    approval_status IN ('PENDING', 'APPROVED', 'RETURNED', 'REJECTED')
  ),
  nha_note text NOT NULL DEFAULT '',
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (handover_id, authority_key)
);

CREATE INDEX IF NOT EXISTS idx_handover_auth_transfers_case ON public.handover_authority_transfers (handover_id);

DROP TRIGGER IF EXISTS trg_handover_auth_transfers_updated_at ON public.handover_authority_transfers;
CREATE TRIGGER trg_handover_auth_transfers_updated_at
  BEFORE UPDATE ON public.handover_authority_transfers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.handover_onboarding_records (
  onboarding_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handover_id uuid NOT NULL REFERENCES public.handover_cases(handover_id) ON DELETE CASCADE,
  conducted_by_role text NOT NULL CHECK (
    conducted_by_role IN ('OUTGOING_HEAD', 'SUPERADMIN', 'OUTGOING_MANAGER', 'AGENCY_HEAD', 'OUTGOING_SUP', 'OPS_MANAGER')
  ),
  conducted_by_user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id),
  conducted_by_name text NOT NULL DEFAULT '',
  incoming_user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id),
  incoming_name text NOT NULL DEFAULT '',
  checklist_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  all_items_confirmed boolean NOT NULL DEFAULT false,
  session_notes text NOT NULL DEFAULT '',
  conducted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_handover_onboarding_case ON public.handover_onboarding_records (handover_id, conducted_at DESC);

CREATE TABLE IF NOT EXISTS public.handover_approvals (
  approval_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handover_id uuid NOT NULL REFERENCES public.handover_cases(handover_id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (
    stage IN ('NHA_INITIAL_REVIEW', 'NHA_FINAL_APPROVAL', 'AMENDMENT_AUTHORIZATION')
  ),
  decision text NOT NULL CHECK (
    decision IN ('APPROVE', 'RETURN_FOR_CLARIFICATION', 'REQUIRE_ADDITIONAL_POINTS', 'FINAL_APPROVED', 'AMENDED')
  ),
  approver_user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id),
  approver_name text NOT NULL DEFAULT '',
  approver_role text NOT NULL DEFAULT '',
  directions text NOT NULL DEFAULT '',
  authority_decisions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  decided_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_handover_approvals_case ON public.handover_approvals (handover_id, decided_at DESC);

CREATE TABLE IF NOT EXISTS public.handover_acknowledgements (
  ack_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handover_id uuid NOT NULL REFERENCES public.handover_cases(handover_id) ON DELETE CASCADE,
  point_id uuid NOT NULL REFERENCES public.handover_points(point_id) ON DELETE CASCADE,
  ack_by_user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id),
  ack_by_name text NOT NULL DEFAULT '',
  ack_status text NOT NULL DEFAULT 'PENDING' CHECK (
    ack_status IN ('ACCEPTED', 'QUALIFIED_WITH_DISCREPANCY', 'PENDING')
  ),
  qualification_note text NOT NULL DEFAULT '',
  acknowledged_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (handover_id, point_id),
  CONSTRAINT chk_hack_qual_note CHECK (
    ack_status <> 'QUALIFIED_WITH_DISCREPANCY' OR length(trim(qualification_note)) >= 4
  )
);

CREATE INDEX IF NOT EXISTS idx_handover_acks_case ON public.handover_acknowledgements (handover_id, point_id);

CREATE TABLE IF NOT EXISTS public.handover_documents (
  document_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handover_id uuid NOT NULL REFERENCES public.handover_cases(handover_id) ON DELETE CASCADE,
  doc_type text NOT NULL CHECK (doc_type IN ('CERTIFICATE_ORIGINAL', 'AMENDMENT', 'ANNEXURE')),
  version_no integer NOT NULL CHECK (version_no >= 1),
  doc_title text NOT NULL,
  html_content text NOT NULL,
  document_sha256 text NOT NULL CHECK (length(document_sha256) = 64),
  amendment_reason text NOT NULL DEFAULT '',
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  generated_by uuid NOT NULL REFERENCES public.staff_profiles(user_id),
  generated_by_name text NOT NULL DEFAULT '',
  generated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (handover_id, version_no)
);

CREATE INDEX IF NOT EXISTS idx_handover_docs_case ON public.handover_documents (handover_id, version_no DESC);

CREATE TABLE IF NOT EXISTS public.handover_audit_events (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handover_id uuid NOT NULL REFERENCES public.handover_cases(handover_id) ON DELETE CASCADE,
  event_type text NOT NULL,
  actor_user_id uuid REFERENCES public.staff_profiles(user_id),
  actor_name text NOT NULL DEFAULT '',
  actor_role text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_handover_audit_case ON public.handover_audit_events (handover_id, created_at DESC);

-- RLS Enablement
ALTER TABLE public.handover_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handover_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handover_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handover_point_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handover_authority_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handover_onboarding_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handover_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handover_acknowledgements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handover_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handover_audit_events ENABLE ROW LEVEL SECURITY;

-- RLS: handover_cases
DROP POLICY IF EXISTS handover_cases_select ON public.handover_cases;
CREATE POLICY handover_cases_select ON public.handover_cases
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
          OR outgoing_user_id = auth.uid()
          OR incoming_user_id = auth.uid()
        )
    )
  );

DROP POLICY IF EXISTS handover_cases_insert ON public.handover_cases;
CREATE POLICY handover_cases_insert ON public.handover_cases
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
        )
    )
  );

DROP POLICY IF EXISTS handover_cases_update ON public.handover_cases;
CREATE POLICY handover_cases_update ON public.handover_cases
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
          OR incoming_user_id = auth.uid()
        )
    )
  )
  WITH CHECK (true);

-- RLS: handover_participants
DROP POLICY IF EXISTS handover_participants_select ON public.handover_participants;
CREATE POLICY handover_participants_select ON public.handover_participants
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
          OR EXISTS (
            SELECT 1 FROM public.handover_cases hc
            WHERE hc.handover_id = handover_participants.handover_id
              AND (hc.outgoing_user_id = auth.uid() OR hc.incoming_user_id = auth.uid())
          )
        )
    )
  );

DROP POLICY IF EXISTS handover_participants_write ON public.handover_participants;
CREATE POLICY handover_participants_write ON public.handover_participants
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
        )
    )
  );

-- RLS: handover_points
DROP POLICY IF EXISTS handover_points_select ON public.handover_points;
CREATE POLICY handover_points_select ON public.handover_points
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
          OR EXISTS (
            SELECT 1 FROM public.handover_cases hc
            WHERE hc.handover_id = handover_points.handover_id
              AND (hc.outgoing_user_id = auth.uid() OR hc.incoming_user_id = auth.uid())
          )
        )
    )
  );

DROP POLICY IF EXISTS handover_points_insert ON public.handover_points;
CREATE POLICY handover_points_insert ON public.handover_points
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
        )
    )
  );

DROP POLICY IF EXISTS handover_points_update ON public.handover_points;
CREATE POLICY handover_points_update ON public.handover_points
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
          OR EXISTS (
            SELECT 1 FROM public.handover_cases hc
            WHERE hc.handover_id = handover_points.handover_id
              AND hc.incoming_user_id = auth.uid()
              AND hc.status = 'AWAITING_INCOMING_ACK'
          )
        )
    )
  )
  WITH CHECK (true);

-- RLS: handover_point_snapshots (Immutable append-only)
DROP POLICY IF EXISTS handover_snapshots_select ON public.handover_point_snapshots;
CREATE POLICY handover_snapshots_select ON public.handover_point_snapshots
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
          OR EXISTS (
            SELECT 1 FROM public.handover_cases hc
            WHERE hc.handover_id = handover_point_snapshots.handover_id
              AND (hc.outgoing_user_id = auth.uid() OR hc.incoming_user_id = auth.uid())
          )
        )
    )
  );

DROP POLICY IF EXISTS handover_snapshots_insert ON public.handover_point_snapshots;
CREATE POLICY handover_snapshots_insert ON public.handover_point_snapshots
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
        )
    )
  );

-- RLS: handover_authority_transfers
DROP POLICY IF EXISTS handover_auth_transfers_select ON public.handover_authority_transfers;
CREATE POLICY handover_auth_transfers_select ON public.handover_authority_transfers
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
          OR EXISTS (
            SELECT 1 FROM public.handover_cases hc
            WHERE hc.handover_id = handover_authority_transfers.handover_id
              AND (hc.outgoing_user_id = auth.uid() OR hc.incoming_user_id = auth.uid())
          )
        )
    )
  );

DROP POLICY IF EXISTS handover_auth_transfers_insert ON public.handover_authority_transfers;
CREATE POLICY handover_auth_transfers_insert ON public.handover_authority_transfers
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
        )
    )
  );

DROP POLICY IF EXISTS handover_auth_transfers_update ON public.handover_authority_transfers;
CREATE POLICY handover_auth_transfers_update ON public.handover_authority_transfers
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
        )
    )
  )
  WITH CHECK (true);

-- RLS: handover_onboarding_records
DROP POLICY IF EXISTS handover_onboarding_select ON public.handover_onboarding_records;
CREATE POLICY handover_onboarding_select ON public.handover_onboarding_records
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
          OR EXISTS (
            SELECT 1 FROM public.handover_cases hc
            WHERE hc.handover_id = handover_onboarding_records.handover_id
              AND (hc.outgoing_user_id = auth.uid() OR hc.incoming_user_id = auth.uid())
          )
        )
    )
  );

DROP POLICY IF EXISTS handover_onboarding_insert ON public.handover_onboarding_records;
CREATE POLICY handover_onboarding_insert ON public.handover_onboarding_records
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
        )
    )
  );

-- RLS: handover_approvals (Anti-self-approval enforced)
DROP POLICY IF EXISTS handover_approvals_select ON public.handover_approvals;
CREATE POLICY handover_approvals_select ON public.handover_approvals
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
          OR EXISTS (
            SELECT 1 FROM public.handover_cases hc
            WHERE hc.handover_id = handover_approvals.handover_id
              AND (hc.outgoing_user_id = auth.uid() OR hc.incoming_user_id = auth.uid())
          )
        )
    )
  );

DROP POLICY IF EXISTS handover_approvals_insert ON public.handover_approvals;
CREATE POLICY handover_approvals_insert ON public.handover_approvals
  FOR INSERT TO authenticated
  WITH CHECK (
    approver_user_id = auth.uid()
    AND NOT EXISTS (
      SELECT 1 FROM public.handover_cases hc
      WHERE hc.handover_id = handover_approvals.handover_id
        AND hc.outgoing_user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER')
          OR me.active_roles && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER']::text[]
        )
    )
  );

-- RLS: handover_acknowledgements
DROP POLICY IF EXISTS handover_acks_select ON public.handover_acknowledgements;
CREATE POLICY handover_acks_select ON public.handover_acknowledgements
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
          OR EXISTS (
            SELECT 1 FROM public.handover_cases hc
            WHERE hc.handover_id = handover_acknowledgements.handover_id
              AND (hc.outgoing_user_id = auth.uid() OR hc.incoming_user_id = auth.uid())
          )
        )
    )
  );

DROP POLICY IF EXISTS handover_acks_insert ON public.handover_acknowledgements;
CREATE POLICY handover_acks_insert ON public.handover_acknowledgements
  FOR INSERT TO authenticated
  WITH CHECK (
    ack_by_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role = 'SUPERADMIN'
          OR me.active_roles && ARRAY['SUPERADMIN']::text[]
          OR EXISTS (
            SELECT 1 FROM public.handover_cases hc
            WHERE hc.handover_id = handover_acknowledgements.handover_id
              AND hc.incoming_user_id = auth.uid()
              AND hc.status = 'AWAITING_INCOMING_ACK'
          )
        )
    )
  );

DROP POLICY IF EXISTS handover_acks_update ON public.handover_acknowledgements;
CREATE POLICY handover_acks_update ON public.handover_acknowledgements
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role = 'SUPERADMIN'
          OR me.active_roles && ARRAY['SUPERADMIN']::text[]
          OR EXISTS (
            SELECT 1 FROM public.handover_cases hc
            WHERE hc.handover_id = handover_acknowledgements.handover_id
              AND hc.incoming_user_id = auth.uid()
              AND hc.status = 'AWAITING_INCOMING_ACK'
          )
        )
    )
  )
  WITH CHECK (ack_by_user_id = auth.uid());

-- RLS: handover_documents (Immutable append-only versioned certificates/amendments)
DROP POLICY IF EXISTS handover_docs_select ON public.handover_documents;
CREATE POLICY handover_docs_select ON public.handover_documents
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
          OR EXISTS (
            SELECT 1 FROM public.handover_cases hc
            WHERE hc.handover_id = handover_documents.handover_id
              AND (hc.outgoing_user_id = auth.uid() OR hc.incoming_user_id = auth.uid())
          )
        )
    )
  );

DROP POLICY IF EXISTS handover_docs_insert ON public.handover_documents;
CREATE POLICY handover_docs_insert ON public.handover_documents
  FOR INSERT TO authenticated
  WITH CHECK (
    generated_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER')
          OR me.active_roles && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER']::text[]
        )
    )
  );

-- RLS: handover_audit_events (Immutable append-only)
DROP POLICY IF EXISTS handover_audit_select ON public.handover_audit_events;
CREATE POLICY handover_audit_select ON public.handover_audit_events
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
          OR EXISTS (
            SELECT 1 FROM public.handover_cases hc
            WHERE hc.handover_id = handover_audit_events.handover_id
              AND (hc.outgoing_user_id = auth.uid() OR hc.incoming_user_id = auth.uid())
          )
        )
    )
  );

DROP POLICY IF EXISTS handover_audit_insert ON public.handover_audit_events;
CREATE POLICY handover_audit_insert ON public.handover_audit_events
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
          OR EXISTS (
            SELECT 1 FROM public.handover_cases hc
            WHERE hc.handover_id = handover_audit_events.handover_id
              AND hc.incoming_user_id = auth.uid()
          )
        )
    )
  );

-- Immutable & Destructive Privileges Revocation
REVOKE UPDATE, DELETE, TRUNCATE ON public.handover_point_snapshots, public.handover_documents, public.handover_audit_events FROM anon, authenticated;
REVOKE DELETE, TRUNCATE ON
  public.handover_cases,
  public.handover_participants,
  public.handover_points,
  public.handover_authority_transfers,
  public.handover_onboarding_records,
  public.handover_approvals,
  public.handover_acknowledgements
FROM anon, authenticated;


-- ============================================================================
-- EOD SUMMARY STACK ARCHIVE, EMAIL DISPATCH, PC SAVE & WEEKLY EXTERNAL HDD MONITORING
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.eod_archive_confirmations (
  archive_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  archive_date date NOT NULL UNIQUE DEFAULT public.ist_today(),
  previewed_at timestamptz NOT NULL DEFAULT now(),
  saved_to_pc boolean NOT NULL DEFAULT false,
  pc_folder_path text NOT NULL DEFAULT '',
  email_sent boolean NOT NULL DEFAULT false,
  email_recipients text NOT NULL DEFAULT '',
  email_method text NOT NULL DEFAULT 'NONE' CHECK (email_method IN ('NONE', 'EML_ATTACHMENT', 'MAILTO_APP', 'WEBMAIL_COPY')),
  docs_ready_count integer NOT NULL DEFAULT 0,
  stack_snapshot_hash text NOT NULL DEFAULT '',
  weekly_hdd_synced boolean NOT NULL DEFAULT false,
  hdd_week_key text NOT NULL DEFAULT '',
  hdd_drive_label text NOT NULL DEFAULT '',
  hdd_synced_at timestamptz,
  supervisor_remarks text NOT NULL DEFAULT '',
  confirmed_by uuid REFERENCES public.staff_profiles(user_id),
  confirmed_by_name text NOT NULL DEFAULT '',
  confirmed_by_role text NOT NULL DEFAULT 'SHIFT_SUPERVISOR',
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  manager_status text NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (manager_status IN ('PENDING_REVIEW', 'VERIFIED', 'FLAGGED')),
  manager_verified_by uuid REFERENCES public.staff_profiles(user_id),
  manager_verified_name text,
  manager_verified_at timestamptz,
  manager_remarks text NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_eod_archive_date ON public.eod_archive_confirmations (archive_date DESC);
CREATE INDEX IF NOT EXISTS idx_eod_archive_hdd ON public.eod_archive_confirmations (weekly_hdd_synced, archive_date DESC);

CREATE OR REPLACE FUNCTION public.enforce_eod_archive_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me public.staff_profiles%ROWTYPE;
  v_is_mgr boolean;
  v_is_sup boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_me FROM public.staff_profiles WHERE user_id = auth.uid();
  IF NOT FOUND OR v_me.is_active IS NOT TRUE OR v_me.account_locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'Inactive or locked user cannot write EOD archive records.';
  END IF;

  v_is_mgr := (v_me.role IN ('OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN') OR (v_me.active_roles && ARRAY['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']::text[]));
  v_is_sup := (v_me.role = 'SHIFT_SUPERVISOR' OR (v_me.active_roles && ARRAY['SHIFT_SUPERVISOR']::text[]));

  IF NOT v_is_mgr AND NOT v_is_sup THEN
    RAISE EXCEPTION 'RBAC Violation: Only Supervisor, Manager, or Agency Head can update EOD Archive records.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.saved_to_pc IS NOT TRUE THEN
      RAISE EXCEPTION 'EOD Document Stack must be confirmed saved onto Agency PC.';
    END IF;
    NEW.confirmed_by := v_me.user_id;
    NEW.confirmed_by_name := COALESCE(NULLIF(trim(v_me.full_name), ''), NEW.confirmed_by_name);
    NEW.confirmed_by_role := v_me.role;
    NEW.confirmed_at := now();
    NEW.manager_status := 'PENDING_REVIEW';
    NEW.manager_verified_by := NULL;
    NEW.manager_verified_name := NULL;
    NEW.manager_verified_at := NULL;
    NEW.manager_remarks := '';
    RETURN NEW;
  END IF;

  IF NOT v_is_mgr THEN
    -- Supervisor resubmission: reset Manager review state and block self-verification
    IF NEW.saved_to_pc IS NOT TRUE THEN
      RAISE EXCEPTION 'EOD Document Stack must be confirmed saved onto Agency PC.';
    END IF;
    NEW.confirmed_by := v_me.user_id;
    NEW.confirmed_by_name := COALESCE(NULLIF(trim(v_me.full_name), ''), NEW.confirmed_by_name);
    NEW.confirmed_by_role := v_me.role;
    NEW.confirmed_at := now();
    NEW.manager_status := 'PENDING_REVIEW';
    NEW.manager_verified_by := NULL;
    NEW.manager_verified_name := NULL;
    NEW.manager_verified_at := NULL;
    NEW.manager_remarks := '';
    RETURN NEW;
  END IF;

  -- Manager / Agency Head / Superadmin review OR fallback confirmation
  IF NEW.manager_status IN ('VERIFIED', 'FLAGGED') AND (
    NEW.manager_status IS DISTINCT FROM OLD.manager_status
    OR NEW.manager_remarks IS DISTINCT FROM OLD.manager_remarks
  ) THEN
    NEW.manager_verified_by := v_me.user_id;
    NEW.manager_verified_name := COALESCE(NULLIF(trim(v_me.full_name), ''), NEW.manager_verified_name);
    NEW.manager_verified_at := now();
  ELSIF NEW.saved_to_pc IS TRUE AND NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at THEN
    NEW.confirmed_by := v_me.user_id;
    NEW.confirmed_by_name := COALESCE(NULLIF(trim(v_me.full_name), ''), NEW.confirmed_by_name);
    NEW.confirmed_by_role := v_me.role;
    NEW.confirmed_at := now();
    NEW.manager_status := 'PENDING_REVIEW';
    NEW.manager_verified_by := NULL;
    NEW.manager_verified_name := NULL;
    NEW.manager_verified_at := NULL;
    NEW.manager_remarks := '';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_eod_archive_write ON public.eod_archive_confirmations;
CREATE TRIGGER trg_enforce_eod_archive_write
  BEFORE INSERT OR UPDATE ON public.eod_archive_confirmations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_eod_archive_write();

ALTER TABLE public.eod_archive_confirmations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS eod_arch_select ON public.eod_archive_confirmations;
CREATE POLICY eod_arch_select ON public.eod_archive_confirmations
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR')
          OR me.active_roles && ARRAY['SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR', 'AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR']::text[]
        )
    )
  );

DROP POLICY IF EXISTS eod_arch_insert ON public.eod_archive_confirmations;
CREATE POLICY eod_arch_insert ON public.eod_archive_confirmations
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SHIFT_SUPERVISOR', 'OPS_MANAGER', 'SUPERADMIN')
          OR me.active_roles && ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'SUPERADMIN']::text[]
        )
    )
  );

DROP POLICY IF EXISTS eod_arch_update ON public.eod_archive_confirmations;
CREATE POLICY eod_arch_update ON public.eod_archive_confirmations
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN')
          OR me.active_roles && ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']::text[]
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.staff_profiles me
      WHERE me.user_id = auth.uid()
        AND me.is_active = true
        AND me.account_locked_at IS NULL
        AND (
          me.role IN ('SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN')
          OR me.active_roles && ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']::text[]
        )
    )
  );

REVOKE DELETE, TRUNCATE ON public.eod_archive_confirmations FROM anon, authenticated;


-- ============================================================================
-- CLEAN FIRST-TIME ROLE DATA SEEDING, 3-STAGE VETTING & ATTENDANCE APPROVAL
-- 1. Supervisor (SHIFT_SUPERVISOR) marks P/L/A -> PENDING_MANAGER_APPROVAL -> Manager Approves
-- 2. Vehicle Onboarding: Driver adds Vehicle (Insurance req, PUC optional) -> Supervisor Vets -> Manager Approves
-- 3. Initial Godown Opening Stock & Accounts Format: 3-stage vetting + complete_role_first_run_setup()
-- ============================================================================

-- 1. STAFF ATTENDANCE: SUPERVISOR MARKING -> MANAGER APPROVAL GATE BEFORE MORNING REPORT
ALTER TABLE public.staff_attendance_register
  ADD COLUMN IF NOT EXISTS marked_by_role text NOT NULL DEFAULT 'OPS_MANAGER',
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('PENDING_MANAGER_APPROVAL', 'APPROVED')),
  ADD COLUMN IF NOT EXISTS manager_approved_by uuid REFERENCES public.staff_profiles(user_id),
  ADD COLUMN IF NOT EXISTS manager_approved_name text,
  ADD COLUMN IF NOT EXISTS manager_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS manager_approval_remarks text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.enforce_attendance_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_emp record;
  v_mk text := to_char(NEW.attendance_date, 'YYYY-MM');
  v_is_mgr_or_head boolean := false;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.monthly_attendance_signoffs mas
    WHERE mas.month_key = v_mk AND mas.status = 'HEAD_COUNTERSIGNED'
  ) THEN
    RAISE EXCEPTION 'Monthly attendance register for % is Agency Head countersigned and locked.', v_mk;
  END IF;

  SELECT sp.role, sp.pay_role, sp.is_active INTO v_emp FROM public.staff_profiles sp WHERE sp.user_id = NEW.user_id;
  IF NOT FOUND OR NOT v_emp.is_active OR COALESCE(NULLIF(trim(COALESCE(v_emp.pay_role, '')), ''), v_emp.role) NOT IN ('GODOWN_KEEPER', 'DRIVER', 'CO_DRIVER', 'BILLING_CLERK', 'ACCOUNTS', 'MECHANIC') THEN
    RAISE EXCEPTION 'Attendance register tracks active agency security-pass pay-role employees only (Single Pay Rule).';
  END IF;

  IF v_uid IS NOT NULL THEN
    SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_prof
      FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
    v_is_mgr_or_head := (public.my_role_rank() <= 2);
    IF NOT FOUND OR NOT v_prof.is_active OR (NOT v_is_mgr_or_head AND NOT ('SHIFT_SUPERVISOR' = ANY(public.my_active_roles()))) THEN
      RAISE EXCEPTION 'Only Manager, Supervisor, or Agency Head can mark attendance.';
    END IF;

    IF TG_OP = 'UPDATE' AND v_is_mgr_or_head AND NEW.approval_status = 'APPROVED' AND OLD.approval_status = 'PENDING_MANAGER_APPROVAL' AND NEW.status = OLD.status THEN
      -- Manager approving Supervisor-marked attendance row without changing status
      NEW.marked_by := OLD.marked_by;
      NEW.marked_by_name := OLD.marked_by_name;
      NEW.marked_by_role := OLD.marked_by_role;
      NEW.marked_at := OLD.marked_at;
      NEW.manager_approved_by := v_uid;
      NEW.manager_approved_name := v_prof.full_name;
      NEW.manager_approved_at := now();
      RETURN NEW;
    END IF;

    NEW.marked_by := v_uid;
    NEW.marked_by_name := v_prof.full_name;
    NEW.marked_at := now();

    IF v_is_mgr_or_head THEN
      NEW.marked_by_role := v_prof.role;
      NEW.approval_status := 'APPROVED';
      NEW.manager_approved_by := v_uid;
      NEW.manager_approved_name := v_prof.full_name;
      NEW.manager_approved_at := now();
    ELSE
      NEW.marked_by_role := 'SHIFT_SUPERVISOR';
      NEW.approval_status := 'PENDING_MANAGER_APPROVAL';
      NEW.manager_approved_by := NULL;
      NEW.manager_approved_name := NULL;
      NEW.manager_approved_at := NULL;
      NEW.manager_approval_remarks := '';
    END IF;
  ELSE
    NEW.marked_at := now();
  END IF;
  RETURN NEW;
END;
$$;

-- 2. VEHICLE COMPLIANCE: DRIVER CAN ADD VEHICLES (INSURANCE REQ, PUC OPTIONAL) -> SUPERVISOR VET -> MANAGER APPROVE
ALTER TABLE public.vehicle_compliance
  ALTER COLUMN puc_cert_no DROP NOT NULL,
  ALTER COLUMN puc_cert_no SET DEFAULT '',
  ALTER COLUMN puc_valid_upto DROP NOT NULL,
  ALTER COLUMN fire_extinguisher_due DROP NOT NULL,
  ALTER COLUMN insurer_name DROP NOT NULL,
  ALTER COLUMN insurer_name SET DEFAULT '';

ALTER TABLE public.vehicle_compliance
  ADD COLUMN IF NOT EXISTS onboarding_status text NOT NULL DEFAULT 'APPROVED' CHECK (onboarding_status IN ('PENDING_SUPERVISOR', 'PENDING_MANAGER', 'APPROVED', 'RETURNED')),
  ADD COLUMN IF NOT EXISTS submitted_by uuid REFERENCES public.staff_profiles(user_id),
  ADD COLUMN IF NOT EXISTS submitted_by_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS supervisor_vetted_by uuid REFERENCES public.staff_profiles(user_id),
  ADD COLUMN IF NOT EXISTS supervisor_vetted_name text,
  ADD COLUMN IF NOT EXISTS supervisor_vetted_at timestamptz,
  ADD COLUMN IF NOT EXISTS supervisor_remarks text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS manager_approved_by uuid REFERENCES public.staff_profiles(user_id),
  ADD COLUMN IF NOT EXISTS manager_approved_name text,
  ADD COLUMN IF NOT EXISTS manager_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS manager_remarks text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.enforce_vehicle_onboarding()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_is_mgr boolean;
  v_is_sup boolean;
  v_is_drv boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT sp.full_name, sp.role, sp.is_active INTO v_prof FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  v_is_mgr := (public.my_role_rank() <= 2);
  v_is_sup := ('SHIFT_SUPERVISOR' = ANY(public.my_active_roles()));
  v_is_drv := (public.my_active_roles() && ARRAY['DRIVER', 'CO_DRIVER']);

  IF NOT FOUND OR NOT v_prof.is_active OR (NOT v_is_mgr AND NOT v_is_sup AND NOT v_is_drv) THEN
    RAISE EXCEPTION 'Unauthorized vehicle record modification.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.submitted_by := v_uid;
    NEW.submitted_by_name := COALESCE(NULLIF(trim(v_prof.full_name), ''), NEW.submitted_by_name);
    NEW.submitted_at := now();
    IF v_is_mgr THEN
      NEW.onboarding_status := COALESCE(NULLIF(NEW.onboarding_status, ''), 'APPROVED');
      IF NEW.onboarding_status = 'APPROVED' THEN
        NEW.manager_approved_by := v_uid;
        NEW.manager_approved_name := v_prof.full_name;
        NEW.manager_approved_at := now();
      END IF;
    ELSIF v_is_sup THEN
      NEW.onboarding_status := 'PENDING_MANAGER';
      NEW.supervisor_vetted_by := v_uid;
      NEW.supervisor_vetted_name := v_prof.full_name;
      NEW.supervisor_vetted_at := now();
      NEW.manager_approved_by := NULL;
      NEW.manager_approved_name := NULL;
      NEW.manager_approved_at := NULL;
    ELSE
      NEW.onboarding_status := 'PENDING_SUPERVISOR';
      NEW.supervisor_vetted_by := NULL;
      NEW.supervisor_vetted_name := NULL;
      NEW.supervisor_vetted_at := NULL;
      NEW.manager_approved_by := NULL;
      NEW.manager_approved_name := NULL;
      NEW.manager_approved_at := NULL;
    END IF;
    NEW.updated_by := v_uid;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- UPDATE rules
  NEW.updated_by := v_uid;
  NEW.updated_at := now();
  IF v_is_mgr THEN
    IF NEW.onboarding_status = 'APPROVED' AND OLD.onboarding_status IS DISTINCT FROM 'APPROVED' THEN
      NEW.manager_approved_by := v_uid;
      NEW.manager_approved_name := v_prof.full_name;
      NEW.manager_approved_at := now();
    ELSIF NEW.onboarding_status = 'RETURNED' THEN
      NEW.manager_approved_by := v_uid;
      NEW.manager_approved_name := v_prof.full_name;
      NEW.manager_approved_at := now();
    END IF;
    RETURN NEW;
  END IF;

  IF v_is_sup THEN
    IF NEW.onboarding_status = 'APPROVED' THEN
      RAISE EXCEPTION 'Maker-Checker Violation: Only Manager or Agency Head can grant final vehicle approval.';
    END IF;
    IF NEW.onboarding_status IN ('PENDING_MANAGER', 'RETURNED') THEN
      NEW.supervisor_vetted_by := v_uid;
      NEW.supervisor_vetted_name := v_prof.full_name;
      NEW.supervisor_vetted_at := now();
    END IF;
    RETURN NEW;
  END IF;

  -- Driver updating own returned/pending submission
  IF OLD.submitted_by IS DISTINCT FROM v_uid
     AND current_setting('app.driver_doc_update_rpc', true) IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'Drivers can only revise their own pending or returned vehicle submission.';
  END IF;
  NEW.onboarding_status := 'PENDING_SUPERVISOR';
  NEW.supervisor_vetted_by := NULL;
  NEW.supervisor_vetted_name := NULL;
  NEW.supervisor_vetted_at := NULL;
  NEW.manager_approved_by := NULL;
  NEW.manager_approved_name := NULL;
  NEW.manager_approved_at := NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_vehicle_onboarding ON public.vehicle_compliance;
CREATE TRIGGER trg_enforce_vehicle_onboarding
  BEFORE INSERT OR UPDATE ON public.vehicle_compliance
  FOR EACH ROW EXECUTE FUNCTION public.enforce_vehicle_onboarding();

DROP POLICY IF EXISTS vehicle_insert_policy ON public.vehicle_compliance;
CREATE POLICY vehicle_insert_policy ON public.vehicle_compliance FOR INSERT TO authenticated
WITH CHECK (
  public.has_cleared_login_gates()
  AND NOT public.is_executive_viewer()
  AND (public.my_role_rank() <= 2 OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'DRIVER', 'CO_DRIVER']))
);

DROP POLICY IF EXISTS vehicle_update_policy ON public.vehicle_compliance;
CREATE POLICY vehicle_update_policy ON public.vehicle_compliance FOR UPDATE TO authenticated
USING (
  public.has_cleared_login_gates()
  AND NOT public.is_executive_viewer()
  AND (
    public.my_role_rank() <= 2
    OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
    OR (public.has_any_role(ARRAY['DRIVER', 'CO_DRIVER']) AND submitted_by = auth.uid())
  )
)
WITH CHECK (
  public.has_cleared_login_gates()
  AND NOT public.is_executive_viewer()
  AND (
    public.my_role_rank() <= 2
    OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
    OR (public.has_any_role(ARRAY['DRIVER', 'CO_DRIVER']) AND submitted_by = auth.uid())
  )
);

-- 3. GODOWN INITIAL OPENING STOCK ONBOARDING (3-STAGE VETTING)
ALTER TABLE public.godown_stock_entries
  ADD COLUMN IF NOT EXISTS onboarding_status text NOT NULL DEFAULT 'APPROVED' CHECK (onboarding_status IN ('PENDING_SUPERVISOR', 'PENDING_MANAGER', 'APPROVED', 'RETURNED')),
  ADD COLUMN IF NOT EXISTS is_initial_seed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS supervisor_vetted_by uuid REFERENCES public.staff_profiles(user_id),
  ADD COLUMN IF NOT EXISTS supervisor_vetted_name text,
  ADD COLUMN IF NOT EXISTS supervisor_vetted_at timestamptz,
  ADD COLUMN IF NOT EXISTS supervisor_remarks text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS manager_approved_by uuid REFERENCES public.staff_profiles(user_id),
  ADD COLUMN IF NOT EXISTS manager_approved_name text,
  ADD COLUMN IF NOT EXISTS manager_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS manager_remarks text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.enforce_stock_onboarding_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_is_mgr boolean;
  v_is_sup boolean;
BEGIN
  IF v_uid IS NULL OR NEW.is_initial_seed IS NOT TRUE THEN
    RETURN NEW;
  END IF;
  SELECT sp.full_name, sp.role, sp.is_active INTO v_prof FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  v_is_mgr := (public.my_role_rank() <= 2);
  v_is_sup := ('SHIFT_SUPERVISOR' = ANY(public.my_active_roles()));

  IF TG_OP = 'INSERT' THEN
    IF v_is_mgr THEN
      NEW.onboarding_status := COALESCE(NULLIF(NEW.onboarding_status, ''), 'APPROVED');
      IF NEW.onboarding_status = 'APPROVED' THEN
        NEW.manager_approved_by := v_uid;
        NEW.manager_approved_name := v_prof.full_name;
        NEW.manager_approved_at := now();
      END IF;
    ELSIF v_is_sup THEN
      NEW.onboarding_status := 'PENDING_MANAGER';
      NEW.supervisor_vetted_by := v_uid;
      NEW.supervisor_vetted_name := v_prof.full_name;
      NEW.supervisor_vetted_at := now();
    ELSE
      NEW.onboarding_status := 'PENDING_SUPERVISOR';
      NEW.supervisor_vetted_by := NULL;
      NEW.manager_approved_by := NULL;
    END IF;
    RETURN NEW;
  END IF;

  IF v_is_mgr THEN
    IF NEW.onboarding_status IN ('APPROVED', 'RETURNED') AND NEW.onboarding_status IS DISTINCT FROM OLD.onboarding_status THEN
      NEW.manager_approved_by := v_uid;
      NEW.manager_approved_name := v_prof.full_name;
      NEW.manager_approved_at := now();
    END IF;
  ELSIF v_is_sup THEN
    IF NEW.onboarding_status = 'APPROVED' THEN
      RAISE EXCEPTION 'Maker-Checker Violation: Only Manager or Agency Head can grant final Initial Opening Stock approval.';
    END IF;
    IF NEW.onboarding_status IN ('PENDING_MANAGER', 'RETURNED') THEN
      NEW.supervisor_vetted_by := v_uid;
      NEW.supervisor_vetted_name := v_prof.full_name;
      NEW.supervisor_vetted_at := now();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_z_enforce_stock_onboarding ON public.godown_stock_entries;
CREATE TRIGGER trg_z_enforce_stock_onboarding
  BEFORE INSERT OR UPDATE ON public.godown_stock_entries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_stock_onboarding_workflow();

-- 4. ACCOUNTS FORMAT APPROVAL RPC + UPDATE SAVE RPC WITH 3-STAGE STATUS
CREATE OR REPLACE FUNCTION public.save_accounts_expense_format(
  p_name text,
  p_path text DEFAULT NULL,
  p_data_url text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller record;
  v_cfg jsonb;
  v_clean_path text := NULLIF(trim(COALESCE(p_path, '')), '');
  v_clean_data text := NULLIF(trim(COALESCE(p_data_url, '')), '');
  v_is_mgr boolean := false;
  v_fmt jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT sp.full_name, sp.mobile_no, sp.role INTO v_caller
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid AND sp.is_active = true;
  v_is_mgr := (public.my_role_rank() <= 2);
  IF NOT FOUND OR public.is_executive_viewer() OR NOT (public.my_active_roles() && ARRAY['ACCOUNTS', 'OPS_MANAGER', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Accounts or Manager can upload the Station Expense Approval Format.';
  END IF;
  IF v_clean_path IS NULL AND v_clean_data IS NULL THEN
    RAISE EXCEPTION 'Expense Approval Format file (Image or PDF) is required.';
  END IF;
  IF v_clean_path IS NOT NULL AND (
    v_clean_path !~ '^expense-formats/[A-Za-z0-9._/-]+$'
    OR v_clean_path ~ '\.\.'
    OR v_clean_path ~ '//'
  ) THEN
    RAISE EXCEPTION 'Invalid Expense Approval Format storage path.';
  END IF;
  IF v_clean_data IS NOT NULL AND (
    length(v_clean_data) > 500000
    OR v_clean_data !~ '^data:(image/(jpeg|jpg|png|webp)|application/pdf);base64,[A-Za-z0-9+/=]+$'
  ) THEN
    RAISE EXCEPTION 'Expense Approval Format must be a valid JPEG/PNG/WebP image or PDF (<= 375 KB base64).';
  END IF;

  v_fmt := jsonb_build_object(
    'name', left(trim(COALESCE(NULLIF(p_name, ''), 'Expense_Approval_Format')), 140),
    'path', v_clean_path,
    'dataUrl', v_clean_data,
    'uploadedBy', v_uid,
    'uploadedByName', v_caller.full_name,
    'uploadedAt', now(),
    'onboarding_status', CASE WHEN v_is_mgr THEN 'APPROVED' ELSE 'PENDING_SUPERVISOR' END,
    'supervisor_vetted_name', CASE WHEN v_is_mgr THEN v_caller.full_name ELSE NULL END,
    'manager_approved_name', CASE WHEN v_is_mgr THEN v_caller.full_name ELSE NULL END,
    'manager_approved_at', CASE WHEN v_is_mgr THEN to_jsonb(now()) ELSE 'null'::jsonb END
  );

  SELECT COALESCE(config_json, '{}'::jsonb) INTO v_cfg FROM public.agency_config WHERE config_key = 'main';
  v_cfg := jsonb_set(v_cfg, '{accountsExpenseFormat}', v_fmt, true);
  PERFORM set_config('app.cfg_rpc', '1', true);
  INSERT INTO public.agency_config (config_key, config_json, updated_by, updated_by_name, updated_at)
  VALUES ('main', v_cfg, v_uid, v_caller.full_name, now())
  ON CONFLICT (config_key) DO UPDATE
    SET config_json = EXCLUDED.config_json,
        updated_by = v_uid,
        updated_by_name = v_caller.full_name,
        updated_at = now();
  PERFORM set_config('app.cfg_rpc', '0', true);

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_caller.full_name, v_caller.mobile_no, v_caller.role, 'ACCOUNTS_EXPENSE_FORMAT_UPDATED',
    jsonb_build_object('format_name', v_fmt->>'name', 'onboarding_status', v_fmt->>'onboarding_status'), 'rpc');

  RETURN v_fmt;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_accounts_expense_format(
  p_action text,
  p_remarks text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller record;
  v_cfg jsonb;
  v_fmt jsonb;
  v_act text := upper(trim(COALESCE(p_action, '')));
  v_rem text := left(trim(COALESCE(p_remarks, '')), 300);
  v_is_mgr boolean;
  v_is_sup boolean;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT sp.full_name, sp.mobile_no, sp.role INTO v_caller
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid AND sp.is_active = true;
  v_is_mgr := (public.my_role_rank() <= 2);
  v_is_sup := ('SHIFT_SUPERVISOR' = ANY(public.my_active_roles()));
  IF NOT FOUND OR public.is_executive_viewer() OR (NOT v_is_mgr AND NOT v_is_sup) THEN
    RAISE EXCEPTION 'Only Supervisor or Manager can review Accounts Station Expense Format.';
  END IF;
  IF v_act NOT IN ('SUPERVISOR_VET', 'MANAGER_APPROVE', 'RETURN') THEN
    RAISE EXCEPTION 'Invalid review action.';
  END IF;
  IF v_act = 'MANAGER_APPROVE' AND NOT v_is_mgr THEN
    RAISE EXCEPTION 'Maker-Checker Violation: Only Manager or Agency Head can approve Accounts Expense Format.';
  END IF;
  IF v_act = 'RETURN' AND length(v_rem) < 4 THEN
    RAISE EXCEPTION 'Enter return reason (>= 4 characters).';
  END IF;

  SELECT COALESCE(config_json, '{}'::jsonb) INTO v_cfg FROM public.agency_config WHERE config_key = 'main';
  v_fmt := v_cfg->'accountsExpenseFormat';
  IF v_fmt IS NULL OR jsonb_typeof(v_fmt) <> 'object' THEN
    RAISE EXCEPTION 'No Station Expense Approval Format uploaded yet.';
  END IF;

  IF v_act = 'SUPERVISOR_VET' THEN
    v_fmt := v_fmt || jsonb_build_object(
      'onboarding_status', 'PENDING_MANAGER',
      'supervisor_vetted_by', v_uid,
      'supervisor_vetted_name', v_caller.full_name,
      'supervisor_vetted_at', now(),
      'supervisor_remarks', v_rem
    );
  ELSIF v_act = 'MANAGER_APPROVE' THEN
    v_fmt := v_fmt || jsonb_build_object(
      'onboarding_status', 'APPROVED',
      'manager_approved_by', v_uid,
      'manager_approved_name', v_caller.full_name,
      'manager_approved_at', now(),
      'manager_remarks', v_rem
    );
  ELSE
    v_fmt := v_fmt || jsonb_build_object(
      'onboarding_status', 'RETURNED',
      'returned_by_name', v_caller.full_name,
      'returned_at', now(),
      'manager_remarks', CASE WHEN v_is_mgr THEN v_rem ELSE COALESCE(v_fmt->>'manager_remarks', '') END,
      'supervisor_remarks', CASE WHEN v_is_sup AND NOT v_is_mgr THEN v_rem ELSE COALESCE(v_fmt->>'supervisor_remarks', '') END
    );
  END IF;

  v_cfg := jsonb_set(v_cfg, '{accountsExpenseFormat}', v_fmt, true);
  PERFORM set_config('app.cfg_rpc', '1', true);
  UPDATE public.agency_config
     SET config_json = v_cfg,
         updated_by = v_uid,
         updated_by_name = v_caller.full_name,
         updated_at = now()
   WHERE config_key = 'main';
  PERFORM set_config('app.cfg_rpc', '0', true);

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_caller.full_name, v_caller.mobile_no, v_caller.role, 'ACCOUNTS_EXPENSE_FORMAT_REVIEWED',
    jsonb_build_object('action', v_act, 'remarks', v_rem), 'rpc');

  RETURN v_fmt;
END;
$$;
REVOKE ALL ON FUNCTION public.review_accounts_expense_format(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_accounts_expense_format(text, text) TO authenticated;

-- 5. COMPLETE ROLE FIRST-RUN SETUP RPC FOR NON-LEADERSHIP OPERATIONAL ROLES
CREATE OR REPLACE FUNCTION public.complete_role_first_run_setup()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.staff_profiles%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  SELECT * INTO v_prof FROM public.staff_profiles WHERE user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR v_prof.account_locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'Inactive or locked user cannot complete onboarding.';
  END IF;
  IF v_prof.must_change_password = true THEN
    RAISE EXCEPTION 'Change default password first.';
  END IF;
  IF public.is_executive_viewer() THEN
    RAISE EXCEPTION 'READ-ONLY EXECUTIVE ACCOUNT';
  END IF;

  PERFORM set_config('app.staff_rpc', '1', true);
  UPDATE public.staff_profiles
     SET staff_roster_verified = true
   WHERE user_id = v_uid;
  PERFORM set_config('app.staff_rpc', '0', true);

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_prof.full_name, v_prof.mobile_no, v_prof.role, 'ROLE_FIRST_RUN_COMPLETED',
    jsonb_build_object('role', v_prof.role), 'rpc');

  RETURN jsonb_build_object('user_id', v_uid, 'staff_roster_verified', true);
END;
$$;
REVOKE ALL ON FUNCTION public.complete_role_first_run_setup() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_role_first_run_setup() TO authenticated;

-- ============================================================================
-- 25. TRIALS V1: IOCL PAD LEDGER, PLANT STOCK-IN BILLING ACK,
--     LGS TRUCKLOAD DAILY REMINDERS & MAX-2 SIMULTANEOUS SESSIONS
-- ============================================================================

-- 25A. Relax audit_logs CHECK to structured uppercase ASCII token so all new
--      operational workflow audit events log cleanly without constraint drift.
ALTER TABLE public.login_audit_logs DROP CONSTRAINT IF EXISTS login_audit_logs_action_type_check;
ALTER TABLE public.login_audit_logs ADD CONSTRAINT login_audit_logs_action_type_check
  CHECK (action_type ~ '^[A-Z0-9_]{2,64}$');

-- 25B. Expand godown_stock_entries for PAID_PAD + Billing Stock-In Acknowledgement
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT c.conname
      FROM pg_constraint c
     WHERE c.conrelid = 'public.godown_stock_entries'::regclass
       AND c.contype = 'c'
       AND pg_get_constraintdef(c.oid) ILIKE '%payment_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.godown_stock_entries DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.godown_stock_entries
  ADD CONSTRAINT godown_stock_entries_payment_status_check
  CHECK (payment_status IN ('PAID', 'PAID_PAD', 'CREDIT', 'CLEARED'));

ALTER TABLE public.godown_stock_entries
  ADD COLUMN IF NOT EXISTS pad_deducted_inr numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS billing_acknowledged_at timestamptz,
  ADD COLUMN IF NOT EXISTS billing_acknowledged_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS billing_acknowledged_name text;

CREATE OR REPLACE FUNCTION public.acknowledge_plant_stock_billing(p_entry_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.staff_profiles%ROWTYPE;
  v_row public.godown_stock_entries%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT * INTO v_prof FROM public.staff_profiles WHERE user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;
  IF NOT (public.my_active_roles() && ARRAY['BILLING_CLERK', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Billing Clerk, Manager, or Agency Head can acknowledge Plant Stock In.';
  END IF;

  SELECT * INTO v_row FROM public.godown_stock_entries WHERE entry_id = p_entry_id;
  IF NOT FOUND OR v_row.entry_type <> 'PLANT_RECEIPT' THEN
    RAISE EXCEPTION 'Plant stock receipt entry not found.';
  END IF;

  UPDATE public.godown_stock_entries
     SET billing_acknowledged_at = COALESCE(billing_acknowledged_at, now()),
         billing_acknowledged_by = COALESCE(billing_acknowledged_by, v_uid),
         billing_acknowledged_name = COALESCE(billing_acknowledged_name, v_prof.full_name)
   WHERE entry_id = p_entry_id
   RETURNING * INTO v_row;

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_prof.full_name, v_prof.mobile_no, v_prof.role, 'PLANT_STOCK_BILLING_ACK',
    jsonb_build_object('entry_id', v_row.entry_id, 'challan_no', v_row.challan_no, 'filled_14kg', v_row.filled_14kg), 'rpc');

  RETURN to_jsonb(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.acknowledge_plant_stock_billing(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acknowledge_plant_stock_billing(uuid) TO authenticated;

-- 25C. IOCL PAD Ledger + Atomic Balance/Refill/Debit RPCs
CREATE TABLE IF NOT EXISTS public.iocl_pad_ledger (
  pad_txn_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  txn_date date NOT NULL DEFAULT public.ist_today(),
  txn_type text NOT NULL CHECK (txn_type IN ('OPENING_INIT', 'REFILL_CREDIT', 'STOCK_RECEIPT_DEBIT', 'ADJUSTMENT')),
  amount_inr numeric(14,2) NOT NULL CHECK (amount_inr >= 0),
  balance_after_inr numeric(14,2) NOT NULL,
  stock_entry_id uuid REFERENCES public.godown_stock_entries(entry_id) ON DELETE SET NULL,
  reference_no text DEFAULT '',
  remarks text DEFAULT '',
  created_by uuid REFERENCES auth.users(id),
  created_by_name text,
  created_by_role text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_iocl_pad_ledger_created ON public.iocl_pad_ledger (created_at DESC, pad_txn_id DESC);

ALTER TABLE public.iocl_pad_ledger ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pad_read_scoped ON public.iocl_pad_ledger;
CREATE POLICY pad_read_scoped ON public.iocl_pad_ledger FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates()
  AND (
    public.my_role_rank() <= 2
    OR public.has_any_role(ARRAY['ACCOUNTS'])
    OR public.is_executive_viewer()
  )
);

CREATE OR REPLACE FUNCTION public.initiate_pad_balance(
  p_balance_inr numeric,
  p_as_of_date date DEFAULT public.ist_today(),
  p_reference_no text DEFAULT '',
  p_remarks text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.staff_profiles%ROWTYPE;
  v_row public.iocl_pad_ledger%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT * INTO v_prof FROM public.staff_profiles WHERE user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;
  IF NOT (public.my_active_roles() && ARRAY['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Accounts, Manager, or Agency Head can initiate IOCL PAD balance.';
  END IF;
  IF p_balance_inr IS NULL OR p_balance_inr < 0 THEN
    RAISE EXCEPTION 'PAD balance must be >= ₹0.';
  END IF;

  INSERT INTO public.iocl_pad_ledger (
    txn_date, txn_type, amount_inr, balance_after_inr, reference_no, remarks, created_by, created_by_name, created_by_role
  ) VALUES (
    COALESCE(p_as_of_date, public.ist_today()),
    'OPENING_INIT',
    round(p_balance_inr, 2),
    round(p_balance_inr, 2),
    left(trim(COALESCE(p_reference_no, '')), 80),
    left(trim(COALESCE(p_remarks, 'Initial PAD balance initiated')), 250),
    v_uid,
    v_prof.full_name,
    v_prof.role
  )
  RETURNING * INTO v_row;

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_prof.full_name, v_prof.mobile_no, v_prof.role, 'PAD_BALANCE_INITIATED',
    jsonb_build_object('pad_txn_id', v_row.pad_txn_id, 'balance_after_inr', v_row.balance_after_inr, 'txn_date', v_row.txn_date), 'rpc');

  RETURN to_jsonb(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.initiate_pad_balance(numeric, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.initiate_pad_balance(numeric, date, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.topup_pad_balance(
  p_amount_inr numeric,
  p_txn_date date DEFAULT public.ist_today(),
  p_reference_no text DEFAULT '',
  p_remarks text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.staff_profiles%ROWTYPE;
  v_prev numeric(14,2) := 0;
  v_next numeric(14,2);
  v_row public.iocl_pad_ledger%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT * INTO v_prof FROM public.staff_profiles WHERE user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;
  IF NOT (public.my_active_roles() && ARRAY['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Accounts, Manager, or Agency Head can record PAD refill.';
  END IF;
  IF p_amount_inr IS NULL OR p_amount_inr <= 0 THEN
    RAISE EXCEPTION 'PAD refill amount must be greater than ₹0.';
  END IF;

  SELECT l.balance_after_inr INTO v_prev
    FROM public.iocl_pad_ledger l
   ORDER BY l.created_at DESC, l.pad_txn_id DESC
   LIMIT 1;
  v_prev := COALESCE(v_prev, 0);
  v_next := round(v_prev + p_amount_inr, 2);

  INSERT INTO public.iocl_pad_ledger (
    txn_date, txn_type, amount_inr, balance_after_inr, reference_no, remarks, created_by, created_by_name, created_by_role
  ) VALUES (
    COALESCE(p_txn_date, public.ist_today()),
    'REFILL_CREDIT',
    round(p_amount_inr, 2),
    v_next,
    left(trim(COALESCE(p_reference_no, '')), 80),
    left(trim(COALESCE(p_remarks, 'IOCL PAD Refill / Deposit')), 250),
    v_uid,
    v_prof.full_name,
    v_prof.role
  )
  RETURNING * INTO v_row;

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_prof.full_name, v_prof.mobile_no, v_prof.role, 'PAD_REFILL_CREDITED',
    jsonb_build_object('pad_txn_id', v_row.pad_txn_id, 'amount_inr', v_row.amount_inr, 'balance_after_inr', v_row.balance_after_inr), 'rpc');

  RETURN to_jsonb(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.topup_pad_balance(numeric, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.topup_pad_balance(numeric, date, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_pad_stock_debit(
  p_stock_entry_id uuid,
  p_amount_inr numeric,
  p_txn_date date DEFAULT public.ist_today(),
  p_reference_no text DEFAULT '',
  p_remarks text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.staff_profiles%ROWTYPE;
  v_prev numeric(14,2) := 0;
  v_next numeric(14,2);
  v_row public.iocl_pad_ledger%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT * INTO v_prof FROM public.staff_profiles WHERE user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;
  IF NOT (public.my_active_roles() && ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Unauthorized to record stock intake PAD debit.';
  END IF;
  IF p_amount_inr IS NULL OR p_amount_inr <= 0 THEN
    RAISE EXCEPTION 'Stock debit amount must be > ₹0.';
  END IF;

  SELECT l.balance_after_inr INTO v_prev
    FROM public.iocl_pad_ledger l
   ORDER BY l.created_at DESC, l.pad_txn_id DESC
   LIMIT 1;
  v_prev := COALESCE(v_prev, 0);
  v_next := round(v_prev - p_amount_inr, 2);

  INSERT INTO public.iocl_pad_ledger (
    txn_date, txn_type, amount_inr, balance_after_inr, stock_entry_id, reference_no, remarks, created_by, created_by_name, created_by_role
  ) VALUES (
    COALESCE(p_txn_date, public.ist_today()),
    'STOCK_RECEIPT_DEBIT',
    round(p_amount_inr, 2),
    v_next,
    p_stock_entry_id,
    left(trim(COALESCE(p_reference_no, '')), 80),
    left(trim(COALESCE(p_remarks, 'Plant Stock Receipt PAD expenditure')), 250),
    v_uid,
    v_prof.full_name,
    v_prof.role
  )
  RETURNING * INTO v_row;

  IF p_stock_entry_id IS NOT NULL THEN
    UPDATE public.godown_stock_entries
       SET pad_deducted_inr = round(p_amount_inr, 2)
     WHERE entry_id = p_stock_entry_id;
  END IF;

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_prof.full_name, v_prof.mobile_no, v_prof.role, 'PAD_STOCK_RECEIPT_DEBITED',
    jsonb_build_object('pad_txn_id', v_row.pad_txn_id, 'stock_entry_id', p_stock_entry_id, 'amount_inr', v_row.amount_inr, 'balance_after_inr', v_row.balance_after_inr), 'rpc');

  RETURN to_jsonb(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.record_pad_stock_debit(uuid, numeric, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_pad_stock_debit(uuid, numeric, date, text, text) TO authenticated;

-- 25D. Expand credit_sales for LGS Truckload + Daily Reminder to Manager & Supervisor
ALTER TABLE public.credit_sales
  ADD COLUMN IF NOT EXISTS is_truckload boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS vehicle_or_challan_ref text DEFAULT '',
  ADD COLUMN IF NOT EXISTS daily_reminder_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS last_reminder_forwarded_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_reminder_forwarded_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS last_reminder_forwarded_name text,
  ADD COLUMN IF NOT EXISTS reminder_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bank_credited_date date;

CREATE OR REPLACE FUNCTION public.enforce_credit_sales_workflow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_ref text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT sp.full_name, sp.role, sp.role_rank, sp.is_active INTO v_prof
    FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF length(trim(COALESCE(NEW.party_name, ''))) < 3 OR NEW.amount_inr <= 0 THEN
      RAISE EXCEPTION 'Valid party name and positive credit amount required.';
    END IF;
    NEW.due_date := NEW.sale_date + 5;
    NEW.status := 'CREDIT_PENDING';
    NEW.payment_ref := '';
    NEW.is_truckload := COALESCE(NEW.is_truckload, false);
    NEW.daily_reminder_enabled := COALESCE(NEW.daily_reminder_enabled, true);
    NEW.reminder_count := 0;
    NEW.logged_by := v_uid;
    NEW.logged_by_name := v_prof.full_name;
    NEW.logged_at := now();
    NEW.cleared_by := NULL;
    NEW.cleared_by_name := NULL;
    NEW.cleared_at := NULL;
    RETURN NEW;
  END IF;

  IF OLD.status = 'CLEARED' THEN
    RAISE EXCEPTION 'Credit sale is already cleared and locked.';
  END IF;

  -- Allow forward_credit_daily_reminder RPC to log reminder forwarding on CREDIT_PENDING rows
  IF OLD.status = 'CREDIT_PENDING' AND NEW.status = 'CREDIT_PENDING' AND current_setting('app.credit_reminder_rpc', true) = '1' THEN
    IF NEW.credit_sale_id <> OLD.credit_sale_id
       OR NEW.sale_date <> OLD.sale_date
       OR NEW.party_name <> OLD.party_name
       OR NEW.amount_inr <> OLD.amount_inr
       OR NEW.due_date <> OLD.due_date
       OR NEW.logged_by <> OLD.logged_by THEN
      RAISE EXCEPTION 'Credit sale invoice fields are immutable.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status <> 'CLEARED' THEN
    RAISE EXCEPTION 'Invalid credit sale status transition.';
  END IF;
  IF NOT (public.my_active_roles() && ARRAY['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Accounts, Manager, or Agency Head can clear credit sales.';
  END IF;
  IF OLD.logged_by = v_uid THEN
    RAISE EXCEPTION 'Maker-Checker Violation: Credit sale creator cannot self-clear payment.';
  END IF;
  IF NEW.credit_sale_id <> OLD.credit_sale_id
     OR NEW.sale_date <> OLD.sale_date
     OR NEW.party_name <> OLD.party_name
     OR NEW.amount_inr <> OLD.amount_inr
     OR NEW.due_date <> OLD.due_date
     OR NEW.logged_by <> OLD.logged_by THEN
    RAISE EXCEPTION 'Credit sale invoice fields are immutable.';
  END IF;

  v_ref := trim(COALESCE(NEW.payment_ref, ''));
  IF NOT (v_ref ~ '^[A-Za-z0-9/_-]{6,40}$') THEN
    RAISE EXCEPTION 'Enter a valid UTR / RTGS / UPI reference (6-40 alphanumeric chars).';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.credit_sales c
    WHERE c.credit_sale_id <> OLD.credit_sale_id
      AND c.status = 'CLEARED'
      AND upper(trim(COALESCE(c.payment_ref, ''))) = upper(v_ref)
  ) THEN
    RAISE EXCEPTION 'Duplicate payment reference: this UTR/reference is already cleared on another credit sale.';
  END IF;

  NEW.payment_ref := v_ref;
  NEW.cleared_by := v_uid;
  NEW.cleared_by_name := v_prof.full_name;
  NEW.cleared_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.forward_credit_daily_reminder(
  p_credit_sale_id uuid,
  p_remarks text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.staff_profiles%ROWTYPE;
  v_row public.credit_sales%ROWTYPE;
  v_rem text := left(trim(COALESCE(p_remarks, '')), 250);
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT * INTO v_prof FROM public.staff_profiles WHERE user_id = v_uid;
  IF NOT FOUND OR NOT v_prof.is_active OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;
  IF NOT (public.my_active_roles() && ARRAY['ACCOUNTS', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Accounts, Manager, or Agency Head can forward LGS credit daily reminders.';
  END IF;

  SELECT * INTO v_row FROM public.credit_sales WHERE credit_sale_id = p_credit_sale_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Credit sale record not found.';
  END IF;
  IF v_row.status <> 'CREDIT_PENDING' THEN
    RAISE EXCEPTION 'Credit sale is already cleared and credited in bank.';
  END IF;

  PERFORM set_config('app.credit_reminder_rpc', '1', true);
  UPDATE public.credit_sales
     SET daily_reminder_enabled = true,
         last_reminder_forwarded_at = now(),
         last_reminder_forwarded_by = v_uid,
         last_reminder_forwarded_name = v_prof.full_name,
         reminder_count = COALESCE(reminder_count, 0) + 1,
         remarks = CASE WHEN v_rem <> '' THEN trim(both ' ' FROM concat_ws(' • ', NULLIF(remarks, ''), 'Reminder: ' || v_rem)) ELSE remarks END
   WHERE credit_sale_id = p_credit_sale_id
   RETURNING * INTO v_row;
  PERFORM set_config('app.credit_reminder_rpc', '0', true);

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_prof.full_name, v_prof.mobile_no, v_prof.role, 'CREDIT_DAILY_REMINDER_FORWARDED',
    jsonb_build_object('credit_sale_id', v_row.credit_sale_id, 'party', v_row.party_name, 'amount_inr', v_row.amount_inr, 'reminder_count', v_row.reminder_count), 'rpc');

  RETURN to_jsonb(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.forward_credit_daily_reminder(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.forward_credit_daily_reminder(uuid, text) TO authenticated;

-- 25E. Max 2 Simultaneous Active Logins per User (Silently Evicts Oldest)
CREATE TABLE IF NOT EXISTS public.user_active_sessions (
  session_token text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id) ON DELETE CASCADE,
  device_id text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_active_sessions_user ON public.user_active_sessions (user_id, created_at DESC, session_token DESC);

ALTER TABLE public.user_active_sessions ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.register_user_session(
  p_session_token text,
  p_device text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tok text := left(trim(COALESCE(p_session_token, '')), 120);
  v_cnt integer := 0;
BEGIN
  IF v_uid IS NULL OR length(v_tok) < 8 THEN
    RETURN jsonb_build_object('ok', false, 'active_count', 0);
  END IF;

  INSERT INTO public.user_active_sessions (session_token, user_id, device_id, created_at, last_seen_at)
  VALUES (v_tok, v_uid, left(COALESCE(p_device, ''), 120), now(), now())
  ON CONFLICT (session_token) DO UPDATE
    SET last_seen_at = now(),
        device_id = EXCLUDED.device_id
  WHERE public.user_active_sessions.user_id = v_uid;

  DELETE FROM public.user_active_sessions
   WHERE user_id = v_uid
     AND session_token NOT IN (
       SELECT s.session_token
         FROM public.user_active_sessions s
        WHERE s.user_id = v_uid
        ORDER BY s.created_at DESC, s.session_token DESC
        LIMIT 2
     );

  SELECT count(*)::integer INTO v_cnt FROM public.user_active_sessions WHERE user_id = v_uid;
  RETURN jsonb_build_object('ok', true, 'active_count', v_cnt);
END;
$$;
REVOKE ALL ON FUNCTION public.register_user_session(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_user_session(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.validate_user_session(p_session_token text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tok text := left(trim(COALESCE(p_session_token, '')), 120);
BEGIN
  IF v_uid IS NULL OR length(v_tok) < 8 THEN
    RETURN false;
  END IF;
  UPDATE public.user_active_sessions
     SET last_seen_at = now()
   WHERE user_id = v_uid AND session_token = v_tok;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_user_session(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_user_session(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.revoke_user_session(p_session_token text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tok text := left(trim(COALESCE(p_session_token, '')), 120);
BEGIN
  IF v_uid IS NULL OR length(v_tok) < 8 THEN
    RETURN;
  END IF;
  DELETE FROM public.user_active_sessions
   WHERE user_id = v_uid AND session_token = v_tok;
END;
$$;
REVOKE ALL ON FUNCTION public.revoke_user_session(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_user_session(text) TO authenticated;

-- ============================================================================
-- 26. 7-DAY ESSENTIAL DATA COMPLETION TRACKER & DAY 5 / DAY 7 / 3D / 2D ESCALATION
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.essential_data_trackers (
  tracker_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE NOT NULL REFERENCES public.staff_profiles(user_id) ON DELETE CASCADE,
  role text NOT NULL,
  first_login_date date NOT NULL DEFAULT public.ist_today(),
  due_date date NOT NULL DEFAULT (public.ist_today() + 7),
  status text NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN (
    'IN_PROGRESS',
    'DAY5_REPORTED_MANAGER',
    'DAY7_REPORTED_HEAD',
    'HEAD_RETURNED_3D',
    'MANAGER_DIRECTED_SUP_2D',
    'COMPLETED'
  )),
  billing_baseline_confirmed_at timestamptz,
  day5_reported_at timestamptz,
  day5_reported_by_name text,
  day5_manager_reminder_at timestamptz,
  day5_manager_reminder_count integer NOT NULL DEFAULT 0,
  day7_reported_head_at timestamptz,
  day7_reported_by_name text,
  head_returned_at timestamptz,
  head_return_due_date date,
  head_return_remarks text DEFAULT '',
  mgr_sent_to_sup_at timestamptz,
  mgr_sup_due_date date,
  mgr_sup_remarks text DEFAULT '',
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_essential_data_trackers_status ON public.essential_data_trackers (status, due_date);

ALTER TABLE public.essential_data_trackers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS edt_read_scoped ON public.essential_data_trackers;
CREATE POLICY edt_read_scoped ON public.essential_data_trackers FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates()
  AND (
    user_id = auth.uid()
    OR public.my_role_rank() <= 2
    OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
    OR public.is_executive_viewer()
  )
);

CREATE OR REPLACE FUNCTION public.ensure_essential_data_tracker(p_user_id uuid DEFAULT auth.uid())
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_target uuid := COALESCE(p_user_id, auth.uid());
  v_prof public.staff_profiles%ROWTYPE;
  v_row public.essential_data_trackers%ROWTYPE;
  v_start date := public.ist_today();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF v_target <> v_uid AND public.my_role_rank() > 2 AND NOT ('SHIFT_SUPERVISOR' = ANY(public.my_active_roles())) THEN
    RAISE EXCEPTION 'Forbidden.';
  END IF;
  SELECT * INTO v_prof FROM public.staff_profiles WHERE user_id = v_target AND is_active = true;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF v_prof.role NOT IN ('DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER', 'ACCOUNTS', 'BILLING_CLERK') THEN
    RETURN NULL;
  END IF;
  v_start := COALESCE(v_prof.last_login_at::date, public.ist_today());
  INSERT INTO public.essential_data_trackers (user_id, role, first_login_date, due_date)
  VALUES (v_target, v_prof.role, v_start, v_start + 7)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_row FROM public.essential_data_trackers WHERE user_id = v_target;
  RETURN to_jsonb(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.ensure_essential_data_tracker(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_essential_data_tracker(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.confirm_billing_essential_baseline()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.staff_profiles%ROWTYPE;
  v_row public.essential_data_trackers%ROWTYPE;
  v_start date := public.ist_today();
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT * INTO v_prof FROM public.staff_profiles WHERE user_id = v_uid AND is_active = true;
  IF NOT FOUND OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;
  IF NOT (public.my_active_roles() && ARRAY['BILLING_CLERK', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Billing Clerk, Manager, or Agency Head can confirm Billing essential baseline.';
  END IF;

  INSERT INTO public.essential_data_trackers (user_id, role, first_login_date, due_date, billing_baseline_confirmed_at, updated_at)
  VALUES (v_uid, v_prof.role, v_start, v_start + 7, now(), now())
  ON CONFLICT (user_id) DO UPDATE
    SET billing_baseline_confirmed_at = COALESCE(public.essential_data_trackers.billing_baseline_confirmed_at, now()),
        updated_at = now()
  RETURNING * INTO v_row;

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_prof.full_name, v_prof.mobile_no, v_prof.role, 'BILLING_BASELINE_CONFIRMED',
    jsonb_build_object('tracker_id', v_row.tracker_id), 'rpc');

  RETURN to_jsonb(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.confirm_billing_essential_baseline() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_billing_essential_baseline() TO authenticated;

CREATE OR REPLACE FUNCTION public.action_essential_data_tracker(
  p_tracker_id uuid,
  p_action text,
  p_remarks text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.staff_profiles%ROWTYPE;
  v_row public.essential_data_trackers%ROWTYPE;
  v_act text := upper(trim(COALESCE(p_action, '')));
  v_rem text := left(trim(COALESCE(p_remarks, '')), 250);
  v_is_head boolean;
  v_is_mgr boolean;
  v_is_sup boolean;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT * INTO v_prof FROM public.staff_profiles WHERE user_id = v_uid AND is_active = true;
  v_is_head := ('AGENCY_HEAD' = ANY(public.my_active_roles()) OR 'SUPERADMIN' = ANY(public.my_active_roles()));
  v_is_mgr := (public.my_role_rank() <= 2);
  v_is_sup := ('SHIFT_SUPERVISOR' = ANY(public.my_active_roles()));
  IF NOT FOUND OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;

  SELECT * INTO v_row FROM public.essential_data_trackers WHERE tracker_id = p_tracker_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Essential data tracker record not found.';
  END IF;

  IF v_act = 'REPORT_DAY5_MANAGER' THEN
    IF NOT (v_is_sup OR v_is_mgr) THEN
      RAISE EXCEPTION 'Only Supervisor or Manager can log Day 5 report.';
    END IF;
    UPDATE public.essential_data_trackers
       SET status = 'DAY5_REPORTED_MANAGER',
           day5_reported_at = COALESCE(day5_reported_at, now()),
           day5_reported_by_name = COALESCE(day5_reported_by_name, v_prof.full_name),
           updated_at = now()
     WHERE tracker_id = p_tracker_id
     RETURNING * INTO v_row;
  ELSIF v_act = 'MANAGER_SEND_REMINDER' THEN
    IF NOT v_is_mgr THEN
      RAISE EXCEPTION 'Only Manager or Agency Head can dispatch Day 5 compliance reminder.';
    END IF;
    UPDATE public.essential_data_trackers
       SET status = CASE WHEN status = 'IN_PROGRESS' THEN 'DAY5_REPORTED_MANAGER' ELSE status END,
           day5_reported_at = COALESCE(day5_reported_at, now()),
           day5_manager_reminder_at = now(),
           day5_manager_reminder_count = COALESCE(day5_manager_reminder_count, 0) + 1,
           updated_at = now()
     WHERE tracker_id = p_tracker_id
     RETURNING * INTO v_row;
  ELSIF v_act = 'REPORT_DAY7_HEAD' THEN
    IF NOT (v_is_sup OR v_is_mgr) THEN
      RAISE EXCEPTION 'Only Supervisor or Manager can escalate Day 7 non-completion to Agency Head.';
    END IF;
    UPDATE public.essential_data_trackers
       SET status = 'DAY7_REPORTED_HEAD',
           day7_reported_head_at = COALESCE(day7_reported_head_at, now()),
           day7_reported_by_name = COALESCE(day7_reported_by_name, v_prof.full_name),
           updated_at = now()
     WHERE tracker_id = p_tracker_id
     RETURNING * INTO v_row;
  ELSIF v_act = 'HEAD_RETURN_3D' THEN
    IF NOT v_is_head THEN
      RAISE EXCEPTION 'Only Agency Head can return Day 7 case to Manager (3-day deadline).';
    END IF;
    UPDATE public.essential_data_trackers
       SET status = 'HEAD_RETURNED_3D',
           head_returned_at = now(),
           head_return_due_date = public.ist_today() + 3,
           head_return_remarks = CASE WHEN v_rem <> '' THEN v_rem ELSE 'Complete all pending essential data within 3 days' END,
           updated_at = now()
     WHERE tracker_id = p_tracker_id
     RETURNING * INTO v_row;
  ELSIF v_act = 'MANAGER_SEND_SUP_2D' THEN
    IF NOT v_is_mgr THEN
      RAISE EXCEPTION 'Only Manager or Agency Head can direct Supervisor + staff (2-day final deadline).';
    END IF;
    UPDATE public.essential_data_trackers
       SET status = 'MANAGER_DIRECTED_SUP_2D',
           mgr_sent_to_sup_at = now(),
           mgr_sup_due_date = public.ist_today() + 2,
           mgr_sup_remarks = CASE WHEN v_rem <> '' THEN v_rem ELSE 'Supervisor to monitor daily and complete in 2 days' END,
           updated_at = now()
     WHERE tracker_id = p_tracker_id
     RETURNING * INTO v_row;
  ELSE
    RAISE EXCEPTION 'Unsupported escalation action: %', v_act;
  END IF;

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_prof.full_name, v_prof.mobile_no, v_prof.role, 'ESSENTIAL_DATA_ESCALATED',
    jsonb_build_object('tracker_id', v_row.tracker_id, 'target_role', v_row.role, 'action', v_act, 'remarks', v_rem), 'rpc');

  RETURN to_jsonb(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.action_essential_data_tracker(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.action_essential_data_tracker(uuid, text, text) TO authenticated;

-- ============================================================================
-- 27. ENFORCE MANDATORY PUC CERTIFICATE ON VEHICLE ONBOARDING & UPDATES
-- ============================================================================
CREATE OR REPLACE FUNCTION public.enforce_vehicle_onboarding()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_is_mgr boolean;
  v_is_sup boolean;
  v_is_drv boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT sp.full_name, sp.role, sp.is_active INTO v_prof FROM public.staff_profiles sp WHERE sp.user_id = v_uid;
  v_is_mgr := (public.my_role_rank() <= 2);
  v_is_sup := ('SHIFT_SUPERVISOR' = ANY(public.my_active_roles()));
  v_is_drv := (public.my_active_roles() && ARRAY['DRIVER', 'CO_DRIVER']);

  IF NOT FOUND OR NOT v_prof.is_active OR (NOT v_is_mgr AND NOT v_is_sup AND NOT v_is_drv) THEN
    RAISE EXCEPTION 'Unauthorized vehicle record modification.';
  END IF;

  IF length(trim(COALESCE(NEW.puc_cert_no, ''))) < 3 OR NEW.puc_valid_upto IS NULL THEN
    RAISE EXCEPTION 'PUC Certificate Number and Valid Upto date are mandatory.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.submitted_by := v_uid;
    NEW.submitted_by_name := COALESCE(NULLIF(trim(v_prof.full_name), ''), NEW.submitted_by_name);
    NEW.submitted_at := now();
    IF v_is_mgr THEN
      NEW.onboarding_status := COALESCE(NULLIF(NEW.onboarding_status, ''), 'APPROVED');
      IF NEW.onboarding_status = 'APPROVED' THEN
        NEW.manager_approved_by := v_uid;
        NEW.manager_approved_name := v_prof.full_name;
        NEW.manager_approved_at := now();
      END IF;
    ELSIF v_is_sup THEN
      NEW.onboarding_status := 'PENDING_MANAGER';
      NEW.supervisor_vetted_by := v_uid;
      NEW.supervisor_vetted_name := v_prof.full_name;
      NEW.supervisor_vetted_at := now();
      NEW.manager_approved_by := NULL;
      NEW.manager_approved_name := NULL;
      NEW.manager_approved_at := NULL;
    ELSE
      NEW.onboarding_status := 'PENDING_SUPERVISOR';
      NEW.supervisor_vetted_by := NULL;
      NEW.supervisor_vetted_name := NULL;
      NEW.supervisor_vetted_at := NULL;
      NEW.manager_approved_by := NULL;
      NEW.manager_approved_name := NULL;
      NEW.manager_approved_at := NULL;
    END IF;
    NEW.updated_by := v_uid;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  NEW.updated_by := v_uid;
  NEW.updated_at := now();
  IF v_is_mgr THEN
    IF NEW.onboarding_status = 'APPROVED' AND OLD.onboarding_status IS DISTINCT FROM 'APPROVED' THEN
      NEW.manager_approved_by := v_uid;
      NEW.manager_approved_name := v_prof.full_name;
      NEW.manager_approved_at := now();
    ELSIF NEW.onboarding_status = 'RETURNED' THEN
      NEW.manager_approved_by := v_uid;
      NEW.manager_approved_name := v_prof.full_name;
      NEW.manager_approved_at := now();
    END IF;
    RETURN NEW;
  END IF;

  IF v_is_sup THEN
    IF NEW.onboarding_status = 'APPROVED' THEN
      RAISE EXCEPTION 'Maker-Checker Violation: Only Manager or Agency Head can grant final vehicle approval.';
    END IF;
    IF NEW.onboarding_status IN ('PENDING_MANAGER', 'RETURNED') THEN
      NEW.supervisor_vetted_by := v_uid;
      NEW.supervisor_vetted_name := v_prof.full_name;
      NEW.supervisor_vetted_at := now();
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.submitted_by IS DISTINCT FROM v_uid
     AND current_setting('app.driver_doc_update_rpc', true) IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'Drivers can only revise their own pending or returned vehicle submission.';
  END IF;
  NEW.onboarding_status := 'PENDING_SUPERVISOR';
  NEW.supervisor_vetted_by := NULL;
  NEW.supervisor_vetted_name := NULL;
  NEW.supervisor_vetted_at := NULL;
  NEW.manager_approved_by := NULL;
  NEW.manager_approved_name := NULL;
  NEW.manager_approved_at := NULL;
  RETURN NEW;
END;
$$;

-- ============================================================================
-- MIGRATION 28: ARCHITECT AUDIT P0/P1 LIVE SUPABASE PARITY FIXES
-- 1) Grant BILLING_CLERK SELECT on godown_stock_entries for PLANT_STOCK_IN_NOTICE
-- 2) driver_update_vehicle_docs RPC for DRIVER/CO_DRIVER logbook PUC+Ins updates
-- 3) sync_essential_data_trackers RPC for UUID hydration + safe PAD init boolean
-- ============================================================================
DROP POLICY IF EXISTS stock_select_policy ON public.godown_stock_entries;
CREATE POLICY stock_select_policy ON public.godown_stock_entries FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates() AND (
    public.my_role_rank() <= 2
    OR public.is_executive_viewer()
    OR public.has_any_role(ARRAY['GODOWN_KEEPER', 'SHIFT_SUPERVISOR', 'ACCOUNTS', 'BILLING_CLERK'])
  )
);

CREATE OR REPLACE FUNCTION public.driver_update_vehicle_docs(
  p_vehicle_reg_no text,
  p_puc_cert_no text,
  p_puc_valid_upto date,
  p_insurance_policy_no text,
  p_insurance_valid_upto date,
  p_puc_doc_path text DEFAULT NULL,
  p_insurance_doc_path text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.staff_profiles%ROWTYPE;
  v_row public.vehicle_compliance%ROWTYPE;
  v_reg text := upper(regexp_replace(trim(COALESCE(p_vehicle_reg_no, '')), '\s+', '', 'g'));
  v_puc text := left(trim(COALESCE(p_puc_cert_no, '')), 80);
  v_ins text := left(trim(COALESCE(p_insurance_policy_no, '')), 80);
  v_is_mgr boolean := false;
  v_is_sup boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT * INTO v_prof FROM public.staff_profiles WHERE user_id = v_uid AND is_active = true;
  IF NOT FOUND OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;
  IF NOT (public.my_active_roles() && ARRAY['DRIVER', 'CO_DRIVER', 'SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN
    RAISE EXCEPTION 'Only Drivers, Supervisor, Manager, or Agency Head can update vehicle PUC & Insurance.';
  END IF;
  IF length(v_reg) < 6 THEN
    RAISE EXCEPTION 'Valid Vehicle Registration Number is required.';
  END IF;
  IF length(v_puc) < 3 OR p_puc_valid_upto IS NULL THEN
    RAISE EXCEPTION 'PUC Certificate Number and Valid Upto Date are mandatory (PUC is not optional).';
  END IF;
  IF length(v_ins) < 3 OR p_insurance_valid_upto IS NULL THEN
    RAISE EXCEPTION 'Insurance Policy Number and Valid Upto Date are mandatory.';
  END IF;

  SELECT * INTO v_row
  FROM public.vehicle_compliance
  WHERE upper(regexp_replace(vehicle_reg_no, '\s+', '', 'g')) = v_reg
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vehicle % not found.', v_reg;
  END IF;

  v_is_mgr := (public.my_role_rank() <= 2 OR public.my_active_roles() && ARRAY['OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']);
  v_is_sup := ('SHIFT_SUPERVISOR' = ANY(public.my_active_roles()));

  PERFORM set_config('app.driver_doc_update_rpc', '1', true);

  UPDATE public.vehicle_compliance
  SET
    puc_cert_no = v_puc,
    puc_valid_upto = p_puc_valid_upto,
    insurance_policy_no = v_ins,
    insurance_valid_upto = p_insurance_valid_upto,
    puc_doc_path = COALESCE(NULLIF(trim(COALESCE(p_puc_doc_path, '')), ''), puc_doc_path),
    insurance_doc_path = COALESCE(NULLIF(trim(COALESCE(p_insurance_doc_path, '')), ''), insurance_doc_path),
    submitted_by = CASE WHEN v_is_mgr OR v_is_sup THEN submitted_by ELSE v_uid END,
    submitted_by_name = CASE WHEN v_is_mgr OR v_is_sup THEN submitted_by_name ELSE v_prof.full_name END,
    submitted_at = CASE WHEN v_is_mgr OR v_is_sup THEN submitted_at ELSE now() END,
    onboarding_status = CASE
      WHEN v_is_mgr THEN onboarding_status
      WHEN v_is_sup THEN 'PENDING_MANAGER'
      ELSE 'PENDING_SUPERVISOR'
    END,
    supervisor_vetted_by = CASE WHEN v_is_mgr THEN supervisor_vetted_by WHEN v_is_sup THEN v_uid ELSE NULL END,
    supervisor_vetted_name = CASE WHEN v_is_mgr THEN supervisor_vetted_name WHEN v_is_sup THEN v_prof.full_name ELSE NULL END,
    supervisor_vetted_at = CASE WHEN v_is_mgr THEN supervisor_vetted_at WHEN v_is_sup THEN now() ELSE NULL END,
    manager_approved_by = CASE WHEN v_is_mgr THEN manager_approved_by ELSE NULL END,
    manager_approved_name = CASE WHEN v_is_mgr THEN manager_approved_name ELSE NULL END,
    manager_approved_at = CASE WHEN v_is_mgr THEN manager_approved_at ELSE NULL END,
    updated_by = v_uid,
    updated_at = now()
  WHERE vehicle_id = v_row.vehicle_id
  RETURNING * INTO v_row;

  INSERT INTO public.login_audit_logs (user_id, full_name, mobile_no, role, action_type, metadata_json, ip_or_device)
  VALUES (v_uid, v_prof.full_name, v_prof.mobile_no, v_prof.role, 'VEHICLE_DOC_UPLOADED',
    jsonb_build_object('vehicle_reg_no', v_row.vehicle_reg_no, 'onboarding_status', v_row.onboarding_status), 'rpc');

  RETURN to_jsonb(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.driver_update_vehicle_docs(text, text, date, text, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.driver_update_vehicle_docs(text, text, date, text, date, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_essential_data_trackers()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.staff_profiles%ROWTYPE;
  v_can_see_all boolean := false;
  v_trackers jsonb;
  v_has_pad boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN
    RAISE EXCEPTION 'Complete login security gates first.';
  END IF;
  SELECT * INTO v_prof FROM public.staff_profiles WHERE user_id = v_uid AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unauthorized actor.';
  END IF;

  v_can_see_all := (
    public.my_role_rank() <= 2
    OR public.is_executive_viewer()
    OR (public.my_active_roles() && ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN'])
  );

  IF v_can_see_all THEN
    INSERT INTO public.essential_data_trackers (user_id, role, first_login_date, due_date)
    SELECT
      sp.user_id,
      sp.role,
      COALESCE(sp.last_login_at::date, public.ist_today()),
      COALESCE(sp.last_login_at::date, public.ist_today()) + 7
    FROM public.staff_profiles sp
    WHERE sp.is_active = true
      AND sp.role IN ('DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER', 'ACCOUNTS', 'BILLING_CLERK')
    ON CONFLICT (user_id) DO NOTHING;
  ELSIF v_prof.role IN ('DRIVER', 'CO_DRIVER', 'GODOWN_KEEPER', 'ACCOUNTS', 'BILLING_CLERK') THEN
    INSERT INTO public.essential_data_trackers (user_id, role, first_login_date, due_date)
    VALUES (
      v_uid,
      v_prof.role,
      COALESCE(v_prof.last_login_at::date, public.ist_today()),
      COALESCE(v_prof.last_login_at::date, public.ist_today()) + 7
    )
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.role, t.updated_at), '[]'::jsonb)
  INTO v_trackers
  FROM public.essential_data_trackers t
  WHERE v_can_see_all OR t.user_id = v_uid;

  SELECT EXISTS (
    SELECT 1 FROM public.iocl_pad_ledger WHERE txn_type IN ('OPENING_INIT', 'REFILL_CREDIT')
  ) INTO v_has_pad;

  RETURN jsonb_build_object(
    'trackers', v_trackers,
    'has_pad_init', v_has_pad
  );
END;
$$;
REVOKE ALL ON FUNCTION public.sync_essential_data_trackers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_essential_data_trackers() TO authenticated;

-- ============================================================================
-- 28. SUPERVISED TRAINING PLAYLISTS, SEQUENTIAL CHECKLIST & REGISTER SYNC
-- Agency Head -> Supervisor direct task, strict sequential module unlock, time-to-
-- complete recording, "demo seen" attestation (Supervisor primary / Manager
-- secondary), Manager authorisation into employee_training_records, and
-- per-employee readiness for Agency Head & Executive views.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.supervised_training_programs (
  program_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  playlist_id text NOT NULL,
  title text NOT NULL,
  instructions text NOT NULL DEFAULT '',
  target_trainee_count integer NOT NULL DEFAULT 2 CHECK (target_trainee_count BETWEEN 1 AND 20),
  issued_by uuid REFERENCES public.staff_profiles(user_id),
  issued_by_name text NOT NULL DEFAULT '',
  issued_by_role text NOT NULL DEFAULT 'AGENCY_HEAD',
  assigned_to_user_id uuid REFERENCES public.staff_profiles(user_id),
  assigned_to_name text NOT NULL DEFAULT '',
  due_date date NOT NULL DEFAULT (public.ist_today() + 3),
  playlist_shared_at timestamptz,
  playlist_shared_by uuid REFERENCES public.staff_profiles(user_id),
  playlist_shared_by_name text,
  playlist_share_channel text,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'COMPLETED', 'CANCELLED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_st_active_playlist
  ON public.supervised_training_programs (playlist_id)
  WHERE status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS public.supervised_training_enrollments (
  enrollment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id uuid NOT NULL REFERENCES public.supervised_training_programs(program_id) ON DELETE CASCADE,
  playlist_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT '',
  mobile_no text NOT NULL DEFAULT '',
  enrolled_by uuid REFERENCES public.staff_profiles(user_id),
  enrolled_by_name text NOT NULL DEFAULT '',
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  is_new_onboarding boolean NOT NULL DEFAULT false,
  supervisor_completed_at timestamptz,
  manager_auth_by uuid REFERENCES public.staff_profiles(user_id),
  manager_auth_name text,
  manager_auth_at timestamptz,
  manager_auth_remarks text NOT NULL DEFAULT '',
  training_register_record_id uuid REFERENCES public.employee_training_records(record_id),
  UNIQUE (playlist_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.supervised_training_items (
  item_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id uuid NOT NULL REFERENCES public.supervised_training_enrollments(enrollment_id) ON DELETE CASCADE,
  playlist_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES public.staff_profiles(user_id) ON DELETE CASCADE,
  module_key text NOT NULL,
  module_order smallint NOT NULL CHECK (module_order BETWEEN 1 AND 30),
  status text NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS', 'CLERK_CONFIRMED', 'SUPERVISOR_VALIDATED', 'REPRACTICE_REQUIRED')),
  started_at timestamptz,
  clerk_confirmed_at timestamptz,
  duration_seconds integer NOT NULL DEFAULT 0,
  prior_duration_seconds integer NOT NULL DEFAULT 0,
  watched_video boolean NOT NULL DEFAULT false,
  practised_dummy_data boolean NOT NULL DEFAULT false,
  practice_notes text NOT NULL DEFAULT '',
  validated_by uuid REFERENCES public.staff_profiles(user_id),
  validated_by_name text,
  validated_by_role text,
  validation_basis text,
  demo_attested boolean NOT NULL DEFAULT false,
  validated_at timestamptz,
  supervisor_remarks text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (enrollment_id, module_key)
);

CREATE TABLE IF NOT EXISTS public.supervised_training_council (
  reverify_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  playlist_id text NOT NULL,
  verified_by uuid REFERENCES public.staff_profiles(user_id),
  verified_by_name text NOT NULL DEFAULT '',
  verified_at timestamptz NOT NULL DEFAULT now(),
  notes text NOT NULL DEFAULT ''
);

ALTER TABLE public.supervised_training_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supervised_training_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supervised_training_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supervised_training_council ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS st_prog_select ON public.supervised_training_programs;
CREATE POLICY st_prog_select ON public.supervised_training_programs FOR SELECT TO authenticated
USING (public.has_cleared_login_gates());

DROP POLICY IF EXISTS st_enr_select ON public.supervised_training_enrollments;
CREATE POLICY st_enr_select ON public.supervised_training_enrollments FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates()
  AND (
    user_id = auth.uid()
    OR public.my_role_rank() <= 2
    OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
    OR public.is_executive_viewer()
  )
);

DROP POLICY IF EXISTS st_item_select ON public.supervised_training_items;
CREATE POLICY st_item_select ON public.supervised_training_items FOR SELECT TO authenticated
USING (
  public.has_cleared_login_gates()
  AND (
    user_id = auth.uid()
    OR public.my_role_rank() <= 2
    OR public.has_any_role(ARRAY['SHIFT_SUPERVISOR'])
    OR public.is_executive_viewer()
  )
);

DROP POLICY IF EXISTS st_council_select ON public.supervised_training_council;
CREATE POLICY st_council_select ON public.supervised_training_council FOR SELECT TO authenticated
USING (public.has_cleared_login_gates());

REVOKE DELETE, TRUNCATE ON public.supervised_training_programs FROM anon, authenticated;
REVOKE DELETE, TRUNCATE ON public.supervised_training_enrollments FROM anon, authenticated;
REVOKE DELETE, TRUNCATE ON public.supervised_training_items FROM anon, authenticated;
REVOKE DELETE, TRUNCATE ON public.supervised_training_council FROM anon, authenticated;

-- Helper: ordered module catalog lookup for server-side sequential lock
CREATE OR REPLACE FUNCTION public.st_playlist_modules(p_playlist_id text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_playlist_id
    WHEN 'BILLING_SDMS_ONBOARDING' THEN ARRAY[
      'BILL_M1_BULK_BILLING',
      'BILL_M3_PO_ERV',
      'BILL_M2_DAC_REVERSAL',
      'BILL_M4_NEW_CONN_SV',
      'BILL_M5_OUTGOING_TV_TTV',
      'BILL_M6_INCOMING_TV_TSV',
      'BILL_M7_NFR_SALES',
      'BILL_M8_MI_DAY_END'
    ]
    WHEN 'DELIVERY_PDC_SAFETY' THEN ARRAY[
      'DRV_M1_PRETRIP_STACKING',
      'DRV_M2_DOORSTEP_PDC',
      'DRV_M3_CASHLESS_DAC_APP',
      'DRV_M4_1906_LEAK_DRILL'
    ]
    WHEN 'GODOWN_SQC_OISD144' THEN ARRAY[
      'GDN_M3_OISD144_FIRE',
      'GDN_M1_PLANT_SQC',
      'GDN_M2_BLIND_GATE',
      'GDN_M4_ERV_RECON'
    ]
    WHEN 'MECHANIC_SURAKSHA_1906' THEN ARRAY[
      'MECH_M1_1906_SOAP_TEST',
      'MECH_M2_HOSE_PR_STOVE',
      'MECH_M3_MI_BUSINESS_APP',
      'MECH_M4_SAFETY_CLINIC'
    ]
    ELSE ARRAY[]::text[]
  END;
$$;

CREATE OR REPLACE FUNCTION public.st_issue_program(
  p_playlist_id text,
  p_title text,
  p_instructions text,
  p_target integer,
  p_due date,
  p_assigned_to uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor public.staff_profiles%ROWTYPE;
  v_sup public.staff_profiles%ROWTYPE;
  v_row public.supervised_training_programs%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN RAISE EXCEPTION 'Complete login gates first.'; END IF;
  IF NOT public.has_any_role(ARRAY['AGENCY_HEAD', 'OPS_MANAGER', 'SUPERADMIN']) THEN RAISE EXCEPTION 'Only Agency Head or Manager can issue a training task.'; END IF;
  IF array_length(public.st_playlist_modules(p_playlist_id), 1) IS NULL THEN RAISE EXCEPTION 'Unknown playlist.'; END IF;
  SELECT * INTO v_actor FROM public.staff_profiles WHERE user_id = v_uid AND is_active = true;
  SELECT * INTO v_sup FROM public.staff_profiles WHERE user_id = p_assigned_to AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Assigned Supervisor not found.'; END IF;

  INSERT INTO public.supervised_training_programs (
    playlist_id, title, instructions, target_trainee_count,
    issued_by, issued_by_name, issued_by_role,
    assigned_to_user_id, assigned_to_name, due_date, status
  ) VALUES (
    p_playlist_id, trim(p_title), COALESCE(trim(p_instructions), ''), GREATEST(1, LEAST(20, COALESCE(p_target, 2))),
    v_uid, v_actor.full_name, v_actor.role,
    v_sup.user_id, v_sup.full_name, COALESCE(p_due, public.ist_today() + 3), 'ACTIVE'
  ) RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.st_issue_program(text, text, text, integer, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_issue_program(text, text, text, integer, date, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.st_enroll(p_program_id uuid, p_user_id uuid, p_is_new boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor public.staff_profiles%ROWTYPE;
  v_target public.staff_profiles%ROWTYPE;
  v_prog public.supervised_training_programs%ROWTYPE;
  v_row public.supervised_training_enrollments%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN RAISE EXCEPTION 'Complete login gates first.'; END IF;
  IF NOT public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN RAISE EXCEPTION 'Forbidden.'; END IF;
  SELECT * INTO v_actor FROM public.staff_profiles WHERE user_id = v_uid AND is_active = true;
  SELECT * INTO v_prog FROM public.supervised_training_programs WHERE program_id = p_program_id AND status = 'ACTIVE';
  IF NOT FOUND THEN RAISE EXCEPTION 'Active training task not found.'; END IF;
  SELECT * INTO v_target FROM public.staff_profiles WHERE user_id = p_user_id AND is_active = true;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active trainee not found.'; END IF;

  INSERT INTO public.supervised_training_enrollments (
    program_id, playlist_id, user_id, full_name, role, mobile_no,
    enrolled_by, enrolled_by_name, is_new_onboarding
  ) VALUES (
    v_prog.program_id, v_prog.playlist_id, v_target.user_id, v_target.full_name, v_target.role, v_target.mobile_no,
    v_uid, v_actor.full_name, COALESCE(p_is_new, false)
  )
  ON CONFLICT (playlist_id, user_id) DO UPDATE SET updated_at = now()
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.st_enroll(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_enroll(uuid, uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.st_mark_shared(p_program_id uuid, p_channel text DEFAULT 'WHATSAPP')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor public.staff_profiles%ROWTYPE;
  v_row public.supervised_training_programs%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN RAISE EXCEPTION 'Complete login gates first.'; END IF;
  IF NOT public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']) THEN RAISE EXCEPTION 'Forbidden.'; END IF;
  SELECT * INTO v_actor FROM public.staff_profiles WHERE user_id = v_uid AND is_active = true;
  UPDATE public.supervised_training_programs
     SET playlist_shared_at = now(),
         playlist_shared_by = v_uid,
         playlist_shared_by_name = v_actor.full_name,
         playlist_share_channel = COALESCE(NULLIF(trim(p_channel), ''), 'WHATSAPP'),
         updated_at = now()
   WHERE program_id = p_program_id
   RETURNING * INTO v_row;
  IF NOT FOUND THEN RAISE EXCEPTION 'Training task not found.'; END IF;
  RETURN to_jsonb(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.st_mark_shared(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_mark_shared(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.st_start_module(p_enrollment_id uuid, p_module_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_enr public.supervised_training_enrollments%ROWTYPE;
  v_mods text[];
  v_ord integer;
  v_prev_key text;
  v_prev_ok boolean;
  v_row public.supervised_training_items%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN RAISE EXCEPTION 'Complete login gates first.'; END IF;
  SELECT * INTO v_enr FROM public.supervised_training_enrollments WHERE enrollment_id = p_enrollment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Enrolment not found.'; END IF;
  IF v_enr.user_id <> v_uid THEN RAISE EXCEPTION 'Only the enrolled trainee can start their own module.'; END IF;

  v_mods := public.st_playlist_modules(v_enr.playlist_id);
  v_ord := array_position(v_mods, p_module_key);
  IF v_ord IS NULL THEN RAISE EXCEPTION 'Unknown module key.'; END IF;

  IF v_ord > 1 THEN
    v_prev_key := v_mods[v_ord - 1];
    SELECT EXISTS (
      SELECT 1 FROM public.supervised_training_items
      WHERE enrollment_id = p_enrollment_id
        AND module_key = v_prev_key
        AND status IN ('CLERK_CONFIRMED', 'SUPERVISOR_VALIDATED')
    ) INTO v_prev_ok;
    IF NOT v_prev_ok THEN
      RAISE EXCEPTION 'Locked: complete and confirm Module % first.', v_ord - 1;
    END IF;
  END IF;

  SELECT * INTO v_row FROM public.supervised_training_items WHERE enrollment_id = p_enrollment_id AND module_key = p_module_key;
  IF NOT FOUND THEN
    INSERT INTO public.supervised_training_items (
      enrollment_id, playlist_id, user_id, module_key, module_order, status, started_at
    ) VALUES (
      p_enrollment_id, v_enr.playlist_id, v_enr.user_id, p_module_key, v_ord, 'IN_PROGRESS', now()
    ) RETURNING * INTO v_row;
  ELSIF v_row.status IN ('CLERK_CONFIRMED', 'SUPERVISOR_VALIDATED') THEN
    RETURN to_jsonb(v_row);
  ELSIF v_row.status = 'REPRACTICE_REQUIRED' OR v_row.started_at IS NULL THEN
    UPDATE public.supervised_training_items
       SET status = 'IN_PROGRESS', started_at = now(), updated_at = now()
     WHERE item_id = v_row.item_id
     RETURNING * INTO v_row;
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.st_start_module(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_start_module(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.st_confirm_module(
  p_enrollment_id uuid,
  p_module_key text,
  p_watched boolean,
  p_practised boolean,
  p_notes text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_enr public.supervised_training_enrollments%ROWTYPE;
  v_item public.supervised_training_items%ROWTYPE;
  v_notes text := left(trim(COALESCE(p_notes, '')), 500);
  v_elapsed integer;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN RAISE EXCEPTION 'Complete login gates first.'; END IF;
  IF NOT COALESCE(p_watched, false) OR NOT COALESCE(p_practised, false) THEN RAISE EXCEPTION 'Confirm video watched and dummy-data practice.'; END IF;
  IF length(v_notes) < 8 THEN RAISE EXCEPTION 'Enter dummy-data practice evidence (at least 8 characters).'; END IF;

  SELECT * INTO v_enr FROM public.supervised_training_enrollments WHERE enrollment_id = p_enrollment_id;
  IF NOT FOUND OR v_enr.user_id <> v_uid THEN RAISE EXCEPTION 'Only the enrolled trainee can confirm.'; END IF;

  SELECT * INTO v_item FROM public.supervised_training_items WHERE enrollment_id = p_enrollment_id AND module_key = p_module_key;
  IF NOT FOUND OR v_item.status <> 'IN_PROGRESS' OR v_item.started_at IS NULL THEN
    RAISE EXCEPTION 'Start the module before confirming.';
  END IF;

  v_elapsed := GREATEST(1, round(extract(epoch FROM (now() - v_item.started_at)))::integer);

  UPDATE public.supervised_training_items
     SET status = 'CLERK_CONFIRMED',
         clerk_confirmed_at = now(),
         duration_seconds = COALESCE(prior_duration_seconds, 0) + v_elapsed,
         watched_video = true,
         practised_dummy_data = true,
         practice_notes = v_notes,
         updated_at = now()
   WHERE item_id = v_item.item_id
   RETURNING * INTO v_item;

  RETURN to_jsonb(v_item);
END;
$$;
REVOKE ALL ON FUNCTION public.st_confirm_module(uuid, text, boolean, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_confirm_module(uuid, text, boolean, boolean, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.st_validate_module(
  p_enrollment_id uuid,
  p_module_key text,
  p_action text DEFAULT 'VALIDATE',
  p_remarks text DEFAULT '',
  p_attest boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor public.staff_profiles%ROWTYPE;
  v_enr public.supervised_training_enrollments%ROWTYPE;
  v_item public.supervised_training_items%ROWTYPE;
  v_act text := CASE WHEN upper(COALESCE(p_action, '')) = 'RETURN' THEN 'RETURN' ELSE 'VALIDATE' END;
  v_rem text := left(trim(COALESCE(p_remarks, '')), 300);
  v_basis text;
  v_mods text[];
  v_valid_cnt integer;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN RAISE EXCEPTION 'Complete login gates first.'; END IF;
  IF NOT public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER']) THEN
    RAISE EXCEPTION 'Only Supervisor (primary) or Manager (secondary) can validate training line items.';
  END IF;
  IF v_act = 'RETURN' AND length(v_rem) < 5 THEN RAISE EXCEPTION 'Provide re-practice feedback (at least 5 characters).'; END IF;
  IF v_act = 'VALIDATE' AND NOT COALESCE(p_attest, false) THEN
    RAISE EXCEPTION 'Tick "Yes, I have seen the demo undertaken" before validating.';
  END IF;

  SELECT * INTO v_actor FROM public.staff_profiles WHERE user_id = v_uid AND is_active = true;
  SELECT * INTO v_enr FROM public.supervised_training_enrollments WHERE enrollment_id = p_enrollment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Enrolment not found.'; END IF;
  IF v_enr.user_id = v_uid THEN RAISE EXCEPTION 'Maker-Checker: cannot validate your own training.'; END IF;
  IF v_enr.manager_auth_at IS NOT NULL THEN RAISE EXCEPTION 'Already authorised into Training Register.'; END IF;

  SELECT * INTO v_item FROM public.supervised_training_items WHERE enrollment_id = p_enrollment_id AND module_key = p_module_key;
  IF NOT FOUND OR v_item.status NOT IN ('CLERK_CONFIRMED', 'SUPERVISOR_VALIDATED') THEN
    RAISE EXCEPTION 'Trainee has not confirmed this module yet.';
  END IF;

  v_basis := CASE WHEN 'SHIFT_SUPERVISOR' = ANY(public.my_active_roles()) THEN 'PRIMARY_SUPERVISOR' ELSE 'SECONDARY_MANAGER' END;

  IF v_act = 'VALIDATE' THEN
    UPDATE public.supervised_training_items
       SET status = 'SUPERVISOR_VALIDATED',
           validated_by = v_uid,
           validated_by_name = v_actor.full_name,
           validated_by_role = v_actor.role,
           validation_basis = v_basis,
           demo_attested = true,
           validated_at = now(),
           supervisor_remarks = CASE WHEN v_rem <> '' THEN v_rem ELSE 'Yes, I have seen the demo undertaken on dummy data.' END,
           updated_at = now()
     WHERE item_id = v_item.item_id
     RETURNING * INTO v_item;
  ELSE
    UPDATE public.supervised_training_items
       SET status = 'REPRACTICE_REQUIRED',
           prior_duration_seconds = COALESCE(duration_seconds, 0),
           started_at = NULL,
           clerk_confirmed_at = NULL,
           validated_by = v_uid,
           validated_by_name = v_actor.full_name,
           validated_by_role = v_actor.role,
           validation_basis = v_basis,
           demo_attested = false,
           validated_at = now(),
           supervisor_remarks = v_rem,
           updated_at = now()
     WHERE item_id = v_item.item_id
     RETURNING * INTO v_item;
  END IF;

  v_mods := public.st_playlist_modules(v_enr.playlist_id);
  SELECT count(*) INTO v_valid_cnt
  FROM public.supervised_training_items
  WHERE enrollment_id = p_enrollment_id AND status = 'SUPERVISOR_VALIDATED' AND demo_attested = true;

  UPDATE public.supervised_training_enrollments
     SET supervisor_completed_at = CASE WHEN v_valid_cnt >= COALESCE(array_length(v_mods, 1), 1) THEN now() ELSE NULL END
   WHERE enrollment_id = p_enrollment_id;

  RETURN to_jsonb(v_item);
END;
$$;
REVOKE ALL ON FUNCTION public.st_validate_module(uuid, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_validate_module(uuid, text, text, text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.st_authorize_register(p_enrollment_id uuid, p_remarks text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor public.staff_profiles%ROWTYPE;
  v_enr public.supervised_training_enrollments%ROWTYPE;
  v_mods text[];
  v_valid_cnt integer;
  v_total_sec integer;
  v_sup_names text;
  v_reg_id uuid;
  v_rem text := left(trim(COALESCE(p_remarks, '')), 200);
  v_type text;
  v_topic text;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN RAISE EXCEPTION 'Complete login gates first.'; END IF;
  IF NOT public.has_any_role(ARRAY['OPS_MANAGER']) THEN RAISE EXCEPTION 'Only the Manager can authorise training into the Training Register.'; END IF;

  SELECT * INTO v_actor FROM public.staff_profiles WHERE user_id = v_uid AND is_active = true;
  SELECT * INTO v_enr FROM public.supervised_training_enrollments WHERE enrollment_id = p_enrollment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Enrolment not found.'; END IF;
  IF v_enr.manager_auth_at IS NOT NULL THEN RAISE EXCEPTION 'Already authorised into Training Register.'; END IF;

  v_mods := public.st_playlist_modules(v_enr.playlist_id);
  SELECT count(*), COALESCE(sum(duration_seconds), 0), string_agg(DISTINCT validated_by_name, ', ')
    INTO v_valid_cnt, v_total_sec, v_sup_names
  FROM public.supervised_training_items
  WHERE enrollment_id = p_enrollment_id AND status = 'SUPERVISOR_VALIDATED' AND demo_attested = true;

  IF v_valid_cnt < COALESCE(array_length(v_mods, 1), 1) THEN
    RAISE EXCEPTION 'All modules must be validated with demo-seen attestation before Manager authorisation.';
  END IF;

  v_type := CASE v_enr.playlist_id
    WHEN 'BILLING_SDMS_ONBOARDING' THEN 'SOP_REFRESHER'
    WHEN 'GODOWN_SQC_OISD144' THEN 'FIRE_MOCK_DRILL'
    ELSE 'SAFETY_LEAKAGE'
  END;
  v_topic := left(v_enr.playlist_id || ' — Supervised Video Playlist (' || v_valid_cnt || ' modules)', 180);

  INSERT INTO public.employee_training_records (
    training_date, training_type, training_topic, trainer_name, duration_mins,
    attendee_ids, attendee_names, attendee_count, remarks,
    reported_by, reported_by_name, reported_to_head_at
  ) VALUES (
    public.ist_today(), v_type, v_topic,
    left(COALESCE(v_sup_names, 'Supervisor') || ' (Supervisor) / ' || v_actor.full_name || ' (Mgr Auth)', 120),
    LEAST(480, GREATEST(5, round(v_total_sec / 60.0)::integer)),
    ARRAY[v_enr.user_id::text], ARRAY[v_enr.full_name], 1,
    left('Council-corroborated playlist; all ' || v_valid_cnt || ' modules practised on dummy data, demo seen & validated, Manager-authorised. Recorded seconds: ' || v_total_sec || CASE WHEN v_rem <> '' THEN '. ' || v_rem ELSE '' END, 400),
    v_uid, v_actor.full_name, now()
  ) RETURNING record_id INTO v_reg_id;

  UPDATE public.supervised_training_enrollments
     SET manager_auth_by = v_uid,
         manager_auth_name = v_actor.full_name,
         manager_auth_at = now(),
         manager_auth_remarks = v_rem,
         training_register_record_id = v_reg_id
   WHERE enrollment_id = p_enrollment_id
   RETURNING * INTO v_enr;

  RETURN to_jsonb(v_enr);
END;
$$;
REVOKE ALL ON FUNCTION public.st_authorize_register(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_authorize_register(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.st_council_reverify(p_playlist_id text, p_notes text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_actor public.staff_profiles%ROWTYPE;
  v_row public.supervised_training_council%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_cleared_login_gates() THEN RAISE EXCEPTION 'Complete login gates first.'; END IF;
  IF NOT public.has_any_role(ARRAY['AGENCY_HEAD', 'SUPERADMIN']) THEN RAISE EXCEPTION 'Only Agency Head can record council re-verification.'; END IF;
  IF length(trim(COALESCE(p_notes, ''))) < 5 THEN RAISE EXCEPTION 'Add re-verification notes (at least 5 characters).'; END IF;
  SELECT * INTO v_actor FROM public.staff_profiles WHERE user_id = v_uid AND is_active = true;
  INSERT INTO public.supervised_training_council (playlist_id, verified_by, verified_by_name, notes)
  VALUES (p_playlist_id, v_uid, v_actor.full_name, left(trim(p_notes), 300))
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.st_council_reverify(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_council_reverify(text, text) TO authenticated;

-- Seed initial Agency Head -> Supervisor direct task for Billing SDMS Onboarding (idempotent)
INSERT INTO public.supervised_training_programs (
  playlist_id, title, instructions, target_trainee_count,
  issued_by, issued_by_name, issued_by_role,
  assigned_to_user_id, assigned_to_name, due_date, status
)
SELECT
  'BILLING_SDMS_ONBOARDING',
  'Onboard 2 New Billing Clerks & Validate Indane SDMS Playlist (Dummy-Data Practice)',
  'Agency Head Direct Task to Supervisor: onboard 2 new Billing Clerks, share the council-corroborated 8-module SDMS playlist, ensure each clerk practises every activity on dummy data before confirming, validate each line item with "Yes, I have seen the demo undertaken", and submit for Manager authorisation into the Training Register.',
  2,
  head.user_id, COALESCE(head.full_name, 'Agency Head'), 'AGENCY_HEAD',
  sup.user_id, COALESCE(sup.full_name, 'Supervisor'),
  public.ist_today() + 3, 'ACTIVE'
FROM (SELECT user_id, full_name FROM public.staff_profiles WHERE role = 'AGENCY_HEAD' AND is_active = true LIMIT 1) head
LEFT JOIN (SELECT user_id, full_name FROM public.staff_profiles WHERE role = 'SHIFT_SUPERVISOR' AND is_active = true LIMIT 1) sup ON true
WHERE NOT EXISTS (
  SELECT 1 FROM public.supervised_training_programs WHERE playlist_id = 'BILLING_SDMS_ONBOARDING' AND status = 'ACTIVE'
);

-- ============================================================================
-- SECTION 29: SUPERVISOR STEPWISE GATE PASS CHECKS & AFTERNOON DOCUMENTATION
-- ============================================================================
ALTER TABLE public.driver_vehicle_logs
  ADD COLUMN IF NOT EXISTS gate_chk_driver_docs boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS gate_chk_chain_secured boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS gate_chk_vehicle_fit boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS gate_chk_mode text,
  ADD COLUMN IF NOT EXISTS gate_chk_completed_by_name text,
  ADD COLUMN IF NOT EXISTS gate_chk_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS gate_out_auth_remarks text;

CREATE TABLE IF NOT EXISTS public.supervisor_afternoon_logs (
  log_date date PRIMARY KEY DEFAULT public.ist_today(),
  mail_collected_at timestamptz,
  mail_collected_by_name text,
  mail_hq_notes text,
  mail_register_updated_at timestamptz,
  mail_in_count integer NOT NULL DEFAULT 0,
  mail_out_count integer NOT NULL DEFAULT 0,
  prev_day_brief_at timestamptz,
  prev_day_brief_notes text,
  pu_submitted_at timestamptz,
  pu_submitted_by uuid REFERENCES public.staff_profiles(user_id),
  pu_submitted_by_name text,
  manager_signed_at timestamptz,
  manager_signed_by uuid REFERENCES public.staff_profiles(user_id),
  manager_signed_by_name text,
  manager_remarks text,
  head_signed_at timestamptz,
  head_signed_by uuid REFERENCES public.staff_profiles(user_id),
  head_signed_by_name text,
  head_remarks text,
  training_monitored_at timestamptz,
  training_monitor_notes text,
  sv_tv_billing_checked_at timestamptz,
  sv_closed_count integer NOT NULL DEFAULT 0,
  tv_closed_count integer NOT NULL DEFAULT 0,
  billing_closure_notes text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mail_folder_docket (
  docket_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  docket_date date NOT NULL DEFAULT public.ist_today(),
  direction text NOT NULL DEFAULT 'IN' CHECK (direction IN ('IN', 'OUT')),
  letter_no text NOT NULL,
  file_no_own text NOT NULL,
  subject text,
  prev_day_action_note text,
  supervisor_signed_by uuid REFERENCES public.staff_profiles(user_id),
  supervisor_signed_name text,
  supervisor_signed_at timestamptz,
  manager_signed_by uuid REFERENCES public.staff_profiles(user_id),
  manager_signed_name text,
  manager_signed_at timestamptz,
  manager_remarks text,
  head_signed_by uuid REFERENCES public.staff_profiles(user_id),
  head_signed_name text,
  head_signed_at timestamptz,
  head_remarks text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mail_folder_docket_date ON public.mail_folder_docket (docket_date DESC, created_at DESC);

ALTER TABLE public.supervisor_afternoon_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mail_folder_docket ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sup_afternoon_logs_select ON public.supervisor_afternoon_logs;
CREATE POLICY sup_afternoon_logs_select ON public.supervisor_afternoon_logs
  FOR SELECT TO authenticated
  USING (public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR']));

DROP POLICY IF EXISTS sup_afternoon_logs_write ON public.supervisor_afternoon_logs;
CREATE POLICY sup_afternoon_logs_write ON public.supervisor_afternoon_logs
  FOR ALL TO authenticated
  USING (public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']))
  WITH CHECK (public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']));

DROP POLICY IF EXISTS mail_folder_docket_select ON public.mail_folder_docket;
CREATE POLICY mail_folder_docket_select ON public.mail_folder_docket
  FOR SELECT TO authenticated
  USING (public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR']));

DROP POLICY IF EXISTS mail_folder_docket_write ON public.mail_folder_docket;
CREATE POLICY mail_folder_docket_write ON public.mail_folder_docket
  FOR ALL TO authenticated
  USING (public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']))
  WITH CHECK (public.has_any_role(ARRAY['SHIFT_SUPERVISOR', 'OPS_MANAGER', 'AGENCY_HEAD', 'SUPERADMIN']));

-- ============================================================================
-- SECTION 30: 3D OPERATIONAL TWIN IMPROVEMENT REQUESTS & TRIAGE CLEARANCE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.cpo_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id text NOT NULL,
  phase_id text NOT NULL DEFAULT 'opening',
  category text NOT NULL,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 2 AND 160),
  details text NOT NULL CHECK (length(trim(details)) BETWEEN 3 AND 1500),
  format_ref text DEFAULT '',
  format_diff_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  submitted_by uuid NOT NULL REFERENCES auth.users(id),
  submitted_by_name text NOT NULL,
  submitted_by_role text NOT NULL,
  cpo_verdict text,
  cpo_triage_json jsonb,
  clearance_status text NOT NULL DEFAULT 'QUEUED' CHECK (
    clearance_status IN ('QUEUED', 'INCLUDED_IN_BUILD', 'HELD', 'APPROVED_GO_AHEAD')
  ),
  cleared_by uuid REFERENCES auth.users(id),
  cleared_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cpo_change_requests_created_at
  ON public.cpo_change_requests (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cpo_change_requests_submitted_by
  ON public.cpo_change_requests (submitted_by, created_at DESC);

ALTER TABLE public.cpo_change_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cpo_req_insert_policy ON public.cpo_change_requests;
DROP POLICY IF EXISTS cpo_req_select_policy ON public.cpo_change_requests;
DROP POLICY IF EXISTS cpo_req_update_policy ON public.cpo_change_requests;

CREATE POLICY cpo_req_insert_policy ON public.cpo_change_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_cleared_login_gates()
    AND NOT public.is_executive_viewer()
    AND submitted_by = auth.uid()
  );

CREATE POLICY cpo_req_select_policy ON public.cpo_change_requests
  FOR SELECT TO authenticated
  USING (
    public.has_cleared_login_gates()
    AND (
      submitted_by = auth.uid()
      OR public.is_superadmin()
      OR public.my_role_rank() <= 1
    )
  );

CREATE POLICY cpo_req_update_policy ON public.cpo_change_requests
  FOR UPDATE TO authenticated
  USING (
    public.has_cleared_login_gates()
    AND (public.is_superadmin() OR public.my_role_rank() <= 1)
  )
  WITH CHECK (
    public.has_cleared_login_gates()
    AND (public.is_superadmin() OR public.my_role_rank() <= 1)
  );

-- ============================================================================
-- SECTION 31: FIRST-DEPLOY AGENCY SETUP & PUBLIC BRANDING RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.complete_first_deploy_setup(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_caller record;
  v_existing jsonb;
  v_merged jsonb;
  v_completed_at timestamptz := now();
BEGIN
  IF v_uid IS NULL OR NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Forbidden: Only Platform Admin (SUPERADMIN) can complete first-deploy setup.';
  END IF;

  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'First-deploy setup payload must be a JSON object.';
  END IF;

  SELECT sp.full_name, sp.mobile_no, sp.role
    INTO v_caller
    FROM public.staff_profiles sp
    WHERE sp.user_id = v_uid
      AND sp.is_active = true
      AND sp.account_locked_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active Platform Admin profile not found.';
  END IF;

  SELECT COALESCE(ac.config_json, '{}'::jsonb)
    INTO v_existing
    FROM public.agency_config ac
    WHERE ac.config_key = 'main';

  v_merged := COALESCE(v_existing, '{}'::jsonb)
    || p_payload
    || jsonb_build_object(
      'setupCompleted', true,
      'setupCompletedAt', v_completed_at
    );

  PERFORM set_config('app.cfg_rpc', '1', true);
  INSERT INTO public.agency_config (
    config_key,
    config_json,
    version_no,
    updated_by,
    updated_by_name,
    updated_at
  )
  VALUES (
    'main',
    v_merged,
    1,
    v_uid,
    v_caller.full_name,
    v_completed_at
  )
  ON CONFLICT (config_key) DO UPDATE
    SET config_json = EXCLUDED.config_json,
        version_no = public.agency_config.version_no + 1,
        updated_by = v_uid,
        updated_by_name = v_caller.full_name,
        updated_at = v_completed_at;
  PERFORM set_config('app.cfg_rpc', '0', true);

  INSERT INTO public.login_audit_logs (
    user_id,
    full_name,
    mobile_no,
    role,
    action_type,
    metadata_json,
    ip_or_device
  )
  VALUES (
    v_uid,
    v_caller.full_name,
    v_caller.mobile_no,
    v_caller.role,
    'FIRST_DEPLOY_SETUP_COMPLETED',
    jsonb_build_object(
      'agencyName', COALESCE(v_merged->>'agencyName', ''),
      'shortCode', COALESCE(v_merged->>'shortCode', ''),
      'selectedLogo', COALESCE(v_merged->>'selectedLogo', 'concept-1'),
      'setupCompletedAt', v_completed_at
    ),
    'rpc'
  );

  RETURN v_merged;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_first_deploy_setup(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_first_deploy_setup(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_agency_branding()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (
      SELECT jsonb_build_object(
        'agencyName', COALESCE(NULLIF(trim(ac.config_json->>'agencyName'), ''), 'Vitaran LPG Agency'),
        'shortCode', COALESCE(NULLIF(trim(ac.config_json->>'shortCode'), ''), 'VITARAN'),
        'distributorType', COALESCE(NULLIF(trim(ac.config_json->>'distributorType'), ''), 'LPG Distributorship'),
        'selectedLogo', COALESCE(NULLIF(trim(ac.config_json->>'selectedLogo'), ''), 'concept-1'),
        'setupCompleted', COALESCE((ac.config_json->>'setupCompleted')::boolean, false)
      )
      FROM public.agency_config ac
      WHERE ac.config_key = 'main'
    ),
    jsonb_build_object(
      'agencyName', 'Vitaran LPG Agency',
      'shortCode', 'VITARAN',
      'distributorType', 'LPG Distributorship',
      'selectedLogo', 'concept-1',
      'setupCompleted', false
    )
  );
$$;

REVOKE ALL ON FUNCTION public.get_public_agency_branding() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_agency_branding() TO anon, authenticated;

