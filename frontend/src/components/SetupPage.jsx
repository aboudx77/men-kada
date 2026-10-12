import React, { useState } from 'react';
import { Shuffle, Check, ArrowRight, ArrowLeft, Lock, Search } from 'lucide-react';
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

  const toggleCategory = (cat) => {
    if (cat.locked) {
      alert('هذه الفئة قيد الإعداد والتجهيز وستتوفر قريباً! ✨');
      return;
    }
    const catId = cat.id;
    if (selectedCategories.includes(catId)) {
      if (selectedCategories.length <= 1) {
        alert('يجب الإبقاء على فئة واحدة على الأقل!');
        return;
      }
      setSelectedCategories(selectedCategories.filter(id => id !== catId));
    } else {
      if (selectedCategories.length >= 6) {
        alert('الحد الأقصى هو ٦ فئات للعبة!');
        return;
      }
      setSelectedCategories([...selectedCategories, catId]);
    }
  };

  const selectRandomCategories = () => {
    const playable = allCategories.filter(c => !c.locked);
    const shuffled = [...playable].sort(() => 0.5 - Math.random());
    setSelectedCategories(shuffled.slice(0, 6).map(c => c.id));
  };

  const toggleTeamACard = (cardId) => {
    if (teamACards.includes(cardId)) {
      setTeamACards(teamACards.filter(c => c !== cardId));
    } else {
      if (teamACards.length >= 3) {
        alert('الحد الأقصى هو ٣ وسائل مساعدة لكل فريق!');
        return;
      }
      setTeamACards([...teamACards, cardId]);
    }
  };

  const toggleTeamBCard = (cardId) => {
    if (teamBCards.includes(cardId)) {
      setTeamBCards(teamBCards.filter(c => c !== cardId));
    } else {
      if (teamBCards.length >= 3) {
        alert('الحد الأقصى هو ٣ وسائل مساعدة لكل فريق!');
        return;
      }
      setTeamBCards([...teamBCards, cardId]);
    }
  };

  const handleStart = (e) => {
    e.preventDefault();
    if (selectedCategories.length === 0) {
      alert('يرجى اختيار فئة واحدة على الأقل');
      return;
    }
    if (teamACards.length === 0 || teamBCards.length === 0) {
      alert('يرجى اختيار كارت واحد على الأقل لكل فريق');
      return;
    }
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

        {/* Step 2: Team Setup ("حدد معلومات الفرق") */}
        <div className="setup-container">
          <div className="section-header" style={{ marginBottom: '32px' }}>
            <h2 className="section-title">حدد معلومات الفرق</h2>
            <p className="section-subtitle">أدخل أسماء الفرق واختر ٣ وسائل مساعدة استراتيجية لكل فريق</p>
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

            {/* Teams Grid */}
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

            {/* Submit Start Game Button */}
            <button type="submit" className="btn-start-game" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
              <span>بدء التحدي الآن</span>
              <ArrowLeft size={20} />
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}

export default SetupPage;
