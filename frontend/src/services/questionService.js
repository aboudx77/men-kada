/**
 * questionService.js
 * Centralized service for fetching trivia questions exclusively from Supabase database.
 * Hardened to prioritize secure balanced RPC extraction (get_match_questions) to prevent
 * bulk database scraping, while retaining resilience for testing and offline scenarios.
 */

import { supabase } from '../lib/supabase.js';

/**
 * Fetches the questions bank for the match, prioritizing the secure RPC endpoint.
 * 
 * @param {Object} [options]
 * @param {boolean} [options.withStatus=false] - When true, returns { data, error, isEmpty }
 * @param {Object} [options.client] - Optional Supabase client override for testing or custom scope
 * @param {string[]} [options.categories=[]] - Selected categories for the match
 * @param {Array<number|string>} [options.excludeIds=[]] - Question IDs to exclude / prioritize fresh
 * @returns {Promise<Array<Object>|{ data: Array<Object>, error: string|null, isEmpty: boolean }>}
 */
export async function fetchQuestionsBank({
  withStatus = false,
  client = null,
  categories = [],
  excludeIds = []
} = {}) {
  const activeClient = client || supabase;

  try {
    let rawQuestions = null;

    // 1. Prioritize secure, balanced RPC endpoint if available
    if (typeof activeClient?.rpc === 'function') {
      const cleanCategories = Array.isArray(categories) && categories.length > 0 ? categories : null;
      const cleanExclude = Array.isArray(excludeIds)
        ? excludeIds.map(Number).filter(n => !isNaN(n))
        : [];

      const { data: rpcData, error: rpcError } = await activeClient.rpc('get_match_questions', {
        p_categories: cleanCategories,
        p_exclude_ids: cleanExclude
      });

      if (!rpcError && Array.isArray(rpcData)) {
        rawQuestions = rpcData;
      } else if (rpcError) {
        console.warn('get_match_questions RPC attempt warning:', rpcError.message);
      }
    }

    // 2. Direct table query fallback (for mock unit test clients or unmigrated environments)
    if (rawQuestions === null && typeof activeClient?.from === 'function') {
      const { data, error } = await activeClient
        .from('questions')
        .select('*');

      if (error) {
        console.error('Error fetching questions from Supabase:', error.message);
        if (withStatus) {
          return { data: [], error: error.message, isEmpty: false };
        }
        return [];
      }
      rawQuestions = data;
    }

    if (rawQuestions && rawQuestions.length > 0) {
      // Normalize both schema conventions (question vs question_text, answer vs approved_answer)
      const normalized = rawQuestions.map((q) => ({
        ...q,
        question: q.question || q.question_text || '',
        question_text: q.question_text || q.question || '',
        answer: q.answer || q.approved_answer || '',
        approved_answer: q.approved_answer || q.answer || '',
        hint: q.hint || '',
        ai_hint: q.ai_hint || ''
      }));

      if (withStatus) {
        return { data: normalized, error: null, isEmpty: false };
      }
      return normalized;
    }

    if (rawQuestions && rawQuestions.length === 0) {
      console.warn('Supabase returned 0 questions. Please ensure RLS policies and RPC functions are applied in Supabase SQL Editor.');
      if (withStatus) {
        return { data: [], error: null, isEmpty: true };
      }
      return [];
    }

    if (withStatus) {
      return { data: [], error: null, isEmpty: true };
    }
    return [];
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Network exception while querying questions from Supabase:', err);
    if (withStatus) {
      return { data: [], error: msg, isEmpty: false };
    }
    return [];
  }
}
