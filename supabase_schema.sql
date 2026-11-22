-- تشغيل هذا الكود في محرر SQL الخاص بـ Supabase (SQL Editor)

-- 1. جدول الأسئلة
CREATE TABLE IF NOT EXISTS questions (
    id SERIAL PRIMARY KEY,
    category TEXT NOT NULL,
    points INTEGER NOT NULL,
    question_text TEXT NOT NULL,
    approved_answer TEXT NOT NULL,
    hint TEXT,
    ai_hint TEXT,
    media_type TEXT DEFAULT 'none' CHECK (media_type IN ('none', 'image', 'audio', 'video')),
    media_url TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ضمان وجود عمود normalized_text وفهرس المنع الذري لتكرار الأسئلة
ALTER TABLE questions ADD COLUMN IF NOT EXISTS normalized_text TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_questions_normalized_text ON questions (normalized_text);

-- 2. جدول الجلسات
CREATE TABLE IF NOT EXISTS game_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    round_id INTEGER DEFAULT 1,
    team_a_name TEXT NOT NULL,
    team_b_name TEXT NOT NULL,
    team_a_score INTEGER DEFAULT 0,
    team_b_score INTEGER DEFAULT 0,
    team_a_cards JSONB DEFAULT '["double", "shield", "steal"]'::jsonb,
    team_b_cards JSONB DEFAULT '["double", "trap", "expert"]'::jsonb,
    current_turn TEXT DEFAULT 'Team A',
    used_questions INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    used_tiles TEXT[] DEFAULT ARRAY[]::TEXT[],
    status TEXT DEFAULT 'active',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- ضمان وجود عمود used_tiles في حال تم إنشاء جدول game_sessions مسبقاً قبل إضافته
ALTER TABLE game_sessions ADD COLUMN IF NOT EXISTS used_tiles TEXT[] DEFAULT ARRAY[]::TEXT[];

-- تفعيل ميزة الريال تايم (Realtime) لجدول الجلسات لتتحدث الشاشات فوراً (بشكل آمن)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' 
        AND tablename = 'game_sessions'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE game_sessions;
    END IF;
END $$;

-- 2b. جدول الأسرار ورموز التفويض الخاصة بالجلسات (مخفي تماماً عن المتصفح)
DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS pgcrypto;
EXCEPTION WHEN OTHERS THEN
    BEGIN
        CREATE SCHEMA IF NOT EXISTS extensions;
        CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;
END $$;

-- Cryptographically secure gen_random_bytes fallback
-- In PostgreSQL 13+, gen_random_uuid() is built-in and guaranteed to use system CSPRNG (122 bits entropy).
-- We strictly prohibit non-cryptographic random() or clock_timestamp() fallbacks.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_proc WHERE proname = 'gen_random_bytes'
    ) THEN
        CREATE OR REPLACE FUNCTION gen_random_bytes(p_len INTEGER)
        RETURNS BYTEA
        LANGUAGE plpgsql
        AS $f$
        DECLARE
            v_bytes BYTEA := ''::bytea;
        BEGIN
            IF p_len IS NULL OR p_len <= 0 THEN
                RETURN ''::bytea;
            END IF;
            -- Aggregate cryptographic randomness strictly from CSPRNG (gen_random_uuid)
            -- with ZERO usage of pseudo-random random() or clock_timestamp()
            WHILE length(v_bytes) < p_len LOOP
                v_bytes := v_bytes || decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
            END LOOP;
            RETURN substring(v_bytes, 1, p_len);
        END;
        $f$;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS game_session_secrets (
    session_id UUID PRIMARY KEY REFERENCES game_sessions(id) ON DELETE CASCADE,
    host_secret TEXT NOT NULL,
    team_a_token TEXT NOT NULL,
    team_b_token TEXT NOT NULL,
    team_b_invite_token TEXT NOT NULL,
    team_b_claimed BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now())
);

ALTER TABLE game_session_secrets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read game_session_secrets" ON game_session_secrets;
DROP POLICY IF EXISTS "Allow public all access to game_session_secrets" ON game_session_secrets;
DROP POLICY IF EXISTS "Allow public insert game_session_secrets" ON game_session_secrets;
DROP POLICY IF EXISTS "Allow public update game_session_secrets" ON game_session_secrets;
DROP POLICY IF EXISTS "Allow public delete game_session_secrets" ON game_session_secrets;
REVOKE ALL ON game_session_secrets FROM anon, authenticated, public;

-- 3. صلاحيات وسياسات الأمان (Row Level Security - RLS)
ALTER TABLE questions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read access to questions" ON questions;
-- حظر القراءة المباشرة عن جدول الأسئلة للعامة لمنع السحب الجماعي (Bulk Scraping)
-- جلب الأسئلة يمر حصراً عبر الدالة الآمنة get_match_questions أو لوحة المشرفين عبر service_role
REVOKE ALL ON questions FROM anon, authenticated, public;

ALTER TABLE game_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public all access to game_sessions" ON game_sessions;
DROP POLICY IF EXISTS "Allow public read game_sessions" ON game_sessions;
DROP POLICY IF EXISTS "Allow public insert game_sessions" ON game_sessions;
DROP POLICY IF EXISTS "Allow public update game_sessions" ON game_sessions;
DROP POLICY IF EXISTS "Allow public delete game_sessions" ON game_sessions;
DROP POLICY IF EXISTS "Enable all access for all users" ON game_sessions;
DROP POLICY IF EXISTS "Enable read access for all users" ON game_sessions;
DROP POLICY IF EXISTS "Enable insert for all users" ON game_sessions;
DROP POLICY IF EXISTS "Enable update for all users" ON game_sessions;

-- السماح بالقراءة لمزامنة الجلسات وشاشات اللعب والريال تايم
GRANT SELECT ON game_sessions TO anon, authenticated;
CREATE POLICY "Allow public read game_sessions" ON game_sessions FOR SELECT USING (true);

-- حظر الإنشاء والتعديل والحذف المباشر نهائياً عبر المفتاح العام (anon / public)
-- إنشاء الجلسات وتعديلها يمر حصراً عبر إجراءات Backend الموثوقة (create_secure_game_session, submit_game_action)
REVOKE INSERT, UPDATE, DELETE ON game_sessions FROM anon, authenticated, public;

-- 4. عروض مخصصة لكل فئة (Views) تظهر كجداول فرعية مستقلة في شريط لوحة تحكم Supabase
CREATE OR REPLACE VIEW questions_celebrities WITH (security_invoker = true) AS
SELECT * FROM questions WHERE category = 'مشاهير وشخصيات سورية';

CREATE OR REPLACE VIEW questions_drama WITH (security_invoker = true) AS
SELECT * FROM questions WHERE category = 'دراما وتلفزيون سوري';

CREATE OR REPLACE VIEW questions_proverbs WITH (security_invoker = true) AS
SELECT * FROM questions WHERE category = 'أمثال ومصطلحات محكية';

CREATE OR REPLACE VIEW questions_geography WITH (security_invoker = true) AS
SELECT * FROM questions WHERE category = 'جغرافيا ومعالم وآثار';

CREATE OR REPLACE VIEW questions_food WITH (security_invoker = true) AS
SELECT * FROM questions WHERE category = 'مطبخ ونَفَس أكل';

CREATE OR REPLACE VIEW questions_spacetoon WITH (security_invoker = true) AS
SELECT * FROM questions WHERE category = 'سبيستون وجيل الطيبين';

-- ==============================================================================
-- 5. دوال الإجراءات الخلفية الموثوقة لجلسات اللعبة (Secure Backend RPCs)
-- ==============================================================================

-- 5a. إنشاء جلسة جديدة وتوليد الرموز السرية ذرياً (Atomic Session & Secrets Creation)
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

    -- Insert public session record with initialized state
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

    -- Store private tokens in restricted secrets table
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

-- 5b. انضمام لاعب وتفويض الفريق عبر رمز الدعوة أو استعادة الجلسة (Invite & Reconnect Protection)
CREATE OR REPLACE FUNCTION join_secure_game_session(
    p_session_id UUID,
    p_invite_token TEXT DEFAULT NULL,
    p_player_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_session RECORD;
    v_secrets RECORD;
    v_player_token TEXT := NULL;
    v_role TEXT := 'spectator';
BEGIN
    SELECT * INTO v_session
    FROM public.game_sessions
    WHERE id = p_session_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Game session with ID % not found', p_session_id;
    END IF;

    -- Lock secrets row with FOR UPDATE to prevent race conditions during claims
    SELECT * INTO v_secrets
    FROM public.game_session_secrets
    WHERE session_id = p_session_id
    FOR UPDATE;

    IF v_secrets IS NULL THEN
        RAISE EXCEPTION 'Security records missing for session %', p_session_id;
    END IF;

    -- Branch 1: Reconnecting participant presenting an already acquired token
    IF p_player_token IS NOT NULL AND trim(p_player_token) != '' THEN
        IF p_player_token = v_secrets.host_secret THEN
            v_player_token := v_secrets.host_secret;
            v_role := 'host';
        ELSIF p_player_token = v_secrets.team_a_token THEN
            v_player_token := v_secrets.team_a_token;
            v_role := 'Team A';
        ELSIF p_player_token = v_secrets.team_b_token THEN
            v_player_token := v_secrets.team_b_token;
            v_role := 'Team B';
        ELSE
            v_role := 'spectator';
            v_player_token := NULL;
        END IF;

    -- Branch 2: New participant attempting to claim Team B seat using invite token
    ELSIF p_invite_token IS NOT NULL AND trim(p_invite_token) != '' THEN
        IF p_invite_token = v_secrets.team_b_invite_token THEN
            IF v_secrets.team_b_claimed THEN
                -- Seat is already taken; join as spectator
                v_role := 'spectator';
                v_player_token := NULL;
            ELSE
                UPDATE public.game_session_secrets
                SET team_b_claimed = true
                WHERE session_id = p_session_id;

                v_player_token := v_secrets.team_b_token;
                v_role := 'Team B';
            END IF;
        ELSE
            v_role := 'spectator';
            v_player_token := NULL;
        END IF;

    -- Branch 3: No token provided -> Spectator
    ELSE
        v_role := 'spectator';
        v_player_token := NULL;
    END IF;

    RETURN jsonb_build_object(
        'session', to_jsonb(v_session),
        'player_token', v_player_token,
        'role', v_role
    );
END;
$$;

-- 5c. تنفيذ حركات اللعبة مع التحقق الصارم من الدور والأسرار ومنع التكرار (Game Action Execution)
CREATE OR REPLACE FUNCTION submit_game_action(
    p_session_id UUID,
    p_token TEXT,
    p_action TEXT,
    p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_session public.game_sessions%ROWTYPE;
    v_secrets public.game_session_secrets%ROWTYPE;
    v_is_host BOOLEAN := false;
    v_is_team_a BOOLEAN := false;
    v_is_team_b BOOLEAN := false;
    v_points INTEGER;
    v_award INTEGER;
    v_penalty INTEGER;
    v_winner TEXT;
    v_penalized TEXT;
    v_delta INTEGER;
    v_card TEXT;
    v_team TEXT;
    v_allowed_cards TEXT[] := ARRAY['double', 'shield', 'steal', 'trap', 'expert', 'swap'];
    v_card_found BOOLEAN := false;
    v_elem TEXT;
    v_new_cards JSONB;
    v_payload_tile TEXT;
    v_payload_qid INTEGER;
    v_total_tiles INTEGER;
BEGIN
    -- 1. Fetch active session with lock to prevent race conditions
    SELECT * INTO v_session
    FROM public.game_sessions
    WHERE id = p_session_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Session % not found', p_session_id;
    END IF;

    -- 2. Verify authorization token
    SELECT * INTO v_secrets
    FROM public.game_session_secrets
    WHERE session_id = p_session_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Session security configuration missing for %', p_session_id;
    END IF;

    IF p_token IS NULL OR trim(p_token) = '' THEN
        RAISE EXCEPTION 'Unauthorized: Missing session authentication token';
    END IF;

    IF p_token = v_secrets.host_secret THEN
        v_is_host := true;
    ELSIF p_token = v_secrets.team_a_token THEN
        v_is_team_a := true;
    ELSIF p_token = v_secrets.team_b_token THEN
        v_is_team_b := true;
    ELSE
        RAISE EXCEPTION 'Unauthorized: Invalid token for session %', p_session_id;
    END IF;

    -- 3. Execute validated game action
    CASE p_action
        WHEN 'ANSWER_QUESTION' THEN
            IF v_session.status != 'active' THEN
                RAISE EXCEPTION 'Cannot answer question: Session is not active';
            END IF;

            -- Replay Attack Prevention: Validate tile_id
            v_payload_tile := NULLIF(trim(p_payload->>'tile_id'), '');
            IF v_payload_tile IS NOT NULL AND v_payload_tile = ANY(v_session.used_tiles) THEN
                RAISE EXCEPTION 'Replay attack prevented: Tile % has already been answered', v_payload_tile;
            END IF;

            -- Replay Attack Prevention: Validate question_id
            IF p_payload ? 'question_id' AND (p_payload->>'question_id') IS NOT NULL AND trim(p_payload->>'question_id') != '' THEN
                IF (p_payload->>'question_id') !~ '^[0-9]+$' THEN
                    RAISE EXCEPTION 'Invalid question_id format: %', p_payload->>'question_id';
                END IF;
                v_payload_qid := (p_payload->>'question_id')::INTEGER;
                IF v_payload_qid = ANY(v_session.used_questions) THEN
                    RAISE EXCEPTION 'Replay attack prevented: Question % has already been answered', v_payload_qid;
                END IF;
            END IF;

            -- Ensure at least tile_id or question_id was supplied
            IF v_payload_tile IS NULL AND v_payload_qid IS NULL THEN
                RAISE EXCEPTION 'Cannot answer question: Missing both tile_id and question_id';
            END IF;

            -- Turn Enforcement: Out-of-turn answer attempts are rejected
            IF NOT v_is_host THEN
                IF v_session.current_turn = 'Team A' AND NOT v_is_team_a THEN
                    RAISE EXCEPTION 'Turn violation: It is Team A turn, Team B cannot answer';
                ELSIF v_session.current_turn = 'Team B' AND NOT v_is_team_b THEN
                    RAISE EXCEPTION 'Turn violation: It is Team B turn, Team A cannot answer';
                END IF;
            END IF;

            -- Points bounds check
            IF p_payload ? 'points' AND (p_payload->>'points') IS NOT NULL THEN
                IF (p_payload->>'points') !~ '^-?[0-9]+$' THEN
                    RAISE EXCEPTION 'Malformed points value';
                END IF;
                v_points := (p_payload->>'points')::INTEGER;
            ELSE
                v_points := 200;
            END IF;

            IF v_points < 0 OR v_points > 2400 THEN
                RAISE EXCEPTION 'Points value % out of valid game bounds (0-2400)', v_points;
            END IF;

            -- Award and penalty bounds check
            v_award := 0;
            IF p_payload ? 'award_points' AND (p_payload->>'award_points') IS NOT NULL THEN
                IF (p_payload->>'award_points') !~ '^[0-9]+$' THEN
                    RAISE EXCEPTION 'Malformed award_points value';
                END IF;
                v_award := (p_payload->>'award_points')::INTEGER;
            END IF;

            v_penalty := 0;
            IF p_payload ? 'penalty_points' AND (p_payload->>'penalty_points') IS NOT NULL THEN
                IF (p_payload->>'penalty_points') !~ '^[0-9]+$' THEN
                    RAISE EXCEPTION 'Malformed penalty_points value';
                END IF;
                v_penalty := (p_payload->>'penalty_points')::INTEGER;
            END IF;

            IF v_award > 2400 OR v_penalty > 2400 OR v_award < 0 OR v_penalty < 0 THEN
                RAISE EXCEPTION 'Award/Penalty values out of legitimate bounds (0-2400)';
            END IF;

            v_winner := NULLIF(trim(p_payload->>'winner_team'), '');
            v_penalized := NULLIF(trim(p_payload->>'penalized_team'), '');

            IF v_winner IS NOT NULL AND v_winner NOT IN ('Team A', 'Team B') THEN
                RAISE EXCEPTION 'Invalid winner_team value: %', v_winner;
            END IF;

            IF v_penalized IS NOT NULL AND v_penalized NOT IN ('Team A', 'Team B') THEN
                RAISE EXCEPTION 'Invalid penalized_team value: %', v_penalized;
            END IF;

            IF v_award > 0 AND v_winner IS NULL THEN
                RAISE EXCEPTION 'Award points specified without valid winner_team';
            END IF;

            IF v_penalty > 0 AND v_penalized IS NULL THEN
                RAISE EXCEPTION 'Penalty points specified without valid penalized_team';
            END IF;

            IF v_award > 0 AND v_winner != v_session.current_turn AND NOT v_is_host THEN
                RAISE EXCEPTION 'Turn violation: Active team is %, cannot award points to %', v_session.current_turn, v_winner;
            END IF;

            -- Calculate scores safely on backend
            IF v_winner = 'Team A' THEN
                v_session.team_a_score := v_session.team_a_score + v_award;
            ELSIF v_winner = 'Team B' THEN
                v_session.team_b_score := v_session.team_b_score + v_award;
            END IF;

            IF v_penalized = 'Team A' THEN
                v_session.team_a_score := v_session.team_a_score - v_penalty;
            ELSIF v_penalized = 'Team B' THEN
                v_session.team_b_score := v_session.team_b_score - v_penalty;
            END IF;

            -- Enforce total score limits [-10000, +50000]
            IF v_session.team_a_score < -10000 OR v_session.team_a_score > 50000 OR
               v_session.team_b_score < -10000 OR v_session.team_b_score > 50000 THEN
                RAISE EXCEPTION 'Score calculation resulted in out-of-bounds value';
            END IF;

            -- Append used question & used tile atomically
            IF v_payload_qid IS NOT NULL THEN
                v_session.used_questions := array_append(v_session.used_questions, v_payload_qid);
            END IF;

            IF v_payload_tile IS NOT NULL THEN
                v_session.used_tiles := array_append(v_session.used_tiles, v_payload_tile);
            END IF;

            -- Alternate turn
            v_session.current_turn := CASE WHEN v_session.current_turn = 'Team A' THEN 'Team B' ELSE 'Team A' END;

        WHEN 'USE_CARD' THEN
            IF v_session.status != 'active' THEN
                RAISE EXCEPTION 'Cannot use card: Session is not active';
            END IF;

            v_card := NULLIF(trim(p_payload->>'card_id'), '');
            v_team := NULLIF(trim(p_payload->>'team_side'), '');

            IF v_card IS NULL OR v_team IS NULL THEN
                RAISE EXCEPTION 'USE_CARD requires valid card_id and team_side';
            END IF;

            IF NOT (v_card = ANY(v_allowed_cards)) THEN
                RAISE EXCEPTION 'Unknown or disallowed card type: %', v_card;
            END IF;

            IF v_team NOT IN ('Team A', 'Team B') THEN
                RAISE EXCEPTION 'Invalid team_side for card usage: %', v_team;
            END IF;

            IF v_team = 'Team A' THEN
                IF NOT (v_is_host OR v_is_team_a) THEN
                    RAISE EXCEPTION 'Unauthorized: Only Team A or host may consume Team A cards';
                END IF;

                IF jsonb_typeof(v_session.team_a_cards) != 'array' THEN
                    RAISE EXCEPTION 'Invalid team_a_cards structure';
                END IF;

                v_card_found := false;
                v_new_cards := '[]'::jsonb;
                FOR v_elem IN SELECT jsonb_array_elements_text(v_session.team_a_cards) LOOP
                    IF v_elem = v_card AND NOT v_card_found THEN
                        v_card_found := true;
                    ELSE
                        v_new_cards := v_new_cards || to_jsonb(v_elem);
                    END IF;
                END LOOP;

                IF NOT v_card_found THEN
                    RAISE EXCEPTION 'Card % is not available in Team A card inventory', v_card;
                END IF;

                v_session.team_a_cards := v_new_cards;
            ELSE
                IF NOT (v_is_host OR v_is_team_b) THEN
                    RAISE EXCEPTION 'Unauthorized: Only Team B or host may consume Team B cards';
                END IF;

                IF jsonb_typeof(v_session.team_b_cards) != 'array' THEN
                    RAISE EXCEPTION 'Invalid team_b_cards structure';
                END IF;

                v_card_found := false;
                v_new_cards := '[]'::jsonb;
                FOR v_elem IN SELECT jsonb_array_elements_text(v_session.team_b_cards) LOOP
                    IF v_elem = v_card AND NOT v_card_found THEN
                        v_card_found := true;
                    ELSE
                        v_new_cards := v_new_cards || to_jsonb(v_elem);
                    END IF;
                END LOOP;

                IF NOT v_card_found THEN
                    RAISE EXCEPTION 'Card % is not available in Team B card inventory', v_card;
                END IF;

                v_session.team_b_cards := v_new_cards;
            END IF;

        WHEN 'SWAP_QUESTION' THEN
            IF v_session.status != 'active' THEN
                RAISE EXCEPTION 'Cannot swap question: Session is not active';
            END IF;

            IF NOT v_is_host THEN
                IF v_session.current_turn = 'Team A' AND NOT v_is_team_a THEN
                    RAISE EXCEPTION 'Turn violation: Only Team A can swap during Team A turn';
                ELSIF v_session.current_turn = 'Team B' AND NOT v_is_team_b THEN
                    RAISE EXCEPTION 'Turn violation: Only Team B can swap during Team B turn';
                END IF;
            END IF;

            IF p_payload ? 'question_id' AND (p_payload->>'question_id') IS NOT NULL THEN
                IF (p_payload->>'question_id') !~ '^[0-9]+$' THEN
                    RAISE EXCEPTION 'Invalid question_id format';
                END IF;
                v_payload_qid := (p_payload->>'question_id')::INTEGER;
                IF NOT (v_payload_qid = ANY(v_session.used_questions)) THEN
                    v_session.used_questions := array_append(v_session.used_questions, v_payload_qid);
                END IF;
            END IF;

        WHEN 'SWITCH_TURN' THEN
            IF v_session.status != 'active' THEN
                RAISE EXCEPTION 'Cannot switch turn: Session is not active';
            END IF;

            IF NOT v_is_host THEN
                IF v_session.current_turn = 'Team A' AND NOT v_is_team_a THEN
                    RAISE EXCEPTION 'Turn violation: Only active team or host may switch turn';
                ELSIF v_session.current_turn = 'Team B' AND NOT v_is_team_b THEN
                    RAISE EXCEPTION 'Turn violation: Only active team or host may switch turn';
                END IF;
            END IF;

            v_session.current_turn := CASE WHEN v_session.current_turn = 'Team A' THEN 'Team B' ELSE 'Team A' END;

        WHEN 'ADJUST_SCORE' THEN
            IF NOT v_is_host THEN
                RAISE EXCEPTION 'Unauthorized: Only session host/referee may manually adjust scores';
            END IF;

            IF v_session.status = 'finished' THEN
                RAISE EXCEPTION 'Cannot adjust scores on a finished game';
            END IF;

            IF p_payload ? 'delta' THEN
                IF (p_payload->>'delta') !~ '^-?[0-9]+$' THEN
                    RAISE EXCEPTION 'Malformed delta value';
                END IF;
                v_delta := (p_payload->>'delta')::INTEGER;
                IF v_delta < -500 OR v_delta > 500 THEN
                    RAISE EXCEPTION 'Manual adjustment delta must be within [-500, +500]';
                END IF;

                v_team := NULLIF(trim(p_payload->>'team'), '');
                IF v_team = 'Team A' THEN
                    v_session.team_a_score := v_session.team_a_score + v_delta;
                ELSIF v_team = 'Team B' THEN
                    v_session.team_b_score := v_session.team_b_score + v_delta;
                ELSE
                    RAISE EXCEPTION 'Invalid team specified for score adjustment: %', v_team;
                END IF;

            ELSIF p_payload ? 'team_a_score' OR p_payload ? 'team_b_score' THEN
                IF p_payload ? 'team_a_score' THEN
                    IF (p_payload->>'team_a_score') !~ '^-?[0-9]+$' THEN
                        RAISE EXCEPTION 'Malformed team_a_score value';
                    END IF;
                    v_delta := (p_payload->>'team_a_score')::INTEGER;
                    IF v_delta < -10000 OR v_delta > 50000 THEN
                        RAISE EXCEPTION 'team_a_score % out of bounds [-10000, 50000]', v_delta;
                    END IF;
                    v_session.team_a_score := v_delta;
                END IF;

                IF p_payload ? 'team_b_score' THEN
                    IF (p_payload->>'team_b_score') !~ '^-?[0-9]+$' THEN
                        RAISE EXCEPTION 'Malformed team_b_score value';
                    END IF;
                    v_delta := (p_payload->>'team_b_score')::INTEGER;
                    IF v_delta < -10000 OR v_delta > 50000 THEN
                        RAISE EXCEPTION 'team_b_score % out of bounds [-10000, 50000]', v_delta;
                    END IF;
                    v_session.team_b_score := v_delta;
                END IF;
            ELSE
                RAISE EXCEPTION 'ADJUST_SCORE requires either delta or explicit score fields';
            END IF;

            -- Validate final scores
            IF v_session.team_a_score < -10000 OR v_session.team_a_score > 50000 OR
               v_session.team_b_score < -10000 OR v_session.team_b_score > 50000 THEN
                RAISE EXCEPTION 'Score adjustment resulted in out-of-bounds value';
            END IF;

        WHEN 'FINISH_GAME' THEN
            -- Idempotent check
            IF v_session.status = 'finished' THEN
                RETURN to_jsonb(v_session);
            END IF;

            -- Check authorization: Host can finish anytime.
            -- Players may only finish if game conditions warrant it (all tiles used or elimination).
            IF NOT v_is_host THEN
                v_total_tiles := COALESCE(cardinality(v_session.used_tiles), 0);
                IF v_total_tiles < 24 AND v_session.team_a_score > -1000 AND v_session.team_b_score > -1000 THEN
                    RAISE EXCEPTION 'Unauthorized: Only host may prematurely end the game before completion';
                END IF;
            END IF;

            v_session.status := 'finished';

        WHEN 'SYNC_STATE' THEN
            -- Host-controlled state update with strict whitelist and bounds checking
            IF NOT v_is_host THEN
                RAISE EXCEPTION 'Unauthorized: Only session host may perform full state sync';
            END IF;

            -- Cannot reopen a finished session
            IF v_session.status = 'finished' AND p_payload ? 'status' AND p_payload->>'status' != 'finished' THEN
                RAISE EXCEPTION 'Cannot reopen a finished session';
            END IF;

            IF p_payload ? 'team_a_score' THEN
                IF (p_payload->>'team_a_score') !~ '^-?[0-9]+$' THEN
                    RAISE EXCEPTION 'Malformed team_a_score in SYNC_STATE';
                END IF;
                v_delta := (p_payload->>'team_a_score')::INTEGER;
                IF v_delta >= -10000 AND v_delta <= 50000 THEN
                    v_session.team_a_score := v_delta;
                ELSE
                    RAISE EXCEPTION 'team_a_score % out of bounds [-10000, 50000]', v_delta;
                END IF;
            END IF;

            IF p_payload ? 'team_b_score' THEN
                IF (p_payload->>'team_b_score') !~ '^-?[0-9]+$' THEN
                    RAISE EXCEPTION 'Malformed team_b_score in SYNC_STATE';
                END IF;
                v_delta := (p_payload->>'team_b_score')::INTEGER;
                IF v_delta >= -10000 AND v_delta <= 50000 THEN
                    v_session.team_b_score := v_delta;
                ELSE
                    RAISE EXCEPTION 'team_b_score % out of bounds [-10000, 50000]', v_delta;
                END IF;
            END IF;

            IF p_payload ? 'current_turn' THEN
                IF p_payload->>'current_turn' NOT IN ('Team A', 'Team B') THEN
                    RAISE EXCEPTION 'Invalid current_turn in SYNC_STATE: %', p_payload->>'current_turn';
                END IF;
                v_session.current_turn := p_payload->>'current_turn';
            END IF;

            IF p_payload ? 'status' THEN
                IF p_payload->>'status' NOT IN ('active', 'finished') THEN
                    RAISE EXCEPTION 'Invalid status in SYNC_STATE: %', p_payload->>'status';
                END IF;
                v_session.status := p_payload->>'status';
            END IF;

        ELSE
            RAISE EXCEPTION 'Unknown game action: %', p_action;
    END CASE;

    -- 4. Commit updated session
    UPDATE public.game_sessions
    SET team_a_score = v_session.team_a_score,
        team_b_score = v_session.team_b_score,
        team_a_cards = v_session.team_a_cards,
        team_b_cards = v_session.team_b_cards,
        current_turn = v_session.current_turn,
        used_questions = v_session.used_questions,
        used_tiles = v_session.used_tiles,
        status = v_session.status
    WHERE id = p_session_id;

    RETURN to_jsonb(v_session);
END;
$$;

-- منح صلاحيات التنفيذ للأدوار العامة والمصادق عليها بدقة
REVOKE EXECUTE ON FUNCTION create_secure_game_session(TEXT, TEXT, JSONB, JSONB, TEXT[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION join_secure_game_session(UUID, TEXT, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION submit_game_action(UUID, TEXT, TEXT, JSONB) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION create_secure_game_session(TEXT, TEXT, JSONB, JSONB, TEXT[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION join_secure_game_session(UUID, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION submit_game_action(UUID, TEXT, TEXT, JSONB) TO anon, authenticated;

-- 5d. جلب أسئلة الجولة المتوازنة بأمان دون السماح بالسحب الجماعي لقاعدة البيانات (Balanced Match Questions RPC)
CREATE OR REPLACE FUNCTION public.get_match_questions(
    p_categories TEXT[] DEFAULT ARRAY[]::TEXT[],
    p_exclude_ids INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    p_limit_per_tier INTEGER DEFAULT 4
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_clean_categories TEXT[];
    v_clean_exclude INTEGER[];
    v_limit INTEGER;
    v_cat TEXT;
    v_pts INTEGER;
    v_tier_points INTEGER[];
    v_questions JSONB := '[]'::jsonb;
    v_tier_json JSONB;
BEGIN
    v_limit := LEAST(GREATEST(COALESCE(p_limit_per_tier, 4), 2), 6);
    v_clean_exclude := COALESCE(p_exclude_ids, ARRAY[]::INTEGER[]);

    IF p_categories IS NULL OR array_length(p_categories, 1) IS NULL OR array_length(p_categories, 1) = 0 THEN
        v_clean_categories := ARRAY[
            'مشاهير وشخصيات سورية',
            'أمثال ومصطلحات محكية',
            'دراما وتلفزيون سوري',
            'جغرافيا ومعالم وآثار',
            'مطبخ ونَفَس أكل',
            'سبيستون وجيل الطيبين'
        ];
    ELSE
        v_clean_categories := p_categories[1:LEAST(array_length(p_categories, 1), 6)];
    END IF;

    v_tier_points := ARRAY[200, 400, 800];

    FOREACH v_cat IN ARRAY v_clean_categories LOOP
        FOREACH v_pts IN ARRAY v_tier_points LOOP
            SELECT COALESCE(jsonb_agg(to_jsonb(q)), '[]'::jsonb) INTO v_tier_json
            FROM (
                SELECT 
                    id,
                    category,
                    points,
                    question_text,
                    approved_answer,
                    COALESCE(hint, '') AS hint,
                    COALESCE(ai_hint, '') AS ai_hint,
                    COALESCE(media_type, 'none') AS media_type,
                    media_url
                FROM public.questions
                WHERE category = v_cat
                  AND (
                      (v_pts = 800 AND points IN (600, 800))
                      OR (v_pts != 800 AND points = v_pts)
                  )
                ORDER BY 
                    CASE WHEN id = ANY(v_clean_exclude) THEN 1 ELSE 0 END ASC,
                    gen_random_uuid()
                LIMIT v_limit
            ) q;

            IF v_tier_json IS NOT NULL AND jsonb_array_length(v_tier_json) > 0 THEN
                v_questions := v_questions || v_tier_json;
            END IF;
        END LOOP;
    END LOOP;

    RETURN v_questions;
END;
$$;

REVOKE ALL ON FUNCTION public.get_match_questions(TEXT[], INTEGER[], INTEGER) FROM public;
GRANT EXECUTE ON FUNCTION public.get_match_questions(TEXT[], INTEGER[], INTEGER) TO anon, authenticated, service_role;

