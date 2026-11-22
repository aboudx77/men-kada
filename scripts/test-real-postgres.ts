import { PGlite } from 'npm:@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';

// ANSI color helpers
const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';
const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';

let passedCount = 0;
let failedCount = 0;

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`${GREEN}✔ PASS:${RESET} ${name}`);
    passedCount++;
  } catch (err: any) {
    console.error(`${RED}✖ FAIL:${RESET} ${name}\n  ${RED}Error: ${err.message}${RESET}`);
    failedCount++;
  }
}

console.log(`${BOLD}${CYAN}================================================================================${RESET}`);
console.log(`${BOLD}${CYAN} MEN KADA — Real PostgreSQL Engine Security & Migration Test Suite${RESET}`);
console.log(`${CYAN} Executing against isolated in-memory PostgreSQL 18 engine (PGlite)${RESET}`);
console.log(`${BOLD}${CYAN}================================================================================${RESET}\n`);

// 1. Initialize clean, isolated database
const db = new PGlite();
const versionRes = await db.query('SELECT version();');
console.log(`Database Engine: ${BOLD}${versionRes.rows[0].version}${RESET}\n`);

// 2. Set up base roles expected in Supabase
await db.exec(`
  DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      CREATE ROLE anon NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      CREATE ROLE authenticated NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      CREATE ROLE service_role NOLOGIN;
    END IF;
  END $$;
`);

// 3. Set up pre-requisite base schema (game_sessions & questions)
await db.exec(`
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

  CREATE TABLE IF NOT EXISTS questions (
      id SERIAL PRIMARY KEY,
      category TEXT NOT NULL,
      points INTEGER NOT NULL,
      question_text TEXT NOT NULL,
      approved_answer TEXT NOT NULL,
      hint TEXT,
      ai_hint TEXT,
      media_type TEXT DEFAULT 'none',
      media_url TEXT DEFAULT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
  );

  INSERT INTO questions (id, category, points, question_text, approved_answer, hint, ai_hint) VALUES
    (1, 'مشاهير وشخصيات سورية', 200, 'شاعر سوري ولد بدمشق؟', 'نزار قباني', '', ''),
    (2, 'مشاهير وشخصيات سورية', 400, 'أديب سوري ساخر؟', 'محمد الماغوط', '', ''),
    (3, 'مشاهير وشخصيات سورية', 800, 'رائد المسرح الغنائي السوري؟', 'أبو خليل القباني', '', ''),
    (4, 'مشاهير وشخصيات سورية', 200, 'موسيقي سوري لقب بسفير الطرب؟', 'صباح فخري', '', ''),
    (5, 'أمثال ومصطلحات محكية', 200, 'طب الجرة على تمها؟', 'بتطلع البنت لأمها', '', ''),
    (6, 'أمثال ومصطلحات محكية', 400, 'اللي ما بيعرف الصقر؟', 'بيشويه', '', ''),
    (7, 'أمثال ومصطلحات محكية', 800, 'الفرس من خيالها؟', 'والحرمة من رجالها', '', '');
`);

// 4. Load and apply the real migration SQL files
const migrationPath1 = path.resolve('supabase/migrations/20261019_secure_game_sessions_backend.sql');
const migrationSql1 = fs.readFileSync(migrationPath1, 'utf8');

const migrationPath2 = path.resolve('supabase/migrations/20261023_secure_match_questions_rpc.sql');
const migrationSql2 = fs.readFileSync(migrationPath2, 'utf8');

const migrationPath3 = path.resolve('supabase/migrations/20261024_secure_session_input_bounds.sql');
const migrationSql3 = fs.readFileSync(migrationPath3, 'utf8');

console.log(`${CYAN}Applying migration: 20261019_secure_game_sessions_backend.sql...${RESET}`);
await db.exec(migrationSql1);
console.log(`${CYAN}Applying migration: 20261023_secure_match_questions_rpc.sql...${RESET}`);
await db.exec(migrationSql2);
console.log(`${CYAN}Applying migration: 20261024_secure_session_input_bounds.sql...${RESET}`);
await db.exec(migrationSql3);
console.log(`${GREEN}Migrations applied successfully to real PostgreSQL schema!${RESET}\n`);

// ------------------------------------------------------------------------------
// Test Suite: Real PostgreSQL Verification
// ------------------------------------------------------------------------------

await test('Catalog Check: game_session_secrets table exists and has RLS enabled', async () => {
  const res = await db.query(`
    SELECT relname, relrowsecurity 
    FROM pg_class 
    WHERE relname = 'game_session_secrets';
  `);
  assert(res.rows.length === 1, 'game_session_secrets table must exist');
  assert(res.rows[0].relrowsecurity === true, 'RLS must be enabled on game_session_secrets');
});

await test('Catalog Check: Functions exist with exact signatures and SECURITY DEFINER', async () => {
  const funcs = await db.query(`
    SELECT proname, prosecdef, pg_get_function_identity_arguments(oid) as args
    FROM pg_proc 
    WHERE proname IN ('create_secure_game_session', 'join_secure_game_session', 'submit_game_action');
  `);
  
  const map = new Map(funcs.rows.map(r => [r.proname, r]));
  
  assert(map.has('create_secure_game_session'), 'create_secure_game_session must exist');
  assert(map.get('create_secure_game_session').prosecdef === true, 'create_secure_game_session must be SECURITY DEFINER');

  assert(map.has('join_secure_game_session'), 'join_secure_game_session must exist');
  assert(map.get('join_secure_game_session').prosecdef === true, 'join_secure_game_session must be SECURITY DEFINER');
  assert(map.get('join_secure_game_session').args.includes('p_player_token'), 'join_secure_game_session must include p_player_token argument');

  assert(map.has('submit_game_action'), 'submit_game_action must exist');
  assert(map.get('submit_game_action').prosecdef === true, 'submit_game_action must be SECURITY DEFINER');
});

await test('Privilege Check: anon role has EXECUTE on RPC functions', async () => {
  const p1 = await db.query("SELECT has_function_privilege('anon', 'create_secure_game_session(TEXT, TEXT, JSONB, JSONB, TEXT[])', 'EXECUTE') as ok;");
  const p2 = await db.query("SELECT has_function_privilege('anon', 'join_secure_game_session(UUID, TEXT, TEXT)', 'EXECUTE') as ok;");
  const p3 = await db.query("SELECT has_function_privilege('anon', 'submit_game_action(UUID, TEXT, TEXT, JSONB)', 'EXECUTE') as ok;");

  assert(p1.rows[0].ok === true, 'anon must have execute on create_secure_game_session');
  assert(p2.rows[0].ok === true, 'anon must have execute on join_secure_game_session');
  assert(p3.rows[0].ok === true, 'anon must have execute on submit_game_action');
});

await test('Privilege Check: public pseudo-role has EXECUTE revoked on RPC functions', async () => {
  const pub1 = await db.query("SELECT has_function_privilege('public', 'create_secure_game_session(TEXT, TEXT, JSONB, JSONB, TEXT[])', 'EXECUTE') as ok;");
  const pub2 = await db.query("SELECT has_function_privilege('public', 'join_secure_game_session(UUID, TEXT, TEXT)', 'EXECUTE') as ok;");
  const pub3 = await db.query("SELECT has_function_privilege('public', 'submit_game_action(UUID, TEXT, TEXT, JSONB)', 'EXECUTE') as ok;");

  assert(pub1.rows[0].ok === false, 'public must NOT have execute on create_secure_game_session');
  assert(pub2.rows[0].ok === false, 'public must NOT have execute on join_secure_game_session');
  assert(pub3.rows[0].ok === false, 'public must NOT have execute on submit_game_action');
});

await test('Privilege Check: anon role has direct INSERT, UPDATE, DELETE REVOKED on game_sessions', async () => {
  const ins = await db.query("SELECT has_table_privilege('anon', 'game_sessions', 'INSERT') as ok;");
  const upd = await db.query("SELECT has_table_privilege('anon', 'game_sessions', 'UPDATE') as ok;");
  const del = await db.query("SELECT has_table_privilege('anon', 'game_sessions', 'DELETE') as ok;");
  const sel = await db.query("SELECT has_table_privilege('anon', 'game_sessions', 'SELECT') as ok;");

  assert(ins.rows[0].ok === false, 'Direct INSERT on game_sessions must be revoked from anon');
  assert(upd.rows[0].ok === false, 'Direct UPDATE on game_sessions must be revoked from anon');
  assert(del.rows[0].ok === false, 'Direct DELETE on game_sessions must be revoked from anon');
  assert(sel.rows[0].ok === true, 'Direct SELECT on game_sessions is permitted for Realtime observers');
});

await test('Privilege Check: anon role has ALL privileges REVOKED on game_session_secrets', async () => {
  const sel = await db.query("SELECT has_table_privilege('anon', 'game_session_secrets', 'SELECT') as ok;");
  const ins = await db.query("SELECT has_table_privilege('anon', 'game_session_secrets', 'INSERT') as ok;");
  const upd = await db.query("SELECT has_table_privilege('anon', 'game_session_secrets', 'UPDATE') as ok;");
  const del = await db.query("SELECT has_table_privilege('anon', 'game_session_secrets', 'DELETE') as ok;");

  assert(sel.rows[0].ok === false, 'Direct SELECT on secrets table must be revoked');
  assert(ins.rows[0].ok === false, 'Direct INSERT on secrets table must be revoked');
  assert(upd.rows[0].ok === false, 'Direct UPDATE on secrets table must be revoked');
  assert(del.rows[0].ok === false, 'Direct DELETE on secrets table must be revoked');
});

await test('Privilege Check: anon role has direct SELECT REVOKED on questions (Bulk scraping prevented)', async () => {
  const sel = await db.query("SELECT has_table_privilege('anon', 'questions', 'SELECT') as ok;");
  assert(sel.rows[0].ok === false, 'Direct SELECT on questions table must be revoked from anon to prevent bulk scraping');

  const exec = await db.query("SELECT has_function_privilege('anon', 'get_match_questions(TEXT[], INTEGER[], INTEGER)', 'EXECUTE') as ok;");
  assert(exec.rows[0].ok === true, 'anon must have execute privilege on get_match_questions RPC');
});

await test('Match Questions RPC: anon role calls get_match_questions and receives balanced questions with fresh prioritization', async () => {
  // Execute as anon role
  await db.exec('SET ROLE anon;');
  const res = await db.query(`
    SELECT get_match_questions(
      ARRAY['مشاهير وشخصيات سورية', 'أمثال ومصطلحات محكية'],
      ARRAY[1, 5]::INTEGER[],
      4
    ) as questions;
  `);
  await db.exec('RESET ROLE;');

  const questions = res.rows[0].questions;
  assert(Array.isArray(questions), 'get_match_questions must return JSON array');
  assert(questions.length > 0, 'Must return questions for specified categories');

  // Verify questions schema fields
  const first = questions[0];
  assert(first.id !== undefined, 'Question must have id');
  assert(first.category !== undefined, 'Question must have category');
  assert(first.points !== undefined, 'Question must have points');
  assert(first.question_text !== undefined, 'Question must have question_text');
  assert(first.approved_answer !== undefined, 'Question must have approved_answer');

  // Verify fresh prioritization: id 4 (not in exclude list) is prioritized over id 1 (in exclude list)
  const celeb200 = questions.filter((q: any) => q.category === 'مشاهير وشخصيات سورية' && q.points === 200);
  assert(celeb200.length >= 1, 'Must include 200 pts celebrity questions');
  assert(celeb200[0].id === 4, 'Fresh question (id=4) must precede excluded question (id=1)');
});

await test('Session Creation RPC: Generates random tokens and keeps team_b_token strictly private', async () => {
  const res = await db.query(`
    SELECT create_secure_game_session('فريق قاسيون', 'فريق بردى', '["double"]'::jsonb, '["shield"]'::jsonb) as result;
  `);

  const data = res.rows[0].result;
  assert(data.session && data.session.id, 'Must return session object with id');
  assert(typeof data.host_secret === 'string' && data.host_secret.length >= 24, 'Must return valid host_secret');
  assert(typeof data.team_a_token === 'string' && data.team_a_token.length >= 16, 'Must return valid team_a_token');
  assert(typeof data.team_b_invite_token === 'string' && data.team_b_invite_token.length >= 12, 'Must return team_b_invite_token');
  assert(!data.team_b_token, 'team_b_token must NEVER be returned to session creator');

  // Verify record in game_session_secrets in DB
  const secretRow = await db.query(`SELECT * FROM game_session_secrets WHERE session_id = '${data.session.id}';`);
  assert(secretRow.rows.length === 1, 'Secrets record must be created in private table');
  assert(secretRow.rows[0].team_b_claimed === false, 'team_b_claimed must initialize to false');
});

await test('Invitation Claiming: Legitimate Team B claims invite token and receives player_token', async () => {
  const createRes = await db.query(`SELECT create_secure_game_session() as result;`);
  const { session, team_b_invite_token } = createRes.rows[0].result;

  const joinRes = await db.query(`
    SELECT join_secure_game_session('${session.id}', '${team_b_invite_token}') as result;
  `);

  const data = joinRes.rows[0].result;
  assert(data.role === 'Team B', 'Claimant must be assigned Team B role');
  assert(typeof data.player_token === 'string' && data.player_token.length >= 16, 'Claimant must receive valid player_token');

  // Verify claimed status in DB
  const secretRow = await db.query(`SELECT team_b_claimed FROM game_session_secrets WHERE session_id = '${session.id}';`);
  assert(secretRow.rows[0].team_b_claimed === true, 'team_b_claimed must be marked true in DB');
});

await test('Single-Use Enforcement: Second attempt to claim same invite token is rejected with spectator role', async () => {
  const createRes = await db.query(`SELECT create_secure_game_session() as result;`);
  const { session, team_b_invite_token } = createRes.rows[0].result;

  // First claim
  await db.query(`SELECT join_secure_game_session('${session.id}', '${team_b_invite_token}') as result;`);

  // Second claim by third party with same invite token
  const secondJoin = await db.query(`
    SELECT join_secure_game_session('${session.id}', '${team_b_invite_token}') as result;
  `);

  const data = secondJoin.rows[0].result;
  assert(data.role === 'spectator', 'Second claimant must be demoted to spectator role');
  assert(data.player_token === null, 'Second claimant must NOT receive player token');
});

await test('Spectator Joining: Calling join without invite token yields spectator with zero credentials', async () => {
  const createRes = await db.query(`SELECT create_secure_game_session() as result;`);
  const { session } = createRes.rows[0].result;

  const specJoin = await db.query(`
    SELECT join_secure_game_session('${session.id}', NULL) as result;
  `);

  const data = specJoin.rows[0].result;
  assert(data.role === 'spectator', 'Role must be spectator');
  assert(data.player_token === null, 'player_token must be null');
});

await test('Safe Reconnection: Refreshing page restores role via p_player_token without invite token', async () => {
  const createRes = await db.query(`SELECT create_secure_game_session() as result;`);
  const { session, host_secret, team_b_invite_token } = createRes.rows[0].result;

  // Team B claims invite
  const joinB = await db.query(`SELECT join_secure_game_session('${session.id}', '${team_b_invite_token}') as result;`);
  const teamBToken = joinB.rows[0].result.player_token;

  // 1. Team B reconnects using p_player_token (invite token is NULL on reload)
  const reconnectB = await db.query(`
    SELECT join_secure_game_session('${session.id}', NULL, '${teamBToken}') as result;
  `);
  assert(reconnectB.rows[0].result.role === 'Team B', 'Reconnecting player must retain Team B');
  assert(reconnectB.rows[0].result.player_token === teamBToken, 'Must return same player token');

  // 2. Host reconnects using host_secret as p_player_token
  const reconnectHost = await db.query(`
    SELECT join_secure_game_session('${session.id}', NULL, '${host_secret}') as result;
  `);
  assert(reconnectHost.rows[0].result.role === 'host', 'Host reconnecting must retain host role');
  assert(reconnectHost.rows[0].result.player_token === host_secret, 'Must return host secret');
});

await test('Cross-Session Reconnection Attack: Token from Session 1 fails on Session 2', async () => {
  const s1 = (await db.query(`SELECT create_secure_game_session() as result;`)).rows[0].result;
  const s2 = (await db.query(`SELECT create_secure_game_session() as result;`)).rows[0].result;

  const crossJoin = await db.query(`
    SELECT join_secure_game_session('${s2.session.id}', NULL, '${s1.host_secret}') as result;
  `);

  assert(crossJoin.rows[0].result.role === 'spectator', 'Foreign token must be demoted to spectator');
  assert(crossJoin.rows[0].result.player_token === null, 'Foreign token must receive null player token');
});

await test('Game Rules: Team A answers question correctly in PostgreSQL transaction', async () => {
  const createRes = (await db.query(`SELECT create_secure_game_session() as result;`)).rows[0].result;
  const { session, team_a_token } = createRes;

  const actionRes = await db.query(`
    SELECT submit_game_action(
      '${session.id}',
      '${team_a_token}',
      'ANSWER_QUESTION',
      '{"tile_id": "geo-200", "question_id": 42, "points": 200, "award_points": 200, "winner_team": "Team A"}'::jsonb
    ) as result;
  `);

  const updated = actionRes.rows[0].result;
  assert(updated.team_a_score === 200, 'Team A score must be 200');
  assert(updated.team_b_score === 0, 'Team B score must be 0');
  assert(updated.current_turn === 'Team B', 'Turn must switch to Team B');
  assert(updated.used_questions.includes(42), 'Question 42 must be in used_questions');
  assert(updated.used_tiles.includes('geo-200'), 'Tile geo-200 must be in used_tiles');
});

await test('Replay Attack Prevention: Answering already used tile or question is rejected in PostgreSQL', async () => {
  const createRes = (await db.query(`SELECT create_secure_game_session() as result;`)).rows[0].result;
  const { session, team_a_token } = createRes;

  // 1. Initial valid answer
  await db.query(`
    SELECT submit_game_action(
      '${session.id}',
      '${team_a_token}',
      'ANSWER_QUESTION',
      '{"tile_id": "tile-1", "question_id": 10, "points": 200, "award_points": 200, "winner_team": "Team A"}'::jsonb
    );
  `);

  // 2. Replay tile attempt
  let replayTileCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action(
        '${session.id}',
        '${team_a_token}',
        'ANSWER_QUESTION',
        '{"tile_id": "tile-1", "question_id": 11, "points": 200, "award_points": 200, "winner_team": "Team A"}'::jsonb
      );
    `);
  } catch (e: any) {
    replayTileCaught = true;
    assert(e.message.includes('Replay attack prevented: Tile tile-1'), 'Error must identify replay tile');
  }
  assert(replayTileCaught, 'Must reject replay tile submission');

  // 3. Replay question attempt
  let replayQidCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action(
        '${session.id}',
        '${team_a_token}',
        'ANSWER_QUESTION',
        '{"tile_id": "tile-2", "question_id": 10, "points": 200, "award_points": 200, "winner_team": "Team A"}'::jsonb
      );
    `);
  } catch (e: any) {
    replayQidCaught = true;
    assert(e.message.includes('Replay attack prevented: Question 10'), 'Error must identify replay question');
  }
  assert(replayQidCaught, 'Must reject replay question submission');
});

await test('Turn Enforcement: Team B cannot answer out of turn', async () => {
  const createRes = (await db.query(`SELECT create_secure_game_session() as result;`)).rows[0].result;
  const { session, team_b_invite_token } = createRes;

  const joinB = (await db.query(`SELECT join_secure_game_session('${session.id}', '${team_b_invite_token}') as result;`)).rows[0].result;
  const teamBToken = joinB.player_token;

  let turnViolationCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action(
        '${session.id}',
        '${teamBToken}',
        'ANSWER_QUESTION',
        '{"tile_id": "tile-1", "points": 200, "award_points": 200, "winner_team": "Team B"}'::jsonb
      );
    `);
  } catch (e: any) {
    turnViolationCaught = true;
    assert(e.message.includes('Turn violation: It is Team A turn, Team B cannot answer'), 'Must catch out of turn answer');
  }
  assert(turnViolationCaught, 'Out of turn answer must be rejected');
});

await test('Cheating Prevention: Arbitrary points tampering (999999) is rejected by PostgreSQL check', async () => {
  const createRes = (await db.query(`SELECT create_secure_game_session() as result;`)).rows[0].result;
  const { session, team_a_token } = createRes;

  let cheatCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action(
        '${session.id}',
        '${team_a_token}',
        'ANSWER_QUESTION',
        '{"tile_id": "tile-1", "points": 999999, "award_points": 999999, "winner_team": "Team A"}'::jsonb
      );
    `);
  } catch (e: any) {
    cheatCaught = true;
    assert(e.message.includes('out of valid game bounds (0-2400)'), 'Must enforce point bounds');
  }
  assert(cheatCaught, 'Arbitrary point tampering must be blocked');
});

await test('Card Security: Consuming unavailable card or adversary card is strictly rejected', async () => {
  const createRes = (await db.query(`
    SELECT create_secure_game_session('A', 'B', '["double", "shield"]'::jsonb, '["trap"]'::jsonb) as result;
  `)).rows[0].result;
  const { session, team_a_token, team_b_invite_token } = createRes;

  const joinB = (await db.query(`SELECT join_secure_game_session('${session.id}', '${team_b_invite_token}') as result;`)).rows[0].result;
  const teamBToken = joinB.player_token;

  // 1. Team A consumes valid 'double'
  const consumeRes = await db.query(`
    SELECT submit_game_action('${session.id}', '${team_a_token}', 'USE_CARD', '{"card_id": "double", "team_side": "Team A"}'::jsonb) as result;
  `);
  assert(!consumeRes.rows[0].result.team_a_cards.includes('double'), 'double must be consumed');

  // 2. Team A tries to consume 'double' again
  let cardUnavailableCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', '${team_a_token}', 'USE_CARD', '{"card_id": "double", "team_side": "Team A"}'::jsonb);
    `);
  } catch (e: any) {
    cardUnavailableCaught = true;
    assert(e.message.includes('Card double is not available in Team A card inventory'), 'Must reject unavailable card');
  }
  assert(cardUnavailableCaught, 'Cannot consume card that is not in inventory');

  // 3. Team B tries to consume Team A's shield
  let cardTheftCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', '${teamBToken}', 'USE_CARD', '{"card_id": "shield", "team_side": "Team A"}'::jsonb);
    `);
  } catch (e: any) {
    cardTheftCaught = true;
    assert(e.message.includes('Unauthorized: Only Team A or host may consume Team A cards'), 'Must block card theft');
  }
  assert(cardTheftCaught, 'Cross-team card theft must be blocked');
});

await test('Score Adjustment: Only host may adjust score and target team must be valid', async () => {
  const createRes = (await db.query(`SELECT create_secure_game_session() as result;`)).rows[0].result;
  const { session, host_secret, team_a_token } = createRes;

  // 1. Regular player attempts adjustment
  let nonHostCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', '${team_a_token}', 'ADJUST_SCORE', '{"team": "Team A", "delta": 100}'::jsonb);
    `);
  } catch (e: any) {
    nonHostCaught = true;
    assert(e.message.includes('Only session host/referee may manually adjust scores'), 'Non-host blocked');
  }
  assert(nonHostCaught, 'Non-host score adjust must be rejected');

  // 2. Host adjusts with delta outside [-500, +500]
  let deltaOutOfBounds = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', '${host_secret}', 'ADJUST_SCORE', '{"team": "Team A", "delta": 9999}'::jsonb);
    `);
  } catch (e: any) {
    deltaOutOfBounds = true;
    assert(e.message.includes('within [-500, +500]'), 'Delta bounded');
  }
  assert(deltaOutOfBounds, 'Delta out of bounds must be rejected');

  // 3. Host adjusts invalid team
  let invalidTeamCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', '${host_secret}', 'ADJUST_SCORE', '{"team": "Team C", "delta": 100}'::jsonb);
    `);
  } catch (e: any) {
    invalidTeamCaught = true;
    assert(e.message.includes('Invalid team specified'), 'Invalid team caught');
  }
  assert(invalidTeamCaught, 'Invalid team must be rejected');

  // 4. Valid host adjustment
  const validAdj = await db.query(`
    SELECT submit_game_action('${session.id}', '${host_secret}', 'ADJUST_SCORE', '{"team": "Team A", "delta": 150}'::jsonb) as result;
  `);
  assert(validAdj.rows[0].result.team_a_score === 150, 'Team A score updated to 150');
});

await test('Post-Finish Game Lockdown: Finished game cannot be modified or reopened via SYNC_STATE', async () => {
  const createRes = (await db.query(`SELECT create_secure_game_session() as result;`)).rows[0].result;
  const { session, host_secret, team_a_token } = createRes;

  // 1. Host finishes game
  const finishRes = await db.query(`
    SELECT submit_game_action('${session.id}', '${host_secret}', 'FINISH_GAME') as result;
  `);
  assert(finishRes.rows[0].result.status === 'finished', 'Game status must be finished');

  // 2. Team A tries to answer question on finished game
  let answerOnFinishedCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', '${team_a_token}', 'ANSWER_QUESTION', '{"tile_id": "tile-1"}'::jsonb);
    `);
  } catch (e: any) {
    answerOnFinishedCaught = true;
    assert(e.message.includes('Cannot answer question: Session is not active'), 'Session not active');
  }
  assert(answerOnFinishedCaught, 'Cannot answer on finished game');

  // 3. Host tries to reopen finished game via SYNC_STATE
  let reopenCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', '${host_secret}', 'SYNC_STATE', '{"status": "active"}'::jsonb);
    `);
  } catch (e: any) {
    reopenCaught = true;
    assert(e.message.includes('Cannot reopen a finished session'), 'Cannot reopen finished session');
  }
  assert(reopenCaught, 'Reopening finished game must be blocked');
});

await test('Sensitive Action: SWAP_QUESTION turn enforcement and malformed ID validation', async () => {
  const createRes = (await db.query(`SELECT create_secure_game_session() as result;`)).rows[0].result;
  const { session, team_a_token, team_b_invite_token } = createRes;

  const joinB = (await db.query(`SELECT join_secure_game_session('${session.id}', '${team_b_invite_token}') as result;`)).rows[0].result;
  const teamBToken = joinB.player_token;

  // 1. Team B tries to swap on Team A's turn
  let outOfTurnSwapCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', '${teamBToken}', 'SWAP_QUESTION', '{"question_id": "42"}'::jsonb);
    `);
  } catch (e: any) {
    outOfTurnSwapCaught = true;
    assert(e.message.includes('Turn violation: Only Team A can swap during Team A turn'), 'Turn violation');
  }
  assert(outOfTurnSwapCaught, 'Team B cannot swap during Team A turn');

  // 2. Team A swaps with malformed question_id format (e.g. SQL injection or string)
  let malformedSwapCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', '${team_a_token}', 'SWAP_QUESTION', '{"question_id": "invalid-id"}'::jsonb);
    `);
  } catch (e: any) {
    malformedSwapCaught = true;
    assert(e.message.includes('Invalid question_id format'), 'Malformed question_id format');
  }
  assert(malformedSwapCaught, 'Malformed question_id format must be rejected');

  // 3. Valid swap by Team A
  const validSwap = await db.query(`
    SELECT submit_game_action('${session.id}', '${team_a_token}', 'SWAP_QUESTION', '{"question_id": "42"}'::jsonb) as result;
  `);
  assert(validSwap.rows[0].result.used_questions.includes(42), 'Question 42 must be recorded in used_questions');
});

await test('Sensitive Action: SWITCH_TURN authorization and state transition', async () => {
  const createRes = (await db.query(`SELECT create_secure_game_session() as result;`)).rows[0].result;
  const { session, team_a_token, team_b_invite_token } = createRes;

  const joinB = (await db.query(`SELECT join_secure_game_session('${session.id}', '${team_b_invite_token}') as result;`)).rows[0].result;
  const teamBToken = joinB.player_token;

  // Spectator tries to switch turn
  const specRes = (await db.query(`SELECT join_secure_game_session('${session.id}', NULL) as result;`)).rows[0].result;
  let specSwitchCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', 'spectator-fake-token', 'SWITCH_TURN');
    `);
  } catch (e: any) {
    specSwitchCaught = true;
    assert(e.message.includes('Unauthorized: Invalid token for session'), 'Invalid token');
  }
  assert(specSwitchCaught, 'Spectator or fake token cannot switch turn');

  // Team A switches turn to Team B
  const switch1 = await db.query(`
    SELECT submit_game_action('${session.id}', '${team_a_token}', 'SWITCH_TURN') as result;
  `);
  assert(switch1.rows[0].result.current_turn === 'Team B', 'Turn must switch to Team B');

  // Team A cannot switch again now that it is Team B turn
  let outOfTurnSwitchCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', '${team_a_token}', 'SWITCH_TURN');
    `);
  } catch (e: any) {
    outOfTurnSwitchCaught = true;
    assert(e.message.includes('Turn violation: Only active team or host may switch turn'), 'Turn violation');
  }
  assert(outOfTurnSwitchCaught, 'Team A cannot switch turn when it is Team B turn');

  // Team B switches turn back to Team A
  const switch2 = await db.query(`
    SELECT submit_game_action('${session.id}', '${teamBToken}', 'SWITCH_TURN') as result;
  `);
  assert(switch2.rows[0].result.current_turn === 'Team A', 'Turn must switch back to Team A');
});

await test('Sensitive Action: SYNC_STATE bounds validation and non-host rejection', async () => {
  const createRes = (await db.query(`SELECT create_secure_game_session() as result;`)).rows[0].result;
  const { session, host_secret, team_a_token } = createRes;

  // 1. Team A attempts SYNC_STATE
  let nonHostSyncCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', '${team_a_token}', 'SYNC_STATE', '{"team_a_score": 500}'::jsonb);
    `);
  } catch (e: any) {
    nonHostSyncCaught = true;
    assert(e.message.includes('Only session host may perform full state sync'), 'Host only');
  }
  assert(nonHostSyncCaught, 'Non-host cannot perform SYNC_STATE');

  // 2. Host sends score exceeding upper bound (> 50000)
  let upperBoundCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', '${host_secret}', 'SYNC_STATE', '{"team_a_score": 999999}'::jsonb);
    `);
  } catch (e: any) {
    upperBoundCaught = true;
    assert(e.message.includes('out of bounds [-10000, 50000]'), 'Upper bound');
  }
  assert(upperBoundCaught, 'Score exceeding 50000 must be rejected');

  // 3. Host sends score below lower bound (< -10000)
  let lowerBoundCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', '${host_secret}', 'SYNC_STATE', '{"team_a_score": -15000}'::jsonb);
    `);
  } catch (e: any) {
    lowerBoundCaught = true;
    assert(e.message.includes('out of bounds [-10000, 50000]'), 'Lower bound');
  }
  assert(lowerBoundCaught, 'Score below -10000 must be rejected');

  // 4. Host sends malformed score (non-integer)
  let malformedScoreCaught = false;
  try {
    await db.query(`
      SELECT submit_game_action('${session.id}', '${host_secret}', 'SYNC_STATE', '{"team_a_score": "abc"}'::jsonb);
    `);
  } catch (e: any) {
    malformedScoreCaught = true;
    assert(e.message.includes('Malformed team_a_score in SYNC_STATE'), 'Malformed score');
  }
  assert(malformedScoreCaught, 'Malformed score string must be rejected');
});

await test('Phase 3 Hardening: create_secure_game_session rejects team names exceeding 50 characters', async () => {
  const longName = 'ف'.repeat(51);
  let threw = false;
  try {
    await db.query(`SELECT create_secure_game_session($1, 'فريق بردى') as res;`, [longName]);
  } catch (err: any) {
    threw = true;
    assert(err.message.includes('50 characters'), 'Must mention 50 characters limit');
  }
  assert(threw, 'Must throw when Team A name exceeds 50 chars');

  let threwB = false;
  try {
    await db.query(`SELECT create_secure_game_session('فريق قاسيون', $1) as res;`, [longName]);
  } catch (err: any) {
    threwB = true;
    assert(err.message.includes('50 characters'), 'Must mention 50 characters limit');
  }
  assert(threwB, 'Must throw when Team B name exceeds 50 chars');
});

await test('Phase 3 Hardening: create_secure_game_session strips ASCII control characters from team names', async () => {
  const contaminatedName = 'فريق\x08 قاسيون\x1F';
  const res = await db.query(`SELECT create_secure_game_session($1, 'فريق بردى') as res;`, [contaminatedName]);
  const session = res.rows[0].res.session;
  assert(session.team_a_name === 'فريق قاسيون', 'Must strip control characters from team name');
});

await test('Rollback Verification: Migration rollback drops functions & secrets cleanly without deleting game_sessions table', async () => {
  // Test rollback in a dedicated temporary database instance
  const rollbackDb = new PGlite();
  await rollbackDb.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN;
  `);

  // Base table
  await rollbackDb.exec(`
    CREATE TABLE game_sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        team_a_name TEXT NOT NULL,
        team_b_name TEXT NOT NULL,
        team_a_score INTEGER DEFAULT 0,
        team_b_score INTEGER DEFAULT 0,
        status TEXT DEFAULT 'active'
    );
    INSERT INTO game_sessions (id, team_a_name, team_b_name)
    VALUES ('a0000000-0000-0000-0000-000000000001', 'فريق دمشق', 'فريق حلب');
  `);

  // Apply migration
  await rollbackDb.exec(migrationSql1);

  // Verify migration is active
  const secTableBefore = await rollbackDb.query(`SELECT 1 FROM pg_class WHERE relname = 'game_session_secrets';`);
  assert(secTableBefore.rows.length === 1, 'game_session_secrets exists before rollback');

  // Execute Rollback SQL script
  const rollbackSql = `
    DROP FUNCTION IF EXISTS submit_game_action(UUID, TEXT, TEXT, JSONB);
    DROP FUNCTION IF EXISTS join_secure_game_session(UUID, TEXT, TEXT);
    DROP FUNCTION IF EXISTS join_secure_game_session(UUID, TEXT);
    DROP FUNCTION IF EXISTS create_secure_game_session(TEXT, TEXT, JSONB, JSONB, TEXT[]);
    DROP TABLE IF EXISTS game_session_secrets;
  `;
  await rollbackDb.exec(rollbackSql);

  // 1. Verify secrets table was dropped
  const secTableAfter = await rollbackDb.query(`SELECT 1 FROM pg_class WHERE relname = 'game_session_secrets';`);
  assert(secTableAfter.rows.length === 0, 'game_session_secrets must be cleanly dropped after rollback');

  // 2. Verify functions were dropped
  const fnAfter = await rollbackDb.query(`
    SELECT proname FROM pg_proc WHERE proname IN ('submit_game_action', 'join_secure_game_session', 'create_secure_game_session');
  `);
  assert(fnAfter.rows.length === 0, 'RPC functions must be dropped after rollback');

  // 3. Verify game_sessions table and existing session data REMAIN INTACT
  const sessionAfter = await rollbackDb.query(`SELECT team_a_name FROM game_sessions WHERE id = 'a0000000-0000-0000-0000-000000000001';`);
  assert(sessionAfter.rows.length === 1, 'game_sessions record must survive rollback');
  assert(sessionAfter.rows[0].team_a_name === 'فريق دمشق', 'Session data preserved intact');

  // 4. Verify idempotent re-deployment after rollback
  await rollbackDb.exec(migrationSql1);
  const secTableReapplied = await rollbackDb.query(`SELECT 1 FROM pg_class WHERE relname = 'game_session_secrets';`);
  assert(secTableReapplied.rows.length === 1, 'Migration can be re-applied after rollback successfully');
});

console.log(`\n${BOLD}${CYAN}================================================================================${RESET}`);
console.log(`${BOLD}Real PostgreSQL Verification Summary:${RESET}`);
console.log(`Passed Tests : ${GREEN}${passedCount}${RESET}`);
console.log(`Failed Tests : ${failedCount > 0 ? RED : GREEN}${failedCount}${RESET}`);
console.log(`${BOLD}${CYAN}================================================================================${RESET}\n`);

if (failedCount > 0) {
  Deno.exit(1);
}
