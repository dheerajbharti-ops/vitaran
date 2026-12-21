-- ============================================================================
-- VITARAN Zero-Vacancy 6-Department Secondary Cover RPC (2026-12-09)
-- Allows Manager, Supervisor (SHIFT_SUPERVISOR), Agency Head, and Platform Admin to assign same-day
-- Secondary Cover across Manager, Supervisor, Accounts, Billing, Godown,
-- and Driver / Delivery / Mechanic while preserving pay_role & audit trail.
-- ============================================================================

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
    RETURN NEW;
  END IF;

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
     OR NEW.role_training_passed_at IS DISTINCT FROM OLD.role_training_passed_at
     OR NEW.quiz_score IS DISTINCT FROM OLD.quiz_score
     OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.role_rank IS DISTINCT FROM OLD.role_rank
     OR NEW.assigned_roles IS DISTINCT FROM OLD.assigned_roles
     OR NEW.active_roles IS DISTINCT FROM OLD.active_roles
     OR NEW.pay_role IS DISTINCT FROM OLD.pay_role
     OR NEW.is_app_owner IS DISTINCT FROM OLD.is_app_owner
     OR NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.archived_at IS DISTINCT FROM OLD.archived_at
     OR NEW.archive_reason IS DISTINCT FROM OLD.archive_reason
     OR NEW.archive_notes IS DISTINCT FROM OLD.archive_notes
     OR NEW.account_locked_at IS DISTINCT FROM OLD.account_locked_at
     OR NEW.account_lock_reason IS DISTINCT FROM OLD.account_lock_reason
     OR NEW.failed_login_count IS DISTINCT FROM OLD.failed_login_count
     OR NEW.failed_login_date IS DISTINCT FROM OLD.failed_login_date
     OR NEW.last_password_reset_at IS DISTINCT FROM OLD.last_password_reset_at
     OR NEW.last_login_at IS DISTINCT FROM OLD.last_login_at
     OR NEW.last_login_device IS DISTINCT FROM OLD.last_login_device
     OR NEW.head_approval_status IS DISTINCT FROM OLD.head_approval_status
     OR NEW.head_approval_due_at IS DISTINCT FROM OLD.head_approval_due_at
     OR NEW.head_approved_by IS DISTINCT FROM OLD.head_approved_by
     OR NEW.head_approved_at IS DISTINCT FROM OLD.head_approved_at
     OR NEW.head_approval_remarks IS DISTINCT FROM OLD.head_approval_remarks
     OR NEW.mobile_no IS DISTINCT FROM OLD.mobile_no THEN
    RAISE EXCEPTION 'Protected governance/role/security columns cannot be altered directly.';
  END IF;

  IF OLD.user_id = v_uid THEN
    IF NEW.must_change_password IS DISTINCT FROM OLD.must_change_password AND NEW.must_change_password = true THEN
      RAISE EXCEPTION 'Cannot self-reset must_change_password.';
    END IF;
    IF NEW.staff_roster_verified IS DISTINCT FROM OLD.staff_roster_verified AND OLD.staff_roster_verified = true THEN
      RAISE EXCEPTION 'Cannot unset staff_roster_verified.';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT public.has_cleared_login_gates() OR public.is_executive_viewer() THEN
    RAISE EXCEPTION 'Executive viewers and unverified logins cannot modify other staff profiles.';
  END IF;

  IF NEW.must_change_password IS DISTINCT FROM OLD.must_change_password
     OR NEW.staff_roster_verified IS DISTINCT FROM OLD.staff_roster_verified THEN
    RAISE EXCEPTION 'Role, activation, archival, and mobile changes must use the Staff Lifecycle Admin endpoint.';
  END IF;
  IF (NEW.avatar_url IS DISTINCT FROM OLD.avatar_url OR NEW.avatar_captured_at IS DISTINCT FROM OLD.avatar_captured_at)
     AND COALESCE(OLD.assigned_roles, ARRAY[OLD.role]) && ARRAY['AGENCY_HEAD', 'OPS_MANAGER', 'SHIFT_SUPERVISOR', 'SUPERADMIN', 'EXECUTIVE_DIRECTOR', 'BOARD_CHAIR'] THEN
    RAISE EXCEPTION 'Camera photo uploads are restricted for leadership/supervisory roles.';
  END IF;

  IF 'AGENCY_HEAD' = ANY(public.my_active_roles()) OR 'SUPERADMIN' = ANY(public.my_active_roles()) THEN
    IF NOT ('SUPERADMIN' = ANY(public.my_active_roles())) AND OLD.role_rank < 2 THEN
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
