-- ============================================================================
-- VITARAN RBAC Patch (2026-12-09):
-- 1. Delivery Areas configurable by Agency Head & Manager only (not Platform Admin)
-- 2. Agency Name & Icon/Emblem strictly Platform Admin-only; Cylinder RSP strictly Agency Head-only
-- ============================================================================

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
    RAISE EXCEPTION 'Only Agency Head can modify Indane Cylinder RSP rates.';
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
REVOKE ALL ON FUNCTION public.update_delivery_areas(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_delivery_areas(jsonb) TO authenticated;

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
