import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  CheckCircle2,
  XCircle,
  ArrowRight,
  LogOut,
  Shuffle,
  Bot,
  Zap,
  Flame,
  Shield,
  Snowflake,
  Bomb,
  Users,
  X
} from 'lucide-react';
import TacticalCardIcon from './TacticalCardIcon';
import { getCategoryShortName } from '../data/categories';
import logoMain from '../assets/logo-transparent.webp';
import useQuestionTimer, { formatTimer } from '../features/game/hooks/useQuestionTimer';
import { validateModalCardActivation } from '../features/game/logic/cardRules';
import { evaluateAwardPoints, evaluateTrapPenalty } from '../features/game/logic/gameRules';
import {
  isFfaSession,
  commitFfaQuestionResult,
  activateFfaSessionCard,
  updateFfaQuestionTiming
} from '../features/game/logic/ffaSessionModel';
import { sanitizeSecureMediaUrl } from '../utils/security';
import { FFA_QUESTION_PHASES, FFA_TIMERS } from '../features/game/logic/ffaQuestionLifecycle';

export function QuestionModal({
  question,
  session,
  setSession,
  teamACardsList = [],
  teamBCardsList = [],
  onClose,
  onAnswer,
  onUseCard,
  onSwapQuestion,
  onEndGame,
  onBackToSetup: _onBackToSetup,
  onExitToHome,
  switchTurn
}) {
  const isFfa = isFfaSession(session);
  const [swappedQuestion, setSwappedQuestion] = useState(null);
  const currentQuestion = isFfa
    ? (session?.active_question || swappedQuestion || question)
    : (swappedQuestion || question);

  const targetMediaQuestion = currentQuestion || question;
  const rawMediaUrl = targetMediaQuestion?.media_url || question?.media_url;
  const mediaUrl = sanitizeSecureMediaUrl(rawMediaUrl);
  const mediaType = targetMediaQuestion?.media_type || question?.media_type;
  const hasValidMedia = Boolean(mediaUrl && ['image', 'audio', 'video'].includes(mediaType));


  const activeQ = isFfa ? (session?.active_question || currentQuestion) : null;
  const basePoints = currentQuestion?.points || question?.points || 200;
  const isDouble = isFfa ? Boolean(activeQ?.isDouble) : Boolean(question?.appliedDouble);
  const currentPoints = isDouble ? (basePoints * 2) : basePoints;
  const ffaPoints = currentPoints;

  // Automatically scale question duration by difficulty tier: 200 pts -> 30s, 400 pts -> 60s, 800 pts -> 90s
  const getTierInitialDuration = (pts) => {
    if (pts >= 800) return 90;
    if (pts >= 400) return 60;
    return 30;
  };
  const initialDuration = question?.time_limit || question?.timer || getTierInitialDuration(basePoints);

  const [showAnswer, setShowAnswer] = useState(() => isFfa ? Boolean(session?.active_question?.show_answer) : false);
  const [showWhoAnswered, setShowWhoAnswered] = useState(() => isFfa ? Boolean(session?.active_question?.show_who_answered || session?.active_question?.pending_winner_id) : false);
  const [showAiHint, setShowAiHint] = useState(false);
  const [selectedWinnerId, setSelectedWinnerId] = useState(() => isFfa ? (session?.active_question?.pending_winner_id || null) : null);

  // Tactical effects applied to current question (initialized from board selections)
  const isShieldActive = question?.appliedShield || false;
  const isTrapActive = question?.appliedTrap || false;
  const isFreezeActive = question?.appliedFreeze || false;
  const [modalToast, setModalToast] = useState(null);

  // Question countdown timer and tactical time modifiers
  const {
    timeLeft,
    setTimeLeft,
    timerRunning,
    setTimerRunning,
    formattedTime,
    isOpponentTurn
  } = useQuestionTimer({
    initialDuration,
    isFreezeActive
  });

  // Lock body scroll while question modal is mounted
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  // Block direct Escape key cheat dismissal and guide player
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (showAnswer) {
          setModalToast('لا يمكن الهروب بعد كشف الإجابة! اختر الفريق الفائز أو انقر «الرجوع للوحة» لحرق السؤال.');
        } else {
          setModalToast('للرجوع إلى لوحة اللعب، يرجى النقر على زر «الرجوع للوحة» في الشريط العلوي.');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [showAnswer]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const showAnswerRef = useRef(showAnswer);
  showAnswerRef.current = showAnswer;

  // Trap browser back button (popstate) to prevent accidental app exit on mobile swipe/back
  useEffect(() => {
    let closedByBack = false;
    let isMounted = true;

    try {
      window.history.pushState({ modal: 'question_stage_trap' }, document.title);
    } catch {
      // history API unavailable
    }

    const handlePopState = (e) => {
      if (!isMounted) return;
      if (e.state?.modal !== 'question_stage_trap') {
        closedByBack = true;
        onCloseRef.current?.({ committed: false, showAnswer: showAnswerRef.current });
      }
    };

    // Delay listener registration slightly to allow React StrictMode dev-cycle to settle
    const settleTimer = setTimeout(() => {
      if (isMounted) {
        window.addEventListener('popstate', handlePopState);
      }
    }, 150);

    return () => {
      isMounted = false;
      clearTimeout(settleTimer);
      window.removeEventListener('popstate', handlePopState);
      if (!closedByBack && window.history.state?.modal === 'question_stage_trap') {
        try {
          window.history.back();
        } catch {
          // history API unavailable
        }
      }
    };
  }, []);

  useEffect(() => {
    if (!modalToast) return;
    const t = setTimeout(() => setModalToast(null), 3000);
    return () => clearTimeout(t);
  }, [modalToast]);

  // =========================================================================
  // FFA Specific State and Logic
  // =========================================================================
  const isFfaResolved = Boolean(isFfa && activeQ?.resolved);
  const currentAttemptPlayerId = isFfa ? (activeQ?.currentAttemptPlayerId || session?.current_turn) : null;
  const attemptingPlayer = isFfa ? ((session?.players || []).find(p => p.id === currentAttemptPlayerId) || session?.players?.[0]) : null;

  const getRemainingFfaSeconds = useCallback(() => {
    if (!isFfa || !activeQ) return 30;
    if (showAnswer || activeQ.show_answer) return activeQ.remainingTimeSeconds ?? 0;
    if (activeQ.timerPaused || !activeQ.timerRunning) return activeQ.remainingTimeSeconds ?? 30;
    if (activeQ.deadlineTimestamp) {
      return Math.floor((activeQ.deadlineTimestamp - Date.now()) / 1000);
    }
    return activeQ.remainingTimeSeconds ?? 30;
  }, [isFfa, activeQ, showAnswer]);

  const [ffaTimeLeft, setFfaTimeLeft] = useState(getRemainingFfaSeconds);

  useEffect(() => {
    if (!isFfa || isFfaResolved || showAnswer || activeQ?.show_answer || !activeQ?.timerRunning || activeQ?.timerPaused) return;

    const interval = setInterval(() => {
      setFfaTimeLeft(getRemainingFfaSeconds());
    }, 250);

    return () => clearInterval(interval);
  }, [isFfa, isFfaResolved, showAnswer, activeQ?.show_answer, activeQ?.timerRunning, activeQ?.timerPaused, getRemainingFfaSeconds]);

  const toggleFfaPause = () => {
    if (!isFfa || isFfaResolved || !setSession || showAnswer || activeQ?.show_answer) return;
    const nextPaused = !activeQ.timerPaused;
    const updated = updateFfaQuestionTiming(session, {
      timerPaused: nextPaused,
      remainingTimeSeconds: ffaTimeLeft,
      deadlineTimestamp: nextPaused ? null : (Date.now() + (ffaTimeLeft * 1000))
    });
    setSession(updated);
  };

  const resetFfaTimer = () => {
    if (!isFfa || isFfaResolved || !setSession || showAnswer || activeQ?.show_answer) return;
    const isStealPhase = activeQ.phase === FFA_QUESTION_PHASES.INTERCEPT_THINKING || activeQ.phase === FFA_QUESTION_PHASES.NORMAL_STEAL;
    const duration = isStealPhase ? FFA_TIMERS.STEAL_DURATION : FFA_TIMERS.PRIMARY_DURATION;
    const updated = updateFfaQuestionTiming(session, {
      remainingTimeSeconds: duration,
      deadlineTimestamp: Date.now() + (duration * 1000),
      timerRunning: true,
      timerPaused: false
    });
    setSession(updated);
    setFfaTimeLeft(duration);
  };

  const handleRevealAnswer = () => {
    setShowAnswer(true);
    setShowWhoAnswered(false);
    setTimerRunning(false);
    if (isFfa && setSession) {
      const updated = updateFfaQuestionTiming(session, {
        timerRunning: false,
        timerPaused: true,
        remainingTimeSeconds: ffaTimeLeft,
        deadlineTimestamp: null
      });
      setSession({
        ...updated,
        active_question: {
          ...updated.active_question,
          show_answer: true,
          show_who_answered: false,
          phase: updated.active_question.phase,
          timerRunning: false,
          timerPaused: true,
          remainingTimeSeconds: ffaTimeLeft
        }
      });
    }
  };

  const handleOpenWhoAnswered = () => {
    setShowWhoAnswered(true);
    if (isFfa && setSession) {
      setSession(prev => ({
        ...prev,
        active_question: {
          ...prev?.active_question,
          show_who_answered: true
        }
      }));
    }
  };

  const handleCloseWhoAnswered = () => {
    setShowWhoAnswered(false);
    if (isFfa && setSession) {
      setSession(prev => ({
        ...prev,
        active_question: {
          ...prev?.active_question,
          show_who_answered: false
        }
      }));
    }
  };


  const handleFfaInterceptSteal = (thiefPlayerId) => {
    if (!setSession) return;
    const res = activateFfaSessionCard(session, { cardId: 'steal', playerId: thiefPlayerId });
    if (res.success) {
      setSession(res.session);
      setFfaTimeLeft(FFA_TIMERS.STEAL_DURATION);
      const thief = (session.players || []).find(p => p.id === thiefPlayerId);
      setModalToast(`سرقة خاطفة! خطف ${thief?.name || 'اللاعب'} السؤال فوراً ولديه 10 ثوانٍ!`);
    } else {
      if (res.reason === 'FROZEN' || res.reason === 'FREEZE_ACTIVE') {
        setModalToast('تجميد الخصوم مفعّل! لا يمكن خطف السؤال.');
      } else if (res.reason === 'PRIMARY_CANNOT_STEAL') {
        setModalToast('لا يمكنك سرقة سؤالك الخاص!');
      } else if (res.reason === 'ALREADY_INTERCEPTED') {
        setModalToast('تم خطف هذا السؤال مسبقاً!');
      } else if (res.reason === 'CARD_NOT_IN_INVENTORY' || res.reason === 'NO_STEAL_CARD') {
        setModalToast('ليس لديك بطاقة سرقة خاطفة!');
      } else if (res.reason === 'INVALID_PHASE') {
        if (showAnswer || activeQ?.show_answer) {
          setModalToast('لا يمكن استخدام السرقة بعد كشف الإجابة!');
        } else if (isFfaResolved || activeQ?.resolved) {
          setModalToast('تم حسم السؤال مسبقاً!');
        } else {
          setModalToast('لا يمكن استخدام وسيلة السرقة في هذه المرحلة');
        }
      } else {
        setModalToast('لا يمكن استخدام وسيلة السرقة حالياً');
      }
    }
  };

  const handleFfaCardUse = (cardId, playerId) => {
    if (!setSession) return;
    if (playerId !== currentAttemptPlayerId) {
      setModalToast('وسائل المساعدة يستخدمها صاحب الدور الحالي فقط!');
      return;
    }

    if (cardId === 'swap') {
      const newQ = onSwapQuestion?.(currentQuestion, question);
      if (newQ) {
        const resCheck = activateFfaSessionCard(session, {
          cardId: 'swap',
          playerId,
          replacementQuestion: newQ
        });
        if (resCheck.success) {
          setSession(prev => {
            const res = activateFfaSessionCard(prev, {
              cardId: 'swap',
              playerId,
              replacementQuestion: newQ
            });
            return res.success ? res.session : prev;
          });
          setSwappedQuestion(newQ);
          setFfaTimeLeft(FFA_TIMERS.PRIMARY_DURATION);
        } else {
          setModalToast('تعذر استبدال السؤال!');
        }
      } else {
        setModalToast('لا يوجد سؤال بديل متاح في نفس الفئة');
      }
    } else if (cardId === 'ai') {
      const res = activateFfaSessionCard(session, { cardId: 'ai', playerId });
      if (res.success) {
        setSession(res.session);
        setShowAiHint(true);
      }
    } else if (cardId === 'expert') {
      const res = activateFfaSessionCard(session, { cardId: 'expert', playerId });
      if (res.success) {
        const newSec = ffaTimeLeft + 30;
        const updated = updateFfaQuestionTiming(res.session, {
          remainingTimeSeconds: newSec
        });
        setSession(updated);
        setFfaTimeLeft(newSec);
        setModalToast('تم تفعيل «اتصل بصديق» (+٣٠ ثانية للعداد)');
      }
    }
  };

  const handleSelectFfaWinner = (winnerId) => {
    setSelectedWinnerId(winnerId);
    if (isFfa && setSession) {
      setSession(prev => ({
        ...prev,
        active_question: {
          ...prev.active_question,
          show_who_answered: true,
          pending_winner_id: winnerId
        }
      }));
    }
  };

  const handleFfaHostCommit = () => {
    if (!setSession || !selectedWinnerId) return;
    const winnerPlayerId = selectedWinnerId === 'nobody' ? null : selectedWinnerId;
    const res = commitFfaQuestionResult(session, { winnerPlayerId });
    if (res.success) {
      setSession(res.session);
      onClose?.({ committed: true });
    }
  };

  // Two-team legacy variables
  const isTeamA = session.current_turn === 'Team A';
  const activeTeamName = isTeamA ? (session.team_a_name || 'الفريق الأول') : (session.team_b_name || 'الفريق الثاني');
  const opponentTeamName = isTeamA ? (session.team_b_name || 'الفريق الثاني') : (session.team_a_name || 'الفريق الأول');

  const originalTeam = session?.current_turn;
  const activeTrapPenalty = evaluateTrapPenalty({
    basePoints,
    isTrapActive,
    isShieldActive
  });
  const pointsForTeamA = evaluateAwardPoints({
    basePoints,
    isDouble,
    originalTeam,
    winnerTeam: 'Team A'
  });
  const pointsForTeamB = evaluateAwardPoints({
    basePoints,
    isDouble,
    originalTeam,
    winnerTeam: 'Team B'
  });

  // Activate Card during question - ONLY after-question cards allowed!
  const handleCardClick = (cardId, team) => {
    const validation = validateModalCardActivation(cardId, {
      currentTurn: session.current_turn,
      clickingTeam: team,
      timeLeft,
      isFreezeActive,
      activeTeamName
    });

    if (!validation.allowed) {
      if (validation.toastMessage) setModalToast(validation.toastMessage);
      return;
    }

    if (cardId === 'steal') {
      setTimeLeft(-1);
      setTimerRunning(true);
      onUseCard?.('steal', team);
      const stealingTeamName = team === 'Team A' ? (session.team_a_name || 'الفريق الأول') : (session.team_b_name || 'الفريق الثاني');
      setModalToast(`سرقة خاطفة! خطف ${stealingTeamName} السؤال فوراً وبدأ وقته (-1 إلى -10)!`);
      return;
    }

    if (cardId === 'swap') {
      const newQ = onSwapQuestion?.(currentQuestion, question);
      if (newQ) {
        setSwappedQuestion(newQ);
        onUseCard?.('swap', isTeamA ? 'Team A' : 'Team B');
      } else {
        setModalToast('لا يوجد سؤال بديل متاح في نفس الفئة');
      }
    } else if (cardId === 'ai' && !showAiHint) {
      setShowAiHint(true);
      onUseCard?.('ai', isTeamA ? 'Team A' : 'Team B');
    } else if (cardId === 'expert') {
      setTimeLeft(prev => prev + 30);
      setModalToast('تم تفعيل «اتصل بصديق» (+٣٠ ثانية للعداد)');
      onUseCard?.('expert', isTeamA ? 'Team A' : 'Team B');
    }
  };

  // Selection of winner from "مين جاوب؟" (Team A, Team B, or Nobody)
  const handleSelectWinner = (winner) => {
    setTimerRunning(false);
    const resolvedTileId = question?.tileId || currentQuestion?.tileId;

    if (winner === 'Team A' || winner === 'Team B') {
      const awardPoints = evaluateAwardPoints({
        basePoints,
        isDouble,
        originalTeam,
        winnerTeam: winner
      });

      // Rule C: If opponent steals and original team had active trap
      const isSteal = winner !== originalTeam;
      const penaltyPoints = (isSteal && activeTrapPenalty > 0) ? activeTrapPenalty : 0;
      const penalizedTeam = penaltyPoints > 0 ? originalTeam : null;

      onAnswer({
        questionId: currentQuestion.id,
        originalQuestionId: question.id,
        tileId: resolvedTileId,
        correct: true,
        points: awardPoints,
        awardPoints,
        penaltyPoints,
        winnerTeam: winner,
        penalizedTeam
      });
    } else {
      // Nobody answered (لا أحد) - Rule D
      onAnswer({
        questionId: currentQuestion.id,
        originalQuestionId: question.id,
        tileId: resolvedTileId,
        correct: false,
        points: activeTrapPenalty,
        awardPoints: 0,
        penaltyPoints: activeTrapPenalty,
        winnerTeam: null,
        penalizedTeam: activeTrapPenalty > 0 ? originalTeam : null
      });
    }
  };

  if (!currentQuestion || (!currentQuestion.question_text && !currentQuestion.question)) {
    return (
      <div className="modal-overlay" role="dialog" aria-modal="true">
        <div className="question-stage-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', width: '100%' }}>
          <div className="question-arena-card" style={{ padding: '40px 24px', textAlign: 'center', maxWidth: '520px', margin: 'auto' }}>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#dc2626', marginBottom: '16px' }}>
              بيانات هذا السؤال غير متاحة
            </h2>
            <p style={{ color: '#64748b', fontSize: '1rem', marginBottom: '24px' }}>
              تعذر تحميل نص السؤال أو فئته من قاعدة الأسئلة. يمكنك العودة إلى اللوحة واختيار سؤال آخر.
            </p>
            <button
              type="button"
              className="btn-start-game"
              onClick={() => onClose?.()}
              style={{ margin: '0 auto', padding: '10px 24px' }}
            >
              العودة إلى لوحة اللعب
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`question-screen-wrapper ${isFfa ? 'ffa-mode' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="شاشة السؤال وتفاصيل الجولة"
    >
      {/* 1. Top Header Bar (Matching Image & Seen Jeem Game Header) */}
      <header className="seenjeem-header-bar">
        {/* Right Corner: Logo + Turn Pill + Manual Turn Swap */}
        <div className="seenjeem-header-right">
          <img src={logoMain} alt="مين قدا" className="seenjeem-header-logo" />
          <div className={`seenjeem-turn-pill ${isOpponentTurn ? 'opponent-overtime-pill' : ''}`}>
            <span className="turn-label-text">
              {isFfa ? (
                <>
                  <span>دور اللاعب : </span>
                  <strong className="turn-team-name" style={{ color: attemptingPlayer?.color || 'var(--syrian-green)' }}>
                    {attemptingPlayer?.name || 'اللاعب'}
                  </strong>
                  {activeQ?.phase === FFA_QUESTION_PHASES.INTERCEPT_THINKING && (
                    <span style={{ color: '#ef4444', marginRight: '6px', fontSize: '0.82rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                      <Zap size={12} />
                      <span>سرقة خاطفة</span>
                    </span>
                  )}
                  {activeQ?.phase === FFA_QUESTION_PHASES.NORMAL_STEAL && (
                    <span style={{ color: '#b45309', marginRight: '6px', fontSize: '0.82rem', fontWeight: 800 }}>
                      فرصة سرقة
                    </span>
                  )}
                </>
              ) : (
                <>
                  {isOpponentTurn ? 'دور الخصم (وقت إضافي) : ' : 'دور فريق : '}
                  <strong className="turn-team-name" style={isOpponentTurn ? { color: '#ef4444' } : {}}>
                    {isOpponentTurn ? opponentTeamName : activeTeamName}
                  </strong>
                </>
              )}
            </span>
            {switchTurn && (
              <button
                type="button"
                className="btn-seenjeem-swap"
                onClick={switchTurn}
                title="تبديل الدور يدوياً"
                aria-label={isFfa ? "تبديل الدور للاعب التالي" : "تبديل الدور يدوياً بين الفريقين"}
              >
                <Shuffle size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Center: Game Title "مين قدا" */}
        <div className="seenjeem-header-center">
          <h1 className="seenjeem-game-title">مين قدا</h1>
        </div>

        {/* Left Corner: Actions (إنهاء اللعبة / الرجوع للوحة / الخروج) */}
        <div className="seenjeem-header-left">
          {onEndGame && (
            <button
              type="button"
              className="seenjeem-nav-btn"
              onClick={onEndGame}
              title="إنهاء المباراة"
              aria-label="إنهاء المباراة واحتساب النتيجة"
            >
              <span>إنهاء اللعبة</span>
            </button>
          )}
          <button
            type="button"
            className="seenjeem-nav-btn arena-btn-icon-back"
            onClick={() => onClose?.({ committed: false, showAnswer })}
            title="الرجوع إلى لوحة الأسئلة"
            aria-label="الرجوع إلى لوحة الأسئلة"
          >
            <span>الرجوع للوحة</span>
            <ArrowRight size={16} />
          </button>
          {onExitToHome && (
            <button
              type="button"
              className="seenjeem-nav-btn btn-danger-exit"
              onClick={onExitToHome}
              title="الخروج تماماً"
              aria-label="الخروج من المباراة والرجوع للرئيسية"
            >
              <span>الخروج</span>
              <LogOut size={16} />
            </button>
          )}
        </div>
      </header>

      {/* 2. Main Question Stage Layout */}
      <main className="question-stage-layout">
        {/* Main Center Area: Framed Question Arena Card */}
        <div className={`question-arena-card ${isFfa ? 'ffa-arena' : ''}`}>
          {/* Top Border Element: Dark Timer Pill */}
          <div className={`arena-top-timer-pill ${(isFfa ? ffaTimeLeft < 0 : timeLeft < 0) ? 'negative-time' : ''}`}>
            <button
              type="button"
              className="arena-timer-btn"
              onClick={isFfa ? toggleFfaPause : () => setTimerRunning(!timerRunning)}
              title={(isFfa ? (activeQ?.timerRunning && !activeQ?.timerPaused) : timerRunning) ? "إيقاف مؤقت" : "تشغيل"}
              aria-label={(isFfa ? (activeQ?.timerRunning && !activeQ?.timerPaused) : timerRunning) ? "إيقاف مؤقت للعداد" : "تشغيل عداد السؤال"}
            >
              {(isFfa ? (activeQ?.timerRunning && !activeQ?.timerPaused) : timerRunning) ? <Pause size={18} /> : <Play size={18} />}
            </button>

            <span className={`arena-timer-digits tabular-nums ${(isFfa ? ffaTimeLeft <= 5 : timeLeft <= 5) ? 'urgent' : ''} ${(isFfa ? ffaTimeLeft < 0 : timeLeft < 0) ? 'negative' : ''}`}>
              {isFfa ? formatTimer(ffaTimeLeft) : formattedTime}
            </span>

            <button
              type="button"
              className="arena-timer-btn"
              onClick={isFfa ? resetFfaTimer : () => {
                setTimeLeft(initialDuration);
                setTimerRunning(true);
              }}
              title="إعادة ضبط المؤقت"
              aria-label="إعادة ضبط مؤقت السؤال"
            >
              <RotateCcw size={18} />
            </button>
          </div>

          {/* Top Border Element: Points Pill */}
          <div className="arena-top-points-pill" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <span>{isFfa ? ffaPoints : currentPoints} نقطة</span>
            {(isFfa ? activeQ?.isDouble : isDouble) && (
              <span className="arena-pill-badge badge-double" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Flame size={13} />
                <span>دبل مفعّل</span>
              </span>
            )}
            {(isFfa ? activeQ?.isShieldActive : isShieldActive) && (
              <span className="arena-pill-badge badge-shield" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Shield size={13} />
                <span>درع نشط {(isFfa ? activeQ?.isTrapActive : isTrapActive) ? '(أبطل الفخ)' : ''}</span>
              </span>
            )}
            {(isFfa ? (activeQ?.isTrapActive && !activeQ?.isShieldActive) : (isTrapActive && !isShieldActive)) && (
              <span className="arena-pill-badge badge-trap" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Bomb size={13} />
                <span>فخ منصوب</span>
              </span>
            )}
            {(isFfa ? activeQ?.isFreezeActive : isFreezeActive) && (
              <span className="arena-pill-badge badge-freeze" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Snowflake size={13} />
                <span>تجميد</span>
              </span>
            )}
            {!isFfa && timeLeft < 0 && (
              <span className="arena-pill-badge badge-steal" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'rgba(239, 68, 68, 0.25)', color: '#ef4444', borderColor: '#ef4444' }}>
                <Zap size={13} />
                <span>دور الخصم</span>
              </span>
            )}
          </div>

          {/* Top Border Element: Category Pill */}
          <div className="arena-top-category-pill">
            {getCategoryShortName(currentQuestion.category)}
          </div>

          {/* Arena Content: Only the question text and question's own media if present */}
          <h2 className="arena-question-text">
            {currentQuestion.question_text || currentQuestion.question}
          </h2>

          {/* Media Rendering Container */}
          {hasValidMedia ? (
            <div
              className={`arena-media-container ${mediaType === 'audio' ? 'audio' : ''}`}
              style={{
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                margin: '12px auto 20px',
                width: '100%',
                maxHeight: '220px',
                background: mediaType === 'audio' ? '#f8fafc' : 'transparent',
                border: mediaType === 'audio' ? '1.5px solid #e2e8f0' : 'none',
                boxShadow: 'none'
              }}
            >
              {mediaType === 'image' && (
                <img
                  src={mediaUrl}
                  alt="وسائط السؤال"
                  className="max-h-52 w-auto max-w-full mx-auto rounded-lg object-contain shadow-md"
                  loading="lazy"
                  style={{ maxHeight: '13rem', maxWidth: '100%', width: 'auto', borderRadius: '0.5rem', objectFit: 'contain' }}
                />
              )}
              {mediaType === 'audio' && (
                <audio
                  controls
                  controlsList="nodownload"
                  src={mediaUrl}
                  className="w-full max-w-md mx-auto mt-2"
                  style={{ width: '100%', maxWidth: '28rem', marginTop: '0.5rem' }}
                />
              )}
              {mediaType === 'video' && (
                <video
                  controls
                  controlsList="nodownload"
                  src={mediaUrl}
                  className="max-h-52 w-auto max-w-full mx-auto rounded-lg shadow-md mt-2"
                  style={{ maxHeight: '13rem', maxWidth: '100%', width: 'auto', borderRadius: '0.5rem', marginTop: '0.5rem' }}
                />
              )}
            </div>
          ) : (
            <>
              {Boolean(sanitizeSecureMediaUrl(currentQuestion?.image_url || currentQuestion?.image)) && (
                <div className="arena-media-container">
                  <img
                    src={sanitizeSecureMediaUrl(currentQuestion.image_url || currentQuestion.image)}
                    alt="وسائط السؤال"
                    className="arena-media-img"
                  />
                </div>
              )}
              {Boolean(sanitizeSecureMediaUrl(currentQuestion?.video_url || currentQuestion?.video)) && (
                <div className="arena-media-container">
                  <video
                    src={sanitizeSecureMediaUrl(currentQuestion.video_url || currentQuestion.video)}
                    controls
                    className="arena-media-video"
                  />
                </div>
              )}
              {Boolean(sanitizeSecureMediaUrl(currentQuestion?.audio_url || currentQuestion?.audio)) && (
                <div className="arena-media-container audio">
                  <audio
                    src={sanitizeSecureMediaUrl(currentQuestion.audio_url || currentQuestion.audio)}
                    controls
                    className="arena-media-audio"
                  />
                </div>
              )}
            </>
          )}

          {/* AI Hint if activated */}
          {showAiHint && (
            <div className="ai-hint-box" style={{ maxWidth: '600px', width: '100%', marginBottom: '16px' }}>
              <Bot size={20} />
              <span>{currentQuestion.ai_hint || currentQuestion.hint || 'تلميح الـAi: الإجابة ترتبط بحدث أو رمز وثيق التداول في التراث والمعرفة العامة!'}</span>
            </div>
          )}

          {/* Answer Box & "مين جاوب؟" judgment section (When revealed) */}
          {showAnswer && (
            <div className="arena-answer-section" style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              {/* In FFA mode, hide the answer box completely when showWhoAnswered is true */}
              {(!isFfa || !showWhoAnswered) && (
                <div className="arena-answer-box">
                  <div className="arena-answer-label">الإجابة المعتمدة:</div>
                  <div className="arena-answer-content">
                    {currentQuestion.approved_answer || currentQuestion.answer}
                  </div>
                </div>
              )}

              {/* "مين جاوب؟" interactive area or FFA judgment/resolution */}
              {isFfa ? (
                <div className="who-answered-interactive-area ffa-interactive-area" style={{ width: '100%', maxWidth: '640px' }}>
                  {!showWhoAnswered ? (
                    <button
                      type="button"
                      className="btn-who-answered-trigger ffa-trigger-btn"
                      onClick={handleOpenWhoAnswered}
                      aria-label="تحديد من أجاب"
                    >
                      <Users size={20} />
                      <span>مين جاوب؟</span>
                    </button>
                  ) : (
                    <div className="who-answered-panel ffa-who-panel" style={{ width: '100%' }}>
                      <div className="who-answered-panel-header">
                        <span className="who-answered-panel-title">
                          <Users size={17} />
                          <span>مين جاوب؟</span>
                        </span>
                        <button
                          type="button"
                          className="who-answered-close-btn"
                          onClick={handleCloseWhoAnswered}
                          title="الرجوع للإجابة"
                          aria-label="الرجوع للإجابة"
                        >
                          <X size={16} />
                        </button>
                      </div>

                      <div className="who-answered-options-grid ffa-options-grid">
                        {(session?.players || []).map((p) => {
                          const isStarter = p.id === session.current_turn;
                          const isSelected = selectedWinnerId === p.id;
                          const pts = activeQ?.isDouble ? (basePoints * 2) : basePoints;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              className={`who-choice-btn ffa-player-choice ${isSelected ? 'selected' : ''}`}
                              style={{
                                borderColor: isSelected ? (p.color || '#007a3d') : '#cbd5e1',
                                backgroundColor: isSelected ? `${p.color || '#007a3d'}15` : '#ffffff',
                                boxShadow: isSelected ? `0 0 0 2px ${p.color || '#007a3d'}, 0 2px 8px ${p.color || '#007a3d'}30` : 'none',
                                transition: 'all 0.15s ease'
                              }}
                              onClick={() => handleSelectFfaWinner(p.id)}
                            >
                              <div className="who-choice-badge-icon" style={{ backgroundColor: p.color || '#007a3d', color: '#ffffff' }}>
                                <span>{p.name.charAt(0)}</span>
                              </div>
                              <div className="who-choice-body">
                                <strong className="who-choice-title">
                                  {p.name}
                                </strong>
                                <span className="who-choice-points" style={{ color: '#16a34a' }}>
                                  +{pts}
                                </span>
                              </div>
                            </button>
                          );
                        })}

                        {/* Option: Nobody answered */}
                        <button
                          type="button"
                          className={`who-choice-btn ffa-player-choice nobody ${selectedWinnerId === 'nobody' ? 'selected' : ''}`}
                          style={{
                            borderColor: selectedWinnerId === 'nobody' ? '#64748b' : '#cbd5e1',
                            backgroundColor: selectedWinnerId === 'nobody' ? '#f1f5f9' : '#ffffff',
                            boxShadow: selectedWinnerId === 'nobody' ? '0 0 0 2px #64748b, 0 2px 8px rgba(100,116,139,0.3)' : 'none',
                            transition: 'all 0.15s ease'
                          }}
                          onClick={() => handleSelectFfaWinner('nobody')}
                        >
                          <div className="who-choice-badge-icon nobody-icon">
                            <XCircle size={18} />
                          </div>
                          <div className="who-choice-body">
                            <strong className="who-choice-title">لم يجب أحد</strong>
                            <span
                              className="who-choice-points"
                              style={{
                                color: (activeQ?.isTrapActive && !activeQ?.isShieldActive && activeQ?.trapTargetPlayerId)
                                  ? '#ef4444'
                                  : '#64748b'
                              }}
                            >
                              {(activeQ?.isTrapActive && !activeQ?.isShieldActive && activeQ?.trapTargetPlayerId)
                                ? `فخ (-${basePoints})`
                                : '0 نقطة'}
                            </span>
                          </div>
                        </button>
                      </div>

                      {/* Selected candidate summary and commit button */}
                      {selectedWinnerId && (
                        <div className="ffa-verdict-summary">
                          <div className="ffa-verdict-text">
                            {selectedWinnerId === 'nobody' ? (
                              (() => {
                                const isTrapActive = Boolean(activeQ?.isTrapActive && !activeQ?.isShieldActive);
                                const trapTargetId = activeQ?.trapTargetPlayerId;
                                const trapTargetPlayer = (session.players || []).find(p => p.id === trapTargetId);
                                if (isTrapActive && trapTargetId) {
                                  return (
                                    <span>
                                      لم يجب أحد (0 نقطة)
                                      <span className="ffa-trap-alert">
                                        {' • '}وقع في الفخ: {trapTargetPlayer?.name || 'اللاعب المستهدف'} (-{basePoints})
                                      </span>
                                    </span>
                                  );
                                }
                                return <span>إنهاء السؤال دون نقاط (0 نقطة) والانتقال للدور التالي.</span>;
                              })()
                            ) : (
                              (() => {
                                const winner = (session.players || []).find(p => p.id === selectedWinnerId);
                                const pts = activeQ?.isDouble ? (basePoints * 2) : basePoints;
                                const trapTargetId = activeQ?.trapTargetPlayerId;
                                const isTrapActive = Boolean(activeQ?.isTrapActive && !activeQ?.isShieldActive);
                                const trapTargetPlayer = (session.players || []).find(p => p.id === trapTargetId);
                                const willTriggerTrap = isTrapActive && trapTargetId && selectedWinnerId && selectedWinnerId !== 'nobody' && selectedWinnerId !== trapTargetId;
                                const isTrappedWinner = isTrapActive && trapTargetId && selectedWinnerId === trapTargetId;
                                return (
                                  <span>
                                    +<strong>{pts}</strong> نقطة لـ <strong style={{ color: winner?.color || '#007a3d' }}>{winner?.name}</strong>
                                    {willTriggerTrap && (
                                      <span className="ffa-trap-alert">
                                        {' • '}فخ على {trapTargetPlayer?.name || 'اللاعب المستهدف'} (-{basePoints})
                                      </span>
                                    )}
                                    {isTrappedWinner && (
                                      <span className="ffa-trap-neutralized">
                                        {' • '}أُبطل الفخ لإجابته الصحيحة
                                      </span>
                                    )}
                                  </span>
                                );
                              })()
                            )}
                          </div>

                          <button
                            type="button"
                            className="btn-start-game ffa-commit-btn"
                            onClick={handleFfaHostCommit}
                          >
                            <span>اعتماد النتيجة</span>
                            <ArrowRight size={16} />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (

                <div className="who-answered-interactive-area">
                  {!showWhoAnswered ? (
                    <button
                      type="button"
                      className="btn-who-answered-trigger"
                      onClick={() => setShowWhoAnswered(true)}
                      aria-label="تحديد الفريق الذي أجاب"
                    >
                      <Users size={22} />
                      <span>مين جاوب؟</span>
                    </button>
                  ) : (
                    <div className="who-answered-panel">
                      <div className="who-answered-panel-header">
                        <span className="who-answered-panel-title">
                          <Users size={18} />
                          <span>حدد من قام بالجواب لاحتساب النتيجة:</span>
                        </span>
                        <button
                          type="button"
                          className="who-answered-close-btn"
                          onClick={() => setShowWhoAnswered(false)}
                          title="إخفاء التحديد"
                          aria-label="إخفاء التحديد"
                        >
                          <X size={16} />
                        </button>
                      </div>

                      <div className="who-answered-options-grid">
                        {/* Team 1 Option (Team A) */}
                        <button
                          type="button"
                          className="who-choice-btn team-1"
                          onClick={() => handleSelectWinner('Team A')}
                          aria-label={`إجابة صحيحة لـ ${session.team_a_name || 'الفريق الأول'}`}
                        >
                          <div className="who-choice-badge-icon">
                            <CheckCircle2 size={24} />
                          </div>
                          <div className="who-choice-body">
                            <span className="who-choice-sub">الفريق الأول</span>
                            <strong className="who-choice-title">{session.team_a_name || 'الفريق الأول'}</strong>
                            <span className="who-choice-points">+{pointsForTeamA} نقطة</span>
                          </div>
                        </button>

                        {/* Team 2 Option (Team B) */}
                        <button
                          type="button"
                          className="who-choice-btn team-2"
                          onClick={() => handleSelectWinner('Team B')}
                          aria-label={`إجابة صحيحة لـ ${session.team_b_name || 'الفريق الثاني'}`}
                        >
                          <div className="who-choice-badge-icon">
                            <CheckCircle2 size={24} />
                          </div>
                          <div className="who-choice-body">
                            <span className="who-choice-sub">الفريق الثاني</span>
                            <strong className="who-choice-title">{session.team_b_name || 'الفريق الثاني'}</strong>
                            <span className="who-choice-points">+{pointsForTeamB} نقطة</span>
                          </div>
                        </button>

                        {/* Nobody Option */}
                        <button
                          type="button"
                          className="who-choice-btn nobody"
                          onClick={() => handleSelectWinner(null)}
                          aria-label="لم يجب أحد - تخطي السؤال"
                        >
                          <div className="who-choice-badge-icon">
                            <XCircle size={24} />
                          </div>
                          <div className="who-choice-body">
                            <span className="who-choice-sub">لم يجب أحد</span>
                            <strong className="who-choice-title">لا أحد</strong>
                            <span className="who-choice-points">
                              {activeTrapPenalty > 0
                                ? `وقع في الفخ (-${activeTrapPenalty})`
                                : 'تخطي السؤال'
                              }
                            </span>
                          </div>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Bottom Row Buttons: "الإجابة" Green Pill Button */}
          {!showAnswer && (
            <div className="arena-bottom-actions-cluster">
              <button
                type="button"
                className="arena-bottom-reveal-btn"
                onClick={handleRevealAnswer}
                aria-label="كشف الإجابة المعتمدة"
              >
                عرض الإجابة
              </button>

              {isFreezeActive && timeLeft === 0 && (
                <div
                  className="arena-bottom-freeze-badge"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 18px',
                    background: 'rgba(2, 132, 199, 0.2)',
                    border: '1px solid rgba(56, 189, 248, 0.4)',
                    borderRadius: '999px',
                    color: '#38bdf8',
                    fontSize: '0.88rem',
                    fontWeight: 700
                  }}
                  title="قام الفريق بتفعيل تجميد الخصم مسبقاً لحماية السؤال"
                >
                  <Snowflake size={16} />
                  <span>الخصم مجمّد (ممنوع من أخذ السؤال)</span>
                </div>
              )}
            </div>
          )}

          {/* Toast Alert within Modal */}
          {modalToast && (
            <div className="modal-toast-alert">
              {modalToast}
            </div>
          )}
        </div>

        {/* Right Side Column: Teams or FFA Players Stacked Vertically */}
        <aside className={`question-teams-sidebar ${isFfa ? 'ffa-sidebar' : ''}`}>
          {isFfa ? (
            <div className="ffa-question-players-list" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {(session.players || []).map((player, idx) => {
                const isCurrentAttempt = player.id === currentAttemptPlayerId;
                const playerCards = player.cards || [];
                const fallbackColors = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6'];
                const playerColor = player.color || fallbackColors[idx % fallbackColors.length];
                const canIntercept = !isCurrentAttempt &&
                  activeQ?.phase === FFA_QUESTION_PHASES.PRIMARY_THINKING &&
                  playerCards.includes('steal') &&
                  !activeQ?.isFreezeActive &&
                  !isFfaResolved &&
                  !showAnswer &&
                  !activeQ?.show_answer;

                return (
                  <div
                    key={player.id}
                    className={`question-team-block ${isCurrentAttempt ? 'active-turn' : ''}`}
                    style={isCurrentAttempt ? { borderColor: playerColor, boxShadow: `0 0 16px ${playerColor}40` } : {}}
                  >
                    <div
                      className="question-team-capsule"
                      style={{
                        backgroundColor: playerColor,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between'
                      }}
                    >
                      <span>{player.name}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        {player.id === activeQ?.trapTargetPlayerId && Boolean(activeQ?.isTrapActive && !activeQ?.isShieldActive) && (
                          <span style={{ fontSize: '0.74rem', background: 'rgba(239, 68, 68, 0.45)', color: '#fff', padding: '1px 6px', borderRadius: '10px', display: 'inline-flex', alignItems: 'center', gap: '3px' }} title="هذا اللاعب مستهدف بفخ!">
                            <Bomb size={12} />
                            <span>مفخوخ</span>
                          </span>
                        )}
                        {isCurrentAttempt && (
                          <span style={{ fontSize: '0.78rem', background: 'rgba(255,255,255,0.25)', padding: '2px 8px', borderRadius: '12px' }}>
                            صاحب الدور
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="question-team-score tabular-nums" dir="ltr" style={{ color: playerColor }}>
                      {player.score ?? 0}
                    </div>

                    {/* Steal intercept button for opponents holding steal */}
                    {canIntercept && (
                      <button
                        type="button"
                        onClick={() => handleFfaInterceptSteal(player.id)}
                        style={{
                          background: 'linear-gradient(135deg, #ef4444, #dc2626)',
                          color: '#fff',
                          border: 'none',
                          borderRadius: '8px',
                          padding: '6px 12px',
                          fontSize: '0.85rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                          marginBottom: '8px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          width: '100%',
                          boxShadow: '0 2px 8px rgba(239,68,68,0.35)'
                        }}
                      >
                        <Zap size={14} />
                        <span>خطف السؤال الآن!</span>
                      </button>
                    )}

                    <span className="question-team-assists-title">وسائل المساعدة</span>
                    <div className="question-team-assists-row">
                      {playerCards.map((cardKey, cIdx) => {
                        const isLifeline = isCurrentAttempt && ['swap', 'ai', 'expert'].includes(cardKey) && !isFfaResolved;
                        const isStealCard = cardKey === 'steal';
                        const isStealReady = isStealCard && canIntercept;
                        return (
                          <button
                            key={cIdx}
                            type="button"
                            className={`question-assist-btn available ${(isLifeline || isStealReady) ? 'steal-ready' : ''}`}
                            onClick={() => {
                              if (isStealCard) {
                                handleFfaInterceptSteal(player.id);
                              } else if (isLifeline) {
                                handleFfaCardUse(cardKey, player.id);
                              } else if (!isCurrentAttempt) {
                                setModalToast('وسائل المساعدة يستخدمها صاحب الدور الحالي فقط!');
                              } else {
                                setModalToast('هذه الوسيلة تُستخدم قبل فتح السؤال من لوحة اللعب!');
                              }
                            }}
                            title={isStealCard ? 'سرقة خاطفة! انقر لخطف السؤال فوراً' : (isLifeline ? `انقر لاستخدام «${cardKey}»` : cardKey)}
                            aria-label={`${cardKey} - ${player.name}`}
                          >
                            <TacticalCardIcon id={cardKey} size={20} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <>
              {/* Team 1 (Right Corner - Red) */}
              <div className={`question-team-block ${(isOpponentTurn ? !isTeamA : isTeamA) ? 'active-turn' : ''}`}>
                <div className="question-team-capsule team-1">
                  <span>{session.team_a_name || 'الفريق الأول'}</span>
                  {isOpponentTurn && !isTeamA && (
                    <span style={{ marginRight: '6px', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '3px', color: '#ef4444' }}>
                      <Zap size={12} /> وقت إضافي
                    </span>
                  )}
                </div>

                <div className="question-team-score tabular-nums team-1" dir="ltr">
                  {session.team_a_score ?? 0}
                </div>

                <span className="question-team-assists-title">وسائل المساعدة</span>
                <div className="question-team-assists-row">
                  {teamACardsList.map((card, i) => {
                    const isApplied = (isTeamA && card.id === 'double' && isDouble) ||
                                      (isTeamA && card.id === 'shield' && isShieldActive) ||
                                      (!isTeamA && card.id === 'trap' && isTrapActive) ||
                                      (isTeamA && card.id === 'freeze' && isFreezeActive);
                    const isBeforeCard = card.timingType === 'before';

                    let canUseNow = false;
                    let tooltip = card.title;

                    if (isApplied) {
                      tooltip = `${card.title} - مفعّل لهذا السؤال`;
                    } else if (!card.available) {
                      tooltip = `${card.title} - مستخدمة`;
                    } else if (isBeforeCard) {
                      tooltip = `${card.title} - تُستخدم قبل فتح السؤال من لوحة اللعب فقط`;
                    } else if (timeLeft < 0) {
                      tooltip = `${card.title} - وقت إضافي للخصم جاري`;
                    } else if (card.id === 'steal') {
                      if (!isTeamA) {
                        canUseNow = true;
                        tooltip = `سرقة خاطفة! اضغط لخطف وسرقة السؤال فوراً وبدء وقتك (-1 إلى -10)`;
                      } else {
                        tooltip = `سرقة السؤال - تُستخدم عندما يفتح الخصم سؤاله لخطفه فوراً`;
                      }
                    } else {
                      if (isTeamA) {
                        canUseNow = true;
                        tooltip = `انقر لاستخدام «${card.title}»`;
                      } else {
                        tooltip = `وسائل المساعدة يستخدمها الفريق صاحب الدور فقط`;
                      }
                    }

                    const isStealReady = card.id === 'steal' && canUseNow;

                    return (
                      <button
                        key={i}
                        type="button"
                        className={`question-assist-btn team-1 ${
                          isApplied
                            ? 'active-applied'
                            : (card.available
                                ? (canUseNow
                                    ? (isStealReady ? 'steal-ready available' : 'available')
                                    : (isBeforeCard ? 'disabled-before' : 'disabled-turn'))
                                : 'used')
                        }`}
                        onClick={() => {
                          if (isBeforeCard) {
                            setModalToast(`وسيلة «${card.title}» تُستخدم قبل السؤال من لوحة اللعب فقط!`);
                          } else {
                            handleCardClick(card.id, 'Team A');
                          }
                        }}
                        disabled={!card.available || isApplied}
                        title={tooltip}
                        aria-label={`${card.title} - ${session.team_a_name || 'الفريق الأول'} - ${isApplied ? 'مفعّلة' : (card.available ? 'متاحة' : 'مستخدمة')}`}
                      >
                        <TacticalCardIcon id={card.id} size={22} />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="question-team-divider" />

              {/* Team 2 (Left Corner - Yellow / Amber) */}
              <div className={`question-team-block ${(isOpponentTurn ? isTeamA : !isTeamA) ? 'active-turn' : ''}`}>
                <div className="question-team-capsule team-2">
                  <span>{session.team_b_name || 'الفريق الثاني'}</span>
                  {isOpponentTurn && isTeamA && (
                    <span style={{ marginRight: '6px', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '3px', color: '#ef4444' }}>
                      <Zap size={12} /> وقت إضافي
                    </span>
                  )}
                </div>

                <div className="question-team-score tabular-nums team-2" dir="ltr">
                  {session.team_b_score ?? 0}
                </div>

                <span className="question-team-assists-title">وسائل المساعدة</span>
                <div className="question-team-assists-row">
                  {teamBCardsList.map((card, i) => {
                    const isApplied = (!isTeamA && card.id === 'double' && isDouble) ||
                                      (!isTeamA && card.id === 'shield' && isShieldActive) ||
                                      (isTeamA && card.id === 'trap' && isTrapActive) ||
                                      (!isTeamA && card.id === 'freeze' && isFreezeActive);
                    const isBeforeCard = card.timingType === 'before';

                    let canUseNow = false;
                    let tooltip = card.title;

                    if (isApplied) {
                      tooltip = `${card.title} - مفعّل لهذا السؤال`;
                    } else if (!card.available) {
                      tooltip = `${card.title} - مستخدمة`;
                    } else if (isBeforeCard) {
                      tooltip = `${card.title} - تُستخدم قبل فتح السؤال من لوحة اللعب فقط`;
                    } else if (timeLeft < 0) {
                      tooltip = `${card.title} - وقت إضافي للخصم جاري`;
                    } else if (card.id === 'steal') {
                      if (isTeamA) {
                        canUseNow = true;
                        tooltip = `سرقة خاطفة! اضغط لخطف وسرقة السؤال فوراً وبدء وقتك (-1 إلى -10)`;
                      } else {
                        tooltip = `سرقة السؤال - تُستخدم عندما يفتح الخصم سؤاله لخطفه فوراً`;
                      }
                    } else {
                      if (!isTeamA) {
                        canUseNow = true;
                        tooltip = `انقر لاستخدام «${card.title}»`;
                      } else {
                        tooltip = `وسائل المساعدة يستخدمها الفريق صاحب الدور فقط`;
                      }
                    }

                    const isStealReady = card.id === 'steal' && canUseNow;

                    return (
                      <button
                        key={i}
                        type="button"
                        className={`question-assist-btn team-2 ${
                          isApplied
                            ? 'active-applied'
                            : (card.available
                                ? (canUseNow
                                    ? (isStealReady ? 'steal-ready available' : 'available')
                                    : (isBeforeCard ? 'disabled-before' : 'disabled-turn'))
                                : 'used')
                        }`}
                        onClick={() => {
                          if (isBeforeCard) {
                            setModalToast(`وسيلة «${card.title}» تُستخدم قبل السؤال من لوحة اللعب فقط!`);
                          } else {
                            handleCardClick(card.id, 'Team B');
                          }
                        }}
                        disabled={!card.available || isApplied}
                        title={tooltip}
                        aria-label={`${card.title} - ${session.team_b_name || 'الفريق الثاني'} - ${isApplied ? 'مفعّلة' : (card.available ? 'متاحة' : 'مستخدمة')}`}
                      >
                        <TacticalCardIcon id={card.id} size={22} />
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </aside>
      </main>
    </div>
  );
}

export default QuestionModal;
