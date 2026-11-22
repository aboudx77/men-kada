import React, { useState } from 'react';
import { Sparkles, Zap, Play } from 'lucide-react';
import { ALL_CATEGORIES, TACTICAL_CARDS, CARD_THEME_COLORS } from '../data/categories';
import TacticalCardIcon from './TacticalCardIcon';
import CategoryDetailModal from './CategoryDetailModal';
import CategoryIllustration from './CategoryIllustration';
import HowToPlayDeck from './HowToPlayDeck';
import Footer from './Footer';
import LegalModal from './LegalModal';

const TACTICAL_CARD_TYPE_MAP = {
  double: { label: 'هجومية', type: 'offensive' },
  trap: { label: 'هجومية', type: 'offensive' },
  steal: { label: 'هجومية', type: 'offensive' },
  shield: { label: 'دفاعية', type: 'defensive' },
  freeze: { label: 'دفاعية', type: 'defensive' },
  swap: { label: 'تكتيكية', type: 'tactical' },
  ai: { label: 'تكتيكية', type: 'tactical' },
  expert: { label: 'تكتيكية', type: 'tactical' }
};

function LandingPage({ onStart, onOpenRules, onOpenCards: _onOpenCards }) {
  const [activeCategoryModal, setActiveCategoryModal] = useState(null);
  const [activeTooltipId, setActiveTooltipId] = useState(null);
  const [legalModalState, setLegalModalState] = useState({ isOpen: false, tab: 'terms' });

  React.useEffect(() => {
    const handleGlobalClick = () => setActiveTooltipId(null);
    window.addEventListener('click', handleGlobalClick);
    return () => window.removeEventListener('click', handleGlobalClick);
  }, []);

  const playableCategories = ALL_CATEGORIES.filter(c => !c.locked);
  const upcomingCategories = ALL_CATEGORIES.filter(c => c.locked);

  return (
    <div>
      {/* Hero Section */}
      <section className="hero-banner">
        {/* Background Syrian Landmarks Skyline Silhouette */}
        <div className="hero-skyline-silhouette" aria-hidden="true">
          <svg viewBox="0 0 1440 220" fill="none" preserveAspectRatio="none" className="hero-skyline-svg">
            <path d="M0,220 L0,170 Q40,165 70,178 L120,178 Q140,140 170,140 Q200,140 220,178 L280,178 L280,120 L290,115 L300,120 L300,178 L340,178 Q360,150 385,150 Q410,150 430,178 L490,178 L500,95 L508,85 L516,95 L526,178 L580,178 Q620,160 660,178 L720,178 L740,125 L750,125 L770,178 L830,178 Q860,145 890,145 Q920,145 950,178 L1010,178 L1015,90 L1025,80 L1035,90 L1040,178 L1100,178 Q1125,150 1150,150 Q1175,150 1200,178 L1260,178 L1270,120 L1280,120 L1290,178 L1360,178 Q1390,160 1440,170 L1440,220 Z" fill="rgba(255,255,255,0.06)" />
            <path d="M0,220 L0,190 Q80,175 160,190 L210,190 Q240,155 270,190 L380,190 L385,135 L395,135 L400,190 L540,190 Q570,165 600,190 L720,190 L730,110 L740,110 L750,190 L870,190 Q900,160 930,190 L1050,190 L1055,125 L1065,125 L1070,190 L1200,190 Q1240,170 1280,190 L1380,190 L1440,190 L1440,220 Z" fill="rgba(255,255,255,0.05)" />
          </svg>
        </div>

        {/* Center Content */}
        <div className="hero-center-content">
          <div className="hero-badge">
            <span>🇸🇾 التحدي الثقافي السوري الأول</span>
          </div>
          <h1 className="hero-logo-text">مين قدا</h1>
          <p className="hero-tagline">الجواب عليك، والتحدي علينا!</p>
          <p className="hero-subtext">
            سهرة تفاعلية تنافسية تجمع العائلة والأصدقاء حول أصالة التراث، الدراما، الأمثال، وذكريات سوريا الخالدة.
          </p>

          {/* Prominent Center Hero Single CTA */}
          <div className="hero-cta-action">
            <button className="landing-primary-cta" onClick={onStart}>
              <Play size={20} fill="currentColor" />
              <span className="hero-btn-text">إنشاء مباراة جديدة</span>
            </button>
          </div>
        </div>
      </section>

      {/* Main Content Area */}
      <main className="main-wrapper">
        {/* Syrian Categories Section */}
        <div className="section-header">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--brand-primary)', fontWeight: 800, fontSize: '0.95rem', marginBottom: '8px' }}>
            <Sparkles size={16} />
            <span>الفئات النشطة</span>
          </div>
          <h2 className="section-title">فئات التحدي السورية</h2>
          <p className="section-subtitle">٦ فئات أصيلة مليئة بالأسئلة المشوقة جاهزة للمنافسة والتحدي الآن</p>
        </div>

        <div className="landing-categories-grid">
          {playableCategories.map((cat, idx) => (
            <div 
              key={cat.id || idx} 
              className="category-card"
              role="button"
              tabIndex={0}
              aria-label={`عرض تفاصيل فئة ${cat.title}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveCategoryModal(cat);
                }
              }}
              onClick={() => setActiveCategoryModal(cat)}
            >
              {/* Info Button */}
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

              {/* Tooltip Popover */}
              {activeTooltipId === cat.id && (
                <div
                  className="category-tooltip-popover"
                  onClick={(e) => e.stopPropagation()}
                >
                  {cat.tooltip || cat.desc}
                </div>
              )}

              {/* Card Body */}
              <div className="category-card-inner">
                <div className="category-card-art">
                  <CategoryIllustration id={cat.id} title={cat.title} />
                </div>
                <div className="category-card-footer">
                  {cat.title}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Upcoming Categories Shelf */}
        <section className="upcoming-categories-section">
          <div className="upcoming-categories-header">
            <div className="upcoming-badge">
              <span>قريباً في التحديثات القادمة</span>
            </div>
            <h3 className="upcoming-title">فئات إضافية قيد الإعداد والتوثيق</h3>
            <p className="upcoming-subtitle">٧ فئات تراثية وثقافية نوعية يجري تدقيق أسئلتها لتنضم إلى بنك الأسئلة قريباً</p>
          </div>
          <div className="upcoming-categories-scroll">
            {upcomingCategories.map((cat) => (
              <div key={cat.id} className="upcoming-category-chip">
                <span className="upcoming-chip-icon">{cat.icon || '✨'}</span>
                <span className="upcoming-chip-title">{cat.title}</span>
                <span className="upcoming-chip-tag">قريباً</span>
              </div>
            ))}
          </div>
        </section>

        {/* Category Details Modal */}
        <CategoryDetailModal
          category={activeCategoryModal}
          isOpen={!!activeCategoryModal}
          onClose={() => setActiveCategoryModal(null)}
          onStartGame={() => {
            setActiveCategoryModal(null);
            onStart();
          }}
        />

        {/* 3D Stacked Deck of Cards Section (طريقة اللعب) */}
        <HowToPlayDeck onStart={onStart} />

        {/* Tactical Cards Guide Section (دليل وسائل المساعدة) */}
        <section id="tactical-cards-section" className="tactical-cards-showcase-section">
          <div style={{ textAlign: 'center', maxWidth: '680px', margin: '0 auto 36px' }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: 'var(--brand-primary-subtle)',
              color: 'var(--brand-primary)',
              padding: '6px 16px',
              borderRadius: '9999px',
              fontSize: '0.9rem',
              fontWeight: 800,
              marginBottom: '12px'
            }}>
              <Zap size={16} />
              <span>وسائل المساعدة التكتيكية</span>
            </div>
            <h2 style={{ fontSize: '2.1rem', fontWeight: 900, color: 'var(--text-primary)', marginBottom: '10px' }}>
              دليل أسلحة الحسم التكتيكية
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '1.05rem', lineHeight: 1.6 }}>
              قبل بدء المباراة، يختار كل فريق ٣ وسائل مساعدة من بين هذه الوسائل الثمانية، لاستخدامها بذكاء في اللحظات الحاسمة:
            </p>
          </div>

          {/* Cards Grid */}
          <div className="tactical-showcase-grid">
            {TACTICAL_CARDS.map((card) => {
              const meta = TACTICAL_CARD_TYPE_MAP[card.id] || { label: 'تكتيكية', type: 'tactical' };
              return (
                <div 
                  key={card.id} 
                  className="tactical-showcase-card"
                >
                  {/* Category Badge: هجومية / دفاعية / تكتيكية */}
                  <div className={`tactical-type-tag ${meta.type}`}>
                    <span>{meta.label}</span>
                  </div>

                  {/* 1. Name */}
                  <h3 className="tactical-card-name">
                    {card.name}
                  </h3>

                  {/* 2. Tactical Icon */}
                  <div 
                    className="tactical-card-circle-icon"
                    style={{ borderColor: CARD_THEME_COLORS[card.id] || 'var(--brand-primary)' }}
                  >
                    <TacticalCardIcon id={card.id} size={38} color={CARD_THEME_COLORS[card.id]} />
                  </div>

                  {/* 3. Description */}
                  <p className="tactical-card-desc">
                    {card.desc}
                  </p>

                  {/* 4. Usage Timing */}
                  <div className={`tactical-card-timing-pill ${card.timingType === 'after' ? 'timing-after' : 'timing-before'}`}>
                    {card.timing}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Action inside section */}
          <div style={{ textAlign: 'center', marginTop: '36px' }}>
            <button 
              className="landing-primary-cta" 
              onClick={onStart}
            >
              <Play size={18} fill="currentColor" />
              <span>اختر وسائل المساعدة وابدأ اللعب</span>
            </button>
          </div>
        </section>
      </main>

      {/* Main Syrian-Themed Footer */}
      <Footer 
        onStart={onStart}
        onOpenRules={onOpenRules}
        onOpenLegalTab={(tab) => setLegalModalState({ isOpen: true, tab })}
      />

      {/* Legal & Policies Modal */}
      <LegalModal 
        key={legalModalState.tab}
        isOpen={legalModalState.isOpen}
        initialTab={legalModalState.tab}
        onClose={() => setLegalModalState({ isOpen: false, tab: 'terms' })}
      />
    </div>
  );
}

export default LandingPage;
