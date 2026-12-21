-- ============================================================================
-- VITARAN First-Deploy Setup & Public Agency Branding RPCs (2026-12-12)
-- 1. Ensures FIRST_DEPLOY_SETUP_COMPLETED is permitted in login_audit_logs.
-- 2. Adds public.complete_first_deploy_setup(p_payload jsonb) for Platform Admin.
-- 3. Adds public.get_public_agency_branding() (zero-PII, anon + authenticated).
-- ============================================================================

DO $$
DECLARE
  v_def text;
  v_new_def text;
BEGIN
  SELECT pg_get_constraintdef(c.oid)
    INTO v_def
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'login_audit_logs'
      AND c.conname = 'login_audit_logs_action_type_check';

  IF v_def IS NOT NULL AND position('FIRST_DEPLOY_SETUP_COMPLETED' IN v_def) = 0 THEN
    v_new_def := regexp_replace(
      v_def,
      '\)\s*\)\s*$',
      ', ''FIRST_DEPLOY_SETUP_COMPLETED''::text]))'
    );
    IF v_new_def <> v_def THEN
      EXECUTE 'ALTER TABLE public.login_audit_logs DROP CONSTRAINT login_audit_logs_action_type_check';
      EXECUTE 'ALTER TABLE public.login_audit_logs ADD CONSTRAINT login_audit_logs_action_type_check ' || v_new_def;
    END IF;
  END IF;
END $$;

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
