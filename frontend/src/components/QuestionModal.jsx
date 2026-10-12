import React, { useState, useEffect } from 'react';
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
  Users
} from 'lucide-react';
import TacticalCardIcon from './TacticalCardIcon';
import { getCategoryShortName } from '../data/categories';
import logoMain from '../assets/logo-transparent.webp';
import useModalBehavior from '../hooks/useModalBehavior';
import useQuestionTimer from '../features/game/hooks/useQuestionTimer';
import { validateModalCardActivation } from '../features/game/logic/cardRules';
import { evaluateAwardPoints, evaluateTrapPenalty } from '../features/game/logic/gameRules';

export function QuestionModal({ 
  question, 
  session, 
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
  const [currentQuestion, setCurrentQuestion] = useState(question);
  const initialDuration = question.time_limit || question.timer || 30;
  const [showAnswer, setShowAnswer] = useState(false);
  const [showWhoAnswered, setShowWhoAnswered] = useState(false);
  const [showAiHint, setShowAiHint] = useState(false);
  
  // Tactical effects applied to current question (initialized from board selections)
  const isDouble = question.appliedDouble || false;
  const isShieldActive = question.appliedShield || false;
  const isTrapActive = question.appliedTrap || false;
  const isFreezeActive = question.appliedFreeze || false;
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

  // Lock body scroll while modal is active & listen to Escape key
  useModalBehavior(true, onClose);

  useEffect(() => {
    if (!modalToast) return;
    const t = setTimeout(() => setModalToast(null), 3000);
    return () => clearTimeout(t);
  }, [modalToast]);

  const isTeamA = session.current_turn === 'Team A';
  const activeTeamName = isTeamA ? (session.team_a_name || 'الفريق الأول') : (session.team_b_name || 'الفريق الثاني');
  const opponentTeamName = isTeamA ? (session.team_b_name || 'الفريق الثاني') : (session.team_a_name || 'الفريق الأول');

  const currentPoints = isDouble ? (currentQuestion.points * 2) : currentQuestion.points;
  const basePoints = currentQuestion?.points || question?.points || 0;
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
        setCurrentQuestion(newQ);
        setModalToast('تم استبدال السؤال بسؤال جديد من نفس الفئة!');
        onUseCard?.('swap', isTeamA ? 'Team A' : 'Team B');
      } else {
        setModalToast('لا يوجد سؤال بديل متاح في نفس الفئة');
      }
    } else if (cardId === 'ai' && !showAiHint) {
      setShowAiHint(true);
      setModalToast('تم تفعيل «اسأل الـAi» وظهور التلميح');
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

  return (
    <div 
      className="question-screen-wrapper"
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
              {isOpponentTurn ? 'دور الخصم (وقت إضافي) : ' : 'دور فريق : '}
              <strong className="turn-team-name" style={isOpponentTurn ? { color: '#ef4444' } : {}}>
                {isOpponentTurn ? opponentTeamName : activeTeamName}
              </strong>
            </span>
            {switchTurn && (
              <button 
                type="button"
                className="btn-seenjeem-swap" 
                onClick={switchTurn}
                title="تبديل الدور يدوياً"
                aria-label="تبديل الدور يدوياً بين الفريقين"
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
            className="seenjeem-nav-btn" 
            onClick={onClose} 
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
        <div className="question-arena-card">
          {/* Top Border Element: Dark Timer Pill */}
          <div className={`arena-top-timer-pill ${timeLeft < 0 ? 'negative-time' : ''}`}>
            <button 
              type="button"
              className="arena-timer-btn"
              onClick={() => setTimerRunning(!timerRunning)}
              title={timerRunning ? "إيقاف مؤقت" : "تشغيل"}
              aria-label={timerRunning ? "إيقاف مؤقت للعداد" : "تشغيل عداد السؤال"}
            >
              {timerRunning ? <Pause size={18} /> : <Play size={18} />}
            </button>

            <span className={`arena-timer-digits ${timeLeft <= 5 ? 'urgent' : ''} ${timeLeft < 0 ? 'negative' : ''}`}>
              {formattedTime}
            </span>

            <button 
              type="button"
              className="arena-timer-btn"
              onClick={() => {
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
            <span>{currentPoints} نقطة</span>
            {isDouble && (
              <span className="arena-pill-badge badge-double" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Flame size={13} />
                <span>دبل مفعّل</span>
              </span>
            )}
            {isShieldActive && (
              <span className="arena-pill-badge badge-shield" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Shield size={13} />
                <span>درع نشط {isTrapActive ? '(أبطل الفخ)' : ''}</span>
              </span>
            )}
            {isTrapActive && !isShieldActive && (
              <span className="arena-pill-badge badge-trap" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Bomb size={13} />
                <span>فخ منصوب</span>
              </span>
            )}
            {isFreezeActive && (
              <span className="arena-pill-badge badge-freeze" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Snowflake size={13} />
                <span>تجميد</span>
              </span>
            )}
            {timeLeft < 0 && (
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

          {/* Render media ONLY if the question inherently has media attached (image, video, audio) */}
          {(currentQuestion.image_url || currentQuestion.image || currentQuestion.media_url) && (
            <div className="arena-media-container">
              <img 
                src={currentQuestion.image_url || currentQuestion.image || currentQuestion.media_url} 
                alt="وسائط السؤال" 
                className="arena-media-img" 
              />
            </div>
          )}
          {(currentQuestion.video_url || currentQuestion.video) && (
            <div className="arena-media-container">
              <video 
                src={currentQuestion.video_url || currentQuestion.video} 
                controls 
                className="arena-media-video" 
              />
            </div>
          )}
          {(currentQuestion.audio_url || currentQuestion.audio) && (
            <div className="arena-media-container audio">
              <audio 
                src={currentQuestion.audio_url || currentQuestion.audio} 
                controls 
                className="arena-media-audio" 
              />
            </div>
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
              <div className="arena-answer-box">
                <div className="arena-answer-label">الإجابة المعتمدة:</div>
                <div className="arena-answer-content">
                  {currentQuestion.approved_answer || currentQuestion.answer}
                </div>
              </div>

              {/* "مين جاوب؟" interactive area */}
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
                        ✕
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
            </div>
          )}

          {/* Bottom Row Buttons: "الإجابة" Green Pill Button */}
          {!showAnswer && (
            <div className="arena-bottom-actions-cluster">
              <button 
                type="button" 
                className="arena-bottom-reveal-btn"
                onClick={() => {
                  setShowAnswer(true);
                  setTimerRunning(false);
                }}
                aria-label="كشف الإجابة المعتمدة"
              >
                الإجابة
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

        {/* Right Side Column: Teams Stacked Vertically */}
        <aside className="question-teams-sidebar">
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

            <div className="question-team-score team-1" dir="ltr">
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

            <div className="question-team-score team-2" dir="ltr">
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
        </aside>
      </main>
    </div>
  );
}

export default QuestionModal;
