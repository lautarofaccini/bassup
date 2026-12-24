import { GESTURE_PLUCKS, type Gesture, stringNumber } from "@bassup/core";
import { For, Show } from "solid-js";
import { Icon } from "./icons.tsx";
import { doing } from "./orders.ts";
import { settings, t, tuning } from "./settings.ts";

const GESTURES: readonly Gesture[] = ["pause", "skip"];

/** What the bass can order, always in sight while playing. */
export function HandsFree(props: { skip?: string | undefined }) {
  const last = () => tuning().strings.length - 1;
  const number = (gesture: Gesture) => stringNumber(tuning(), gesture === "pause" ? 0 : last());
  const name = (gesture: Gesture) =>
    gesture === "skip" ? (props.skip ?? t().skipPart) : t().gestureNames.pause;
  const counted = (gesture: Gesture) => {
    const now = doing();
    return now?.gesture === gesture ? now.count : 0;
  };
  return (
    <Show when={settings.bassControl}>
      <p class="hands-free">
        <span class="hidden-text">
          {doing()
            ? `${doing()?.count}/${GESTURE_PLUCKS} ${name(doing()?.gesture ?? "pause")}`
            : t().handsFree(number("pause"), number("skip"), name("skip"))}
        </span>
        <For each={GESTURES}>
          {(gesture) => (
            <span
              class="order"
              classList={{ doing: counted(gesture) > 0 }}
              title={name(gesture)}
              aria-hidden="true"
            >
              <b>{t().ordinal(number(gesture))}</b>
              <For each={Array.from({ length: GESTURE_PLUCKS }, (_, i) => i)}>
                {(i) => <i classList={{ on: i < counted(gesture) }} />}
              </For>
              <Icon name={gesture} />
            </span>
          )}
        </For>
      </p>
    </Show>
  );
}
