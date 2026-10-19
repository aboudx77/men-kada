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

// ============================================================================
// Question Bank Resiliency & Status Handling Tests
// ============================================================================
const { fetchQuestionsBank } = await import('../services/questionService.js');

test('Question Bank: Normalizes schema conventions and returns data with withStatus: true', async () => {
  const mockClient = {
    from: (table) => {
      assert.equal(table, 'questions');
      return {
        select: async () => ({
          data: [
            {
              id: 1,
              category: 'مشاهير وشخصيات سورية',
              points: 200,
              question_text: 'من هو رائد المسرح السوري؟',
              approved_answer: 'أبو خليل القباني',
              hint: 'دمشقي',
              ai_hint: 'مؤسس المسرح الغنائي'
            }
          ],
          error: null
        })
      };
    }
  };

  const res = await fetchQuestionsBank({ withStatus: true, client: mockClient });
  assert.equal(res.error, null);
  assert.equal(res.isEmpty, false);
  assert.equal(res.data.length, 1);
  assert.equal(res.data[0].question, 'من هو رائد المسرح السوري؟');
  assert.equal(res.data[0].answer, 'أبو خليل القباني');
});

test('Question Bank: Returns isEmpty: true when database table has 0 questions', async () => {
  const mockClient = {
    from: () => ({
      select: async () => ({
        data: [],
        error: null
      })
    })
  };

  const res = await fetchQuestionsBank({ withStatus: true, client: mockClient });
  assert.equal(res.error, null);
  assert.equal(res.isEmpty, true);
  assert.deepEqual(res.data, []);
});

test('Question Bank: Catches database query error gracefully with withStatus: true without throwing', async () => {
  const mockClient = {
    from: () => ({
      select: async () => ({
        data: null,
        error: { message: 'connection failure to database host' }
      })
    })
  };

  const res = await fetchQuestionsBank({ withStatus: true, client: mockClient });
  assert.equal(res.isEmpty, false);
  assert.equal(res.error, 'connection failure to database host');
  assert.deepEqual(res.data, []);
});

test('Question Bank: Catches network rejection exception gracefully without throwing', async () => {
  const mockClient = {
    from: () => ({
      select: async () => {
        throw new Error('Failed to fetch (Network offline)');
      }
    })
  };

  const res = await fetchQuestionsBank({ withStatus: true, client: mockClient });
  assert.equal(res.isEmpty, false);
  assert.match(res.error, /Network offline/);
  assert.deepEqual(res.data, []);
});

test('Question Bank: Backward compatibility - default call without options returns empty array on failure', async () => {
  const mockClient = {
    from: () => ({
      select: async () => ({
        data: null,
        error: { message: 'table questions not found' }
      })
    })
  };

  const res = await fetchQuestionsBank({ client: mockClient });
  assert.deepEqual(res, []);
});

