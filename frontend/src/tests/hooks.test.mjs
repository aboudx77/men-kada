import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTimer } from '../features/game/hooks/useQuestionTimer.js';

test('useQuestionTimer: formatTimer formats positive times correctly', () => {
  assert.equal(formatTimer(30), '00:30');
  assert.equal(formatTimer(5), '00:05');
  assert.equal(formatTimer(0), '00:00');
  assert.equal(formatTimer(65), '01:05');
  assert.equal(formatTimer(120), '02:00');
});

test('useQuestionTimer: formatTimer formats negative overtime correctly', () => {
  assert.equal(formatTimer(-1), '-00:01');
  assert.equal(formatTimer(-5), '-00:05');
  assert.equal(formatTimer(-10), '-00:10');
});
