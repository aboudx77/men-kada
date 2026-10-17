import React, { useState } from 'react';
import { Shuffle, Check, ArrowRight, ArrowLeft, Lock, Search, Dices, ListOrdered, AlertCircle } from 'lucide-react';
import { ALL_CATEGORIES, TACTICAL_CARDS } from '../data/categories';
import CategoryIllustration from './CategoryIllustration';
import TacticalCardIcon from './TacticalCardIcon';

function SetupPage({ onStartGame, onBack }) {
  const allCategories = ALL_CATEGORIES;
  const availableCards = TACTICAL_CARDS;
  const [activeTooltipId, setActiveTooltipId] = useState(null);

  // States
  const [selectedCategories, setSelectedCategories] = useState(
    allCategories.filter(c => !c.locked).map(c => c.id)
  );
  const [activeFilter, setActiveFilter] = useState('الكل');
  const [searchQuery, setSearchQuery] = useState('');

  const [gameName, setGameName] = useState('سهرة التحدي السوري');
  const [teamAName, setTeamAName] = useState('فريق قاسيون');
  const [teamBName, setTeamBName] = useState('فريق بردى');

  // Cards selected for each team (defaults to 3 each)
  const [teamACards, setTeamACards] = useState(['double', 'shield', 'steal']);
  const [teamBCards, setTeamBCards] = useState(['double', 'trap', 'expert']);

  // FFA Mode States
  const [gameMode, setGameMode] = useState('teams'); // 'teams' | 'ffa'
  const [ffaPlayerCount, setFfaPlayerCount] = useState(3); // 3 | 4
  const [ffaPlayers, setFfaPlayers] = useState([
    { id: 'player_1', name: 'لاعب 1', cards: ['double', 'shield', 'steal'], color: '#8b5cf6' },
    { id: 'player_2', name: 'لاعب 2', cards: ['double', 'trap', 'expert'], color: '#10b981' },
    { id: 'player_3', name: 'لاعب 3', cards: ['swap', 'ai', 'double'], color: '#f59e0b' },
    { id: 'player_4', name: 'لاعب 4', cards: ['freeze', 'steal', 'shield'], color: '#f43f5e' }
  ]);
  const [firstPlayerSelectionMethod, setFirstPlayerSelectionMethod] = useState(null);
  const [starterPlayerId, setStarterPlayerId] = useState(null);

  // Validation & UX Feedback States
  const [categoryError, setCategoryError] = useState(null);
  const [teamCardError, setTeamCardError] = useState(null); // { team: 'A' | 'B', message: string } | null
  const [ffaCardError, setFfaCardError] = useState(null); // { playerIndex: number, message: string } | null
  const [invalidPlayerIndices, setInvalidPlayerIndices] = useState([]); // number[]
  const [missingStarterSelection, setMissingStarterSelection] = useState(false);
  const [emptyTeamCardSide, setEmptyTeamCardSide] = useState(null); // 'A' | 'B' | 'both' | null
  const [formError, setFormError] = useState(null); // string | null

  const toggleCategory = (cat) => {
    if (cat.locked) {
      setCategoryError('هذه الفئة قيد الإعداد والتجهيز وستتوفر قريباً! ✨');
      return;
    }
    const catId = cat.id;
    if (selectedCategories.includes(catId)) {
      if (selectedCategories.length <= 1) {
        setCategoryError('يجب الإبقاء على فئة واحدة على الأقل للمباراة!');
        return;
      }
      setCategoryError(null);
      setFormError(null);
      setSelectedCategories(selectedCategories.filter(id => id !== catId));
    } else {
      if (selectedCategories.length >= 6) {
        setCategoryError('الحد الأقصى هو ٦ فئات للمباراة!');
        return;
      }
      setCategoryError(null);
      setFormError(null);
      setSelectedCategories([...selectedCategories, catId]);
    }
  };

  const selectRandomCategories = () => {
    setCategoryError(null);
    setFormError(null);
    const playable = allCategories.filter(c => !c.locked);
    const shuffled = [...playable].sort(() => 0.5 - Math.random());
    setSelectedCategories(shuffled.slice(0, 6).map(c => c.id));
  };

  const toggleTeamACard = (cardId) => {
    if (teamACards.includes(cardId)) {
      if (teamCardError?.team === 'A') setTeamCardError(null);
      setTeamACards(teamACards.filter(c => c !== cardId));
    } else {
      if (teamACards.length >= 3) {
        setTeamCardError({ team: 'A', message: 'الحد الأقصى هو ٣ وسائل مساعدة لكل فريق!' });
        return;
      }
      if (teamCardError?.team === 'A') setTeamCardError(null);
      if (emptyTeamCardSide === 'A' || emptyTeamCardSide === 'both') {
        setEmptyTeamCardSide(emptyTeamCardSide === 'both' ? 'B' : null);
        if (teamBCards.length > 0) setFormError(null);
      }
      setTeamACards([...teamACards, cardId]);
    }
  };

  const toggleTeamBCard = (cardId) => {
    if (teamBCards.includes(cardId)) {
      if (teamCardError?.team === 'B') setTeamCardError(null);
      setTeamBCards(teamBCards.filter(c => c !== cardId));
    } else {
      if (teamBCards.length >= 3) {
        setTeamCardError({ team: 'B', message: 'الحد الأقصى هو ٣ وسائل مساعدة لكل فريق!' });
        return;
      }
      if (teamCardError?.team === 'B') setTeamCardError(null);
      if (emptyTeamCardSide === 'B' || emptyTeamCardSide === 'both') {
        setEmptyTeamCardSide(emptyTeamCardSide === 'both' ? 'A' : null);
        if (teamACards.length > 0) setFormError(null);
      }
      setTeamBCards([...teamBCards, cardId]);
    }
  };

  const toggleFfaPlayerCard = (playerIndex, cardId) => {
    setFfaPlayers(prev => prev.map((p, idx) => {
      if (idx !== playerIndex) return p;
      const currentCards = p.cards || [];
      if (currentCards.includes(cardId)) {
        if (ffaCardError?.playerIndex === playerIndex) setFfaCardError(null);
        return { ...p, cards: currentCards.filter(c => c !== cardId) };
      }
      if (currentCards.length >= 3) {
        setFfaCardError({ playerIndex, message: 'الحد الأقصى هو ٣ وسائل مساعدة لكل لاعب!' });
        return p;
      }
      if (ffaCardError?.playerIndex === playerIndex) setFfaCardError(null);
      setFormError(null);
      return { ...p, cards: [...currentCards, cardId] };
    }));
  };

  const handleFfaPlayerNameChange = (playerIndex, newName) => {
    if (invalidPlayerIndices.includes(playerIndex)) {
      const updated = invalidPlayerIndices.filter(i => i !== playerIndex);
      setInvalidPlayerIndices(updated);
      if (updated.length === 0 && formError === 'يرجى إدخال اسم لكل لاعب!') {
        setFormError(null);
      }
    }
    setFfaPlayers(prev => prev.map((p, idx) => idx === playerIndex ? { ...p, name: newName } : p));
  };

  const handleSelectFirstPlayerRandom = () => {
    const active = ffaPlayers.slice(0, ffaPlayerCount);
    const randomIndex = Math.floor(Math.random() * active.length);
    const picked = active[randomIndex];
    setFirstPlayerSelectionMethod('random');
    setStarterPlayerId(picked.id);
    setMissingStarterSelection(false);
    if (formError?.includes('طريقة اختيار اللاعب الأول')) setFormError(null);
  };

  const handleSelectFirstPlayerOrder = () => {
    const active = ffaPlayers.slice(0, ffaPlayerCount);
    setFirstPlayerSelectionMethod('order');
    setStarterPlayerId(active[0]?.id);
    setMissingStarterSelection(false);
    if (formError?.includes('طريقة اختيار اللاعب الأول')) setFormError(null);
  };

  const handleStart = (e) => {
    e.preventDefault();
    if (selectedCategories.length === 0) {
      setCategoryError('يرجى اختيار فئة واحدة على الأقل للمباراة');
      setFormError('يرجى اختيار فئة واحدة على الأقل قبل بدء المباراة');
      return;
    }
    if (gameMode === 'ffa') {
      const activePlayers = ffaPlayers.slice(0, ffaPlayerCount);
      const emptyNameIndices = [];
      activePlayers.forEach((p, idx) => {
        if (!p.name.trim()) emptyNameIndices.push(idx);
      });
      if (emptyNameIndices.length > 0) {
        setInvalidPlayerIndices(emptyNameIndices);
        setFormError('يرجى إدخال اسم لكل لاعب!');
        return;
      }
      for (let idx = 0; idx < activePlayers.length; idx++) {
        const p = activePlayers[idx];
        if (!p.cards || p.cards.length === 0) {
          setFfaCardError({ playerIndex: idx, message: `يرجى اختيار كارت واحد على الأقل لـ ${p.name}` });
          setFormError(`يرجى اختيار كارت واحد على الأقل لـ ${p.name}`);
          return;
        }
      }
      if (!firstPlayerSelectionMethod || !starterPlayerId) {
        setMissingStarterSelection(true);
        setFormError('يرجى تحديد طريقة اختيار اللاعب الأول (القرعة العشوائية أو حسب الترتيب) قبل بدء اللعبة!');
        return;
      }
      // Valid FFA submission
      setFormError(null);
      onStartGame({
        gameMode: 'ffa',
        players: activePlayers.map(p => ({
          id: p.id,
          name: p.name.trim(),
          score: 0,
          cards: [...p.cards]
        })),
        firstPlayerSelectionMethod,
        starterPlayerId,
        selectedCategories,
        gameName
      });
      return;
    }

    // Legacy Team Mode
    if (teamACards.length === 0 || teamBCards.length === 0) {
      const emptySide = (teamACards.length === 0 && teamBCards.length === 0) ? 'both' : (teamACards.length === 0 ? 'A' : 'B');
      setEmptyTeamCardSide(emptySide);
      setFormError('يرجى اختيار كارت واحد على الأقل لكل فريق');
      return;
    }
    // Valid Team submission
    setFormError(null);
    onStartGame(teamAName, teamBName, teamACards, teamBCards, selectedCategories, gameName);
  };

  const filteredCategories = allCategories.filter(cat => {
    const matchesFilter = activeFilter === 'الكل' || cat.tag === activeFilter;
    const matchesSearch = cat.title.includes(searchQuery) || cat.desc.includes(searchQuery);
    return matchesFilter && matchesSearch;
  });

  return (
    <div>
      {/* Top Banner (Seen Jeem compact curved banner) */}
      <section className="hero-banner" style={{ padding: '40px 20px 60px' }}>
        <div className="hero-stars" style={{ fontSize: '1.6rem' }}>★ ★ ★</div>
        <h1 className="hero-logo-text" style={{ fontSize: '3.2rem' }}>إنشاء مباراة جديدة</h1>
        <p className="hero-tagline" style={{ fontSize: '1.4rem' }}>
          لعبة جماعية تفاعلية نختبر فيها معرفتكم وثقافتكم السورية
        </p>
        <p className="hero-subtext" style={{ marginBottom: '10px' }}>
          اختر الفئات الـ ٦ المناسبة وحدد أسماء الفريقين ووسائل المساعدة
        </p>

        {/* Back button */}
        <button
          onClick={onBack}
          style={{
            background: 'rgba(255, 255, 255, 0.2)',
            color: 'white',
            border: 'none',
            padding: '8px 20px',
            borderRadius: 'var(--radius-pill)',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px'
          }}
        >
          <ArrowRight size={18} />
          الرجوع للرئيسية
        </button>
      </section>

      <main className="main-wrapper" style={{ marginTop: '40px' }}>
        {/* Step 1: Category Picker */}
        <div className="section-header">
          <h2 className="section-title">اختر الفئات</h2>
          <p className="section-subtitle">
            تم اختيار ({selectedCategories.length} / ٦) فئات للمباراة
          </p>
          {categoryError && (
            <div
              role="alert"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                background: '#fef2f2',
                border: '1.5px solid #f87171',
                color: '#991b1b',
                borderRadius: '999px',
                padding: '6px 18px',
                marginTop: '10px',
                fontSize: '0.92rem',
                fontWeight: 700,
                boxShadow: '0 2px 8px rgba(239, 68, 68, 0.12)'
              }}
            >
              <AlertCircle size={16} />
              <span>{categoryError}</span>
            </div>
          )}
        </div>

        {/* Toolbar */}
        <div className="category-toolbar">
          <button className="random-btn" onClick={selectRandomCategories}>
            <Shuffle size={18} />
            <span>اختر فئات عشوائية</span>
          </button>

          <div className="filter-pills">
            {['الكل', 'شخصيات', 'أمثال', 'دراما', 'جغرافيا', 'مطبخ', 'سبيستون', 'رياضة', 'طرب', 'تراث', 'تاريخ'].map((filter) => (
              <button
                key={filter}
                className={`filter-btn ${activeFilter === filter ? 'active' : ''}`}
                onClick={() => setActiveFilter(filter)}
              >
                {filter}
              </button>
            ))}
          </div>

          <div style={{ minWidth: '220px', position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search size={16} style={{ position: 'absolute', right: '14px', color: '#94a3b8', pointerEvents: 'none' }} />
            <input
              type="text"
              placeholder="ابحث عن فئة..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 36px 8px 16px',
                borderRadius: 'var(--radius-pill)',
                border: '1px solid var(--border-color)',
                fontFamily: 'inherit',
                fontSize: '0.95rem'
              }}
            />
          </div>
        </div>

        {/* Categories Grid */}
        <div className="categories-grid">
          {filteredCategories.map((cat) => {
            const isSelected = selectedCategories.includes(cat.id);
            const isLocked = !!cat.locked;
            return (
              <div
                key={cat.id}
                className={`category-card ${isSelected && !isLocked ? 'selected' : ''} ${isLocked ? 'locked-category' : ''}`}
                role={isLocked ? undefined : 'checkbox'}
                aria-checked={isSelected}
                tabIndex={isLocked ? -1 : 0}
                aria-label={isLocked ? `${cat.title} - غير متاحة` : `${cat.title} - ${isSelected ? 'محددة للمباراة' : 'غير محددة'}`}
                onKeyDown={(e) => {
                  if (!isLocked && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    toggleCategory(cat);
                  }
                }}
                onClick={() => {
                  if (isLocked) return; // لا تفعل شيئاً للفئات المقفلة
                  toggleCategory(cat);
                }}
              >
                {/* Seen Jeem Circular Info Button - فقط للفئات المتاحة */}
                {!isLocked && (
                  <button
                    type="button"
                    className="category-info-btn"
                    title="معلومات عن الفئة"
                    aria-label={`معلومات عن فئة ${cat.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveTooltipId(prev => prev === cat.id ? null : cat.id);
                    }}
                  >
                    i
                  </button>
                )}

                {/* Seen Jeem Selection Badge */}
                {isSelected && !isLocked && (
                  <div className="category-select-badge">
                    <Check size={18} />
                  </div>
                )}

                {/* Seen Jeem Dark Tooltip Popover */}
                {activeTooltipId === cat.id && (
                  <div
                    className="category-tooltip-popover"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {cat.tooltip || cat.desc}
                  </div>
                )}

                {/* Seen Jeem Card Body */}
                <div className="category-card-inner">
                  {isLocked && (
                    <div className="locked-overlay">
                      <div className="locked-badge">
                        <Lock size={12} strokeWidth={2.5} />
                        <span>قريباً</span>
                      </div>
                    </div>
                  )}
                  <div className="category-card-art">
                    <CategoryIllustration id={cat.id} title={cat.title} />
                  </div>
                  <div className="category-card-footer">
                    {cat.title}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Step 2: Game Mode & Team/Player Setup */}
        <div className="setup-container">
          <div className="section-header" style={{ marginBottom: '24px' }}>
            <h2 className="section-title">
              {gameMode === 'ffa' ? 'إعداد التحدي الفردي (Free-for-All)' : 'حدد معلومات الفرق'}
            </h2>
            <p className="section-subtitle">
              {gameMode === 'ffa'
                ? 'تنافس فردي مباشر بين ۳ إلى ٤ لاعبين، اختر وسائل المساعدة والأسماء لكل لاعب'
                : 'أدخل أسماء الفرق واختر ٣ وسائل مساعدة استراتيجية لكل فريق'}
            </p>
          </div>

          {/* Mode Switcher */}
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '32px', gap: '14px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                setGameMode('teams');
                setFormError(null);
                setTeamCardError(null);
                setFfaCardError(null);
                setInvalidPlayerIndices([]);
                setMissingStarterSelection(false);
                setEmptyTeamCardSide(null);
              }}
              style={{
                padding: '10px 24px',
                borderRadius: '999px',
                border: '2px solid',
                borderColor: gameMode === 'teams' ? 'var(--syrian-green, #007a3d)' : '#cbd5e1',
                background: gameMode === 'teams' ? 'var(--syrian-green, #007a3d)' : '#ffffff',
                color: gameMode === 'teams' ? '#ffffff' : '#475569',
                fontWeight: 800,
                cursor: 'pointer',
                fontSize: '1rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                boxShadow: gameMode === 'teams' ? '0 4px 14px rgba(0, 122, 61, 0.25)' : 'none'
              }}
            >
              <span>👥 نمط الفرق (فريقين)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setGameMode('ffa');
                setFormError(null);
                setTeamCardError(null);
                setFfaCardError(null);
                setInvalidPlayerIndices([]);
                setMissingStarterSelection(false);
                setEmptyTeamCardSide(null);
              }}
              style={{
                padding: '10px 24px',
                borderRadius: '999px',
                border: '2px solid',
                borderColor: gameMode === 'ffa' ? '#8b5cf6' : '#cbd5e1',
                background: gameMode === 'ffa' ? '#8b5cf6' : '#ffffff',
                color: gameMode === 'ffa' ? '#ffffff' : '#475569',
                fontWeight: 800,
                cursor: 'pointer',
                fontSize: '1rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                boxShadow: gameMode === 'ffa' ? '0 4px 14px rgba(139, 92, 246, 0.25)' : 'none'
              }}
            >
              <span>🎯 نمط فردي (Free-for-All)</span>
            </button>
          </div>

          <form onSubmit={handleStart}>
            {/* Game Name input */}
            <div className="game-name-box">
              <label style={{ display: 'block', textAlign: 'center', fontWeight: 800, marginBottom: '8px', color: 'var(--text-secondary)' }}>
                اسم اللعبة / السهرة
              </label>
              <input
                type="text"
                className="pill-input"
                placeholder="اسم اللعبة"
                value={gameName}
                onChange={(e) => setGameName(e.target.value)}
                required
              />
            </div>

            {gameMode === 'ffa' ? (
              /* FFA Mode Player Setup */
              <div>
                {/* Player Count Toggle */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', marginBottom: '28px' }}>
                  <span style={{ fontWeight: 800, color: 'var(--text-secondary)' }}>عدد اللاعبين:</span>
                  {[3, 4].map(count => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => {
                        setFfaPlayerCount(count);
                        setFormError(null);
                        setFfaCardError(null);
                        setInvalidPlayerIndices([]);
                      }}
                      style={{
                        padding: '6px 20px',
                        borderRadius: '999px',
                        border: '2px solid',
                        borderColor: ffaPlayerCount === count ? '#8b5cf6' : '#cbd5e1',
                        background: ffaPlayerCount === count ? '#8b5cf6' : '#ffffff',
                        color: ffaPlayerCount === count ? '#ffffff' : '#475569',
                        fontWeight: 800,
                        cursor: 'pointer',
                        fontSize: '0.95rem'
                      }}
                    >
                      {count} لاعبين
                    </button>
                  ))}
                </div>

                {/* FFA Players Grid */}
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                  gap: '20px',
                  marginBottom: '32px'
                }}>
                  {ffaPlayers.slice(0, ffaPlayerCount).map((player, pIdx) => (
                    <div key={player.id} className="team-setup-card" style={{ borderColor: `${player.color}40`, borderTopWidth: '4px', borderTopColor: player.color }}>
                      <div className="team-setup-header">
                        <span className="team-setup-title" style={{ color: player.color }}>
                          {`اللاعب ${pIdx + 1}`}
                        </span>
                        <span style={{ fontSize: '0.85rem', color: player.color, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: player.color, display: 'inline-block' }} aria-hidden="true" />
                          <span>شارة فردية</span>
                        </span>
                      </div>

                      <div style={{ marginBottom: '18px' }}>
                        <input
                          type="text"
                          className="pill-input"
                          value={player.name}
                          onChange={(e) => handleFfaPlayerNameChange(pIdx, e.target.value)}
                          placeholder={`اسم اللاعب ${pIdx + 1}`}
                          style={invalidPlayerIndices.includes(pIdx) ? { borderColor: '#ef4444', background: '#fef2f2' } : {}}
                          required
                        />
                        {invalidPlayerIndices.includes(pIdx) && (
                          <div style={{ color: '#dc2626', fontSize: '0.82rem', fontWeight: 700, marginTop: '6px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <AlertCircle size={14} />
                            <span>يرجى إدخال اسم للاعب</span>
                          </div>
                        )}
                      </div>

                      <div>
                        <div className="tactical-cards-title">
                          <span>اختر وسائل المساعدة:</span>
                          <span style={{ color: player.color }}>({(player.cards || []).length} / ٣)</span>
                        </div>

                        {ffaCardError?.playerIndex === pIdx && (
                          <div
                            role="alert"
                            style={{
                              color: '#dc2626',
                              background: '#fef2f2',
                              border: '1px solid #fca5a5',
                              borderRadius: '8px',
                              padding: '4px 10px',
                              fontSize: '0.82rem',
                              fontWeight: 700,
                              marginBottom: '8px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px'
                            }}
                          >
                            <AlertCircle size={14} />
                            <span>{ffaCardError.message}</span>
                          </div>
                        )}

                        <div className="tactical-cards-row">
                          {availableCards.map(c => {
                            const isPicked = (player.cards || []).includes(c.id);
                            return (
                              <div
                                key={c.id}
                                className={`tactical-card-pill ${isPicked ? 'selected' : ''}`}
                                role="checkbox"
                                aria-checked={isPicked}
                                tabIndex={0}
                                aria-label={`${c.name} - ${c.desc} - ${isPicked ? 'مختارة' : 'غير مختارة'}`}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    toggleFfaPlayerCard(pIdx, c.id);
                                  }
                                }}
                                onClick={() => toggleFfaPlayerCard(pIdx, c.id)}
                                title={c.desc}
                              >
                                <span className="card-icon"><TacticalCardIcon id={c.id} size={22} /></span>
                                <span className="card-name">{c.name}</span>
                                {isPicked && <span style={{ fontSize: '0.7rem', color: player.color, fontWeight: 800 }}>✓</span>}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Step 2.5: First Player Selection */}
                <div className="ffa-starter-selection-section" style={{
                  background: missingStarterSelection ? '#fff5f5' : '#f8fafc',
                  border: missingStarterSelection ? '2px solid #ef4444' : '2px dashed #cbd5e1',
                  borderRadius: '20px',
                  padding: '24px',
                  marginBottom: '32px',
                  textAlign: 'center',
                  boxShadow: missingStarterSelection ? '0 0 0 3px rgba(239, 68, 68, 0.15)' : 'none'
                }}>
                  <div style={{ marginBottom: '16px' }}>
                    <h3 style={{ fontSize: '1.25rem', fontWeight: 900, color: '#1e293b', marginBottom: '6px' }}>
                      تحديد اللاعب البادئ بالدور الأول
                    </h3>
                    <p style={{ fontSize: '0.95rem', color: '#64748b' }}>
                      اختر طريقة بدء الجولة الأولى لتحديد من يفتتح لوحة الأسئلة:
                    </p>
                  </div>

                  {missingStarterSelection && (
                    <div
                      role="alert"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '8px',
                        background: '#fee2e2',
                        border: '1px solid #f87171',
                        color: '#991b1b',
                        borderRadius: '999px',
                        padding: '6px 16px',
                        marginBottom: '14px',
                        fontSize: '0.9rem',
                        fontWeight: 800
                      }}
                    >
                      <AlertCircle size={16} />
                      <span>يرجى تحديد طريقة اختيار اللاعب الأول قبل بدء اللعبة!</span>
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'center', gap: '16px', flexWrap: 'wrap', marginBottom: '16px' }}>
                    {/* Option A: Random Draw */}
                    <button
                      type="button"
                      onClick={handleSelectFirstPlayerRandom}
                      style={{
                        padding: '12px 24px',
                        borderRadius: '16px',
                        border: '2px solid',
                        borderColor: firstPlayerSelectionMethod === 'random' ? '#8b5cf6' : '#cbd5e1',
                        background: firstPlayerSelectionMethod === 'random' ? '#f5f3ff' : '#ffffff',
                        color: firstPlayerSelectionMethod === 'random' ? '#6d28d9' : '#334155',
                        fontWeight: 800,
                        fontSize: '1rem',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '10px',
                        boxShadow: firstPlayerSelectionMethod === 'random' ? '0 4px 12px rgba(139, 92, 246, 0.2)' : 'none',
                        transition: 'all 0.2s ease'
                      }}
                    >
                      <Dices size={20} color={firstPlayerSelectionMethod === 'random' ? '#6d28d9' : '#64748b'} />
                      <span>الخيار أ: القرعة العشوائية</span>
                    </button>

                    {/* Option B: Player Order */}
                    <button
                      type="button"
                      onClick={handleSelectFirstPlayerOrder}
                      style={{
                        padding: '12px 24px',
                        borderRadius: '16px',
                        border: '2px solid',
                        borderColor: firstPlayerSelectionMethod === 'order' ? '#007a3d' : '#cbd5e1',
                        background: firstPlayerSelectionMethod === 'order' ? '#f0fdf4' : '#ffffff',
                        color: firstPlayerSelectionMethod === 'order' ? '#007a3d' : '#334155',
                        fontWeight: 800,
                        fontSize: '1rem',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '10px',
                        boxShadow: firstPlayerSelectionMethod === 'order' ? '0 4px 12px rgba(0, 122, 61, 0.2)' : 'none',
                        transition: 'all 0.2s ease'
                      }}
                    >
                      <ListOrdered size={20} color={firstPlayerSelectionMethod === 'order' ? '#007a3d' : '#64748b'} />
                      <span>الخيار ب: حسب ترتيب اللاعبين</span>
                    </button>
                  </div>

                  {/* Result Announcement */}
                  {starterPlayerId && (
                    <div style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '10px 20px',
                      background: '#ffffff',
                      border: '1.5px solid #22c55e',
                      borderRadius: '999px',
                      color: '#15803d',
                      fontWeight: 800,
                      fontSize: '1.05rem',
                      boxShadow: '0 2px 8px rgba(34, 197, 94, 0.2)'
                    }}>
                      <span>اللاعب الذي سيبدأ الدور الأول:</span>
                      <strong style={{ color: ffaPlayers.find(p => p.id === starterPlayerId)?.color || '#15803d', fontSize: '1.15rem' }}>
                        {ffaPlayers.find(p => p.id === starterPlayerId)?.name || 'اللاعب الأول'}
                      </strong>
                      {firstPlayerSelectionMethod === 'random' && (
                        <button
                          type="button"
                          onClick={handleSelectFirstPlayerRandom}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: '#6d28d9',
                            cursor: 'pointer',
                            fontSize: '0.85rem',
                            fontWeight: 700,
                            textDecoration: 'underline',
                            marginRight: '6px'
                          }}
                        >
                          (إعادة السحب 🎲)
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : (

              /* Two-Team Mode Grid */
              <div className="teams-grid">
                {/* Team 1 (Right) */}
                <div className="team-setup-card team-a">
                  <div className="team-setup-header">
                    <span className="team-setup-title" style={{ color: '#dc2626' }}>
                      الفريق الأول
                    </span>
                    <span style={{ fontSize: '0.9rem', color: '#dc2626', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <span className="team-indicator-dot red" aria-hidden="true" />
                      <span>اللون الأحمر</span>
                    </span>
                  </div>

                  <div style={{ marginBottom: '20px' }}>
                    <input
                      type="text"
                      className="pill-input"
                      value={teamAName}
                      onChange={(e) => setTeamAName(e.target.value)}
                      placeholder="اسم الفريق الأول"
                      required
                    />
                  </div>

                  <div>
                    <div className="tactical-cards-title">
                      <span>اختر ٣ وسائل مساعدة:</span>
                      <span style={{ color: '#dc2626' }}>({teamACards.length} / ٣)</span>
                    </div>

                    {teamCardError?.team === 'A' && (
                      <div
                        role="alert"
                        style={{
                          color: '#dc2626',
                          background: '#fef2f2',
                          border: '1px solid #fca5a5',
                          borderRadius: '8px',
                          padding: '4px 10px',
                          fontSize: '0.82rem',
                          fontWeight: 700,
                          marginBottom: '8px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <AlertCircle size={14} />
                        <span>{teamCardError.message}</span>
                      </div>
                    )}

                    {(emptyTeamCardSide === 'A' || emptyTeamCardSide === 'both') && (
                      <div
                        role="alert"
                        style={{
                          color: '#dc2626',
                          background: '#fef2f2',
                          border: '1px solid #fca5a5',
                          borderRadius: '8px',
                          padding: '4px 10px',
                          fontSize: '0.82rem',
                          fontWeight: 700,
                          marginBottom: '8px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <AlertCircle size={14} />
                        <span>يرجى اختيار كارت واحد على الأقل لهذا الفريق</span>
                      </div>
                    )}

                    <div className="tactical-cards-row">
                      {availableCards.map(c => {
                        const isPicked = teamACards.includes(c.id);
                        return (
                          <div
                            key={c.id}
                            className={`tactical-card-pill ${isPicked ? 'selected' : ''}`}
                            role="checkbox"
                            aria-checked={isPicked}
                            tabIndex={0}
                            aria-label={`${c.name} - ${c.desc} - ${isPicked ? 'مختارة' : 'غير مختارة'}`}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleTeamACard(c.id);
                              }
                            }}
                            onClick={() => toggleTeamACard(c.id)}
                            title={c.desc}
                          >
                            <span className="card-icon"><TacticalCardIcon id={c.id} size={22} /></span>
                            <span className="card-name">{c.name}</span>
                            {isPicked && <span style={{ fontSize: '0.7rem', color: '#dc2626', fontWeight: 800 }}>✓</span>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Team 2 (Left) */}
                <div className="team-setup-card team-b">
                  <div className="team-setup-header">
                    <span className="team-setup-title" style={{ color: '#d97706' }}>
                      الفريق الثاني
                    </span>
                    <span style={{ fontSize: '0.9rem', color: '#d97706', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <span className="team-indicator-dot amber" aria-hidden="true" />
                      <span>اللون الأصفر</span>
                    </span>
                  </div>

                  <div style={{ marginBottom: '20px' }}>
                    <input
                      type="text"
                      className="pill-input"
                      value={teamBName}
                      onChange={(e) => setTeamBName(e.target.value)}
                      placeholder="اسم الفريق الثاني"
                      required
                    />
                  </div>

                  <div>
                    <div className="tactical-cards-title">
                      <span>اختر ٣ وسائل مساعدة:</span>
                      <span style={{ color: '#d97706' }}>({teamBCards.length} / ٣)</span>
                    </div>

                    {teamCardError?.team === 'B' && (
                      <div
                        role="alert"
                        style={{
                          color: '#b45309',
                          background: '#fffbeb',
                          border: '1px solid #fcd34d',
                          borderRadius: '8px',
                          padding: '4px 10px',
                          fontSize: '0.82rem',
                          fontWeight: 700,
                          marginBottom: '8px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <AlertCircle size={14} />
                        <span>{teamCardError.message}</span>
                      </div>
                    )}

                    {(emptyTeamCardSide === 'B' || emptyTeamCardSide === 'both') && (
                      <div
                        role="alert"
                        style={{
                          color: '#b45309',
                          background: '#fffbeb',
                          border: '1px solid #fcd34d',
                          borderRadius: '8px',
                          padding: '4px 10px',
                          fontSize: '0.82rem',
                          fontWeight: 700,
                          marginBottom: '8px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <AlertCircle size={14} />
                        <span>يرجى اختيار كارت واحد على الأقل لهذا الفريق</span>
                      </div>
                    )}

                    <div className="tactical-cards-row">
                      {availableCards.map(c => {
                        const isPicked = teamBCards.includes(c.id);
                        return (
                          <div
                            key={c.id}
                            className={`tactical-card-pill ${isPicked ? 'selected' : ''}`}
                            role="checkbox"
                            aria-checked={isPicked}
                            tabIndex={0}
                            aria-label={`${c.name} - ${c.desc} - ${isPicked ? 'مختارة' : 'غير مختارة'}`}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleTeamBCard(c.id);
                              }
                            }}
                            onClick={() => toggleTeamBCard(c.id)}
                            title={c.desc}
                          >
                            <span className="card-icon"><TacticalCardIcon id={c.id} size={22} /></span>
                            <span className="card-name">{c.name}</span>
                            {isPicked && <span style={{ fontSize: '0.7rem', color: '#d97706', fontWeight: 800 }}>✓</span>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Form-Level Error Banner */}
            {formError && (
              <div
                role="alert"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  background: '#fef2f2',
                  border: '1.5px solid #ef4444',
                  borderRadius: '16px',
                  padding: '12px 20px',
                  marginBottom: '20px',
                  color: '#b91c1c',
                  fontWeight: 800,
                  fontSize: '1rem',
                  boxShadow: '0 2px 8px rgba(239, 68, 68, 0.15)'
                }}
              >
                <AlertCircle size={20} />
                <span>{formError}</span>
              </div>
            )}

            {/* Submit Start Game Button */}
            <button type="submit" className="btn-start-game" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
              <span>{gameMode === 'ffa' ? 'بدء التحدي الفردي الآن (Free-for-All)' : 'بدء التحدي الآن'}</span>
              <ArrowLeft size={20} />
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}

export default SetupPage;
