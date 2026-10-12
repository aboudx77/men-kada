import React, { useState } from 'react';
import { Sparkles, Zap, Play, Lock } from 'lucide-react';
import { ALL_CATEGORIES, TACTICAL_CARDS, CARD_THEME_COLORS } from '../data/categories';
import TacticalCardIcon from './TacticalCardIcon';
import CategoryDetailModal from './CategoryDetailModal';
import CategoryIllustration from './CategoryIllustration';
import HowToPlayDeck from './HowToPlayDeck';
import Footer from './Footer';
import LegalModal from './LegalModal';
import stickerEagle from '../assets/stickers/eagle.svg';
import stickerJasmine from '../assets/stickers/jasmine.webp';
import stickerSword from '../assets/stickers/sword.webp';
import stickerConan from '../assets/stickers/conan.webp';
import stickerHoms from '../assets/stickers/homs.webp';
import stickerDervish from '../assets/stickers/dervish.webp';

function LandingPage({ onStart, onOpenRules, onOpenCards: _onOpenCards }) {
  const [activeCategoryModal, setActiveCategoryModal] = useState(null);
  const [activeTooltipId, setActiveTooltipId] = useState(null);
  const [legalModalState, setLegalModalState] = useState({ isOpen: false, tab: 'terms' });

  React.useEffect(() => {
    const handleGlobalClick = () => setActiveTooltipId(null);
    window.addEventListener('click', handleGlobalClick);
    return () => window.removeEventListener('click', handleGlobalClick);
  }, []);


  const handleOpenCat = (catId) => {
    const found = ALL_CATEGORIES.find(c => c.id === catId);
    if (found) setActiveCategoryModal(found);
  };

  return (
    <div>
      {/* Hero Section (Seen Jeem signature curved gradient banner + Syrian Heritage Elements) */}
      <section className="hero-banner">
        {/* Background Syrian Landmarks Skyline Silhouette */}
        <div className="hero-skyline-silhouette" aria-hidden="true">
          <svg viewBox="0 0 1440 220" fill="none" preserveAspectRatio="none" className="hero-skyline-svg">
            <path d="M0,220 L0,170 Q40,165 70,178 L120,178 Q140,140 170,140 Q200,140 220,178 L280,178 L280,120 L290,115 L300,120 L300,178 L340,178 Q360,150 385,150 Q410,150 430,178 L490,178 L500,95 L508,85 L516,95 L526,178 L580,178 Q620,160 660,178 L720,178 L740,125 L750,125 L770,178 L830,178 Q860,145 890,145 Q920,145 950,178 L1010,178 L1015,90 L1025,80 L1035,90 L1040,178 L1100,178 Q1125,150 1150,150 Q1175,150 1200,178 L1260,178 L1270,120 L1280,120 L1290,178 L1360,178 Q1390,160 1440,170 L1440,220 Z" fill="rgba(255,255,255,0.06)" />
            <path d="M0,220 L0,190 Q80,175 160,190 L210,190 Q240,155 270,190 L380,190 L385,135 L395,135 L400,190 L540,190 Q570,165 600,190 L720,190 L730,110 L740,110 L750,190 L870,190 Q900,160 930,190 L1050,190 L1055,125 L1065,125 L1070,190 L1200,190 Q1240,170 1280,190 L1380,190 L1440,190 L1440,220 Z" fill="rgba(255,255,255,0.05)" />
          </svg>
        </div>

        {/* Standalone Stickers Zone - Far Right Side (3 refined cultural elements: Eagle, Sword, Jasmine) */}
        <div className="hero-stickers-zone zone-right" aria-hidden="true">
          <div className="standalone-sticker sticker-eagle" onClick={() => handleOpenCat('مشاهير وشخصيات سورية')} title="شعار الجمهورية العربية السورية: العقاب السوري">
            <img src={stickerEagle} alt="العقاب السوري" className="free-sticker-img" loading="eager" decoding="async" />
          </div>
          <div className="standalone-sticker sticker-sword" onClick={() => handleOpenCat('جغرافيا ومعالم وآثار')} title="معالم دمشق: السيف الدمشقي">
            <img src={stickerSword} alt="السيف الدمشقي" className="free-sticker-img" loading="eager" decoding="async" />
          </div>
          <div className="standalone-sticker sticker-jasmine" onClick={() => handleOpenCat('حارات دمشق وعمارة زمان')} title="أصالة دمشق: الياسمين الشامي">
            <img src={stickerJasmine} alt="الياسمين الشامي" className="free-sticker-img" loading="eager" decoding="async" />
          </div>
        </div>

        {/* Standalone Stickers Zone - Far Left Side (3 refined cultural elements: Conan, Homs Clock, Mevlevi Dervish) */}
        <div className="hero-stickers-zone zone-left" aria-hidden="true">
          <div className="standalone-sticker sticker-conan" onClick={() => handleOpenCat('سبيستون وجيل الطيبين')} title="سبيستون: المحقق كونان">
            <img src={stickerConan} alt="المحقق كونان" className="free-sticker-img" loading="eager" decoding="async" />
          </div>
          <div className="standalone-sticker sticker-homs" onClick={() => handleOpenCat('جغرافيا ومعالم وآثار')} title="معالم حمص: ساعة حمص الجديدة">
            <img src={stickerHoms} alt="ساعة حمص" className="free-sticker-img" loading="eager" decoding="async" />
          </div>
          <div className="standalone-sticker sticker-dervish" onClick={() => handleOpenCat('قدود وموشحات حلبية')} title="فلكلور سوري: الدرويش المولوي">
            <img src={stickerDervish} alt="الدرويش المولوي" className="free-sticker-img" loading="eager" decoding="async" />
          </div>
        </div>

        {/* Center Content */}
        <div className="hero-center-content">
          <div className="hero-stars">★ ★ ★</div>
          <h1 className="hero-logo-text">مين قدا</h1>
          <p className="hero-tagline">الجواب عليك، والتحدي علينا!</p>
          <p className="hero-subtext">
            أقوى لعبة أسئلة وتحدي سورية • ٦ فئات أصيلة، و ٣ وسائل مساعدة تقلب الموازين.
          </p>

          {/* Prominent Center Hero CTA: إنشاء لعبة (ظاهر بشكل دائم وبوضوح فوري) */}
          <div className="hero-cta-action">
            <button className="hero-start-btn" onClick={onStart}>
              <span className="hero-btn-icon">+</span>
              <span className="hero-btn-text">إنشاء لعبة</span>
            </button>
          </div>
        </div>
      </section>

      {/* Main Content Area */}
      <main className="main-wrapper">
        {/* Quick Launch Banner */}
        <div style={{
          background: 'linear-gradient(135deg, #ffffff, #f8fafc)',
          border: '2px solid var(--border-color)',
          borderRadius: 'var(--radius-xl)',
          padding: '28px 36px',
          boxShadow: 'var(--shadow-md)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '50px',
          flexWrap: 'wrap',
          gap: '20px'
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--syrian-green)', fontWeight: 800, fontSize: '1rem', marginBottom: '4px' }}>
              <Sparkles size={18} />
              <span>جاهز للتحدي الحماسي فوراً؟</span>
            </div>
            <h2 style={{ fontSize: '1.8rem', fontWeight: 900, color: 'var(--syrian-black)' }}>
              ابدأ مباراة بين فريقين الآن
            </h2>
          </div>
          <button
            className="btn-start-game"
            style={{ margin: 0, padding: '16px 42px', fontSize: '1.25rem', display: 'inline-flex', alignItems: 'center', gap: '10px' }}
            onClick={onStart}
          >
            <span>ابدأ اللعب الآن</span>
            <Play size={20} fill="currentColor" />
          </button>
        </div>

        {/* Syrian Categories Section */}
        <div className="section-header">
          <h2 className="section-title">فئات التحدي السورية</h2>
          <p className="section-subtitle">١٢ فئة متنوعة تعكس روح وثقافة وتاريخ سوريا الأصيل</p>
        </div>

        <div className="categories-grid">
          {ALL_CATEGORIES.map((cat, idx) => (
            <div 
              key={cat.id || idx} 
              className={`category-card ${cat.locked ? 'locked-category' : ''}`}
              role={cat.locked ? undefined : 'button'}
              tabIndex={cat.locked ? -1 : 0}
              aria-label={cat.locked ? `${cat.title} - قريباً` : `عرض تفاصيل فئة ${cat.title}`}
              onKeyDown={(e) => {
                if (!cat.locked && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  setActiveCategoryModal(cat);
                }
              }}
              onClick={() => {
                if (cat.locked) return; // لا تفعل شيئاً للفئات المقفلة
                setActiveCategoryModal(cat);
              }}
            >
              {/* Seen Jeem Circular Info Button - فقط للفئات المتاحة */}
              {!cat.locked && (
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
                {cat.locked && (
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
          ))}
        </div>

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

        {/* Assistance Cards Section (وسائل المساعدة) - Design exactly matching reference image */}
        <section id="tactical-cards-section" className="tactical-cards-showcase-section">
          <div style={{ textAlign: 'center', maxWidth: '680px', margin: '0 auto 36px' }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: 'rgba(0, 122, 61, 0.1)',
              color: 'var(--syrian-green)',
              padding: '6px 16px',
              borderRadius: '9999px',
              fontSize: '0.9rem',
              fontWeight: 800,
              marginBottom: '12px'
            }}>
              <Zap size={16} />
              <span>وسائل المساعدة</span>
            </div>
            <h2 style={{ fontSize: '2.1rem', fontWeight: 900, color: 'var(--text-main)', marginBottom: '10px' }}>
              دليل وسائل المساعدة
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '1.05rem', lineHeight: 1.6 }}>
              قبل بدء المباراة، يختار كل فريق ٣ وسائل مساعدة من بين هذه الوسائل الثمانية، لاستخدامها في اللحظات الحاسمة:
            </p>
          </div>

          {/* Cards Grid matching reference design */}
          <div className="tactical-showcase-grid">
            {TACTICAL_CARDS.map((card) => (
              <div 
                key={card.id} 
                className="tactical-showcase-card"
              >
                {/* 1. الاسم بالأعلى */}
                <h3 className="tactical-card-name">
                  {card.name}
                </h3>

                {/* 2. رمز الوسيلة أسفل الاسم بدائرة محددة بإطار متناسق كنمط سين جيم */}
                <div 
                  className="tactical-card-circle-icon"
                  style={{ borderColor: CARD_THEME_COLORS[card.id] || '#007a3d' }}
                >
                  <TacticalCardIcon id={card.id} size={38} color={CARD_THEME_COLORS[card.id]} />
                </div>

                {/* 3. شرح بسيط عنها */}
                <p className="tactical-card-desc">
                  {card.desc}
                </p>

                {/* 4. بالأخير: متى يتم استخدامها (قبل أم بعد السؤال) مع تمييز لوني فوري */}
                <div className={`tactical-card-timing-pill ${card.timingType === 'after' ? 'timing-after' : 'timing-before'}`}>
                  {card.timing}
                </div>
              </div>
            ))}
          </div>

          {/* Bottom Action inside section */}
          <div style={{ textAlign: 'center', marginTop: '36px' }}>
            <button 
              className="hero-start-btn" 
              onClick={onStart}
              style={{ padding: '14px 44px', fontSize: '1.15rem' }}
            >
              <span>اختر وسائل المساعدة وابدأ اللعب</span>
              <Play size={18} />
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
