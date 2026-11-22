-- ==============================================================================
-- Migration: 20261024_secure_session_input_bounds.sql
-- Description: Hardens session creation RPC (create_secure_game_session) by
-- enforcing maximum character length bounds (<= 50 chars) and stripping non-printable
-- ASCII control characters on team names to prevent memory bloat and UI injection.
-- ==============================================================================

CREATE OR REPLACE FUNCTION create_secure_game_session(
    p_team_a_name TEXT DEFAULT 'فريق قاسيون',
    p_team_b_name TEXT DEFAULT 'فريق بردى',
    p_team_a_cards JSONB DEFAULT '["double", "shield", "steal"]'::jsonb,
    p_team_b_cards JSONB DEFAULT '["double", "trap", "expert"]'::jsonb,
    p_selected_categories TEXT[] DEFAULT ARRAY[]::TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_session_id UUID;
    v_host_secret TEXT;
    v_team_a_token TEXT;
    v_team_b_token TEXT;
    v_team_b_invite_token TEXT;
    v_clean_team_a TEXT;
    v_clean_team_b TEXT;
    v_session RECORD;
BEGIN
    -- 1. Strip non-printable ASCII control characters and trim
    v_clean_team_a := regexp_replace(COALESCE(NULLIF(trim(p_team_a_name), ''), 'فريق قاسيون'), '[\x00-\x1F\x7F]', '', 'g');
    v_clean_team_b := regexp_replace(COALESCE(NULLIF(trim(p_team_b_name), ''), 'فريق بردى'), '[\x00-\x1F\x7F]', '', 'g');

    IF v_clean_team_a = '' THEN v_clean_team_a := 'فريق قاسيون'; END IF;
    IF v_clean_team_b = '' THEN v_clean_team_b := 'فريق بردى'; END IF;

    -- 2. Strict character length bounds check (max 50 chars)
    IF char_length(v_clean_team_a) > 50 THEN
        RAISE EXCEPTION 'Team A name exceeds maximum allowed length of 50 characters';
    END IF;

    IF char_length(v_clean_team_b) > 50 THEN
        RAISE EXCEPTION 'Team B name exceeds maximum allowed length of 50 characters';
    END IF;

    -- 3. Generate cryptographically random secure tokens
    v_host_secret := encode(gen_random_bytes(24), 'hex');
    v_team_a_token := encode(gen_random_bytes(16), 'hex');
    v_team_b_token := encode(gen_random_bytes(16), 'hex');
    v_team_b_invite_token := encode(gen_random_bytes(12), 'hex');

    -- 4. Insert public session record with initialized state
    INSERT INTO public.game_sessions (
        round_id,
        team_a_name,
        team_b_name,
        team_a_score,
        team_b_score,
        team_a_cards,
        team_b_cards,
        current_turn,
        used_questions,
        used_tiles,
        status
    ) VALUES (
        1,
        v_clean_team_a,
        v_clean_team_b,
        0,
        0,
        COALESCE(p_team_a_cards, '["double", "shield", "steal"]'::jsonb),
        COALESCE(p_team_b_cards, '["double", "trap", "expert"]'::jsonb),
        'Team A',
        ARRAY[]::INTEGER[],
        ARRAY[]::TEXT[],
        'active'
    )
    RETURNING * INTO v_session;

    v_session_id := v_session.id;

    -- 5. Store private tokens in restricted secrets table
    INSERT INTO public.game_session_secrets (
        session_id,
        host_secret,
        team_a_token,
        team_b_token,
        team_b_invite_token,
        team_b_claimed
    ) VALUES (
        v_session_id,
        v_host_secret,
        v_team_a_token,
        v_team_b_token,
        v_team_b_invite_token,
        false
    );

    RETURN jsonb_build_object(
        'session', to_jsonb(v_session) || jsonb_build_object('selected_categories', p_selected_categories),
        'host_secret', v_host_secret,
        'team_a_token', v_team_a_token,
        'team_b_invite_token', v_team_b_invite_token
    );
END;
$$;
