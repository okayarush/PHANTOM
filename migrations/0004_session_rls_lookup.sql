-- Narrowly scoped SECURITY DEFINER helpers for session token lookup, reauth update,
-- and revocation while preserving FORCE ROW LEVEL SECURITY on sessions unchanged.

BEGIN;

CREATE OR REPLACE FUNCTION phantom_find_session_by_token_hash(p_token_hash TEXT)
RETURNS TABLE (
  id TEXT,
  workspace_id TEXT,
  user_id TEXT,
  token_hash TEXT,
  created_at TIMESTAMPTZ,
  last_reauth_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    s.id,
    s.workspace_id,
    s.user_id,
    s.token_hash,
    s.created_at,
    s.last_reauth_at,
    s.expires_at,
    s.revoked_at
  FROM public.sessions s
  WHERE s.token_hash = p_token_hash
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION phantom_update_session_reauth(
  p_session_id TEXT,
  p_reauth_at TIMESTAMPTZ
)
RETURNS VOID
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.sessions
  SET last_reauth_at = p_reauth_at
  WHERE id = p_session_id;
$$;

CREATE OR REPLACE FUNCTION phantom_revoke_session(
  p_session_id TEXT,
  p_revoked_at TIMESTAMPTZ
)
RETURNS VOID
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.sessions
  SET revoked_at = p_revoked_at
  WHERE id = p_session_id;
$$;

COMMIT;
