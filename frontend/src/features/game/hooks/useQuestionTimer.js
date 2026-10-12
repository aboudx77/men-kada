import { useState, useEffect, useCallback } from 'react';

/**
 * Formats seconds into a MM:SS string.
 * Supports negative times for overtime/opponent turn countdowns (e.g. '-00:05').
 * 
 * @param {number} t
 * @returns {string}
 */
export function formatTimer(t) {
  const isNeg = t < 0;
  const absT = Math.abs(t);
  const mins = Math.floor(absT / 60);
  const secs = absT % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return isNeg ? `-${formatted}` : formatted;
}

/**
 * Custom hook to manage question countdown timer, overtime, freeze penalty,
 * and tactical assists interactions (steal, expert friend, pause, reset).
 * 
 * @param {Object} options
 * @param {number} [options.initialDuration=30] - Base question countdown in seconds
 * @param {boolean} [options.isFreezeActive=false] - When true, opponent overtime is disabled (stops at 0)
 * @returns {Object} Timer state and controller functions
 */
export function useQuestionTimer({ initialDuration = 30, isFreezeActive = false } = {}) {
  const [timeLeft, setTimeLeft] = useState(initialDuration);
  const [timerRunning, setTimerRunning] = useState(true);

  // Timer countdown: ticks down to -10 (or stops at 0 if opponent is frozen)
  useEffect(() => {
    let timer;
    const minTime = isFreezeActive ? 0 : -10;
    if (timerRunning && timeLeft > minTime) {
      timer = setInterval(() => {
        setTimeLeft((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [timerRunning, timeLeft, isFreezeActive]);

  const toggleTimer = useCallback(() => {
    setTimerRunning((prev) => !prev);
  }, []);

  const pauseTimer = useCallback(() => {
    setTimerRunning(false);
  }, []);

  const resumeTimer = useCallback(() => {
    setTimerRunning(true);
  }, []);

  const resetTimer = useCallback(() => {
    setTimeLeft(initialDuration);
    setTimerRunning(true);
  }, [initialDuration]);

  const addSeconds = useCallback((secs) => {
    setTimeLeft((prev) => prev + secs);
  }, []);

  const triggerStealTimer = useCallback(() => {
    setTimeLeft(-1);
    setTimerRunning(true);
  }, []);

  const formattedTime = formatTimer(timeLeft);
  const isOpponentTurn = timeLeft < 0;
  const isUrgent = timeLeft <= 5;

  return {
    timeLeft,
    setTimeLeft,
    timerRunning,
    setTimerRunning,
    formattedTime,
    isOpponentTurn,
    isUrgent,
    toggleTimer,
    pauseTimer,
    resumeTimer,
    resetTimer,
    addSeconds,
    triggerStealTimer
  };
}

export default useQuestionTimer;
