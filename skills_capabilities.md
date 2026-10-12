# Skills & Capabilities Specification — «مين قدّا؟» (Min Adda?)

> **File:** `skills.md`  
> **Target System:** AI Agents, Antigravity Agent Workflows, Senior Full-Stack Engineers  
> **Project Scope:** Syrian Culture Trivia Web Platform (Interactive Couch/Party Trivia Board)  
> **Status:** Active Reference Manual  

---

## 1. Overview & Architectural Stack

To build, maintain, and expand the **«مين قدّا؟»** trivia application without regression or architectural drifting, an AI Agent or developer environment must equip and trigger the following specialized skills:

| Skill Domain | Recommended Tech Stack | Primary Responsibility |
| :--- | :--- | :--- |
| **Frontend UI/UX** | React 18+ / Next.js 14+ (App Router), Tailwind CSS, Lucide Icons | Responsive interactive grid (TV/Desktop first), RTL styling, smooth animations |
| **State & Engine** | React Context / Zustand / Redux Toolkit | Turn manager, round transitions, countdown timers, mathematical early-win detection |
| **Database & Seeding** | Supabase (PostgreSQL), Edge Functions / Node scripts | Schema migrations, JSON ingestion (`syrian_trivia_questions.json`), non-repeating random pulls |
| **Tactical Game Mechanics** | Pure TypeScript Logic Units | Lifelines execution (Trap, Pit, AI Card, 2x Points, Hint, etc.), negative score calculation |
| **Audio & SFX** | Web Audio API / Howler.js | Party trivia feedback (countdown ticking, buzzer, steal chime, card activation) |
| **AI Safeguards** | Schema validators (Zod) & System Prompts | Preservation of ambiguous phrasing, strict 200/400/800 scoring, anti-hallucination barriers |

---

## 2. Detailed Skills Breakdown

### Skill 1: Frontend & Board Interface (`ui-board-design`)
* **Role:** Building the central fullscreen TV/projector-friendly board and question modals.
* **Core Competencies:**
  * **RTL Layout Mastery:** Strict Arabic right-to-left layout compliance using Tailwind (`dir="rtl"`, custom typography like *Cairo* or *Tajawal*).
  * **Interactive Jeopardy Grid:** 
    * 6 active category columns.
    * Dual-column layout per category (Team A section vs. Team B section).
    * Three-tier point buttons: `200`, `400`, `800`.
    * Disabled/dimmed states for answered questions (`consumed` status).
  * **Locked/Future Categories Effect:**
    * Applying backdrop blur, grayscale filters, and overlay badges reading **«قريباً»** for future/unreleased categories without triggering navigation or click events.
  * **Question Modal & Presenter Deck:**
    * Modal overlay with high contrast and legibility for distant viewing.
    * Displaying point values, category names, question text, and lifeline triggers.
    * Host control buttons: `إجابة صحيحة`, `تحويل للسرقة (10s)`, `كشف الإجابة`, `إيقاف مؤقت / Pause`.

---

### Skill 2: Game Engine & Logic Management (`engine-state-manager`)
* **Role:** Managing match loops, timers, score states, and early elimination triggers.
* **Core Competencies:**
  * **Strict Turn Oscillation:**
    * Team A and Team B alternate turns selecting questions regardless of steal results or lifeline interruptions.
  * **Dual-Tier Timer Management:**
    * Primary turn: `30 seconds`.
    * Steal phase: `10 seconds` upon mistake or expiration.
    * Pause/Resume logic for game coordinator interruptions.
  * **Mathematical Early-Win Trigger:**
    * Calculate total unrevealed points remaining on the board:
      $$\text{RemainingPoints} = \sum_{q \in \text{Unplayed}} \text{points}(q)$$
    * Calculate current absolute delta between teams:
      $$\Delta_{\text{score}} = |\text{Score}_A - \text{Score}_B|$$
    * Trigger instant win state if:
      $$\Delta_{\text{score}} > \text{RemainingPoints}$$
  * **Score Reconciliation:**
    * Support manual score modifications (`+` / `-`) for host adjustments.
    * Permit signed integer scores to drop below zero (negative scoring active).

---

### Skill 3: Lifeline & Tactical Cards Dispatcher (`tactical-card-logic`)
* **Role:** Executing the pre-question and in-question power-up cards selected during match draft.
* **Core Competencies:**
  * **Card Concurrency Rule:** Maximum 1 card per question. Zero card combining.
  * **Draft Engine:** Each team picks exactly 4 cards out of 8 before the match starts:
    1. **Double Points ($2\times$):** Pre-question activation. Multiplies question value by 2 for correct answers.
    2. **الحفرة (The Pit):** Pre-question activation. If answered correctly, the team gains points AND the opponent loses an equal amount.
    3. **الفخ (The Trap):** Post-reveal activation. Forces the question onto the opponent. If the opponent fails, the points are deducted exclusively from the opponent's score (punitive deduction).
    4. **الذكاء الاصطناعي (AI Card):** Post-reveal activation. Displays the explicit final answer or a 90% revealing clue.
    5. **تلميح (Hint):** Post-reveal activation. Displays subtle clue text without giving away the exact solution.
    6. **تمديد الوقت (+30s):** Adds 30 seconds to the active timer.
    7. **اتصال بصديق (Call a Friend):** Freezes main timer for 60 seconds with phone call UI.
    8. **جاوب جوابين (Double Chance):** Grants two guess attempts before failing.
  * **Steal Quarantine:** All cards are disabled during the 10-second steal opportunity.

---

### Skill 4: Database Seeding & Non-Repeating Query Logic (`database-seeding`)
* **Role:** Managing Supabase/PostgreSQL schema and querying 72 verified Syrian trivia questions.
* **Core Competencies:**
  * **JSON Seeding:** Automated parsing and inserting from `syrian_trivia_questions.json` into the `questions` table.
  * **Table Schema:**
    ```sql
    CREATE TABLE questions (
      id SERIAL PRIMARY KEY,
      category TEXT NOT NULL,
      points INTEGER NOT NULL CHECK (points IN (200, 400, 800)),
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      hint TEXT NOT NULL,
      ai_hint TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    ```
  * **Session Memory & Exclusion:**
    * Tracking played question IDs within the active session state (`used_question_ids[]`).
    * Round 1 extracts 36 questions (6 categories × 3 levels × 2 teams).
    * Round 2 consumes the remaining 36 questions with zero repetition.

---

### Skill 5: Audio & Sound Effects Engine (`sfx-audio-engine`)
* **Role:** Audio cues designed for party engagement and tension building.
* **Core Competencies:**
  * **Synthesized / Sampled Event Cues:**
    * Clock ticking sound for the last 5 seconds of the 30s timer.
    * Urgent rapid tick for the 10s steal countdown.
    * Success chime for valid answers.
    * Buzzer for invalid answers and trap triggers.
    * Card deployment SFX (dramatic swoosh/flame effect).
  * **Host Mute / Volume Controller:** Master toggle for party environments with background music.

---

### Skill 6: AI Guardrails & Prompt Integrity (`guardrails-enforcer`)
* **Role:** Ensuring that any AI agent working on code, questions, or extensions strictly obeys project rules.
* **Core Competencies:**
  * **Fixed Scoring Enforcement:** Reject attempts to use legacy point values (`100`, `600`, `1000`). Only `200`, `400`, `800` are valid.
  * **Content Ambiguity Rule:** Questions must remain concise, direct, and free of giveaway clues in the question text.
  * **Category Lock:** Never introduce extra active categories to the primary 6 MVP categories without explicit authorization.

---

## 3. Recommended Antigravity Agent Configuration

When registering skills within Antigravity or similar agent environments, configure the agent profile as follows:

```yaml
agent:
  name: "MinAdda-Core-Engineer"
  description: "Specialized Full-Stack & Game Logic Engineer for the Syrian Trivia App"
  primary_language: "Arabic (Syrian context), TypeScript"
  skills:
    - name: "ui-board-design"
      path: "./skills/ui-board-design.md"
    - name: "engine-state-manager"
      path: "./skills/engine-state-manager.md"
    - name: "tactical-card-logic"
      path: "./skills/tactical-card-logic.md"
    - name: "database-seeding"
      path: "./skills/database-seeding.md"
    - name: "sfx-audio-engine"
      path: "./skills/sfx-audio-engine.md"
    - name: "guardrails-enforcer"
      path: "./skills/guardrails-enforcer.md"
  constraints:
    - "Strict 200/400/800 points hierarchy"
    - "Two-round session lifecycle (36 questions per round = 72 total)"
    - "Strict turn alternation unaffected by steals"
    - "No card stacking (max 1 card per question)"
```