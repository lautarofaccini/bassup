import { stringNumber } from "@bassup/core";
import { Show } from "solid-js";
import { settings, t, tuning } from "./settings.ts";

/** What the bass can order, always in sight while playing. */
export function HandsFree(props: { skip?: string | undefined }) {
  const last = () => tuning().strings.length - 1;
  return (
    <Show when={settings.bassControl} fallback={<small>{"\u00a0"}</small>}>
      <small class="hands-free">
        {t().handsFree(
          stringNumber(tuning(), 0),
          stringNumber(tuning(), last()),
          props.skip ?? t().skipPart,
        )}
      </small>
    </Show>
  );
}
