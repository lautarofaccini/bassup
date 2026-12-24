/** One thing to learn: an exercise, or an exercise at a tempo. */
export interface DisciplineStep {
  readonly exercise: string;
  readonly bpm?: number | undefined;
}

/** Something a player may be good at, whatever the rest. Easiest first. */
export interface Discipline {
  readonly id: string;
  readonly steps: readonly DisciplineStep[];
  /** Steps of others that come before, for who starts from nothing. */
  readonly needs: readonly { readonly discipline: string; readonly steps: number }[];
}

export type StepState = "done" | "open" | "locked";

/** How a series on time at a tempo is remembered. */
export const tempoKey = (exercise: string, bpm: number) => `${exercise}@${bpm}`;
export const stepKey = ({ exercise, bpm }: DisciplineStep) =>
  bpm === undefined ? exercise : tempoKey(exercise, bpm);

export function isStepDone(step: DisciplineStep, passed: ReadonlySet<string>): boolean {
  const { exercise, bpm } = step;
  if (bpm === undefined) return passed.has(exercise);
  return [...passed].some((key) => {
    const [id, reached] = key.split("@");
    return id === exercise && Number(reached) >= bpm;
  });
}

/** New things at the same time, so that a hard one does not stop the rest. */
const AT_ONCE = 2;

/**
 * Each discipline goes at its own pace. It opens when what it needs is done, or
 * when the player already knows something of it.
 */
export function stepStates(
  disciplines: readonly Discipline[],
  passed: ReadonlySet<string>,
  playable: (exercise: string) => boolean = () => true,
): Map<string, StepState[]> {
  const done = new Map(
    disciplines.map(({ id, steps }) => [id, steps.map((step) => isStepDone(step, passed))]),
  );
  /** What cannot be played with these settings does not hold anything back. */
  const covered = (id: string) => {
    const { steps = [] } = disciplines.find((each) => each.id === id) ?? {};
    return steps.filter(({ exercise }, i) => done.get(id)?.[i] || !playable(exercise)).length;
  };
  return new Map(
    disciplines.map(({ id, steps, needs }) => {
      const own = done.get(id) ?? [];
      const isOpen =
        own.some(Boolean) || needs.every((need) => covered(need.discipline) >= need.steps);
      let free = isOpen ? AT_ONCE : 0;
      const states = steps.map(({ exercise }, i): StepState => {
        if (own[i]) return "done";
        return playable(exercise) && free-- > 0 ? "open" : "locked";
      });
      return [id, states];
    }),
  );
}
