import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VALID_GAME_SESSION_COLUMNS,
  sanitizeGameSessionPayload
} from '../services/sessionService.js';
import { formatTimer } from '../features/game/hooks/useQuestionTimer.js';
import { openFfaQuestionInSession, createLocalFfaSession } from '../features/game/logic/ffaSessionModel.js';

test('QA Remediation 1: sanitizeGameSessionPayload strips transient RPC action fields', () => {
  const dirtyPayload = {
    used_questions: [1, 2, 3],
    used_tiles: ['cat-200', 'cat-400'],
    team_a_score: 400,
    team_b_score: 200,
    current_turn: 'Team B',
    status: 'active',
    // Transient RPC and action metadata fields that do NOT exist in game_sessions table:
    award_points: 200,
    penalty_points: 0,
    winner_team: 'Team A',
    penalized_team: null,
    points: 200,
    tile_id: 'cat-200',
    question_id: 1,
    delta: 100,
    team: 'Team A',
    card_id: 'double',
    team_side: 'Team A'
  };

  const clean = sanitizeGameSessionPayload(dirtyPayload);

  // Assert only persistent columns are retained
  assert.deepEqual(clean, {
    used_questions: [1, 2, 3],
    used_tiles: ['cat-200', 'cat-400'],
    team_a_score: 400,
    team_b_score: 200,
    current_turn: 'Team B',
    status: 'active'
  });

  // Verify none of the RPC columns survived
  assert.equal(clean.award_points, undefined);
  assert.equal(clean.winner_team, undefined);
  assert.equal(clean.penalty_points, undefined);
  assert.equal(clean.penalized_team, undefined);
  assert.equal(clean.points, undefined);
  assert.equal(clean.tile_id, undefined);
  assert.equal(clean.question_id, undefined);
});

test('QA Remediation 2: sanitizeGameSessionPayload handles empty or invalid inputs gracefully', () => {
  assert.deepEqual(sanitizeGameSessionPayload(null), {});
  assert.deepEqual(sanitizeGameSessionPayload(undefined), {});
  assert.deepEqual(sanitizeGameSessionPayload('invalid'), {});
  assert.deepEqual(sanitizeGameSessionPayload({ only_fake_col: 'val' }), {});
});

test('QA Remediation 3: Timer difficulty tier duration scaling (200->30s, 400->60s, 800->90s)', () => {
  const getTierInitialDuration = (pts) => {
    if (pts >= 800) return 90;
    if (pts >= 400) return 60;
    return 30;
  };

  // 200 points tier -> 30s -> formatted as 00:30
  const duration200 = getTierInitialDuration(200);
  assert.equal(duration200, 30);
  assert.equal(formatTimer(duration200), '00:30');

  // 400 points tier -> 60s -> formatted as 01:00
  const duration400 = getTierInitialDuration(400);
  assert.equal(duration400, 60);
  assert.equal(formatTimer(duration400), '01:00');

  // 800 points tier -> 90s -> formatted as 01:30
  const duration800 = getTierInitialDuration(800);
  assert.equal(duration800, 90);
  assert.equal(formatTimer(duration800), '01:30');
});

test('QA Remediation 4: FFA openFfaQuestionInSession automatically scales duration by points tier', () => {
  const ffaSession = createLocalFfaSession({
    playerNames: ['أحمد', 'سامر', 'نور'],
    selectedCategories: ['مشاهير وشخصيات سورية']
  });

  // Test Tier 200 question (no explicit time_limit)
  const q200 = { id: 101, points: 200, category: 'مشاهير وشخصيات سورية' };
  const s200 = openFfaQuestionInSession(ffaSession, { question: q200, primaryPlayerId: 'player-1', tileId: 'tile-200' });
  assert.equal(s200.active_question.timeLimitSeconds, 30);
  assert.equal(s200.active_question.remainingTimeSeconds, 30);

  // Test Tier 400 question
  const q400 = { id: 102, points: 400, category: 'مشاهير وشخصيات سورية' };
  const s400 = openFfaQuestionInSession(ffaSession, { question: q400, primaryPlayerId: 'player-1', tileId: 'tile-400' });
  assert.equal(s400.active_question.timeLimitSeconds, 60);
  assert.equal(s400.active_question.remainingTimeSeconds, 60);

  // Test Tier 800 question
  const q800 = { id: 103, points: 800, category: 'مشاهير وشخصيات سورية' };
  const s800 = openFfaQuestionInSession(ffaSession, { question: q800, primaryPlayerId: 'player-1', tileId: 'tile-800' });
  assert.equal(s800.active_question.timeLimitSeconds, 90);
  assert.equal(s800.active_question.remainingTimeSeconds, 90);

  // Test explicit time_limit override (e.g. 45s) takes priority
  const qCustom = { id: 104, points: 800, category: 'مشاهير وشخصيات سورية', time_limit: 45 };
  const sCustom = openFfaQuestionInSession(ffaSession, { question: qCustom, primaryPlayerId: 'player-1', tileId: 'tile-custom' });
  assert.equal(sCustom.active_question.timeLimitSeconds, 45);
  assert.equal(sCustom.active_question.remainingTimeSeconds, 45);
});
