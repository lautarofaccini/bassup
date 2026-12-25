import { GESTURE_PLUCKS, stringNumber } from "@bassup/core";
import { For, Show } from "solid-js";
import { Icon } from "./icons.tsx";
import { plucks } from "./orders.ts";
import { settings, t, tuning } from "./settings.ts";

/** What the bass can order, always in sight while playing. */
export function HandsFree(props: { skip?: string | undefined }) {
  const number = () => stringNumber(tuning(), tuning().strings.length - 1);
  const name = () => props.skip ?? t().skipPart;
  return (
    <Show when={settings.bassControl}>
      <p class="hands-free" classList={{ doing: plucks() > 0 }} title={name()}>
        <span class="hidden-text">
          {plucks() > 0
            ? `${plucks()}/${GESTURE_PLUCKS} ${name()}`
            : t().handsFree(number(), name())}
        </span>
        <b aria-hidden="true">{t().ordinal(number())}</b>
        <For each={Array.from({ length: GESTURE_PLUCKS }, (_, i) => i)}>
          {(i) => <i classList={{ on: i < plucks() }} />}
        </For>
        <Icon name="skip" />
      </p>
    </Show>
  );
}
