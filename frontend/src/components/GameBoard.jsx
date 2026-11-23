import React, { useState, useEffect, useCallback, useRef } from 'react';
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
  Bomb,
  CheckCircle2,
  X,
  AlertTriangle,
  RefreshCw,
  Share2,
  Check,
  MoreVertical,
  Layers
} from 'lucide-react';
import TacticalCardIcon from './TacticalCardIcon';
import QuestionModal from './QuestionModal';
import ConfirmModal from './ConfirmModal';
import { useModalBehavior } from '../hooks/useModalBehavior';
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
  getNextTurn,
  getNextPlayerTurn
} from '../features/game/logic/gameRules';
import {
  isFfaSession,
  openFfaQuestionInSession,
  activateFfaSessionCard,
  cancelPendingFfaCard,
  cancelFfaActiveQuestion,
  isFfaCardPendingForPlayer
} from '../features/game/logic/ffaSessionModel';
import { validateBoardCardActivation } from '../features/game/logic/cardRules';
import useFullscreen from '../features/game/hooks/useFullscreen';
import { updateGameSession, isLocalSession } from '../services/sessionService';
import { fetchQuestionsBank } from '../services/questionService';

function GameBoard({ session, setSession, onRestart, onOpenRules: _onOpenRules, onBackToSetup, onExitToHome }) {
  const isFfa = isFfaSession(session);
  const [boardColumns, setBoardColumns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [boardError, setBoardError] = useState(null);
  const [activeQuestion, setActiveQuestion] = useState(() => session?.active_question || null);
  const [showVictory, setShowVictory] = useState(() => session?.status === 'finished');
  const [dismissedVictory, setDismissedVictory] = useState(false);
  const [victoryReason, setVictoryReason] = useState(() => session?.victory_reason || null);
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [gameMenuOpen, setGameMenuOpen] = useState(false);
  const [mobileActiveCategoryIndex, setMobileActiveCategoryIndex] = useState(0);
  const [mobileViewMode, setMobileViewMode] = useState('focus'); // 'focus' | 'grid'
  const gameMenuRef = useRef(null);

  // Close dropdown menu when clicking outside
  useEffect(() => {
    if (!gameMenuOpen) return;
    const handleClickOutside = (e) => {
      if (gameMenuRef.current && !gameMenuRef.current.contains(e.target)) {
        setGameMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [gameMenuOpen]);

  const sessionId = session?.id;
  const inviteToken = session?._teamBInviteToken;
  const handleShareSession = useCallback(() => {
    if (typeof window === 'undefined' || !sessionId) return;
    const shareUrl = inviteToken
      ? `${window.location.origin}/?session=${encodeURIComponent(sessionId)}&invite=${encodeURIComponent(inviteToken)}`
      : `${window.location.origin}/?session=${encodeURIComponent(sessionId)}`;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareUrl).then(() => {
          setCopiedShareLink(true);
          setTimeout(() => setCopiedShareLink(false), 2500);
        });
      }
    } catch {
      // ignore
    }
  }, [sessionId, inviteToken]);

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
      setBoardError(null);
      const res = await fetchQuestionsBank({
        withStatus: true,
        categories: session.selected_categories || [],
        excludeIds: session.used_questions || []
      });
      const questionsData = res?.data || (Array.isArray(res) ? res : []);
      const fetchError = res?.error || null;
      const isEmpty = Boolean(res?.isEmpty || questionsData.length === 0);

      if (fetchError) {
        setBoardError({
          type: 'network',
          title: 'تعذر الاتصال بخادم الأسئلة',
          message: 'حدث خطأ أثناء تحميل بنك الأسئلة من قاعدة البيانات. يرجى التحقق من اتصالك بالإنترنت والمحاولة مجدداً.'
        });
        setBoardColumns([]);
        return;
      }

      if (isEmpty || questionsData.length === 0) {
        setBoardError({
          type: 'empty',
          title: 'بنك الأسئلة فارغ حالياً',
          message: 'لا توجد أسئلة مسجلة في قاعدة البيانات حالياً. يرجى من المشرف إضافة أو استيراد أسئلة جديدة من لوحة الإدارة.'
        });
        setBoardColumns([]);
        return;
      }

      setAllQuestionsList(questionsData);

      const { columns: cols, boardDbIds } = buildBoardColumns({
        questionsData,
        selectedCategories: session.selected_categories,
        sessionId: session.id
      });

      if (!cols || cols.length === 0 || cols.every(c => (!c.questionsA?.length && !c.questionsB?.length))) {
        setBoardError({
          type: 'insufficient',
          title: 'رصيد الأسئلة غير كافٍ',
          message: 'لا تتوفر أسئلة كافية في الفئات الـ ٦ المختارة لتشكيل لوحة اللعبة. يرجى اختيار فئات أخرى أو إضافة أسئلة للفئات الحالية.'
        });
        setBoardColumns([]);
        return;
      }

      saveRecentlySeenQuestionIds(boardDbIds);
      setBoardColumns(cols);
    } catch (err) {
      console.error('Error fetching questions:', err);
      setBoardError({
        type: 'exception',
        title: 'خطأ غير متوقع',
        message: 'حدث خطأ أثناء تجهيز لوحة الأسئلة. يرجى إعادة المحاولة.'
      });
      setBoardColumns([]);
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

    if (isFfa) {
      const { allBoardDone } = calculateRemainingPoints(
        boardColumns,
        currentUsedTiles,
        currentUsed
      );
      if (!showVictory && !dismissedVictory && allBoardDone) {
        const sorted = [...(session.players || [])].sort((a, b) => (b.score || 0) - (a.score || 0));
        const winnerName = sorted[0]?.name || 'بطل التحدي';
        const t = setTimeout(() => {
          setVictoryReason(`فوز ${winnerName} بالمركز الأول في التحدي الفردي!`);
          setShowVictory(true);
          setSession(prev => ({
            ...prev,
            status: 'finished',
            victory_reason: `فوز ${winnerName}`
          }));
        }, 0);
        return () => clearTimeout(t);
      }
      return;
    }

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
  }, [boardColumns, dismissedVictory, isFfa, session, showVictory, setSession]);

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
    const originalTileId = origQ?.tileId || currentQ?.tileId || activeQuestion?.tileId;
    const teamSide = activeQuestion?.teamSide || currentQ?.teamSide || (session.current_turn === 'Team A' ? 'Team A' : 'Team B');

    const nextQ = findSwapQuestionCandidate({
      currentQuestion: currentQ,
      originalQuestion: origQ,
      boardColumns,
      allQuestions: allQuestionsList,
      usedQuestions: session.used_questions,
      teamSide: isFfa ? 'ffa' : teamSide,
      isFfa
    });

    if (nextQ) {
      if (nextQ.originalDbId) {
        saveRecentlySeenQuestionIds([nextQ.originalDbId]);
      }

      if (isFfa) {
        // In FFA mode, update the tile wherever it exists in the unified board (questionsA or questionsB)
        setBoardColumns(prevCols => prevCols.map(col => {
          const matchTile = (q) => Boolean(
            (originalTileId && q.tileId === originalTileId) ||
            (currentQ?.id != null && (q.id === currentQ.id || String(q.id) === String(currentQ.id))) ||
            (origQ?.id != null && (q.id === origQ.id || String(q.id) === String(origQ.id)))
          );

          const updatedTile = (q) => ({
            ...nextQ,
            tileId: q.tileId || originalTileId,
            originalTileId: q.tileId || originalTileId,
            originalQuestionId: origQ?.id || currentQ?.id
          });

          const hasMatchA = (col.questionsA || []).some(matchTile);
          const hasMatchB = (col.questionsB || []).some(matchTile);

          if (!hasMatchA && !hasMatchB) {
            return col;
          }

          return {
            ...col,
            questionsA: (col.questionsA || []).map(q => matchTile(q) ? updatedTile(q) : q),
            questionsB: (col.questionsB || []).map(q => matchTile(q) ? updatedTile(q) : q)
          };
        }));
      } else {
        // Preserve legacy Two-Team board column and used_questions mutation:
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
      }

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
        return { ...prev, double: next };
      });
    } else if (card.id === 'shield') {
      setBoardPendingEffects(prev => {
        const next = !prev.shield;
        return { ...prev, shield: next };
      });
    } else if (card.id === 'freeze') {
      setBoardPendingEffects(prev => {
        const next = !prev.freeze;
        return { ...prev, freeze: next };
      });
    }
  };

  // FFA Manual Trap Target Selection State
  const [trapTargetModal, setTrapTargetModal] = useState(null);
  const [selectedTrapTargetId, setSelectedTrapTargetId] = useState(null);

  const handleCancelTrapTarget = useCallback(() => {
    setTrapTargetModal(null);
    setSelectedTrapTargetId(null);
  }, []);

  useModalBehavior(Boolean(trapTargetModal), handleCancelTrapTarget);

  const handleConfirmTrapTarget = () => {
    if (!trapTargetModal?.placer || !selectedTrapTargetId) return;

    const placer = trapTargetModal.placer;
    const targetPlayer = (session.players || []).find(p => p.id === selectedTrapTargetId);

    const res = activateFfaSessionCard(session, {
      cardId: 'trap',
      playerId: placer.id,
      targetPlayerId: selectedTrapTargetId
    });

    if (res.success) {
      setSession(res.session);
      setBoardToast(`تم نصب فخ من ${placer.name} ضد ${targetPlayer?.name || 'اللاعب المحدد'}!`);
      setTrapTargetModal(null);
      setSelectedTrapTargetId(null);
    } else {
      if (res.reason === 'OPPONENT_ONLY') setBoardToast('الفخ ينصبه لاعب منافس للإيقاع بخصومه!');
      else if (res.reason === 'CANNOT_TRAP_SELF') setBoardToast('لا يمكن تفخيخ نفسك!');
      else if (res.reason === 'CARD_NOT_IN_INVENTORY') setBoardToast('تم استخدام هذه الوسيلة مسبقاً!');
      else setBoardToast('تعذر تفعيل الفخ حالياً');
      setTrapTargetModal(null);
      setSelectedTrapTargetId(null);
    }
  };

  const handleFfaCancelCard = (cardId, playerId) => {
    if (!isFfa || !session?.pending_card_effects) return;
    const resolvedPlayerId = playerId || session.current_turn;
    const cancelRes = cancelPendingFfaCard(session, { cardId, playerId: resolvedPlayerId });
    if (cancelRes.success) {
      setSession(cancelRes.session);
      const cardTitle = ASSISTS_CONFIG.find(c => c.id === cardId)?.title || cardId;
      setBoardToast(`تم إلغاء تفعيل «${cardTitle}» واستعادة البطاقة!`);
    } else {
      if (cancelRes.reason === 'QUESTION_ALREADY_OPEN') {
        setBoardToast('لا يمكن إلغاء البطاقة بعد فتح السؤال!');
      } else {
        setBoardToast('لا يمكن إلغاء تفعيل هذه البطاقة حالياً');
      }
    }
  };

  const handleFfaCardClick = (card, player) => {
    if (card.id === 'steal' || card.id === 'swap' || card.id === 'ai' || card.id === 'expert') {
      setBoardToast(`وسيلة «${card.title}» تُستخدم بعد ما تشوف السؤال من داخل نافذة السؤال.`);
      return;
    }

    // If this card is already pending for this player: allow canceling and restoring card
    if (isFfaCardPendingForPlayer(session, card.id, player.id)) {
      handleFfaCancelCard(card.id, player.id);
      return;
    }

    // Open target selection modal for Trap card
    if (card.id === 'trap') {
      if (session.pending_card_effects?.trap) {
        setBoardToast('يوجد فخ منصوب مسبقاً ينتظر دور اللاعب المستهدف!');
        return;
      }
      if (player.id === session.current_turn) {
        setBoardToast('الفخ ينصبه لاعب منافس للإيقاع بخصومه!');
        return;
      }
      setTrapTargetModal({ placer: player });
      setSelectedTrapTargetId(null);
      return;
    }

    const res = activateFfaSessionCard(session, {
      cardId: card.id,
      playerId: player.id,
      targetPlayerId: card.id === 'shield' ? session.pending_card_effects?.trap_target_id : session.current_turn
    });

    if (res.success) {
      setSession(res.session);
      if (card.id === 'double') setBoardToast(`تم تفعيل دبل النقاط لـ ${player.name}!`);
      else if (card.id === 'freeze') setBoardToast(`تم تفعيل تجميد الخصوم لـ ${player.name}!`);
      else if (card.id === 'shield') setBoardToast(`تم تفعيل درع الحماية لـ ${player.name} وإبطال الفخ!`);
    } else {
      if (res.reason === 'PRIMARY_ONLY') setBoardToast('هذه الوسيلة تُستخدم فقط في دورك!');
      else if (res.reason === 'SHIELD_NO_TRAP') setBoardToast('لا يوجد فخ منصوب لإبطاله بالدرع!');
      else if (res.reason === 'TRAP_NOT_OPPONENT') setBoardToast('الفخ ينصبه لاعب منافس للإيقاع بصاحب الدور!');
      else if (res.reason === 'ALREADY_ACTIVE') setBoardToast('هذه الوسيلة مفعّلة مسبقاً لهذا السؤال!');
      else if (res.reason === 'CARD_NOT_IN_INVENTORY') setBoardToast('تم استخدام هذه الوسيلة مسبقاً!');
      else if (res.reason === 'CANNOT_TRAP_SELF') setBoardToast('لا يمكن تفخيخ نفسك!');
      else if (res.reason === 'QUESTION_ALREADY_OPEN') setBoardToast('السؤال مفتوح بالفعل!');
      else setBoardToast('تعذر تفعيل البطاقة حالياً');
    }
  };

  const adjustFfaScore = (playerId, delta) => {
    setSession(prev => ({
      ...prev,
      players: (prev.players || []).map(p => p.id === playerId ? { ...p, score: (p.score || 0) + delta } : p)
    }));
  };

  const handleTileClick = (q, teamSide) => {
    if (isQuestionUsed(q)) return;

    if (isFfa) {
      if (!q || (!q.question_text && !q.question)) {
        setBoardToast('تنبيه: محتوى هذا السؤال غير متاح أو تالف!');
        return;
      }
      const sessionWithQ = openFfaQuestionInSession(session, {
        question: q,
        primaryPlayerId: session.current_turn,
        tileId: q.tileId || `${q.category}-${q.points}-${q.id}`
      });
      setSession(sessionWithQ);
      setActiveQuestion(sessionWithQ.active_question);
      return;
    }

    // Lock tile if not this team's active turn
    if (session.current_turn !== teamSide) return;

    const effects = { ...boardPendingEffects };
    const anyEffectApplied = Boolean(effects.double || effects.shield || effects.freeze || effects.trap);

    if (anyEffectApplied) {
      // Compute updated cards for Team A and Team B in a single atomic payload:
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
    }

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
    if (isFfa) {
      const nextTurn = getNextPlayerTurn(session.current_turn, session.players);
      setSession(prev => ({ ...prev, current_turn: nextTurn }));
      return;
    }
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
    const updatePayload = { team_a_score: newA, team_b_score: newB, team, delta };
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
      const updatePayload = isTeamA
        ? { team_a_cards: newCards, card_id: cardId, team_side: 'Team A' }
        : { team_b_cards: newCards, card_id: cardId, team_side: 'Team B' };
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
    const answeredQuestionId = questionId || activeQuestion?.originalDbId || activeQuestion?.originalQuestionId || activeQuestion?.id;
    setActiveQuestion(null);

    const idsToAdd = Array.from(new Set([questionId, originalQuestionId, activeQuestion?.id].filter(Boolean)));
    const prevUsed = session?.used_questions || [];
    const prevUsedTiles = session?.used_tiles || [];
    const newUsed = Array.from(new Set([...prevUsed, ...idsToAdd]));
    const newUsedTiles = answeredTileId
      ? Array.from(new Set([...prevUsedTiles, answeredTileId]))
      : prevUsedTiles;

    const resolvedPenalizedTeam = penalizedTeam || activeQuestion?.teamSide || session?.current_turn;
    const { newScoreA, newScoreB } = calculateScoreResult({
      currentScoreA: session?.team_a_score ?? 0,
      currentScoreB: session?.team_b_score ?? 0,
      isCorrect: correct,
      points: points,
      awardPoints: awardPoints,
      penaltyPoints: penaltyPoints,
      winnerTeam: winnerTeam,
      penalizedTeam: resolvedPenalizedTeam
    });

    const nextTurn = getNextTurn(session?.current_turn);

    const updatePayload = {
      used_questions: newUsed,
      used_tiles: newUsedTiles,
      team_a_score: newScoreA,
      team_b_score: newScoreB,
      current_turn: nextTurn,
      points,
      award_points: awardPoints,
      penalty_points: penaltyPoints,
      winner_team: winnerTeam,
      penalized_team: resolvedPenalizedTeam,
      question_id: answeredQuestionId,
      tile_id: answeredTileId
    };

    setSession(prev => ({ ...prev, ...updatePayload }));
    updateGameSession(session?.id, updatePayload);
  };

  const sortedFfaPlayers = isFfa
    ? [...(session.players || [])].sort((a, b) => (b.score || 0) - (a.score || 0))
    : [];
  const ffaWinner = sortedFfaPlayers[0];
  const winningTeam = isFfa
    ? (ffaWinner?.name || 'بطل التحدي')
    : (session.team_a_score >= session.team_b_score ? session.team_a_name : session.team_b_name);
  const isTie = isFfa
    ? (sortedFfaPlayers.length > 1 && sortedFfaPlayers[0]?.score === sortedFfaPlayers[1]?.score)
    : (session.team_a_score === session.team_b_score);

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
      {/* 1. Top Header Bar (Matching Couch Party & Big Screen Architecture) */}
      <header className="seenjeem-header-bar">
        {/* Right Corner: Logo + Couch Party TV Turn Indicator + Manual Turn Swap */}
        <div className="seenjeem-header-right">
          <img src={logoMain} alt="مين قدا" className="seenjeem-header-logo" />
          <div className={`tv-turn-indicator ${isFfa ? 'turn-ffa' : (session.current_turn === 'Team A' ? 'turn-team-a' : 'turn-team-b')}`}>
            <div className="tv-turn-meta">
              <span className="turn-title-label">
                {isFfa ? 'الدور لـ' : 'دور فريق'}
              </span>
              <strong className="turn-team-name-tv">
                {isFfa
                  ? ((session.players || []).find(p => p.id === session.current_turn)?.name || 'اللاعب')
                  : (session.current_turn === 'Team A' ? (session.team_a_name || 'الفريق الأول') : (session.team_b_name || 'الفريق الثاني'))
                }
              </strong>
            </div>
            <button
              type="button"
              className="btn-turn-swap btn-seenjeem-swap"
              onClick={switchTurn}
              title="تبديل الدور يدوياً"
              aria-label={isFfa ? "تبديل الدور للاعب التالي" : "تبديل الدور يدوياً بين الفريقين"}
            >
              <Shuffle size={14} />
            </button>
          </div>
        </div>

        {/* Center: Game Name "مين قدا" */}
        <div className="seenjeem-header-center">
          <h1 className="seenjeem-game-title">مين قدا</h1>
        </div>

        {/* Left Corner: Actions (Everyday actions + Calm dropdown menu for sensitive actions) */}
        <div className="seenjeem-header-left">
          <button
            type="button"
            className="seenjeem-nav-btn btn-fullscreen-toggle"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? 'تصغير الشاشة' : 'تكبير الشاشة بالعرض'}
            aria-label={isFullscreen ? 'تصغير الشاشة' : 'تكبير الشاشة لملء الشاشة بالعرض'}
          >
            {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
            <span>{isFullscreen ? 'تصغير' : 'ملء الشاشة'}</span>
          </button>
          {!isLocalSession(session?.id) && (
            <button
              type="button"
              className="seenjeem-nav-btn btn-share-session"
              onClick={handleShareSession}
              title="مشاركة رابط الجلسة للعب الجماعي أو المشاهدة"
              aria-label="مشاركة رابط الجلسة"
            >
              {copiedShareLink ? <Check size={16} color="#16a34a" /> : <Share2 size={16} />}
              <span>{copiedShareLink ? 'تم النسخ!' : 'مشاركة'}</span>
            </button>
          )}

          {/* Calm Dropdown Menu for Sensitive Actions */}
          <div className="game-menu-container" ref={gameMenuRef}>
            <button
              type="button"
              className={`seenjeem-nav-btn game-menu-trigger ${gameMenuOpen ? 'active' : ''}`}
              onClick={() => setGameMenuOpen(prev => !prev)}
              title="خيارات اللعبة والمباراة"
              aria-label="خيارات اللعبة والمباراة"
              aria-expanded={gameMenuOpen}
            >
              <MoreVertical size={18} />
              <span>خيارات</span>
            </button>

            {gameMenuOpen && (
              <div className="game-menu-dropdown" role="menu">
                <button
                  type="button"
                  className="dropdown-item"
                  role="menuitem"
                  onClick={() => {
                    setGameMenuOpen(false);
                    handleRequestBackToSetup();
                  }}
                >
                  <LayoutGrid size={16} />
                  <span>الرجوع لاختيار الفئات</span>
                </button>
                <button
                  type="button"
                  className="dropdown-item"
                  role="menuitem"
                  onClick={() => {
                    setGameMenuOpen(false);
                    handleEndGame();
                  }}
                >
                  <Trophy size={16} />
                  <span>إنهاء المباراة واحتساب النتيجة</span>
                </button>
                <div className="dropdown-divider" />
                <button
                  type="button"
                  className="dropdown-item item-danger"
                  role="menuitem"
                  onClick={() => {
                    setGameMenuOpen(false);
                    handleRequestExit();
                  }}
                >
                  <LogOut size={16} />
                  <span>الخروج للرئيسية</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Landscape Smart Hint Banner */}
      {showLandscapeHint && (
        <div className="landscape-mobile-hint-banner">
          <div className="hint-banner-text">
            <RotateCcw size={18} />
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
            عرض منصة التتويج
          </button>
        </div>
      )}

      {/* 2. Main Board Canvas (One unified white surface: "بلاطة وحدة") */}
      <main className="seenjeem-board-canvas">
        {loading ? (
          <div className="seenjeem-loading-state">
            جاري تجهيز لوحة الأسئلة السورية...
          </div>
        ) : boardError ? (
          <div
            className="seenjeem-board-error-card"
            style={{
              maxWidth: '560px',
              margin: '60px auto',
              background: '#ffffff',
              borderRadius: '24px',
              padding: '40px 32px',
              textAlign: 'center',
              boxShadow: '0 20px 40px -15px rgba(0, 0, 0, 0.08)',
              border: '2px solid #fee2e2'
            }}
          >
            <div
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                background: '#fef2f2',
                color: '#ef4444',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 20px'
              }}
            >
              <AlertTriangle size={36} />
            </div>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#1e293b', marginBottom: '10px' }}>
              {boardError.title}
            </h2>
            <p style={{ color: '#64748b', fontSize: '0.98rem', lineHeight: 1.6, marginBottom: '28px' }}>
              {boardError.message}
            </p>
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-start-game"
                onClick={fetchBoardQuestions}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '12px 24px',
                  fontSize: '0.95rem',
                  fontWeight: 800,
                  borderRadius: 'var(--radius-pill)',
                  cursor: 'pointer'
                }}
              >
                <RefreshCw size={18} />
                <span>إعادة المحاولة</span>
              </button>
              {onBackToSetup && (
                <button
                  type="button"
                  onClick={onBackToSetup}
                  style={{
                    background: '#f1f5f9',
                    color: '#475569',
                    border: '1.5px solid #cbd5e1',
                    borderRadius: 'var(--radius-pill)',
                    padding: '12px 20px',
                    fontWeight: 700,
                    fontSize: '0.95rem',
                    cursor: 'pointer'
                  }}
                >
                  الرجوع لاختيار الفئات
                </button>
              )}
              {onExitToHome && (
                <button
                  type="button"
                  onClick={onExitToHome}
                  style={{
                    background: 'transparent',
                    color: '#94a3b8',
                    border: 'none',
                    padding: '12px 16px',
                    fontWeight: 700,
                    fontSize: '0.95rem',
                    cursor: 'pointer'
                  }}
                >
                  الرئيسية
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Mobile Category Switcher (Visible on mobile screens < 768px) */}
            <div className="mobile-category-switcher" aria-label="شريط الفئات للجوال">
              <div className="mobile-category-tabs-bar" role="tablist">
                {boardColumns.map((col, idx) => {
                  const remaining = [...col.questionsA, ...col.questionsB].filter(q => !isQuestionUsed(q)).length;
                  const isSelected = idx === mobileActiveCategoryIndex;
                  return (
                    <button
                      key={col.category || idx}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      className={`mobile-category-tab ${isSelected ? 'active' : ''} ${remaining === 0 ? 'completed' : ''}`}
                      onClick={() => setMobileActiveCategoryIndex(idx)}
                    >
                      <span className="mobile-tab-name">{getCategoryShortName(col.category)}</span>
                      <span className="mobile-tab-counter" title={`${remaining} أسئلة متبقية`}>
                        {remaining}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="btn-mobile-view-toggle"
                onClick={() => setMobileViewMode(prev => prev === 'focus' ? 'grid' : 'focus')}
                title={mobileViewMode === 'focus' ? 'عرض كل الفئات في اللوح' : 'التركيز على الفئة الحالية'}
                aria-label={mobileViewMode === 'focus' ? 'عرض كل الفئات' : 'التركيز على الفئة المختارة'}
              >
                <Layers size={15} />
                <span>{mobileViewMode === 'focus' ? 'كل الفئات' : 'تركيز'}</span>
              </button>
            </div>

            <div className={`seenjeem-unified-grid ${isFfa ? 'ffa-grid' : ''} ${mobileViewMode === 'focus' ? 'mobile-focus-mode' : ''}`}>
              {boardColumns.map((col, idx) => (
                <div
                  key={idx}
                  className={`seenjeem-category-unit ${idx === mobileActiveCategoryIndex ? 'active-mobile-category' : ''}`}
                >
                {/* Right Side: Team A Questions (الفريق الأول - يمين) */}
                <div className="category-pills-col side-right">
                  {col.questionsA.map((q) => {
                    const used = isQuestionUsed(q);
                    const isTurn = isFfa ? true : (session.current_turn === 'Team A');
                    const locked = !isTurn && !used;
                    return (
                      <button
                        key={q.tileId || q.id}
                        type="button"
                        className={`seenjeem-pill ${used ? 'used' : ''} ${locked ? 'locked-turn' : ''}`}
                        disabled={used}
                        onClick={() => isTurn && handleTileClick(q, isFfa ? 'ffa' : 'Team A')}
                        title={used ? 'تمت الإجابة' : (locked ? (isFfa ? 'ليس دورك حالياً' : `ليس دور ${session.team_a_name} حالياً`) : (isFfa ? `${q.points} نقطة` : `${q.points} نقطة - ${session.team_a_name}`))}
                        aria-label={used ? `سؤال ${col.category} بقيمة ${q.points} نقطة - تمت الإجابة` : (locked ? (isFfa ? `سؤال ${col.category} بقيمة ${q.points} نقطة (مغلق)` : `سؤال ${col.category} بقيمة ${q.points} نقطة لـ ${session.team_a_name || 'الفريق الأول'} (مغلق، ليس دور الفريق)`) : (isFfa ? `سؤال ${col.category} بقيمة ${q.points} نقطة` : `سؤال ${col.category} بقيمة ${q.points} نقطة لـ ${session.team_a_name || 'الفريق الأول'}`))}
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
                    const isTurn = isFfa ? true : (session.current_turn === 'Team B');
                    const locked = !isTurn && !used;
                    return (
                      <button
                        key={q.tileId || q.id}
                        type="button"
                        className={`seenjeem-pill ${used ? 'used' : ''} ${locked ? 'locked-turn' : ''}`}
                        disabled={used}
                        onClick={() => isTurn && handleTileClick(q, isFfa ? 'ffa' : 'Team B')}
                        title={used ? 'تمت الإجابة' : (locked ? (isFfa ? 'ليس دورك حالياً' : `ليس دور ${session.team_b_name} حالياً`) : (isFfa ? `${q.points} نقطة` : `${q.points} نقطة - ${session.team_b_name}`))}
                        aria-label={used ? `سؤال ${col.category} بقيمة ${q.points} نقطة - تمت الإجابة` : (locked ? (isFfa ? `سؤال ${col.category} بقيمة ${q.points} نقطة (مغلق)` : `سؤال ${col.category} بقيمة ${q.points} نقطة لـ ${session.team_b_name || 'الفريق الثاني'} (مغلق، ليس دور الفريق)`) : (isFfa ? `سؤال ${col.category} بقيمة ${q.points} نقطة` : `سؤال ${col.category} بقيمة ${q.points} نقطة لـ ${session.team_b_name || 'الفريق الثاني'}`))}
                      >
                        <span className={used ? 'pill-used-val' : ''}>{q.points}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          </>
        )}
      </main>

      {/* 3. Bottom Teams HUD (Matching Image 3) or FFA HUD */}
      <footer className={`seenjeem-bottom-hud ${isFfa ? 'ffa-hud-mode' : ''}`}>
        {isFfa ? (
          <div className="ffa-bottom-players-hud">
            {(session.players || []).map((player, idx) => {
              const isTurn = session.current_turn === player.id;
              const playerCards = player.cards || [];
              const fallbackColors = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6'];
              const playerColor = player.color || fallbackColors[idx % fallbackColors.length];

              return (
                <div key={player.id} className={`ffa-bottom-player-card ${isTurn ? 'turn-active' : ''}`}>
                  <div className="team-capsule-box">
                    <div
                      className="team-capsule"
                      style={{
                        backgroundColor: playerColor,
                        boxShadow: isTurn ? `0 0 14px ${playerColor}` : '0 2px 6px rgba(0,0,0,0.15)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px'
                      }}
                    >
                      <span>{player.name}</span>
                      {session.pending_card_effects?.trap && session.pending_card_effects?.trap_target_id === player.id && (
                        <span
                          style={{
                            backgroundColor: 'rgba(0, 0, 0, 0.35)',
                            color: '#fef08a',
                            fontSize: '0.72rem',
                            padding: '1px 6px',
                            borderRadius: '8px',
                            fontWeight: 800,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                          title="مستهدف بفخ لهذا السؤال!"
                        >
                          <Bomb size={12} />
                          <span>مفخوخ</span>
                        </span>
                      )}
                    </div>
                    <div className="team-score-stepper">
                      <button
                        type="button"
                        className="stepper-circle-btn minus"
                        style={{ backgroundColor: playerColor, color: '#ffffff' }}
                        onClick={() => adjustFfaScore(player.id, -100)}
                        title="خصم 100 نقطة"
                        aria-label={`خصم 100 نقطة من ${player.name}`}
                      >
                        -
                      </button>
                      <span className="stepper-val tabular-nums" dir="ltr">{player.score ?? 0}</span>
                      <button
                        type="button"
                        className="stepper-circle-btn plus"
                        style={{ backgroundColor: playerColor, color: '#ffffff' }}
                        onClick={() => adjustFfaScore(player.id, 100)}
                        title="إضافة 100 نقطة"
                        aria-label={`إضافة 100 نقطة لـ ${player.name}`}
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="team-assists-box">
                    <div className="assists-badges-list">
                      {(() => {
                        const pendingCardsForPlayer = ['trap', 'double', 'shield', 'freeze'].filter(cId =>
                          isFfaCardPendingForPlayer(session, cId, player.id)
                        );
                        const initialCards = Array.isArray(player.initial_cards) && player.initial_cards.length > 0
                          ? player.initial_cards
                          : Array.from(new Set([...playerCards, ...pendingCardsForPlayer]));
                        const cardsToRender = Array.from(new Set([...initialCards, ...playerCards, ...pendingCardsForPlayer]));

                        return cardsToRender.map((cardKey, cIdx) => {
                          const cardMeta = allCardMeta[cardKey] || { id: cardKey, title: cardKey };
                          const isPending = isFfaCardPendingForPlayer(session, cardKey, player.id);
                          const isAvailable = playerCards.includes(cardKey);
                          const isUsed = !isPending && !isAvailable;

                          let tooltip = '';
                          if (isPending) {
                            const trapTargetPlayer = cardKey === 'trap'
                              ? (session.players || []).find(p => p.id === session.pending_card_effects?.trap_target_id)
                              : null;
                            tooltip = trapTargetPlayer
                              ? `فخ مفعّل ضد ${trapTargetPlayer.name} (اضغط للإلغاء)`
                              : `${cardMeta.title} - مفعّل حالياً (اضغط للإلغاء)`;
                          } else if (isAvailable) {
                            tooltip = `${cardMeta.title} - اضغط للتفعيل`;
                          } else {
                            tooltip = `${cardMeta.title} - تم استخدامها مسبقاً`;
                          }

                          return (
                            <button
                              key={`${cardKey}-${cIdx}`}
                              type="button"
                              className={`assist-badge-circle ${isPending ? 'active-pending' : (isAvailable ? 'available' : 'used')}`}
                              onClick={() => {
                                if (isUsed) {
                                  setBoardToast('تم استخدام هذه الوسيلة مسبقاً!');
                                  return;
                                }
                                if (isPending) {
                                  handleFfaCancelCard(cardKey, player.id);
                                  return;
                                }
                                handleFfaCardClick(cardMeta, player);
                              }}
                              title={tooltip}
                              aria-label={`${cardMeta.title} - ${player.name} - ${isPending ? 'مفعّلة (اضغط للإلغاء)' : (isAvailable ? 'متاحة' : 'مستخدمة')}`}
                              disabled={isUsed}
                            >
                              <TacticalCardIcon id={cardKey} size={20} />
                              {isPending && <span className="assist-pulse-dot" aria-hidden="true" />}
                              {isPending && <span className="cancel-badge-x" aria-hidden="true">✕</span>}
                            </button>
                          );
                        });
                      })()}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <>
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
                  <span className="stepper-val tabular-nums team-1-score" dir="ltr">{session.team_a_score ?? 0}</span>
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
                  <span className="stepper-val tabular-nums team-2-score" dir="ltr">{session.team_b_score ?? 0}</span>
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
          </>
        )}
      </footer>

      {/* Floating Active Effect Banner on GameBoard for FFA (when pre-question cards are active) */}
      {isFfa && !session.active_question && session.pending_card_effects && (session.pending_card_effects.double || session.pending_card_effects.shield || session.pending_card_effects.trap || session.pending_card_effects.freeze) && (
        <div className="board-active-effect-banner">
          <div className="banner-content">
            {session.pending_card_effects.double && (
              <span className="effect-tag double" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Flame size={14} />
                <span>دبل النقاط مفعّل</span>
                <button
                  type="button"
                  className="btn-cancel-pending-effect"
                  onClick={() => handleFfaCancelCard('double', session.pending_card_effects.double_activator_id || session.current_turn)}
                  title="إلغاء تفعيل دبل النقاط"
                >
                  إلغاء ✕
                </button>
              </span>
            )}
            {session.pending_card_effects.shield && (
              <span className="effect-tag shield" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Shield size={14} />
                <span>درع الحماية مفعّل</span>
                <button
                  type="button"
                  className="btn-cancel-pending-effect"
                  onClick={() => handleFfaCancelCard('shield', session.pending_card_effects.shield_activator_id || session.current_turn)}
                  title="إلغاء تفعيل درع الحماية"
                >
                  إلغاء ✕
                </button>
              </span>
            )}
            {session.pending_card_effects.freeze && (
              <span className="effect-tag freeze" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Snowflake size={14} />
                <span>تجميد الخصم مفعّل</span>
                <button
                  type="button"
                  className="btn-cancel-pending-effect"
                  onClick={() => handleFfaCancelCard('freeze', session.pending_card_effects.freeze_activator_id || session.current_turn)}
                  title="إلغاء تفعيل تجميد الخصم"
                >
                  إلغاء ✕
                </button>
              </span>
            )}
            {session.pending_card_effects.trap && (
              <span className="effect-tag trap" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Bomb size={14} />
                <span>
                  فخ منصوب {session.pending_card_effects.trap_target_id ? `ضد ${(session.players || []).find(p => p.id === session.pending_card_effects.trap_target_id)?.name || 'الخصم'}` : ''}
                </span>
                <button
                  type="button"
                  className="btn-cancel-pending-effect"
                  onClick={() => handleFfaCancelCard('trap', session.pending_card_effects.trap_placer_id)}
                  title="إلغاء تفعيل الفخ"
                >
                  إلغاء ✕
                </button>
              </span>
            )}
          </div>
        </div>
      )}

      {/* Floating Active Effect Banner on GameBoard for Team Mode (when pre-question cards are active) */}
      {!isFfa && (boardPendingEffects.double || boardPendingEffects.shield || boardPendingEffects.trap || boardPendingEffects.freeze) && (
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
      {(() => {
        const currentActiveQuestion = isFfa ? (session?.active_question || activeQuestion) : activeQuestion;
        if (!currentActiveQuestion) return null;

        return (
          <QuestionModal
            question={currentActiveQuestion}
            session={session}
            setSession={setSession}
            teamACardsList={teamACardsList}
            teamBCardsList={teamBCardsList}
            onClose={(closeReason) => {
              const isCommitted = Boolean(
                closeReason &&
                typeof closeReason === 'object' &&
                closeReason.committed === true &&
                !('nativeEvent' in closeReason)
              );
              const isRevealed = Boolean(
                closeReason?.showAnswer ||
                currentActiveQuestion?.show_answer ||
                session?.active_question?.show_answer
              );
              const isResolved = Boolean(
                currentActiveQuestion?.resolved ||
                session?.active_question?.resolved
              );
              const wasRevealedAndBurned = !isCommitted && isRevealed && !isResolved;

              setActiveQuestion(null);

              if (isFfa) {
                if (!isCommitted) {
                  setSession(prev => cancelFfaActiveQuestion(prev));
                  if (wasRevealedAndBurned) {
                    setBoardToast('تم حرق السؤال بعد كشف إجابته دون احتساب أي نقاط، وانتقل الدور للاعب التالي.');
                  }
                }
              } else {
                // Team Mode: Enforce burn after reveal & refund before reveal
                if (!isCommitted) {
                  if (wasRevealedAndBurned) {
                    // Burn question permanently to block cheating after answer reveal
                    const answeredTileId = currentActiveQuestion?.tileId;
                    const qId = currentActiveQuestion?.id;
                    const idsToAdd = Array.from(new Set([
                      qId,
                      currentActiveQuestion?.originalDbId,
                      currentActiveQuestion?.originalQuestionId
                    ].filter(Boolean)));

                    const prevUsed = session?.used_questions || [];
                    const prevUsedTiles = session?.used_tiles || [];
                    const newUsed = Array.from(new Set([...prevUsed, ...idsToAdd]));
                    const newUsedTiles = answeredTileId
                      ? Array.from(new Set([...prevUsedTiles, answeredTileId]))
                      : prevUsedTiles;
                    const nextTurn = getNextTurn(session?.current_turn);

                    const updatePayload = {
                      used_questions: newUsed,
                      used_tiles: newUsedTiles,
                      current_turn: nextTurn
                    };

                    setSession(prev => ({ ...prev, ...updatePayload }));
                    updateGameSession(session?.id, updatePayload);
                    setBoardToast('تم حرق السؤال بعد كشف إجابته دون احتساب أي نقاط، وانتقل الدور للفريق التالي.');
                  } else {
                    // Closed before reveal: refund pending staged assistance cards
                    if (
                      currentActiveQuestion?.appliedDouble ||
                      currentActiveQuestion?.appliedShield ||
                      currentActiveQuestion?.appliedFreeze ||
                      currentActiveQuestion?.appliedTrap
                    ) {
                      setSession(prev => {
                        let cardsA = [...(prev.team_a_cards || [])];
                        let cardsB = [...(prev.team_b_cards || [])];
                        const isTeamA = currentActiveQuestion.teamSide === 'Team A';

                        if (currentActiveQuestion.appliedDouble) {
                          if (isTeamA) cardsA.push('double'); else cardsB.push('double');
                        }
                        if (currentActiveQuestion.appliedShield) {
                          if (isTeamA) cardsA.push('shield'); else cardsB.push('shield');
                        }
                        if (currentActiveQuestion.appliedFreeze) {
                          if (isTeamA) cardsA.push('freeze'); else cardsB.push('freeze');
                        }
                        if (currentActiveQuestion.appliedTrap) {
                          if (isTeamA) cardsB.push('trap'); else cardsA.push('trap');
                        }

                        cardsA = Array.from(new Set(cardsA));
                        cardsB = Array.from(new Set(cardsB));

                        const updatePayload = { team_a_cards: cardsA, team_b_cards: cardsB };
                        updateGameSession(prev?.id, updatePayload);
                        return { ...prev, ...updatePayload };
                      });
                      setBoardToast('تمت استعادة وسائل المساعدة المعلقة بنجاح.');
                    }
                  }
                }
              }
            }}
          onAnswer={handleAnswerResult}
          onUseCard={handleUseCard}
          onSwapQuestion={handleSwapQuestion}
          onEndGame={handleEndGame}
          onBackToSetup={handleRequestBackToSetup}
          onExitToHome={handleRequestExit}
          switchTurn={switchTurn}
        />
      );
    })()}

      {/* Victory Celebration Modal */}
      {showVictory && (
        <div className="modal-overlay">
          <div className="modal-content victory-celebration-card" style={{ textAlign: 'center', maxWidth: '600px', padding: '44px 32px' }}>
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

            {isFfa ? (
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                background: '#f8fafc',
                padding: '18px',
                borderRadius: 'var(--radius-lg)',
                marginBottom: '28px',
                border: '1px solid var(--border-color)'
              }}>
                {sortedFfaPlayers.map((p, idx) => (
                  <div key={p.id} style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 16px',
                    borderRadius: '12px',
                    background: idx === 0 ? 'linear-gradient(90deg, #fef3c7, #fff)' : '#fff',
                    border: idx === 0 ? '1.5px solid #f59e0b' : '1px solid #e2e8f0'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span style={{
                        width: '28px',
                        height: '28px',
                        borderRadius: '50%',
                        background: idx === 0 ? '#f59e0b' : '#64748b',
                        color: '#fff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 800,
                        fontSize: '0.85rem'
                      }}>
                        {idx === 0 ? <Trophy size={14} /> : idx + 1}
                      </span>
                      <span style={{ fontWeight: 800, fontSize: '1.05rem', color: p.color || 'var(--text-primary)' }}>
                        {p.name}
                      </span>
                    </div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 900, direction: 'ltr', unicodeBidi: 'isolate', color: idx === 0 ? '#b45309' : 'var(--text-primary)' }}>
                      {p.score ?? 0}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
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
                  <div className="tabular-nums" style={{ fontSize: '3rem', fontWeight: 900, color: '#dc2626', direction: 'ltr', unicodeBidi: 'isolate' }}>{session.team_a_score ?? 0}</div>
                </div>
                <div style={{ borderLeft: '2px solid var(--border-color)' }} />
                <div>
                  <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#b45309' }}>{session.team_b_name}</div>
                  <div className="tabular-nums" style={{ fontSize: '3rem', fontWeight: 900, color: '#b45309', direction: 'ltr', unicodeBidi: 'isolate' }}>{session.team_b_score ?? 0}</div>
                </div>
              </div>
            )}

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

      {/* FFA Trap Target Selection Modal */}
      {trapTargetModal && (
        <div
          className="confirm-dialog-overlay"
          style={{ zIndex: 99999 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="trap-target-modal-title"
          onClick={handleCancelTrapTarget}
        >
          <div
            className="confirm-dialog-card"
            style={{ maxWidth: '440px', padding: '28px 24px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="confirm-dialog-close"
              onClick={handleCancelTrapTarget}
              aria-label="إغلاق النافذة"
            >
              <X size={18} />
            </button>

            <div className="confirm-dialog-icon-wrapper" style={{ backgroundColor: 'rgba(239, 68, 68, 0.12)' }}>
              <Bomb size={36} style={{ color: '#ef4444' }} />
            </div>

            <h3 id="trap-target-modal-title" className="confirm-dialog-title" style={{ fontSize: '1.35rem', marginBottom: '4px' }}>
              نصب فخ تكتيكي
            </h3>

            <p className="confirm-dialog-message" style={{ marginBottom: '16px', fontSize: '0.92rem' }}>
              الناصب للفخ: <strong>{trapTargetModal.placer?.name}</strong>. اختر اللاعب المراد الإيقاع به وتفخيخه لهذا السؤال:
            </p>

            {/* Grid of eligible players */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '8px', marginBottom: '20px' }}>
              {(session.players || [])
                .filter(p => p.id !== trapTargetModal.placer?.id)
                .map((p) => {
                  const isSelected = selectedTrapTargetId === p.id;
                  const isTurn = p.id === session.current_turn;
                  const color = p.color || '#ef4444';
                  return (
                    <button
                      key={p.id}
                      type="button"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '12px 16px',
                        borderRadius: '12px',
                        border: isSelected ? `2px solid ${color}` : '1.5px solid #cbd5e1',
                        backgroundColor: isSelected ? `${color}18` : '#ffffff',
                        boxShadow: isSelected ? `0 0 0 2px ${color}40, 0 2px 8px ${color}25` : 'none',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        textAlign: 'right'
                      }}
                      onClick={() => setSelectedTrapTargetId(p.id)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div
                          style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '50%',
                            backgroundColor: color,
                            color: '#fff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 800,
                            fontSize: '0.9rem'
                          }}
                        >
                          {p.name.charAt(0)}
                        </div>
                        <div>
                          <strong style={{ display: 'block', fontSize: '1rem', color: 'var(--text-primary)' }}>
                            {p.name}
                          </strong>
                          <span style={{ fontSize: '0.78rem', color: isTurn ? '#b45309' : '#64748b' }}>
                            {isTurn ? 'صاحب الدور الحالي' : 'لاعب منافس'}
                          </span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {isSelected ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#dc2626', fontWeight: 800, fontSize: '0.85rem' }}>
                            <CheckCircle2 size={18} />
                            <span>محدد</span>
                          </span>
                        ) : (
                          <span style={{ fontSize: '0.82rem', color: '#94a3b8' }}>انقر للاختيار</span>
                        )}
                      </div>
                    </button>
                  );
                })}
            </div>

            {/* Modal Actions */}
            <div className="confirm-dialog-actions">
              <button
                type="button"
                className="confirm-btn-primary danger"
                disabled={!selectedTrapTargetId}
                style={{
                  opacity: selectedTrapTargetId ? 1 : 0.45,
                  cursor: selectedTrapTargetId ? 'pointer' : 'not-allowed'
                }}
                onClick={handleConfirmTrapTarget}
              >
                <Bomb size={16} />
                <span>تأكيد نصب الفخ</span>
              </button>

              <button
                type="button"
                className="confirm-btn-secondary"
                onClick={handleCancelTrapTarget}
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default GameBoard;
