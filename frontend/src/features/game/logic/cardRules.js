/**
 * cardRules.js
 * Pure rules and validation logic for all 8 tactical cards in Men Kadda:
 * - Before-question cards: double, shield, trap, freeze
 * - After-question cards: steal, swap, ai, expert
 * 
 * Free of React state and Supabase dependencies.
 */

export const PRE_QUESTION_CARD_IDS = ['double', 'shield', 'trap', 'freeze'];
export const POST_QUESTION_CARD_IDS = ['steal', 'swap', 'ai', 'expert'];

/**
 * Validates whether a tactical card can be activated from the GameBoard (before seeing the question).
 * 
 * @param {Object} card
 * @param {Object} context
 * @param {string} context.currentTurn 'Team A' | 'Team B'
 * @param {string} context.teamSide 'Team A' | 'Team B' (the team that owns this card slot)
 * @param {boolean} [context.isTrapActive=false] Whether opponent has placed a trap against the active team
 * @param {string} [context.activeTeamName]
 * @param {string} [context.targetTeamName]
 * @returns {{ allowed: boolean, toastMessage?: string | ((isNext: boolean) => string), cardType?: 'trap' | 'shield' | 'standard_pre' }}
 */
export function validateBoardCardActivation(card, {
  currentTurn,
  teamSide,
  isTrapActive = false,
  activeTeamName = '',
  targetTeamName = ''
}) {
  if (!card) {
    return { allowed: false, toastMessage: 'بطاقة غير صالحة' };
  }

  if (!card.available) {
    return { allowed: false, toastMessage: `تم استخدام بطاقة «${card.title}» مسبقاً` };
  }

  // Cards with 'after' timing cannot be activated from the GameBoard
  if (card.timingType === 'after') {
    return {
      allowed: false,
      toastMessage: `وسيلة «${card.title}» تُستخدم بعد ما تشوف السؤال من داخل نافذة السؤال 💡`
    };
  }

  const isCurrentTeam = currentTurn === teamSide;

  // Trap card (الفخ): MUST be activated by the opponent against the active team!
  if (card.id === 'trap') {
    if (isCurrentTeam) {
      return { allowed: false, toastMessage: 'الفخ ينصبه الفريق الخصم للإيقاع بك!' };
    }
    return {
      allowed: true,
      cardType: 'trap',
      toastMessage: (isNext) => isNext
        ? `💣 تم نصب الفخ! إذا أخطأ ${targetTeamName || 'الخصم'} سينخصم منه قيمة نقاط السؤال!`
        : 'تم إلغاء نصب الفخ'
    };
  }

  // Other before-question cards (double, shield, freeze): ONLY the active team can activate
  if (!isCurrentTeam) {
    return {
      allowed: false,
      toastMessage: `ليس دورك الآن، الدور الحالي لـ ${activeTeamName || 'الفريق صاحب الدور'}`
    };
  }

  // Shield card (درع الحماية - Issue C):
  // Protects against opponent's active Trap. If no Trap is active against the team,
  // reject activation so the card is preserved rather than consumed uselessly.
  if (card.id === 'shield') {
    if (!isTrapActive) {
      return {
        allowed: false,
        toastMessage: 'لا يوجد فخ منصوب من الخصم لإبطاله! احتفظ بالدرع لوقت الحاجة 🛡️'
      };
    }
    return {
      allowed: true,
      cardType: 'shield',
      toastMessage: (isNext) => isNext
        ? '🛡️ تم تفعيل درع الحماية وإبطال فخ الخصم!'
        : 'تم إلغاء تفعيل درع الحماية'
    };
  }

  return { allowed: true, cardType: 'standard_pre' };
}

/**
 * Validates whether a tactical card can be activated from inside the QuestionModal.
 * 
 * @param {string} cardId
 * @param {Object} context
 * @param {string} context.currentTurn 'Team A' | 'Team B'
 * @param {string} context.clickingTeam 'Team A' | 'Team B'
 * @param {number} context.timeLeft
 * @param {boolean} context.isFreezeActive
 * @param {string} [context.activeTeamName]
 * @returns {{ allowed: boolean, toastMessage?: string }}
 */
export function validateModalCardActivation(cardId, {
  currentTurn,
  clickingTeam,
  timeLeft,
  isFreezeActive = false,
  activeTeamName = 'الفريق الأول'
}) {
  // Pre-question cards cannot be used inside the QuestionModal
  if (PRE_QUESTION_CARD_IDS.includes(cardId)) {
    return { allowed: false, toastMessage: 'هذه الوسيلة تُستخدم قبل السؤال من لوحة اللعب حصراً!' };
  }

  if (timeLeft < 0) {
    return { allowed: false, toastMessage: 'لا يمكن استخدام وسائل المساعدة خلال الوقت الإضافي للخصم' };
  }

  const isCurrentTurnClicking = currentTurn === clickingTeam;

  // Steal card (سرقة السؤال): MUST be used by the OPPONENT team!
  if (cardId === 'steal') {
    if (isCurrentTurnClicking) {
      return { allowed: false, toastMessage: 'وسيلة سرقة السؤال يستخدمها الفريق الخصم لخطف سؤالك!' };
    }

    // If the active team had activated "freeze" beforehand, steal is blocked
    if (isFreezeActive) {
      return {
        allowed: false,
        toastMessage: `لا يمكن السرقة! قام ${activeTeamName} بتفعيل «تجميد الخصم» مسبقاً لحماية سؤاله!`
      };
    }

    return { allowed: true };
  }

  // Standard lifelines (swap, ai, expert): ONLY the active team can use
  if (!isCurrentTurnClicking) {
    return { allowed: false, toastMessage: 'وسائل المساعدة يستخدمها الفريق صاحب الدور فقط' };
  }

  return { allowed: true };
}
