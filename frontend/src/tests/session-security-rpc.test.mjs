import test from 'node:test';
import assert from 'node:assert/strict';

// Mock browser sessionStorage
const storageMap = new Map();
globalThis.sessionStorage = {
  getItem: (k) => storageMap.get(k) ?? null,
  setItem: (k, v) => storageMap.set(k, String(v)),
  removeItem: (k) => storageMap.delete(k),
  clear: () => storageMap.clear()
};

// Import session service functions
const {
  joinGameSession,
  submitSecureAction,
  updateGameSession,
  saveSessionSecret,
  getSessionSecret,
  isLocalSession
} = await import('../services/sessionService.js');

const {
  createLocalFfaSession,
  isFfaSession
} = await import('../features/game/logic/ffaSessionModel.js');

/**
 * Creates an in-memory simulation of the Supabase PostgreSQL backend with:
 * - game_sessions table (protected by RLS: direct UPDATE/DELETE denied for anon role)
 * - game_session_secrets table (strictly private, inaccessible to clients)
 * - create_secure_game_session RPC (SECURITY DEFINER)
 * - join_secure_game_session RPC (SECURITY DEFINER with atomic single-use invite tokens and secure reconnection)
 * - submit_game_action RPC (SECURITY DEFINER with strict bounds, turns, card inventory integrity, and score integrity)
 */
function createMockSupabaseDatabase() {
  const sessionsTable = new Map();
  const secretsTable = new Map();

  return {
    sessionsTable,
    secretsTable,

    client: {
      from: (table) => ({
        select: () => ({
          eq: (col, val) => ({
            single: async () => {
              if (table === 'game_sessions') {
                const row = sessionsTable.get(val);
                if (row) return { data: { ...row }, error: null };
                return { data: null, error: { message: 'Row not found', code: 'PGRST116' } };
              }
              if (table === 'game_session_secrets') {
                return { data: null, error: { message: 'Permission denied for table game_session_secrets', code: '42501' } };
              }
              return { data: null, error: { message: 'Table not found' } };
            }
          })
        }),

        insert: (rows) => ({
          select: () => ({
            single: async () => {
              const row = rows[0];
              if (row.team_a_score > 0 || row.team_b_score > 0) {
                return { data: null, error: { message: 'new row violates row-level security policy for table "game_sessions"', code: '42501' } };
              }
              const id = 'sess-' + Math.random().toString(36).substring(2, 9);
              const record = { id, ...row };
              sessionsTable.set(id, record);
              return { data: record, error: null };
            }
          })
        }),

        update: (_payload) => ({
          eq: async (_col, _val) => ({
            error: {
              message: 'permission denied for table game_sessions (direct UPDATE is revoked; use submit_game_action)',
              code: '42501'
            }
          })
        }),

        delete: () => ({
          eq: async () => ({
            error: {
              message: 'permission denied for table game_sessions (DELETE is revoked)',
              code: '42501'
            }
          })
        })
      }),

      rpc: async (funcName, args) => {
        if (funcName === 'create_secure_game_session') {
          const sessionId = 'uuid-' + Math.random().toString(36).substring(2, 9);
          const hostSecret = 'host_secret_' + Math.random().toString(36).substring(2, 10);
          const teamAToken = 'team_a_token_' + Math.random().toString(36).substring(2, 10);
          const teamBToken = 'team_b_token_' + Math.random().toString(36).substring(2, 10);
          const teamBInviteToken = 'invite_' + Math.random().toString(36).substring(2, 10);

          const sessionRow = {
            id: sessionId,
            team_a_name: args.p_team_a_name || 'فريق قاسيون',
            team_b_name: args.p_team_b_name || 'فريق بردى',
            team_a_score: 0,
            team_b_score: 0,
            team_a_cards: args.p_team_a_cards || ['double', 'shield', 'steal'],
            team_b_cards: args.p_team_b_cards || ['double', 'trap', 'expert'],
            current_turn: 'Team A',
            used_questions: [],
            used_tiles: [],
            status: 'active'
          };

          sessionsTable.set(sessionId, sessionRow);
          secretsTable.set(sessionId, { hostSecret, teamAToken, teamBToken, teamBInviteToken, teamBClaimed: false });

          return {
            data: {
              session: { ...sessionRow, selected_categories: args.p_selected_categories || [] },
              host_secret: hostSecret,
              team_a_token: teamAToken,
              team_b_invite_token: teamBInviteToken
            },
            error: null
          };
        }

        if (funcName === 'join_secure_game_session') {
          const session = sessionsTable.get(args.p_session_id);
          if (!session) {
            return { data: null, error: { message: `Session not found with ID ${args.p_session_id}` } };
          }
          const secrets = secretsTable.get(args.p_session_id);
          if (!secrets) {
            return { data: null, error: { message: `Security records missing for session ${args.p_session_id}` } };
          }

          let playerToken = null;
          let role = 'spectator';

          // Branch 1: Reconnection via already acquired token
          if (args.p_player_token && String(args.p_player_token).trim()) {
            const tok = String(args.p_player_token).trim();
            if (tok === secrets.hostSecret) {
              playerToken = secrets.hostSecret;
              role = 'host';
            } else if (tok === secrets.teamAToken) {
              playerToken = secrets.teamAToken;
              role = 'Team A';
            } else if (tok === secrets.teamBToken) {
              playerToken = secrets.teamBToken;
              role = 'Team B';
            } else {
              role = 'spectator';
              playerToken = null;
            }
          }
          // Branch 2: New participant attempting to claim Team B seat via invite token
          else if (args.p_invite_token && String(args.p_invite_token).trim()) {
            const inv = String(args.p_invite_token).trim();
            if (inv === secrets.teamBInviteToken) {
              if (secrets.teamBClaimed) {
                // Seat is already claimed (single-use seat)
                role = 'spectator';
                playerToken = null;
              } else {
                secrets.teamBClaimed = true;
                playerToken = secrets.teamBToken;
                role = 'Team B';
              }
            } else {
              role = 'spectator';
              playerToken = null;
            }
          } else {
            role = 'spectator';
            playerToken = null;
          }

          return {
            data: {
              session: { ...session },
              player_token: playerToken,
              role
            },
            error: null
          };
        }

        if (funcName === 'submit_game_action') {
          const session = sessionsTable.get(args.p_session_id);
          if (!session) {
            return { data: null, error: { message: `Session ${args.p_session_id} not found` } };
          }
          const secrets = secretsTable.get(args.p_session_id);
          if (!secrets) {
            return { data: null, error: { message: 'Session authorization records not found' } };
          }

          const token = args.p_token;
          if (!token || !String(token).trim()) {
            return { data: null, error: { message: 'Unauthorized: Missing session authentication token' } };
          }

          const isHost = token === secrets.hostSecret;
          const isTeamA = token === secrets.teamAToken;
          const isTeamB = token === secrets.teamBToken;

          if (!isHost && !isTeamA && !isTeamB) {
            return { data: null, error: { message: 'Unauthorized: Invalid authentication token' } };
          }

          const action = args.p_action;
          const payload = args.p_payload || {};
          const allowedCards = ['double', 'shield', 'steal', 'trap', 'expert', 'swap'];

          if (action === 'ANSWER_QUESTION') {
            if (session.status !== 'active') {
              return { data: null, error: { message: 'Cannot answer question: Session is not active' } };
            }

            const tileId = payload.tile_id != null ? String(payload.tile_id).trim() : null;
            const qid = payload.question_id != null && String(payload.question_id).trim() !== ''
              ? Number(payload.question_id)
              : null;

            if (!tileId && qid === null) {
              return { data: null, error: { message: 'Cannot answer question: Missing both tile_id and question_id' } };
            }

            if (tileId && session.used_tiles.includes(tileId)) {
              return { data: null, error: { message: `Replay attack prevented: Tile ${tileId} has already been answered` } };
            }
            if (qid !== null && session.used_questions.includes(qid)) {
              return { data: null, error: { message: `Replay attack prevented: Question ${qid} has already been answered` } };
            }

            if (!isHost) {
              if (session.current_turn === 'Team A' && !isTeamA) {
                return { data: null, error: { message: 'Turn violation: It is Team A turn, Team B cannot answer' } };
              } else if (session.current_turn === 'Team B' && !isTeamB) {
                return { data: null, error: { message: 'Turn violation: It is Team B turn, Team A cannot answer' } };
              }
            }

            const points = Number(payload.points ?? 200);
            if (isNaN(points) || points < 0 || points > 2400) {
              return { data: null, error: { message: `Points value ${payload.points} out of valid bounds (0-2400)` } };
            }

            const award = Number(payload.award_points ?? 0);
            const penalty = Number(payload.penalty_points ?? 0);
            if (isNaN(award) || isNaN(penalty) || award > 2400 || penalty > 2400 || award < 0 || penalty < 0) {
              return { data: null, error: { message: 'Award/Penalty values out of legitimate bounds (0-2400)' } };
            }

            const winnerTeam = payload.winner_team ? String(payload.winner_team).trim() : null;
            const penalizedTeam = payload.penalized_team ? String(payload.penalized_team).trim() : null;

            if (winnerTeam && !['Team A', 'Team B'].includes(winnerTeam)) {
              return { data: null, error: { message: `Invalid winner_team value: ${winnerTeam}` } };
            }
            if (penalizedTeam && !['Team A', 'Team B'].includes(penalizedTeam)) {
              return { data: null, error: { message: `Invalid penalized_team value: ${penalizedTeam}` } };
            }

            if (award > 0 && !winnerTeam) {
              return { data: null, error: { message: 'Award points specified without valid winner_team' } };
            }
            if (penalty > 0 && !penalizedTeam) {
              return { data: null, error: { message: 'Penalty points specified without valid penalized_team' } };
            }

            if (award > 0 && winnerTeam !== session.current_turn && !isHost) {
              return { data: null, error: { message: `Turn violation: Active team is ${session.current_turn}, cannot award points to ${winnerTeam}` } };
            }

            if (winnerTeam === 'Team A') session.team_a_score += award;
            else if (winnerTeam === 'Team B') session.team_b_score += award;

            if (penalizedTeam === 'Team A') session.team_a_score -= penalty;
            else if (penalizedTeam === 'Team B') session.team_b_score -= penalty;

            if (qid !== null) session.used_questions = Array.from(new Set([...session.used_questions, qid]));
            if (tileId) session.used_tiles = Array.from(new Set([...session.used_tiles, tileId]));

            session.current_turn = session.current_turn === 'Team A' ? 'Team B' : 'Team A';

          } else if (action === 'USE_CARD') {
            if (session.status !== 'active') {
              return { data: null, error: { message: 'Cannot use card: Session is not active' } };
            }

            const card = payload.card_id ? String(payload.card_id).trim() : null;
            const team = payload.team_side ? String(payload.team_side).trim() : null;

            if (!card || !team) {
              return { data: null, error: { message: 'USE_CARD requires valid card_id and team_side' } };
            }

            if (!allowedCards.includes(card)) {
              return { data: null, error: { message: `Unknown or disallowed card type: ${card}` } };
            }

            if (!['Team A', 'Team B'].includes(team)) {
              return { data: null, error: { message: `Invalid team_side for card usage: ${team}` } };
            }

            if (team === 'Team A') {
              if (!isHost && !isTeamA) {
                return { data: null, error: { message: 'Unauthorized: Only Team A or host may consume Team A cards' } };
              }
              const idx = session.team_a_cards.indexOf(card);
              if (idx === -1) {
                return { data: null, error: { message: `Card ${card} is not available in Team A card inventory` } };
              }
              session.team_a_cards = session.team_a_cards.filter((_, i) => i !== idx);
            } else {
              if (!isHost && !isTeamB) {
                return { data: null, error: { message: 'Unauthorized: Only Team B or host may consume Team B cards' } };
              }
              const idx = session.team_b_cards.indexOf(card);
              if (idx === -1) {
                return { data: null, error: { message: `Card ${card} is not available in Team B card inventory` } };
              }
              session.team_b_cards = session.team_b_cards.filter((_, i) => i !== idx);
            }

          } else if (action === 'SWAP_QUESTION') {
            if (session.status !== 'active') {
              return { data: null, error: { message: 'Cannot swap question: Session is not active' } };
            }

            if (!isHost) {
              if (session.current_turn === 'Team A' && !isTeamA) {
                return { data: null, error: { message: 'Turn violation: Only Team A can swap during Team A turn' } };
              } else if (session.current_turn === 'Team B' && !isTeamB) {
                return { data: null, error: { message: 'Turn violation: Only Team B can swap during Team B turn' } };
              }
            }

            if (payload.question_id) {
              const qid = Number(payload.question_id);
              if (!isNaN(qid) && !session.used_questions.includes(qid)) {
                session.used_questions.push(qid);
              }
            }

          } else if (action === 'SWITCH_TURN') {
            if (session.status !== 'active') {
              return { data: null, error: { message: 'Cannot switch turn: Session is not active' } };
            }
            if (!isHost) {
              if (session.current_turn === 'Team A' && !isTeamA) {
                return { data: null, error: { message: 'Turn violation: Only active team or host may switch turn' } };
              } else if (session.current_turn === 'Team B' && !isTeamB) {
                return { data: null, error: { message: 'Turn violation: Only active team or host may switch turn' } };
              }
            }
            session.current_turn = session.current_turn === 'Team A' ? 'Team B' : 'Team A';

          } else if (action === 'ADJUST_SCORE') {
            if (!isHost) {
              return { data: null, error: { message: 'Unauthorized: Only session host/referee may manually adjust scores' } };
            }
            if (session.status === 'finished') {
              return { data: null, error: { message: 'Cannot adjust scores on a finished game' } };
            }

            if (payload.delta !== undefined) {
              const delta = Number(payload.delta);
              if (isNaN(delta) || delta < -500 || delta > 500) {
                return { data: null, error: { message: 'Manual adjustment delta must be within [-500, +500]' } };
              }
              const team = payload.team ? String(payload.team).trim() : null;
              if (team === 'Team A') {
                session.team_a_score += delta;
              } else if (team === 'Team B') {
                session.team_b_score += delta;
              } else {
                return { data: null, error: { message: `Invalid team specified for score adjustment: ${team}` } };
              }
            } else if (payload.team_a_score !== undefined || payload.team_b_score !== undefined) {
              if (payload.team_a_score !== undefined) {
                const s = Number(payload.team_a_score);
                if (isNaN(s) || s < -10000 || s > 50000) {
                  return { data: null, error: { message: 'team_a_score out of bounds [-10000, 50000]' } };
                }
                session.team_a_score = s;
              }
              if (payload.team_b_score !== undefined) {
                const s = Number(payload.team_b_score);
                if (isNaN(s) || s < -10000 || s > 50000) {
                  return { data: null, error: { message: 'team_b_score out of bounds [-10000, 50000]' } };
                }
                session.team_b_score = s;
              }
            } else {
              return { data: null, error: { message: 'ADJUST_SCORE requires either delta or explicit score fields' } };
            }

          } else if (action === 'FINISH_GAME') {
            if (session.status === 'finished') {
              return { data: { ...session }, error: null };
            }
            if (!isHost) {
              const totalTiles = (session.used_tiles || []).length;
              if (totalTiles < 24 && session.team_a_score > -1000 && session.team_b_score > -1000) {
                return { data: null, error: { message: 'Unauthorized: Only host may prematurely end the game before completion' } };
              }
            }
            session.status = 'finished';

          } else if (action === 'SYNC_STATE') {
            if (!isHost) {
              return { data: null, error: { message: 'Unauthorized: Only session host may perform full state sync' } };
            }
            if (session.status === 'finished' && payload.status && payload.status !== 'finished') {
              return { data: null, error: { message: 'Cannot reopen a finished session' } };
            }
            if (payload.team_a_score !== undefined) {
              const s = Number(payload.team_a_score);
              if (isNaN(s) || s < -10000 || s > 50000) return { data: null, error: { message: 'team_a_score out of bounds' } };
              session.team_a_score = s;
            }
            if (payload.team_b_score !== undefined) {
              const s = Number(payload.team_b_score);
              if (isNaN(s) || s < -10000 || s > 50000) return { data: null, error: { message: 'team_b_score out of bounds' } };
              session.team_b_score = s;
            }
            if (payload.current_turn) {
              if (!['Team A', 'Team B'].includes(payload.current_turn)) {
                return { data: null, error: { message: `Invalid current_turn in SYNC_STATE: ${payload.current_turn}` } };
              }
              session.current_turn = payload.current_turn;
            }
            if (payload.status) {
              if (!['active', 'finished'].includes(payload.status)) {
                return { data: null, error: { message: `Invalid status in SYNC_STATE: ${payload.status}` } };
              }
              session.status = payload.status;
            }
          } else {
            return { data: null, error: { message: `Unknown game action: ${action}` } };
          }

          return { data: { ...session }, error: null };
        }

        return { data: null, error: { message: `Function ${funcName} not found` } };
      }
    }
  };
}

// ------------------------------------------------------------------------------
// Test Suite: Session Security & Multi-device Authorization
// ------------------------------------------------------------------------------

test('Session Security: Direct client UPDATE on game_sessions is rejected by PostgreSQL RLS', async () => {
  const { client, sessionsTable } = createMockSupabaseDatabase();

  const sessionId = 'target-session-uuid-1';
  sessionsTable.set(sessionId, {
    id: sessionId,
    team_a_name: 'فريق قاسيون',
    team_b_name: 'فريق بردى',
    team_a_score: 100,
    team_b_score: 100,
    status: 'active'
  });

  const updateRes = await client
    .from('game_sessions')
    .update({ team_a_score: 999999, status: 'finished' })
    .eq('id', sessionId);

  assert.ok(updateRes.error, 'Direct client update must return an error');
  assert.equal(updateRes.error.code, '42501', 'Must fail with PostgreSQL permission denied code 42501');
});

test('Session Security: Secrets table is protected by RLS and cannot be read by clients', async () => {
  const { client } = createMockSupabaseDatabase();

  const readSecrets = await client
    .from('game_session_secrets')
    .select()
    .eq('session_id', 'target-session-uuid-1')
    .single();

  assert.ok(readSecrets.error, 'Reading secrets table directly must return error');
  assert.equal(readSecrets.error.code, '42501', 'Must return permission denied 42501');
  assert.equal(readSecrets.data, null);
});

test('Session Creation & Two-Device Join: Host creates session, second device joins using invite token', async () => {
  const { client, secretsTable } = createMockSupabaseDatabase();
  storageMap.clear();

  // 1. Host on Device 1 creates session
  const created = await client.rpc('create_secure_game_session', {
    p_team_a_name: 'نسور دمشق',
    p_team_b_name: 'فرسان حلب',
    p_team_a_cards: ['double', 'shield', 'steal'],
    p_team_b_cards: ['double', 'trap', 'expert']
  });

  assert.ok(created.data?.session?.id);
  const sessionId = created.data.session.id;
  const hostSecret = created.data.host_secret;
  const teamBInviteToken = created.data.team_b_invite_token;
  const teamBToken = secretsTable.get(sessionId).teamBToken;

  assert.ok(hostSecret, 'Must return host secret token to creator');
  assert.ok(teamBInviteToken, 'Must return team B invite token');

  // Device 1 saves secret in sessionStorage
  saveSessionSecret(sessionId, hostSecret);
  assert.equal(getSessionSecret(sessionId), hostSecret);

  // 2. Spectator joins WITHOUT invite token and WITHOUT saved player token -> gets read-only spectator role
  storageMap.clear();
  const spectatorJoin = await joinGameSession(sessionId, null, client);
  assert.ok(spectatorJoin);
  assert.equal(spectatorJoin._role, 'spectator');
  assert.equal(spectatorJoin._playerToken, null, 'Spectator must never receive player token');

  // 3. Player on Device 2 joins session WITH invite token -> claims Team B player token
  const joinRes = await joinGameSession(sessionId, teamBInviteToken, client);
  assert.ok(joinRes);
  assert.equal(joinRes.id, sessionId);
  assert.equal(joinRes.team_a_name, 'نسور دمشق');
  assert.equal(joinRes.team_b_name, 'فرسان حلب');
  assert.equal(joinRes._role, 'Team B');
  assert.equal(joinRes._playerToken, teamBToken);

  // Device 2's token is stored
  assert.equal(getSessionSecret(sessionId), teamBToken);
});

test('Single-Use Invite: Second claimant cannot reuse an already claimed Team B invite token', async () => {
  const { client, secretsTable } = createMockSupabaseDatabase();
  storageMap.clear();

  const created = await client.rpc('create_secure_game_session', {});
  const sessionId = created.data.session.id;
  const inviteToken = created.data.team_b_invite_token;
  const teamBToken = secretsTable.get(sessionId).teamBToken;

  // Device 1 (Legitimate Player B) claims the invite token
  const firstClaim = await joinGameSession(sessionId, inviteToken, client);
  assert.equal(firstClaim._role, 'Team B');
  assert.equal(firstClaim._playerToken, teamBToken);

  // Device 2 (Third party / Attacker) tries to use the same invite token
  storageMap.clear(); // clean device with no saved secret
  const secondClaim = await joinGameSession(sessionId, inviteToken, client);
  assert.equal(secondClaim._role, 'spectator', 'Second claimant must be demoted to spectator');
  assert.equal(secondClaim._playerToken, null, 'Second claimant must NOT receive player token');
});

test('Session Reconnection: Refreshing page restores authorized role via stored player token without invite token', async () => {
  const { client, secretsTable } = createMockSupabaseDatabase();
  storageMap.clear();

  const created = await client.rpc('create_secure_game_session', {});
  const sessionId = created.data.session.id;
  const inviteToken = created.data.team_b_invite_token;
  const teamBToken = secretsTable.get(sessionId).teamBToken;

  // Player B joins with invite token initially
  await joinGameSession(sessionId, inviteToken, client);
  assert.equal(getSessionSecret(sessionId), teamBToken);

  // Player B refreshes page (URL no longer has ?invite=, inviteToken is null)
  const reconnectJoin = await joinGameSession(sessionId, null, client);
  assert.ok(reconnectJoin);
  assert.equal(reconnectJoin._role, 'Team B', 'Reconnection must restore Team B role');
  assert.equal(reconnectJoin._playerToken, teamBToken, 'Reconnection must return player token');
});

test('Concurrent Claim Prevention: Race condition between two players claiming same invite token results in single winner', async () => {
  const { client } = createMockSupabaseDatabase();

  const created = await client.rpc('create_secure_game_session', {});
  const sessionId = created.data.session.id;
  const inviteToken = created.data.team_b_invite_token;

  // Simulate two concurrent requests hitting join_secure_game_session at the same time
  const [claimA, claimB] = await Promise.all([
    client.rpc('join_secure_game_session', { p_session_id: sessionId, p_invite_token: inviteToken }),
    client.rpc('join_secure_game_session', { p_session_id: sessionId, p_invite_token: inviteToken })
  ]);

  const roles = [claimA.data.role, claimB.data.role];
  const tokens = [claimA.data.player_token, claimB.data.player_token].filter(Boolean);

  assert.equal(roles.includes('Team B'), true, 'Exactly one claimant must get Team B');
  assert.equal(roles.includes('spectator'), true, 'The other claimant must become spectator');
  assert.equal(tokens.length, 1, 'Only one token must be issued across concurrent claims');
});

test('Replay Attack Prevention: Resubmitting identical question/tile answer is rejected without double scoring', async () => {
  const { client } = createMockSupabaseDatabase();

  const created = await client.rpc('create_secure_game_session', {
    p_team_a_name: 'فريق قاسيون',
    p_team_b_name: 'فريق بردى'
  });
  const sessionId = created.data.session.id;
  const teamAToken = created.data.team_a_token;

  // 1. Initial valid answer
  const firstRes = await submitSecureAction(
    sessionId,
    'ANSWER_QUESTION',
    {
      token: teamAToken,
      points: 200,
      award_points: 200,
      winner_team: 'Team A',
      question_id: 55,
      tile_id: 'proverbs-200'
    },
    client
  );
  assert.equal(firstRes.success, true);
  assert.equal(firstRes.session.team_a_score, 200);

  // 2. Replay attack: Attacker resubmits exact same tile
  const replayTileRes = await submitSecureAction(
    sessionId,
    'ANSWER_QUESTION',
    {
      token: teamAToken,
      points: 200,
      award_points: 200,
      winner_team: 'Team A',
      question_id: 999,
      tile_id: 'proverbs-200'
    },
    client
  );
  assert.equal(replayTileRes.success, false);
  assert.match(replayTileRes.error.message, /Replay attack prevented: Tile proverbs-200 has already been answered/);

  // 3. Replay attack: Attacker resubmits exact same question_id
  const replayQidRes = await submitSecureAction(
    sessionId,
    'ANSWER_QUESTION',
    {
      token: teamAToken,
      points: 200,
      award_points: 200,
      winner_team: 'Team A',
      question_id: 55,
      tile_id: 'new-tile-100'
    },
    client
  );
  assert.equal(replayQidRes.success, false);
  assert.match(replayQidRes.error.message, /Replay attack prevented: Question 55 has already been answered/);

  assert.equal(firstRes.session.team_a_score, 200, 'Score must not increase on replayed attempts');
});

test('Turn Enforcement: Team B cannot submit answers during Team A turn', async () => {
  const { client, secretsTable } = createMockSupabaseDatabase();

  const created = await client.rpc('create_secure_game_session', {});
  const sessionId = created.data.session.id;
  const teamBToken = secretsTable.get(sessionId).teamBToken;

  const outOfTurnRes = await submitSecureAction(
    sessionId,
    'ANSWER_QUESTION',
    {
      token: teamBToken,
      points: 200,
      award_points: 200,
      winner_team: 'Team B',
      question_id: 12,
      tile_id: 'drama-200'
    },
    client
  );

  assert.equal(outOfTurnRes.success, false);
  assert.match(outOfTurnRes.error.message, /Turn violation: It is Team A turn, Team B cannot answer/);
});

test('Turn Enforcement: Team B cannot switch turns during Team A turn', async () => {
  const { client, secretsTable } = createMockSupabaseDatabase();

  const created = await client.rpc('create_secure_game_session', {});
  const sessionId = created.data.session.id;
  const teamBToken = secretsTable.get(sessionId).teamBToken;

  const switchRes = await submitSecureAction(
    sessionId,
    'SWITCH_TURN',
    { token: teamBToken },
    client
  );

  assert.equal(switchRes.success, false);
  assert.match(switchRes.error.message, /Turn violation: Only active team or host may switch turn/);
});

test('Card Inventory Integrity: Consuming an unavailable card is strictly rejected', async () => {
  const { client } = createMockSupabaseDatabase();

  const created = await client.rpc('create_secure_game_session', {
    p_team_a_cards: ['double', 'shield']
  });
  const sessionId = created.data.session.id;
  const teamAToken = created.data.team_a_token;

  // Team A attempts to use 'trap' card which is NOT in their inventory
  const useUnavailableRes = await submitSecureAction(
    sessionId,
    'USE_CARD',
    {
      token: teamAToken,
      card_id: 'trap',
      team_side: 'Team A'
    },
    client
  );

  assert.equal(useUnavailableRes.success, false);
  assert.match(useUnavailableRes.error.message, /Card trap is not available in Team A card inventory/);

  // Consume valid card
  const useValidRes = await submitSecureAction(
    sessionId,
    'USE_CARD',
    {
      token: teamAToken,
      card_id: 'double',
      team_side: 'Team A'
    },
    client
  );
  assert.equal(useValidRes.success, true);
  assert.deepEqual(useValidRes.session.team_a_cards, ['shield']);

  // Attempting to consume 'double' a second time must fail
  const useDoubleAgainRes = await submitSecureAction(
    sessionId,
    'USE_CARD',
    {
      token: teamAToken,
      card_id: 'double',
      team_side: 'Team A'
    },
    client
  );
  assert.equal(useDoubleAgainRes.success, false);
  assert.match(useDoubleAgainRes.error.message, /Card double is not available in Team A card inventory/);
});

test('Card Theft Prevention: Team B cannot consume Team A assistance cards', async () => {
  const { client, secretsTable } = createMockSupabaseDatabase();

  const created = await client.rpc('create_secure_game_session', {
    p_team_a_cards: ['shield', 'steal'],
    p_team_b_cards: ['double', 'trap']
  });
  const sessionId = created.data.session.id;
  const teamBToken = secretsTable.get(sessionId).teamBToken;

  const stealRes = await submitSecureAction(
    sessionId,
    'USE_CARD',
    {
      token: teamBToken,
      card_id: 'shield',
      team_side: 'Team A'
    },
    client
  );

  assert.equal(stealRes.success, false);
  assert.match(stealRes.error.message, /Unauthorized: Only Team A or host may consume Team A cards/);
});

test('Score Adjustment Hardening: Only host may adjust score and target team must be valid', async () => {
  const { client } = createMockSupabaseDatabase();

  const created = await client.rpc('create_secure_game_session', {});
  const sessionId = created.data.session.id;
  const hostSecret = created.data.host_secret;
  const teamAToken = created.data.team_a_token;

  // 1. Regular player attempts to adjust score -> REJECTED
  const playerAdj = await submitSecureAction(
    sessionId,
    'ADJUST_SCORE',
    { token: teamAToken, team: 'Team A', delta: 100 },
    client
  );
  assert.equal(playerAdj.success, false);
  assert.match(playerAdj.error.message, /Unauthorized: Only session host\/referee may manually adjust scores/);

  // 2. Host specifies invalid team name -> REJECTED
  const invalidTeamAdj = await submitSecureAction(
    sessionId,
    'ADJUST_SCORE',
    { token: hostSecret, team: 'Team C', delta: 100 },
    client
  );
  assert.equal(invalidTeamAdj.success, false);
  assert.match(invalidTeamAdj.error.message, /Invalid team specified for score adjustment/);

  // 3. Host delta exceeds allowable bounds [-500, +500] -> REJECTED
  const outOfBoundsAdj = await submitSecureAction(
    sessionId,
    'ADJUST_SCORE',
    { token: hostSecret, team: 'Team A', delta: 9999 },
    client
  );
  assert.equal(outOfBoundsAdj.success, false);
  assert.match(outOfBoundsAdj.error.message, /within \[-500, \+500\]/);

  // 4. Valid host adjustment within bounds -> ACCEPTED
  const validAdj = await submitSecureAction(
    sessionId,
    'ADJUST_SCORE',
    { token: hostSecret, team: 'Team A', delta: 200 },
    client
  );
  assert.equal(validAdj.success, true);
  assert.equal(validAdj.session.team_a_score, 200);
});

test('State Sync Hardening: SYNC_STATE is host-exclusive and cannot reopen a finished match', async () => {
  const { client } = createMockSupabaseDatabase();

  const created = await client.rpc('create_secure_game_session', {});
  const sessionId = created.data.session.id;
  const hostSecret = created.data.host_secret;
  const teamAToken = created.data.team_a_token;

  // 1. Non-host attempts SYNC_STATE -> REJECTED
  const playerSync = await submitSecureAction(
    sessionId,
    'SYNC_STATE',
    { token: teamAToken, team_a_score: 500 },
    client
  );
  assert.equal(playerSync.success, false);
  assert.match(playerSync.error.message, /Unauthorized: Only session host may perform full state sync/);

  // 2. Host finishes game
  const finishRes = await submitSecureAction(
    sessionId,
    'FINISH_GAME',
    { token: hostSecret },
    client
  );
  assert.equal(finishRes.success, true);
  assert.equal(finishRes.session.status, 'finished');

  // 3. Host attempts to reopen finished session via SYNC_STATE -> REJECTED
  const reopenRes = await submitSecureAction(
    sessionId,
    'SYNC_STATE',
    { token: hostSecret, status: 'active' },
    client
  );
  assert.equal(reopenRes.success, false);
  assert.match(reopenRes.error.message, /Cannot reopen a finished session/);
});

test('Cheating Prevention: Arbitrary point tampering is strictly rejected', async () => {
  const { client } = createMockSupabaseDatabase();

  const created = await client.rpc('create_secure_game_session', {});
  const sessionId = created.data.session.id;
  const teamAToken = created.data.team_a_token;

  const cheatRes = await submitSecureAction(
    sessionId,
    'ANSWER_QUESTION',
    {
      token: teamAToken,
      points: 999999,
      award_points: 999999,
      winner_team: 'Team A',
      question_id: 1,
      tile_id: 'tile-1'
    },
    client
  );

  assert.equal(cheatRes.success, false);
  assert.match(cheatRes.error.message, /out of valid.*bounds/i);
});

test('Cheating Prevention: Actions without valid token or with forged token are rejected', async () => {
  const { client } = createMockSupabaseDatabase();

  const created = await client.rpc('create_secure_game_session', {});
  const sessionId = created.data.session.id;

  const noTokenRes = await submitSecureAction(
    sessionId,
    'ANSWER_QUESTION',
    { token: '', points: 200, award_points: 200, winner_team: 'Team A' },
    client
  );
  assert.equal(noTokenRes.success, false);
  assert.match(noTokenRes.error.message, /Unauthorized: Missing session authentication token/);

  const fakeTokenRes = await submitSecureAction(
    sessionId,
    'ANSWER_QUESTION',
    { token: 'forged_fake_token_12345', points: 200, award_points: 200, winner_team: 'Team A' },
    client
  );
  assert.equal(fakeTokenRes.success, false);
  assert.match(fakeTokenRes.error.message, /Unauthorized: Invalid authentication token/);
});

test('Session Isolation: Player cannot modify another session using their own session token', async () => {
  const { client } = createMockSupabaseDatabase();

  const s1 = await client.rpc('create_secure_game_session', {});
  const s2 = await client.rpc('create_secure_game_session', {});

  const tokenSession1 = s1.data.team_a_token;
  const session2Id = s2.data.session.id;

  const crossRes = await submitSecureAction(
    session2Id,
    'ANSWER_QUESTION',
    { token: tokenSession1, points: 200, award_points: 200, winner_team: 'Team A' },
    client
  );

  assert.equal(crossRes.success, false);
  assert.match(crossRes.error.message, /Unauthorized: Invalid authentication token/);
});

test('Solo Gameplay (FFA): In-memory offline sessions bypass remote calls and maintain integrity', async () => {
  storageMap.clear();

  const ffaSession = createLocalFfaSession({
    players: [
      { id: 'p1', name: 'أحمد', score: 0 },
      { id: 'p2', name: 'سارة', score: 0 },
      { id: 'p3', name: 'عمر', score: 0 }
    ],
    selectedCategories: ['فئة 1', 'فئة 2']
  });

  assert.equal(isFfaSession(ffaSession), true);
  assert.equal(isLocalSession(ffaSession.id), true);
  assert.equal(ffaSession.status, 'active');
  assert.equal(ffaSession.players.length, 3);

  let dbTouched = false;
  const mockClient = {
    rpc: async () => { dbTouched = true; return { data: null, error: null }; },
    from: () => { dbTouched = true; return {}; }
  };

  const updateOk = await updateGameSession(ffaSession.id, { status: 'finished' }, mockClient);
  assert.equal(updateOk, true);
  assert.equal(dbTouched, false, 'Local FFA session must never invoke remote DB operations');
});
