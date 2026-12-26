import { createUniqueId, For, Show } from "solid-js";
import { Icon, type IconName } from "./icons.tsx";

/** What something is, and what it is for. */
export function Named(props: { name: string; hint?: string | undefined }) {
  return (
    <>
      {props.name}
      <Show when={props.hint}>
        <small class="hint">{props.hint}</small>
      </Show>
    </>
  );
}

/** Opens another screen. Says what is in it. */
export function Way(props: { icon: IconName; name: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" class="wide" onClick={() => props.onClick()}>
      <Icon name={props.icon} />
      <span>
        <Named name={props.name} hint={props.hint} />
      </span>
    </button>
  );
}

/** Turns something on or off. Says what it does without having to press it. */
export function Switch(props: {
  icon: IconName;
  name: string;
  hint: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = createUniqueId();
  return (
    <button
      type="button"
      role="switch"
      class="switch"
      aria-checked={props.on}
      aria-labelledby={`${id}-name`}
      aria-describedby={`${id}-hint`}
      onClick={() => props.onChange(!props.on)}
    >
      <Icon name={props.icon} />
      <span>
        <span id={`${id}-name`}>{props.name}</span>
        <small id={`${id}-hint`} class="hint" aria-hidden="true">
          {props.hint}
        </small>
      </span>
      <i aria-hidden="true" />
    </button>
  );
}

export function Choice<T extends string | number>(props: {
  label: string;
  hint?: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <label>
      <Named name={props.label} hint={props.hint} />
      <select
        onChange={(event) => {
          const chosen = props.options[event.currentTarget.selectedIndex];
          if (chosen) props.onChange(chosen[0]);
        }}
      >
        <For each={props.options}>
          {([value, text]) => (
            <option value={value} selected={value === props.value}>
              {text}
            </option>
          )}
        </For>
      </select>
    </label>
  );
}

export function Check(props: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label class="check">
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(event) => props.onChange(event.currentTarget.checked)}
      />
      <span>
        <Named name={props.label} hint={props.hint} />
      </span>
    </label>
  );
}
