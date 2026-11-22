-- ==============================================================================
-- Migration: 20261023_secure_match_questions_rpc.sql
-- Description: Locks direct SELECT on the questions table and category views from
--              the anon and authenticated public roles to prevent bulk database scraping,
--              and introduces the secure, balanced get_match_questions RPC endpoint.
-- ==============================================================================

-- 1. Revoke public direct SELECT on questions table and category views
DROP POLICY IF EXISTS "Allow public read access to questions" ON public.questions;

-- Ensure RLS is active
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;

-- Revoke direct SELECT privilege from anon and authenticated roles
REVOKE SELECT ON public.questions FROM anon, authenticated, public;

-- Revoke direct SELECT privilege on all category views
DO $$
DECLARE
    v_view TEXT;
    v_views TEXT[] := ARRAY[
        'questions_celebrities',
        'questions_drama',
        'questions_proverbs',
        'questions_geography',
        'questions_food',
        'questions_spacetoon'
    ];
BEGIN
    FOREACH v_view IN ARRAY v_views LOOP
        IF EXISTS (SELECT 1 FROM pg_views WHERE viewname = v_view AND schemaname = 'public') THEN
            EXECUTE format('REVOKE SELECT ON public.%I FROM anon, authenticated, public;', v_view);
        END IF;
    END LOOP;
END $$;

-- 2. Create the secure, balanced get_match_questions RPC function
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
    -- Validate and clamp tier limit (min 2, max 6 per tier; default 4 yields 4 * 3 * 6 = 72 questions max)
    v_limit := LEAST(GREATEST(COALESCE(p_limit_per_tier, 4), 2), 6);
    v_clean_exclude := COALESCE(p_exclude_ids, ARRAY[]::INTEGER[]);

    -- Validate categories or default to the 6 primary categories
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
        -- Strictly clamp to at most 6 categories
        v_clean_categories := p_categories[1:LEAST(array_length(p_categories, 1), 6)];
    END IF;

    -- Define 3 difficulty tiers (200, 400, 800)
    v_tier_points := ARRAY[200, 400, 800];

    -- Gather balanced questions per category and tier:
    -- Prioritize fresh questions (not in v_clean_exclude), then supplement with seen questions if needed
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

-- 3. Restrict and grant execution permissions
REVOKE ALL ON FUNCTION public.get_match_questions(TEXT[], INTEGER[], INTEGER) FROM public;
GRANT EXECUTE ON FUNCTION public.get_match_questions(TEXT[], INTEGER[], INTEGER) TO anon, authenticated, service_role;
