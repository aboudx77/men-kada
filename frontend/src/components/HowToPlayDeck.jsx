import React, { useState, useCallback, useRef } from 'react';
import { 
  ChevronRight, 
  ChevronLeft, 
  BookOpen, 
  Sparkles, 
  ArrowLeft, 
  Play,
  Layers,
  Bookmark,
  Swords,
  Zap,
  Trophy
} from 'lucide-react';

const DECK_CARDS = [
  {
    id: 'intro',
    stepNumber: 'مقدمة',
    title: 'كيف تلعب «مين قدا»؟',
    tagline: 'دليل سهرة التحدي والتنافس السوري',
    desc: 'مرحباً بك في سهرة التحدي السورية الأولى! تصفح هذه الكروت لتتعرف على طريقة إعداد وبدء اللعبة في ٥ خطوات بسيطة وسريعة، وتكتشف أسرار قيادة فريقك للفوز باللقب.',
    accentColor: '#007a3d',
    badgeText: 'ابدأ من هنا',
    isIntro: true
  },
  {
    id: 'step-1',
    stepNumber: '١ / ٥',
    title: 'اختيار الفئات',
    tagline: 'تحديد مجالات الأسئلة المناسبة لجلستكم',
    desc: 'اختر الفئات الـ ٦ المناسبة لأجواء سهرتكم من بين فئات التحدي المتنوعة: (دراما وتلفزيون سوري، سبيستون وجيل الطيبين، معالم وآثار، تاريخ، مطبخ سوري، أمثال شعبية، وغيرها).',
    accentColor: '#007a3d',
    badgeText: 'الخطوة الأولى',
    tip: 'نصيحة: اختر فئات متوازنة تناسب اهتمامات جميع الحاضرين لزيادة الحماس والتنافس!'
  },
  {
    id: 'step-2',
    stepNumber: '٢ / ٥',
    title: 'اختيار اسم الجلسة / اللعبة',
    tagline: 'تخصيص أجواء السهرة بروح المنافسة',
    desc: 'حدد اسماً مميزاً لسهرتكم أو التحدي الحالي (مثلاً: «سهرة الطيبين»، «تحدي العائلة»، «ديربي الأصدقاء») لإضفاء طابع فريد وشخصي على المباراة.',
    accentColor: '#d97706',
    badgeText: 'الخطوة الثانية',
    tip: 'الأسماء الحماسية تضفي نكهة خاصة وذكريات جميلة على الجلسة!'
  },
  {
    id: 'step-3',
    stepNumber: '٣ / ٥',
    title: 'اختيار أسماء الفرق',
    tagline: 'تقسيم المتنافسين وتحديد قطبي المواجهة',
    desc: 'قسّموا الحضور بالتساوي إلى فريقين متنافسين، واختاروا اسماً حماسياً لكل فريق (مثل: «فريق قاسيون» و «فريق بردى»، أو أي أسماء تختارونها للمواجهة الحماسية).',
    accentColor: '#2563eb',
    badgeText: 'الخطوة الثالثة',
    tip: 'تتناوب الفرق في اختيار الأسئلة واستخدام وسائل المساعدة بذكاء لحسم الفوز.'
  },
  {
    id: 'step-4',
    stepNumber: '٤ / ٥',
    title: 'اختيار وسائل المساعدة',
    tagline: 'أسلحة تكتيكية تقلب موازين المباراة',
    desc: 'يختار كل فريق ٣ وسائل مساعدة استراتيجية من أصل ٨ وسائل (دبل النقاط، درع الحماية، الفخ، سرقة السؤال، اسأل الـAi، اتصل بصديق، تبديل السؤال، وتجميد الخصم).',
    accentColor: '#8b5cf6',
    badgeText: 'الخطوة الرابعة',
    hasAssistsLink: true,
    tip: 'وسائل المساعدة تمنح الفريق فرصة العودة وقلب النتيجة في اللحظات الحاسمة!'
  },
  {
    id: 'step-5',
    stepNumber: '٥ / ٥',
    title: 'ابدأ اللعب',
    tagline: 'انطلاق التحدي وحصد النقاط والتتويج',
    desc: 'انطلقوا في لوحة الأسئلة التنافسية بمستويات (200، 400، 800 نقطة)! جاوبوا ضمن عداد الـ 30 ثانية، استخدموا وسائلكم التكتيكية بحكمة، والفريق الأعلى نقاطاً يفوز باللقب!',
    accentColor: '#ce1126',
    badgeText: 'الخطوة الخامسة',
    isFinal: true
  }
];

const renderDeckIcon = (cardId, accentColor) => {
  const props = { size: 38, strokeWidth: 2.2, color: accentColor };
  switch (cardId) {
    case 'intro':
      return <Sparkles {...props} />;
    case 'step-1':
      return <Layers {...props} />;
    case 'step-2':
      return <Bookmark {...props} />;
    case 'step-3':
      return <Swords {...props} />;
    case 'step-4':
      return <Zap {...props} />;
    case 'step-5':
      return <Trophy {...props} />;
    default:
      return <Sparkles {...props} />;
  }
};

export function HowToPlayDeck({ onStart }) {
  const [currentIndex, setCurrentIndex] = useState(0);
  // animation state: null | { direction: 'next' | 'prev', fromIndex: number, targetIndex: number }
  const [animState, setAnimState] = useState(null);
  const touchStartXRef = useRef(null);

  const totalCards = DECK_CARDS.length;

  // Next Card: current card slides smoothly out to the LEFT, next card rises to front
  const handleNext = useCallback(() => {
    if (animState !== null) return;
    const target = (currentIndex + 1) % totalCards;
    setAnimState({ direction: 'next', fromIndex: currentIndex, targetIndex: target });

    setTimeout(() => {
      setCurrentIndex(target);
      setAnimState(null);
    }, 380);
  }, [animState, currentIndex, totalCards]);

  // Previous Card: symmetric motion, current card slides smoothly out to the RIGHT, previous card rises to front
  const handlePrev = useCallback(() => {
    if (animState !== null) return;
    const target = (currentIndex - 1 + totalCards) % totalCards;
    setAnimState({ direction: 'prev', fromIndex: currentIndex, targetIndex: target });

    setTimeout(() => {
      setCurrentIndex(target);
      setAnimState(null);
    }, 380);
  }, [animState, currentIndex, totalCards]);

  // Touch Swipe Handlers for Mobile & Tablet
  const handleTouchStart = (e) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e) => {
    if (touchStartXRef.current === null) return;
    const diffX = touchStartXRef.current - e.changedTouches[0].clientX;
    touchStartXRef.current = null;
    if (Math.abs(diffX) > 40) {
      if (diffX > 0) {
        // Swiped left = Next card
        handleNext();
      } else {
        // Swiped right = Prev card
        handlePrev();
      }
    }
  };

  return (
    <section id="how-to-play-section" className="how-to-play-deck-section">
      {/* Section Header */}
      <div className="deck-section-header">
        <div className="section-pill-badge green">
          <BookOpen size={16} />
          <span>طريقة اللعب</span>
        </div>
        <h2 className="deck-main-heading">
          طريقة اللعب في ٥ خطوات 🎮
        </h2>
        <p className="deck-sub-heading">
          تصفّح كروت الدليل التفاعلية بالأسفل بالضغط على الأسهم الجانبية لاكتشاف خطوات اللعبة:
        </p>
      </div>

      {/* Main 3D Card Stack Container with Side Navigation Arrows */}
      <div 
        className="deck-stage-wrapper"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Right Arrow (الرجوع للكرت السابق) */}
        <button
          type="button"
          className="deck-nav-arrow arrow-right"
          onClick={handlePrev}
          title="الكرت السابق"
          aria-label="الكرت السابق"
        >
          <ChevronRight size={32} />
        </button>

        {/* 3D Stack Viewport */}
        <div className="deck-stack-viewport">
          {DECK_CARDS.map((card, idx) => {
            // Determine position and role of this card during normal or animating state
            let depthClass = '';
            let animClass = '';
            let isVisible = false;

            if (animState === null) {
              // Idle state: calculate depth relative to currentIndex
              const offset = (idx - currentIndex + totalCards) % totalCards;
              if (offset <= 3) {
                isVisible = true;
                depthClass = `depth-${offset}`;
              }
            } else if (animState.direction === 'next') {
              // Moving forward:
              if (idx === animState.fromIndex) {
                isVisible = true;
                animClass = 'anim-exit-next'; // slides out to left
              } else if (idx === animState.targetIndex) {
                isVisible = true;
                animClass = 'anim-enter-next'; // rises from depth 1 to depth 0
              } else {
                // other cards shift up one level
                const offsetFromTarget = (idx - animState.targetIndex + totalCards) % totalCards;
                if (offsetFromTarget <= 3) {
                  isVisible = true;
                  depthClass = `depth-${offsetFromTarget}`;
                }
              }
            } else if (animState.direction === 'prev') {
              // Moving backward:
              if (idx === animState.fromIndex) {
                isVisible = true;
                animClass = 'anim-exit-prev'; // slides out to right (symmetric to next!)
              } else if (idx === animState.targetIndex) {
                isVisible = true;
                animClass = 'anim-enter-prev'; // rises from depth 1 to depth 0
              } else {
                const offsetFromTarget = (idx - animState.targetIndex + totalCards) % totalCards;
                if (offsetFromTarget <= 3) {
                  isVisible = true;
                  depthClass = `depth-${offsetFromTarget}`;
                }
              }
            }

            if (!isVisible) return null;

            const isTop = (animState === null && idx === currentIndex) || 
                          (animState !== null && idx === animState.targetIndex);

            return (
              <div
                key={card.id}
                className={`deck-card-item ${depthClass} ${animClass} ${isTop ? 'is-active-card' : ''}`}
                style={{
                  '--card-accent': card.accentColor,
                  zIndex: isTop ? 10 : (animClass.includes('exit') ? 11 : 5)
                }}
              >
                {/* Top Badge & Step Indicator */}
                <div className="deck-card-top-bar">
                  <div className="deck-card-step-badge">
                    <span>{card.badgeText}</span>
                  </div>
                  <div className="deck-card-counter">
                    <span>{card.stepNumber}</span>
                  </div>
                </div>

                {/* Card Icon & Glowing Halo */}
                <div className="deck-card-emblem-wrap">
                  <div className="deck-card-emblem-icon">
                    {renderDeckIcon(card.id, card.accentColor)}
                  </div>
                </div>

                {/* Card Title & Tagline */}
                <h3 className="deck-card-title">
                  {card.title}
                </h3>
                <h4 className="deck-card-tagline">
                  {card.tagline}
                </h4>

                {/* Card Description */}
                <p className="deck-card-desc">
                  {card.desc}
                </p>

                {/* Tip box if available */}
                {card.tip && (
                  <div className="deck-card-tip-box">
                    <span>{card.tip}</span>
                  </div>
                )}

                {/* Interactive Action Buttons on Card Footer */}
                <div className="deck-card-footer-action">
                  {card.isIntro && (
                    <button
                      type="button"
                      className="deck-action-btn primary-start"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleNext();
                      }}
                    >
                      <span>ابدأ الخطوات</span>
                      <ArrowLeft size={18} />
                    </button>
                  )}

                  {card.hasAssistsLink && (
                    <button
                      type="button"
                      className="deck-action-btn secondary-assists"
                      onClick={(e) => {
                        e.stopPropagation();
                        const el = document.getElementById('tactical-cards-section');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                      }}
                    >
                      <Sparkles size={16} />
                      <span>دليل وسائل المساعدة بالأسفل ↓</span>
                    </button>
                  )}

                  {card.isFinal && (
                    <button
                      type="button"
                      className="deck-action-btn start-game-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onStart?.();
                      }}
                    >
                      <Play size={18} fill="currentColor" />
                      <span>ابدأ اللعب الآن 🚀</span>
                    </button>
                  )}

                  {!card.isIntro && !card.isFinal && !card.hasAssistsLink && (
                    <button
                      type="button"
                      className="deck-action-btn next-step-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleNext();
                      }}
                    >
                      <span>الخطوة التالية</span>
                      <ArrowLeft size={16} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Left Arrow (التقدم للكرت التالي) */}
        <button
          type="button"
          className="deck-nav-arrow arrow-left"
          onClick={handleNext}
          title="الكرت التالي"
          aria-label="الكرت التالي"
        >
          <ChevronLeft size={32} />
        </button>
      </div>

      {/* Clean Minimal Step Indicators (Simple 6-dot indicator only, no wide pill strip) */}
      <div className="deck-minimal-dots-row">
        {DECK_CARDS.map((c, i) => (
          <button 
            key={c.id} 
            type="button"
            className={`deck-minimal-dot ${i === currentIndex ? 'active' : ''}`}
            onClick={() => {
              if (animState !== null || i === currentIndex) return;
              if (i > currentIndex) handleNext();
              else handlePrev();
            }}
            title={c.title}
            aria-label={`الانتقال إلى خطوة: ${c.title}`}
          />
        ))}
      </div>
    </section>
  );
}

export default HowToPlayDeck;
