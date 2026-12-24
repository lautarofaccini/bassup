import { GESTURE_PLUCKS, stringNumber } from "@bassup/core";
import { Show } from "solid-js";
import { doing } from "./orders.ts";
import { settings, t, tuning } from "./settings.ts";

/** What the bass can order, always in sight while playing. */
export function HandsFree(props: { skip?: string | undefined }) {
  const last = () => tuning().strings.length - 1;
  return (
    <Show when={settings.bassControl} fallback={<small>{"\u00a0"}</small>}>
      <Show
        when={doing()}
        fallback={
          <small class="hands-free">
            {t().handsFree(
              stringNumber(tuning(), 0),
              stringNumber(tuning(), last()),
              props.skip ?? t().skipPart,
            )}
          </small>
        }
      >
        {(now) => (
          <small class="hands-free doing">
            {"● ".repeat(now().count)}
            {"○ ".repeat(GESTURE_PLUCKS - now().count)}
            {now().gesture === "skip" && props.skip ? props.skip : t().gestureNames[now().gesture]}
          </small>
        )}
      </Show>
    </Show>
  );
}
