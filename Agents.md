# AGENTS.md — System Context, Game Architecture & Implementation Roadmap

## 1. Project Overview & Identity
- **Official Game Title:** «مين قدا؟» (Min Adda?).
- **Core Concept:** An interactive, competitive trivia web application focused on authentic Syrian culture, inspired by party-style quiz games (like سين جيم).
- **Match Dynamic:** A head-to-head turn-based battle between two teams:
  - **الفريق الأحمر** (Red Team) vs. **الفريق الأزرق** (Blue Team).
- **Target Audience:** Culturally knowledgeable players, family gatherings, and friends competing in Syrian dialect, classic television/drama, culinary traditions, geography, and nostalgic media.
- **Current State:** The database foundation (MVP stage) is complete with exactly **72 verified, concise, and ambiguous questions** across **6 categories**, structured and exported to `syrian_trivia_questions.json`.

---

## 2. Game Architecture & Core Mechanics

### Rounds & Board Setup
- **Total Rounds:** Exactly 2 distinct rounds per game session (الجولة الأولى & الجولة الثانية).
- **Category Board:** Displays the 6 active category columns, with cards representing the 3 official score tiers.
- **Question Consumption per Session:**
  - Each round exhausts 2 questions per difficulty tier across all categories (1 for Team A, 1 for Team B).
  - Round consumption: 6 categories × 6 questions = 36 questions per round.
  - Full match consumption: Exactly 72 questions across both rounds with zero question repetition.

### Points Scale & Timer Calibration
- Fixed geometric 3-tier difficulty ladder:
  - **200 نقطة (سهل):** 30-second countdown timer.
  - **400 نقطة (متوسط):** 60-second countdown timer.
  - **800 نقطة (صعب / تحدي):** 90-second countdown timer.
- Designed specifically to allow strategic comebacks (ريمونتادا) and maximize the high-risk leverage of the Double Points ($x2$) modifier (e.g., an 800-point question becomes 1600 points).

### Question Phrasing Rule (Strict Ambiguity)
- Questions must remain **concise, direct, and completely devoid of giveaway clues or keyword hints**. They must strictly evaluate pure, unassisted recall from memory without hand-holding.

### Lifelines & Modifiers (وسائل المساعدة والمعدِّلات — الكروت التكتيكية الـ 8)
- **دبل النقاط (`double`):** مضاعفة نقاط السؤال قبل فتحه، مع مخاطرة مضاعفة الخصم عند الخطأ.
- **درع الحماية (`shield`):** يُفعّل قبل السؤال لإبطال فخ الخصم والحماية من أي خسارة نقاط.
- **الفخ (`trap`):** يُنصب على الخصم، فإذا أخطأ في سؤاله يُخصم منه ضعف النقاط كعقوبة.
- **تبديل السؤال (`swap`):** استبدال السؤال بعد رؤيته بسؤال جديد كلياً من نفس الفئة والقيمة.
- **اسأل الـAi (`ai`):** كشف تلميح ذكي وموجز يساعد الفريق في استنتاج الإجابة.
- **اتصل بصديق (`expert`):** إضافة 30 ثانية كاملة لعداد التفكير والتشاور.
- **سرقة السؤال (`steal`):** يُفعّله الخصم فور فتح السؤال لخطفه فوراً دون انتظار انتهاء وقت الفريق الأساسي.
- **تجميد الخصم (`freeze`):** تجميد الفريق الخصم ومنعه من محاولة سرقة السؤال.

---

## 3. Categories & Question Distribution (الفئات وتوزيع الـ 72 سؤالاً)

The database consists of 6 balanced categories, each containing 12 questions (4 × 200 pts, 4 × 400 pts, 4 × 800 pts):

1. **مشاهير وشخصيات سورية:** أدباء، فنانون، رواد تاريخيون ورياضيون (IDs: 1 – 12).
2. **أمثال ومصطلحات محكية:** أمثال شعبية منسية، تعبيرات يومية، ومصطلحات مناطقية (IDs: 13 – 24).
3. **دراما وتلفزيون سوري:** مسلسلات شامية، كوميدية، واجتماعية (IDs: 25 – 36).
4. **جغرافيا ومعالم وآثار:** أنهار، أسواق قديمة، قلاع، مواقع تاريخية، وينابيع (IDs: 37 – 48).
5. **مطبخ ونَفَس أكل:** طبخات تراثية، حلويات شهيرة، وأسرار المونة (IDs: 49 – 60).
6. **سبيستون وجيل الطيبين:** أسئلة نصية دقيقة حول شارات، كواكب، وشخصيات مركز الزهرة (IDs: 61 – 72).

---

## 4. Database Schema (`questions` Table)

Every item in `syrian_trivia_questions.json` adheres to the following structure:
```json
{
  "id": 1,
  "category": "مشاهير وشخصيات سورية",
  "points": 200,
  "question": "من هو الشاعر السوري المعروف بقصائد الحب والسياسة وولد في دمشق؟",
  "answer": "نزار قباني",
  "hint": "صاحب دواوين «قالت لي السمراء» و«هوامش على دفتر النكسة».",
  "ai_hint": "نزار قباني"
}