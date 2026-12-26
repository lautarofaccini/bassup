import { FASTEST_BPM, SLOWEST_BPM } from "@bassup/core";
import { createEffect, type JSX } from "solid-js";
import { IconButton } from "./icons.tsx";
import { t } from "./settings.ts";

const STEP = 5;

/** Less and more, around how much it is now. */
export function Stepper(props: {
  text: JSX.Element;
  names: readonly [less: string, more: string];
  onChange: (by: 1 | -1) => void;
  children?: JSX.Element;
}) {
  return (
    <div class="bpm">
      <IconButton icon="minus" label={props.names[0]} onClick={() => props.onChange(-1)} />
      <strong>{props.text}</strong>
      <IconButton icon="plus" label={props.names[1]} onClick={() => props.onChange(1)} />
      {props.children}
    </div>
  );
}

/** Any tempo can be written. The buttons are the fast way. */
export function TempoChoice(props: {
  bpm: number;
  onChange: (bpm: number) => void;
  children?: JSX.Element;
}) {
  let field!: HTMLInputElement;
  const change = (bpm: number) =>
    props.onChange(Math.min(FASTEST_BPM, Math.max(SLOWEST_BPM, Math.round(bpm))));
  const restore = () => {
    field.value = String(props.bpm);
  };
  function write() {
    const bpm = Number(field.value);
    if (bpm > 0 && bpm !== props.bpm) change(bpm);
    restore();
  }
  createEffect(() => {
    const now = String(props.bpm);
    // Not while it is being written.
    if (document.activeElement !== field) field.value = now;
  });
  return (
    <Stepper
      names={[t().slower, t().faster]}
      onChange={(by) => change(props.bpm + by * STEP)}
      text={
        <label>
          <input
            ref={field}
            type="text"
            inputmode="numeric"
            maxlength={3}
            autocomplete="off"
            onFocus={() => field.select()}
            onBlur={write}
            onKeyDown={(event) => {
              if (event.key === "Escape") restore();
              if (event.key === "Enter" || event.key === "Escape") field.blur();
            }}
          />
          <span>BPM</span>
        </label>
      }
    >
      {props.children}
    </Stepper>
  );
}
