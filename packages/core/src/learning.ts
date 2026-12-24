import {
  type ItemProgress,
  type NeckQuestion,
  nextQuestion,
  questionKey,
  recordAnswer,
} from "./neck-map.ts";

/** Right answers in a row that make a new note a known one. */
const LEARNED = 2;
/** New notes at the same time. More than this is a memory test, not a lesson. */
const AT_ONCE = 2;

export interface Asked {
  readonly question: NeckQuestion;
  /** The first time it is shown on the neck, and not asked. */
  readonly guided: boolean;
}

/**
 * Asks for notes at random, and brings the new ones little by little: it shows one,
 * asks for it soon after, and waits until it is known before showing many more.
 */
export function createLearning(
  /** The new ones come in this order. */
  questions: readonly NeckQuestion[],
  known: (question: NeckQuestion) => boolean,
  weights: Map<string, ItemProgress>,
  random: () => number = Math.random,
) {
  const inUse = questions.filter(known);
  const toCome = questions.filter((question) => !inUse.includes(question));
  /** Right answers in a row of the new ones. */
  const learning = new Map<string, number>();
  /** Shown and still not asked. */
  let shown: NeckQuestion[] = [];
  let previous: NeckQuestion | null = null;
  let failed = false;

  const ask = (question: NeckQuestion, guided: boolean): Asked => {
    previous = question;
    return { question, guided };
  };
  return {
    next(): Asked {
      const isWaiting = shown[0] && (shown.length === AT_ONCE || shown[0] !== previous);
      if (shown[0] && isWaiting) return ask(shown.shift() as NeckQuestion, false);
      const isFree = learning.size < AT_ONCE && !failed;
      const fresh = isFree || inUse.length === 0 ? toCome.shift() : undefined;
      if (fresh) {
        inUse.push(fresh);
        shown.push(fresh);
        learning.set(questionKey(fresh), 0);
        return ask(fresh, true);
      }
      const question = nextQuestion(inUse, weights, previous, random);
      shown = shown.filter((each) => each !== question);
      return ask(question, false);
    },
    answer(question: NeckQuestion, right: boolean) {
      const key = questionKey(question);
      failed = !right;
      weights.set(key, recordAnswer(weights.get(key), right));
      const streak = learning.get(key);
      if (streak === undefined && right) return;
      if (right && (streak ?? 0) + 1 >= LEARNED) learning.delete(key);
      else learning.set(key, right ? (streak ?? 0) + 1 : 0);
    },
    /** It was shown a little while ago, or it was missed. */
    isNew: (question: NeckQuestion) => learning.has(questionKey(question)),
    /** There is nothing left to learn here. */
    isDone: () => toCome.length === 0 && learning.size === 0,
  };
}
