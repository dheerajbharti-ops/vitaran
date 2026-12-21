-- ============================================================================
-- VITARAN 3D Operational Twin & Review Change Requests Persistence (2026-12-11)
-- Stores station/phase/format improvement pins from operational staff and
-- EOD Improvement Review triage verdicts + human build clearance.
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
