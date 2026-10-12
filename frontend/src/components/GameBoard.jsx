import React, { useState, useEffect, useCallback } from 'react';
import { 
  Shuffle, 
  Trophy, 
  LogOut, 
  LayoutGrid, 
  ArrowRight, 
  Maximize, 
  Minimize, 
  RotateCcw, 
  Flame, 
  Shield, 
  Snowflake, 
  Bomb 
} from 'lucide-react';
import TacticalCardIcon from './TacticalCardIcon';
import QuestionModal from './QuestionModal';
import ConfirmModal from './ConfirmModal';
import { CategoryIllustration } from './CategoryIllustration';
import { getCategoryShortName, TACTICAL_CARDS_MAP } from '../data/categories';
import logoMain from '../assets/logo-transparent.webp';
import {
  buildBoardColumns,
  saveRecentlySeenQuestionIds,
  findSwapQuestionCandidate
} from '../features/game/logic/questionEngine';
import {
  isTileDone,
  calculateRemainingPoints,
  checkVictoryCondition,
  calculateScoreResult,
  getNextTurn
} from '../features/game/logic/gameRules';
import { validateBoardCardActivation } from '../features/game/logic/cardRules';
import useFullscreen from '../features/game/hooks/useFullscreen';
import { updateGameSession } from '../services/sessionService';
import { fetchQuestionsBank } from '../services/questionService';

function GameBoard({ session, setSession, onRestart, onOpenRules: _onOpenRules, onBackToSetup, onExitToHome }) {
  const [boardColumns, setBoardColumns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeQuestion, setActiveQuestion] = useState(null);
  const [showVictory, setShowVictory] = useState(() => session?.status === 'finished');
  const [dismissedVictory, setDismissedVictory] = useState(false);
  const [victoryReason, setVictoryReason] = useState(() => session?.victory_reason || null);

  // Initial cards reference for showing assists status
  const [initialCardsA] = useState(session.initial_team_a_cards || session.team_a_cards || ['swap', 'expert', 'double']);
  const [initialCardsB] = useState(session.initial_team_b_cards || session.team_b_cards || ['swap', 'expert', 'double']);

  const allCardMeta = TACTICAL_CARDS_MAP;

  const [allQuestionsList, setAllQuestionsList] = useState([]);
  const [boardPendingEffects, setBoardPendingEffects] = useState({
    double: false,
    shield: false,
    trap: false,
    freeze: false
  });
  const [boardToast, setBoardToast] = useState(null);

  // Confirmation dialog state
  const [confirmModalState, setConfirmModalState] = useState({
    isOpen: false,
    title: '',
    message: '',
    confirmText: '',
    cancelText: 'إلغاء والعودة للعب',
    isDanger: true,
    onConfirm: null
  });

  const handleRequestExit = () => {
    setConfirmModalState({
      isOpen: true,
      title: 'تأكيد مغادرة المباراة',
      message: 'هل أنت متأكد من مغادرة المباراة والرجوع للرئيسية؟ سيتم فقدان تقدم الجولة الحالية.',
      confirmText: 'نعم، مغادرة المباراة',
      cancelText: 'إلغاء والبقاء باللعبة',
      isDanger: true,
      onConfirm: () => {
        setConfirmModalState(prev => ({ ...prev, isOpen: false }));
        onExitToHome();
      }
    });
  };

  const handleRequestBackToSetup = () => {
    setConfirmModalState({
      isOpen: true,
      title: 'الرجوع لاختيار الفئات',
      message: 'هل أنت متأكد من الرجوع إلى شاشة الإعداد؟ سيتم إنهاء الجولة الحالية.',
      confirmText: 'الرجوع للإعداد',
      cancelText: 'إلغاء ومتابعة اللعب',
      isDanger: true,
      onConfirm: () => {
        setConfirmModalState(prev => ({ ...prev, isOpen: false }));
        onBackToSetup();
      }
    });
  };

  const handleEndGame = () => {
    setConfirmModalState({
      isOpen: true,
      title: 'إنهاء المباراة واحتساب النتيجة',
      message: 'هل أنت متأكد من إنهاء المباراة الآن وتتويج الفريق الفائز حسب النقاط الحالية؟',
      confirmText: 'إنهاء المباراة وتتويج الفائز',
      cancelText: 'متابعة اللعب',
      isDanger: false,
      onConfirm: () => {
        setConfirmModalState(prev => ({ ...prev, isOpen: false }));
        setActiveQuestion(null);
        setVictoryReason('manual');
        setShowVictory(true);
        setSession(prev => ({
          ...prev,
          status: 'finished',
          victory_reason: 'manual'
        }));
        updateGameSession(session?.id, { status: 'finished' })
          .then(ok => {
            if (!ok) console.warn('Manual game completion sync: Remote session update failed or unacknowledged.');
          })
          .catch(err => {
            console.warn('Manual game completion sync error:', err);
          });
      }
    });
  };

  useEffect(() => {
    if (!boardToast) return;
    const t = setTimeout(() => setBoardToast(null), 3500);
    return () => clearTimeout(t);
  }, [boardToast]);

  const {
    isFullscreen,
    showLandscapeHint,
    setShowLandscapeHint,
    handleToggleFullscreen
  } = useFullscreen();

  const fetchBoardQuestions = useCallback(async () => {
    try {
      setLoading(true);
      const questionsData = await fetchQuestionsBank();
      setAllQuestionsList(questionsData);

      const { columns: cols, boardDbIds } = buildBoardColumns({
        questionsData,
        selectedCategories: session.selected_categories,
        sessionId: session.id
      });
      saveRecentlySeenQuestionIds(boardDbIds);

      setBoardColumns(cols);
    } catch (err) {
      console.error('Error fetching questions:', err);
    } finally {
      setLoading(false);
    }
  }, [session.id, session.selected_categories]);

  useEffect(() => {
    const t = setTimeout(() => {
      fetchBoardQuestions();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchBoardQuestions]);

  // Separate victory & game-completion checker so score changes never re-shuffle boardColumns
  useEffect(() => {
    if (boardColumns.length === 0) return;
    if (session?.status === 'finished') return;
    const currentUsed = session.used_questions || [];
    const currentUsedTiles = session.used_tiles || [];
    const curScoreA = session.team_a_score ?? 0;
    const curScoreB = session.team_b_score ?? 0;

    const { remPointsA, remPointsB, allBoardDone } = calculateRemainingPoints(
      boardColumns,
      currentUsedTiles,
      currentUsed
    );

    const victoryStatus = checkVictoryCondition({
      scoreA: curScoreA,
      scoreB: curScoreB,
      remPointsA,
      remPointsB,
      allBoardDone
    });

    if (!showVictory && !dismissedVictory && victoryStatus.isVictory) {
      const reason = victoryStatus.reason || 'all_done';
      const t = setTimeout(() => {
        setVictoryReason(reason);
        setShowVictory(true);
        setSession(prev => ({
          ...prev,
          status: 'finished',
          victory_reason: reason
        }));
        updateGameSession(session?.id, { status: 'finished' })
          .then(ok => {
            if (!ok) console.warn('Automatic victory sync: Remote session update failed or unacknowledged.');
          })
          .catch(err => {
            console.warn('Automatic victory sync error:', err);
          });
      }, 0);
      return () => clearTimeout(t);
    }
  }, [boardColumns, dismissedVictory, session, showVictory, setSession]);

  // Synchronize victory modal if session status changes externally (e.g. Realtime or restore)
  useEffect(() => {
    if (session?.status === 'finished' && !dismissedVictory && !showVictory) {
      const t = setTimeout(() => {
        setShowVictory(true);
        if (session.victory_reason) {
          setVictoryReason(session.victory_reason);
        }
      }, 0);
      return () => clearTimeout(t);
    }
  }, [session?.status, session?.victory_reason, dismissedVictory, showVictory]);

  const isQuestionUsed = useCallback((q) => {
    return isTileDone(q, session.used_tiles, session.used_questions);
  }, [session.used_tiles, session.used_questions]);

  // Handle swap card request from QuestionModal
  const handleSwapQuestion = (currentQ, origQ) => {
    const originalTileId = origQ?.tileId || activeQuestion?.tileId;
    const teamSide = activeQuestion?.teamSide || (session.current_turn === 'Team A' ? 'Team A' : 'Team B');

    const nextQ = findSwapQuestionCandidate({
      currentQuestion: currentQ,
      originalQuestion: origQ,
      boardColumns,
      allQuestions: allQuestionsList,
      usedQuestions: session.used_questions,
      teamSide
    });

    if (nextQ) {
      if (nextQ.originalDbId) {
        saveRecentlySeenQuestionIds([nextQ.originalDbId]);
      }

      const updatedUsed = Array.from(new Set([
        ...(session.used_questions || []),
        currentQ?.id,
        origQ?.id,
        currentQ?.originalDbId,
        origQ?.originalDbId
      ].filter(Boolean)));

      // Immediately add the replaced question to session used_questions safely
      setSession(prev => ({
        ...prev,
        used_questions: Array.from(new Set([...(prev.used_questions || []), currentQ?.id, origQ?.id].filter(Boolean)))
      }));

      // Update ONLY the active team's column tile! Never touch the other team!
      setBoardColumns(prevCols => prevCols.map(col => {
        if (teamSide === 'Team A') {
          return {
            ...col,
            questionsA: (col.questionsA || []).map(q =>
              (q.tileId === originalTileId || q.id === currentQ?.id) ? nextQ : q
            )
          };
        } else {
          return {
            ...col,
            questionsB: (col.questionsB || []).map(q =>
              (q.tileId === originalTileId || q.id === currentQ?.id) ? nextQ : q
            )
          };
        }
      }));

      updateGameSession(session?.id, { used_questions: updatedUsed });
      return nextQ;
    }
    return null;
  };

  // Handle clicking assistance cards on the GameBoard
  const handleBoardCardClick = (card, teamSide) => {
    const activeTeamName = session.current_turn === 'Team A' ? (session.team_a_name || 'الفريق الأول') : (session.team_b_name || 'الفريق الثاني');
    const targetTeamName = session.current_turn === 'Team A' ? (session.team_a_name || 'الفريق الأول') : (session.team_b_name || 'الفريق الثاني');

    const validation = validateBoardCardActivation(card, {
      currentTurn: session.current_turn,
      teamSide,
      isTrapActive: boardPendingEffects.trap,
      activeTeamName,
      targetTeamName
    });

    if (!validation.allowed) {
      if (validation.toastMessage) setBoardToast(validation.toastMessage);
      return;
    }

    if (validation.cardType === 'trap') {
      setBoardPendingEffects(prev => {
        const next = !prev.trap;
        const msg = typeof validation.toastMessage === 'function' ? validation.toastMessage(next) : validation.toastMessage;
        setBoardToast(msg);
        return {
          ...prev,
          trap: next,
          // Reset shield if trap is untoggled
          shield: next ? prev.shield : false
        };
      });
      return;
    }

    if (card.id === 'double') {
      setBoardPendingEffects(prev => {
        const next = !prev.double;
        setBoardToast(next ? 'تم تفعيل دبل النقاط! اختر سؤالك الآن من اللوحة لمضاعفته' : 'تم إلغاء تفعيل دبل النقاط');
        return { ...prev, double: next };
      });
    } else if (card.id === 'shield') {
      setBoardPendingEffects(prev => {
        const next = !prev.shield;
        const msg = typeof validation.toastMessage === 'function'
          ? validation.toastMessage(next)
          : (next ? '🛡️ تم تفعيل درع الحماية وإبطال فخ الخصم!' : 'تم إلغاء تفعيل درع الحماية');
        setBoardToast(msg);
        return { ...prev, shield: next };
      });
    } else if (card.id === 'freeze') {
      setBoardPendingEffects(prev => {
        const next = !prev.freeze;
        setBoardToast(next ? 'تم تفعيل تجميد الخصم! لن يستطيع الخصم محاولة سرقة سؤالك' : 'تم إلغاء تفعيل تجميد الخصم');
        return { ...prev, freeze: next };
      });
    }
  };

  const handleTileClick = (q, teamSide) => {
    if (isQuestionUsed(q)) return;

    // Lock tile if not this team's active turn
    if (session.current_turn !== teamSide) return;

    const effects = { ...boardPendingEffects };

    // Compute updated cards for Team A and Team B in a single atomic payload (Issue C):
    let newTeamACards = [...(session.team_a_cards || [])];
    let newTeamBCards = [...(session.team_b_cards || [])];
    const oppSide = teamSide === 'Team A' ? 'Team B' : 'Team A';

    if (effects.double) {
      if (teamSide === 'Team A') newTeamACards = newTeamACards.filter(c => c !== 'double');
      else newTeamBCards = newTeamBCards.filter(c => c !== 'double');
    }
    if (effects.shield) {
      if (teamSide === 'Team A') newTeamACards = newTeamACards.filter(c => c !== 'shield');
      else newTeamBCards = newTeamBCards.filter(c => c !== 'shield');
    }
    if (effects.freeze) {
      if (teamSide === 'Team A') newTeamACards = newTeamACards.filter(c => c !== 'freeze');
      else newTeamBCards = newTeamBCards.filter(c => c !== 'freeze');
    }
    if (effects.trap) {
      if (oppSide === 'Team A') newTeamACards = newTeamACards.filter(c => c !== 'trap');
      else newTeamBCards = newTeamBCards.filter(c => c !== 'trap');
    }

    const cardsUpdate = {
      team_a_cards: newTeamACards,
      team_b_cards: newTeamBCards
    };

    setSession(prev => ({
      ...prev,
      ...cardsUpdate
    }));
    updateGameSession(session?.id, cardsUpdate);

    // Reset pending board effects
    setBoardPendingEffects({ double: false, shield: false, trap: false, freeze: false });

    // Open question with applied effects!
    setActiveQuestion({
      ...q,
      teamSide,
      appliedDouble: effects.double,
      appliedShield: effects.shield,
      appliedTrap: effects.trap,
      appliedFreeze: effects.freeze
    });
  };

  // Switch turn manually
  const switchTurn = async () => {
    setBoardPendingEffects({ double: false, shield: false, trap: false, freeze: false });
    const nextTurn = getNextTurn(session.current_turn);
    const updated = { ...session, current_turn: nextTurn };
    setSession(updated);
    updateGameSession(session?.id, { current_turn: nextTurn });
  };

  // Adjust score manually (+100 / -100)
  const adjustScore = async (team, delta) => {
    let newA = session.team_a_score ?? 0;
    let newB = session.team_b_score ?? 0;
    if (team === 'Team A') {
      newA = newA + delta;
    } else {
      newB = newB + delta;
    }
    const updatePayload = { team_a_score: newA, team_b_score: newB };
    setSession(prev => ({ ...prev, ...updatePayload }));
    updateGameSession(session?.id, updatePayload);
  };

  // Use tactical card
  const handleUseCard = async (cardId, specificTeam) => {
    const targetTeam = specificTeam || (session.current_turn === 'Team A' ? 'Team A' : 'Team B');
    const isTeamA = targetTeam === 'Team A';

    setSession(prev => {
      const currentCards = isTeamA ? (prev.team_a_cards || []) : (prev.team_b_cards || []);
      const newCards = currentCards.filter(c => c !== cardId);
      const updatePayload = isTeamA ? { team_a_cards: newCards } : { team_b_cards: newCards };
      updateGameSession(prev?.id, updatePayload);
      return { ...prev, ...updatePayload };
    });
  };

  // Answer handler
  const handleAnswerResult = async ({
    questionId,
    originalQuestionId,
    tileId,
    correct,
    points,
    awardPoints,
    penaltyPoints,
    winnerTeam,
    penalizedTeam
  }) => {
    const answeredTileId = tileId || activeQuestion?.tileId;
    setActiveQuestion(null);

    const idsToAdd = Array.from(new Set([questionId, originalQuestionId, activeQuestion?.id].filter(Boolean)));

    setSession(prev => {
      const prevUsed = prev.used_questions || [];
      const prevUsedTiles = prev.used_tiles || [];
      const newUsed = Array.from(new Set([...prevUsed, ...idsToAdd]));
      const newUsedTiles = answeredTileId
        ? Array.from(new Set([...prevUsedTiles, answeredTileId]))
        : prevUsedTiles;

      const resolvedPenalizedTeam = penalizedTeam || activeQuestion?.teamSide || prev.current_turn;
      const { newScoreA, newScoreB } = calculateScoreResult({
        currentScoreA: prev.team_a_score ?? 0,
        currentScoreB: prev.team_b_score ?? 0,
        isCorrect: correct,
        points: points,
        awardPoints: awardPoints,
        penaltyPoints: penaltyPoints,
        winnerTeam: winnerTeam,
        penalizedTeam: resolvedPenalizedTeam
      });

      const nextTurn = getNextTurn(prev.current_turn);

      const updatePayload = {
        used_questions: newUsed,
        used_tiles: newUsedTiles,
        team_a_score: newScoreA,
        team_b_score: newScoreB,
        current_turn: nextTurn
      };

      updateGameSession(prev?.id, updatePayload);

      return { ...prev, ...updatePayload };
    });
  };

  const winningTeam = session.team_a_score >= session.team_b_score ? session.team_a_name : session.team_b_name;
  const isTie = session.team_a_score === session.team_b_score;

  // Build Assists lists
  const teamACardsList = (initialCardsA || []).map((cardKey) => ({
    id: cardKey,
    symbol: allCardMeta[cardKey]?.symbol || cardKey,
    title: allCardMeta[cardKey]?.title || cardKey,
    timingType: allCardMeta[cardKey]?.timingType || 'before',
    available: session.team_a_cards?.includes(cardKey)
  }));

  const teamBCardsList = (initialCardsB || []).map((cardKey) => ({
    id: cardKey,
    symbol: allCardMeta[cardKey]?.symbol || cardKey,
    title: allCardMeta[cardKey]?.title || cardKey,
    timingType: allCardMeta[cardKey]?.timingType || 'before',
    available: session.team_b_cards?.includes(cardKey)
  }));

  return (
    <div className="seenjeem-game-screen">
      {/* 1. Top Header Bar (Matching Image 2) */}
      <header className="seenjeem-header-bar">
        {/* Right Corner: Logo + Turn Pill + Manual Turn Swap */}
        <div className="seenjeem-header-right">
          <img src={logoMain} alt="مين قدا" className="seenjeem-header-logo" />
          <div className="seenjeem-turn-pill">
            <span className="turn-label-text">
              دور فريق :{' '}
              <strong className="turn-team-name">
                {session.current_turn === 'Team A' ? (session.team_a_name || 'TEAM 1') : (session.team_b_name || 'TEAM 2')}
              </strong>
            </span>
            <button
              type="button"
              className="btn-seenjeem-swap"
              onClick={switchTurn}
              title="تبديل الدور يدوياً"
              aria-label="تبديل الدور يدوياً بين الفريقين"
            >
              <Shuffle size={14} />
            </button>
          </div>
        </div>

        {/* Center: Game Name "مين قدا" */}
        <div className="seenjeem-header-center">
          <h1 className="seenjeem-game-title">مين قدا</h1>
        </div>

        {/* Left Corner: Actions (ملء الشاشة / انتهاء اللعبة / الرجوع للفئات / الخروج) */}
        <div className="seenjeem-header-left">
          <button
            type="button"
            className="seenjeem-nav-btn btn-fullscreen-toggle"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? 'تصغير الشاشة' : 'تكبير الشاشة بالعرض'}
            aria-label={isFullscreen ? 'تصغير الشاشة' : 'تكبير الشاشة لملء الشاشة بالعرض'}
          >
            <span>{isFullscreen ? 'تصغير' : 'ملء الشاشة'}</span>
            {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          </button>
          <button
            type="button"
            className="seenjeem-nav-btn"
            onClick={handleEndGame}
            title="إنهاء المباراة"
            aria-label="إنهاء المباراة وتتويج الفائز"
          >
            <span>انتهاء اللعبة</span>
            <ArrowRight size={16} />
          </button>
          <button
            type="button"
            className="seenjeem-nav-btn"
            onClick={handleRequestBackToSetup}
            title="الرجوع إلى اختيار الفئات"
            aria-label="الرجوع إلى اختيار الفئات"
          >
            <span>الرجوع للفئات</span>
            <LayoutGrid size={16} />
          </button>
          <button
            type="button"
            className="seenjeem-nav-btn btn-danger-exit"
            onClick={handleRequestExit}
            title="الخروج تماماً"
            aria-label="الخروج من المباراة والرجوع للرئيسية"
          >
            <span>الخروج</span>
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {/* Mobile Landscape Smart Hint Banner */}
      {showLandscapeHint && (
        <div className="landscape-mobile-hint-banner">
          <div className="hint-banner-text">
            <span>🔄</span>
            <span>لتجربة أوسع على الهاتف، يمكنك لف الجهاز بالعرض أو تشغيل ملء الشاشة</span>
          </div>
          <div className="hint-banner-actions">
            <button
              type="button"
              className="hint-btn-action"
              onClick={handleToggleFullscreen}
            >
              ملء الشاشة
            </button>
            <button
              type="button"
              className="hint-btn-dismiss"
              onClick={() => setShowLandscapeHint(false)}
              aria-label="إغلاق التنبيه"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Early Victory Banner if dismissed */}
      {dismissedVictory && (
        <div style={{
          background: 'linear-gradient(90deg, #fef3c7, #fef9c3, #fef3c7)',
          borderBottom: '1px solid #fde047',
          padding: '10px 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          color: '#854d0e',
          fontWeight: 700,
          fontSize: '0.95rem',
          zIndex: 10
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Trophy size={18} color="#b45309" />
            <span>
              فوز <strong>{winningTeam}</strong> بالمباراة!
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowVictory(true)}
            style={{
              background: '#b45309',
              color: '#fff',
              border: 'none',
              padding: '6px 16px',
              borderRadius: '20px',
              fontSize: '0.85rem',
              fontWeight: 800,
              cursor: 'pointer'
            }}
          >
            عرض منصة التتويج 🏆
          </button>
        </div>
      )}

      {/* 2. Main Board Canvas (One unified white surface: "بلاطة وحدة") */}
      <main className="seenjeem-board-canvas">
        {loading ? (
          <div className="seenjeem-loading-state">
            جاري تجهيز لوحة الأسئلة السورية...
          </div>
        ) : (
          <div className="seenjeem-unified-grid">
            {boardColumns.map((col, idx) => (
              <div key={idx} className="seenjeem-category-unit">
                {/* Right Side: Team A Questions (الفريق الأول - يمين) */}
                <div className="category-pills-col side-right">
                  {col.questionsA.map((q) => {
                    const used = isQuestionUsed(q);
                    const isTurn = session.current_turn === 'Team A';
                    const locked = !isTurn && !used;
                    return (
                      <button
                        key={q.tileId || q.id}
                        type="button"
                        className={`seenjeem-pill ${used ? 'used' : ''} ${locked ? 'locked-turn' : ''}`}
                        disabled={used}
                        onClick={() => isTurn && handleTileClick(q, 'Team A')}
                        title={used ? 'تمت الإجابة' : (locked ? `ليس دور ${session.team_a_name} حالياً` : `${q.points} نقطة - ${session.team_a_name}`)}
                        aria-label={used ? `سؤال ${col.category} بقيمة ${q.points} نقطة - تمت الإجابة` : (locked ? `سؤال ${col.category} بقيمة ${q.points} نقطة لـ ${session.team_a_name || 'الفريق الأول'} (مغلق، ليس دور الفريق)` : `سؤال ${col.category} بقيمة ${q.points} نقطة لـ ${session.team_a_name || 'الفريق الأول'}`)}
                      >
                        <span className={used ? 'pill-used-val' : ''}>{q.points}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Center: Category Illustration on top + Green Banner on bottom */}
                <div className="category-center-unit">
                  <div className="category-illustration-area">
                    <CategoryIllustration id={col.category} title={col.category} />
                  </div>
                  <div className="category-green-banner">
                    {getCategoryShortName(col.category)}
                  </div>
                </div>

                {/* Left Side: Team B Questions (الفريق الثاني - يسار) */}
                <div className="category-pills-col side-left">
                  {col.questionsB.map((q) => {
                    const used = isQuestionUsed(q);
                    const isTurn = session.current_turn === 'Team B';
                    const locked = !isTurn && !used;
                    return (
                      <button
                        key={q.tileId || q.id}
                        type="button"
                        className={`seenjeem-pill ${used ? 'used' : ''} ${locked ? 'locked-turn' : ''}`}
                        disabled={used}
                        onClick={() => isTurn && handleTileClick(q, 'Team B')}
                        title={used ? 'تمت الإجابة' : (locked ? `ليس دور ${session.team_b_name} حالياً` : `${q.points} نقطة - ${session.team_b_name}`)}
                        aria-label={used ? `سؤال ${col.category} بقيمة ${q.points} نقطة - تمت الإجابة` : (locked ? `سؤال ${col.category} بقيمة ${q.points} نقطة لـ ${session.team_b_name || 'الفريق الثاني'} (مغلق، ليس دور الفريق)` : `سؤال ${col.category} بقيمة ${q.points} نقطة لـ ${session.team_b_name || 'الفريق الثاني'}`)}
                      >
                        <span className={used ? 'pill-used-val' : ''}>{q.points}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* 3. Bottom Teams HUD (Matching Image 3) */}
      <footer className="seenjeem-bottom-hud">
        {/* Team 1 (Right Corner - Red: فريق قاسيون) */}
        <div className={`bottom-team-cluster side-right ${session.current_turn === 'Team A' ? 'turn-active' : ''}`}>
          <div className="team-capsule-box">
            <div className="team-capsule team-1-capsule">
              {session.team_a_name || 'TEAM 1'}
            </div>
            <div className="team-score-stepper">
              <button
                type="button"
                className="stepper-circle-btn minus"
                onClick={() => adjustScore('Team A', -100)}
                title="خصم 100 نقطة"
                aria-label={`خصم 100 نقطة من ${session.team_a_name || 'الفريق الأول'}`}
              >
                -
              </button>
              <span className="stepper-val team-1-score" dir="ltr">{session.team_a_score ?? 0}</span>
              <button
                type="button"
                className="stepper-circle-btn plus"
                onClick={() => adjustScore('Team A', 100)}
                title="إضافة 100 نقطة"
                aria-label={`إضافة 100 نقطة لـ ${session.team_a_name || 'الفريق الأول'}`}
              >
                +
              </button>
            </div>
          </div>

          <div className="team-assists-box">
            <span className="assists-header-text">وسائل المساعدة</span>
            <div className="assists-badges-list">
              {teamACardsList.map((card, i) => {
                const isPending = (session.current_turn === 'Team A' && boardPendingEffects[card.id]) || 
                                  (session.current_turn === 'Team B' && card.id === 'trap' && boardPendingEffects.trap);
                return (
                  <button
                    key={i}
                    type="button"
                    className={`assist-badge-circle team-1-border ${card.available ? 'available' : 'used'} ${isPending ? 'active-pending' : ''}`}
                    onClick={() => handleBoardCardClick(card, 'Team A')}
                    title={`${card.title} - ${card.timingType === 'before' ? (card.available ? 'تستخدم قبل السؤال (اضغط للتفعيل)' : 'تم استخدامه') : 'تستخدم داخل السؤال بعد رؤيته'}`}
                    aria-label={`${card.title} - ${session.team_a_name || 'الفريق الأول'} - ${card.available ? 'متاحة' : 'مستخدمة'}`}
                  >
                    <TacticalCardIcon id={card.id} size={22} />
                    {isPending && <span className="assist-pulse-dot" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Team 2 (Left Corner - Amber: فريق بردى) */}
        <div className={`bottom-team-cluster side-left ${session.current_turn === 'Team B' ? 'turn-active' : ''}`}>
          <div className="team-assists-box">
            <span className="assists-header-text">وسائل المساعدة</span>
            <div className="assists-badges-list">
              {teamBCardsList.map((card, i) => {
                const isPending = (session.current_turn === 'Team B' && boardPendingEffects[card.id]) || (session.current_turn === 'Team A' && card.id === 'trap' && boardPendingEffects.trap);
                return (
                  <button
                    key={i}
                    type="button"
                    className={`assist-badge-circle team-2-border ${card.available ? 'available' : 'used'} ${isPending ? 'active-pending' : ''}`}
                    onClick={() => handleBoardCardClick(card, 'Team B')}
                    title={`${card.title} - ${card.timingType === 'before' ? (card.available ? (card.id === 'trap' ? 'نصب فخ للخصم' : 'تستخدم قبل السؤال (اضغط للتفعيل)') : 'تم استخدامه') : 'تستخدم داخل السؤال بعد رؤيته'}`}
                    aria-label={`${card.title} - ${session.team_b_name || 'الفريق الثاني'} - ${card.available ? 'متاحة' : 'مستخدمة'}`}
                  >
                    <TacticalCardIcon id={card.id} size={22} />
                    {isPending && <span className="assist-pulse-dot" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="team-capsule-box">
            <div className="team-capsule team-2-capsule">
              {session.team_b_name || 'TEAM 2'}
            </div>
            <div className="team-score-stepper">
              <button
                type="button"
                className="stepper-circle-btn minus"
                onClick={() => adjustScore('Team B', -100)}
                title="خصم 100 نقطة"
                aria-label={`خصم 100 نقطة من ${session.team_b_name || 'الفريق الثاني'}`}
              >
                -
              </button>
              <span className="stepper-val team-2-score" dir="ltr">{session.team_b_score ?? 0}</span>
              <button
                type="button"
                className="stepper-circle-btn plus"
                onClick={() => adjustScore('Team B', 100)}
                title="إضافة 100 نقطة"
                aria-label={`إضافة 100 نقطة لـ ${session.team_b_name || 'الفريق الثاني'}`}
              >
                +
              </button>
            </div>
          </div>
        </div>
      </footer>

      {/* Floating Active Effect Banner on GameBoard (when pre-question cards are active) */}
      {(boardPendingEffects.double || boardPendingEffects.shield || boardPendingEffects.trap || boardPendingEffects.freeze) && (
        <div className="board-active-effect-banner">
          <div className="banner-content">
            {boardPendingEffects.double && (
              <span className="effect-tag double" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Flame size={14} />
                <span>دبل النقاط مفعّل (اختر سؤالك لمضاعفته)</span>
              </span>
            )}
            {boardPendingEffects.shield && (
              <span className="effect-tag shield" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Shield size={14} />
                <span>درع الحماية مفعّل (يبطل فخ الخصم)</span>
              </span>
            )}
            {boardPendingEffects.freeze && (
              <span className="effect-tag freeze" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Snowflake size={14} />
                <span>تجميد الخصم مفعّل</span>
              </span>
            )}
            {boardPendingEffects.trap && (
              <span className="effect-tag trap" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Bomb size={14} />
                <span>فخ منصوب للخصم</span>
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn-cancel-pending-effect"
            onClick={() => setBoardPendingEffects({ double: false, shield: false, trap: false, freeze: false })}
            title="إلغاء التأثيرات المسبقة"
          >
            إلغاء ✕
          </button>
        </div>
      )}

      {/* Toast notification message on GameBoard */}
      {boardToast && (
        <div className="gameboard-toast">
          {boardToast}
        </div>
      )}

      {/* Active Question Screen */}
      {activeQuestion && (
        <QuestionModal
          question={activeQuestion}
          session={session}
          teamACardsList={teamACardsList}
          teamBCardsList={teamBCardsList}
          onClose={() => setActiveQuestion(null)}
          onAnswer={handleAnswerResult}
          onUseCard={handleUseCard}
          onSwapQuestion={handleSwapQuestion}
          onEndGame={handleEndGame}
          onBackToSetup={handleRequestBackToSetup}
          onExitToHome={handleRequestExit}
          switchTurn={switchTurn}
        />
      )}

      {/* Victory Celebration Modal */}
      {showVictory && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ textAlign: 'center', maxWidth: '600px', padding: '44px 32px' }}>
            <div style={{ marginBottom: '16px' }}>
              <Trophy size={68} color="#f59e0b" style={{ margin: '0 auto', filter: 'drop-shadow(0 4px 16px rgba(245, 158, 11, 0.35))' }} />
            </div>

            <h2 style={{ fontSize: '2.4rem', fontWeight: 900, color: 'var(--syrian-green)', marginBottom: '8px' }}>
              {isTie ? 'تعادل رائع بين الفريقين!' : `مبروك الفوز لـ ${winningTeam}!`}
            </h2>

            <p style={{ color: 'var(--text-secondary)', fontSize: '1.2rem', marginBottom: '30px' }}>
              {victoryReason === 'manual'
                ? 'تم إنهاء المباراة يدوياً واعتماد النتيجة النهائية'
                : victoryReason === 'elimination'
                ? 'فوز حاسم بفارق نقاط لا يمكن تعويضه رياضياً!'
                : (victoryReason === 'all_done' ? 'اكتملت جميع أسئلة اللوحة وتحديات الفئات' : '')}
            </p>

            <div style={{
              display: 'flex',
              justifyContent: 'space-around',
              background: '#f8fafc',
              padding: '24px',
              borderRadius: 'var(--radius-lg)',
              marginBottom: '28px',
              border: '1px solid var(--border-color)'
            }}>
              <div>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#dc2626' }}>{session.team_a_name}</div>
                <div style={{ fontSize: '3rem', fontWeight: 900, color: '#dc2626', direction: 'ltr', unicodeBidi: 'isolate' }}>{session.team_a_score ?? 0}</div>
              </div>
              <div style={{ borderLeft: '2px solid var(--border-color)' }} />
              <div>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#d97706' }}>{session.team_b_name}</div>
                <div style={{ fontSize: '3rem', fontWeight: 900, color: '#d97706', direction: 'ltr', unicodeBidi: 'isolate' }}>{session.team_b_score ?? 0}</div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
              <button
                className="btn-start-game"
                style={{ flex: 1, padding: '14px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                onClick={onRestart}
              >
                <span>بدء مباراة جديدة</span>
                <RotateCcw size={16} />
              </button>
              <button
                type="button"
                className="seenjeem-nav-btn"
                style={{
                  background: '#f1f5f9',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-color)',
                  padding: '14px 20px',
                  borderRadius: 'var(--radius-md)',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px'
                }}
                onClick={() => {
                  setShowVictory(false);
                  setDismissedVictory(true);
                }}
              >
                <span>استعراض اللوحة</span>
                <LayoutGrid size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reusable Exit / End Game Confirmation Dialog */}
      <ConfirmModal
        isOpen={confirmModalState.isOpen}
        title={confirmModalState.title}
        message={confirmModalState.message}
        confirmText={confirmModalState.confirmText}
        cancelText={confirmModalState.cancelText}
        isDanger={confirmModalState.isDanger}
        onConfirm={confirmModalState.onConfirm}
        onCancel={() => setConfirmModalState(prev => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
}

export default GameBoard;
