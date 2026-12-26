import { For, Show } from "solid-js";

/** Lines of 24 by 24. The second list is filled. */
const SHAPES = {
  today: ["", "M7 4l13 8-13 8z"],
  path: [
    "M3 6h18M3 12h18M3 18h18",
    "M4.6 6a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0M9.6 12a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0M14.6 18a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0",
  ],
  play: [
    "M9 18V5l11-2v12",
    "M3.6 18a2.7 2.7 0 1 0 5.4 0a2.7 2.7 0 1 0-5.4 0M14.6 15a2.7 2.7 0 1 0 5.4 0a2.7 2.7 0 1 0-5.4 0",
  ],
  gear: ["M5 3v18M12 3v18M19 3v18", "M2.5 13h5v4h-5zM9.5 6h5v4h-5zM16.5 12h5v4h-5z"],
  fork: ["M8 3v7a4 4 0 0 0 8 0V3M12 14v7", ""],
  mic: ["M5 11a7 7 0 0 0 14 0M12 18v3", "M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z"],
  camera: ["", "M3 7h13v10H3zM16 12l5-4v8z"],
  start: ["", "M7 4l13 8-13 8z"],
  stop: ["", "M5 5h14v14H5z"],
  pause: ["", "M6 4h4v16H6zM14 4h4v16h-4z"],
  skip: ["", "M4 4l11 8-11 8zM16 4h4v16h-4z"],
  download: ["M12 3v12M6 10l6 6 6-6M4 21h16", ""],
  close: ["M5 5l14 14M19 5L5 19", ""],
  help: [
    "M8 8.5a4 4 0 1 1 5.6 3.7c-1.1.5-1.6 1.2-1.6 2.8",
    "M10.5 19.4a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0",
  ],
  check: ["M4 13l5 5L20 6", ""],
  again: ["M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5", ""],
  plus: ["M12 4v16M4 12h16", ""],
  minus: ["M4 12h16", ""],
  target: ["M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0", "M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0"],
  metronome: ["M8 3h8l4 18H4zM12 17l5-11", ""],
  sound: ["M16.5 9a4.5 4.5 0 0 1 0 6", "M4 9h4l5-4v14l-5-4H4z"],
  voice: ["M3 4h18v12H11l-5 5v-5H3zM8 10h8", ""],
  hand: ["M8 12V5M12 11V3M16 12V5M8 12a6 6 0 1 0 11 3v-5", ""],
  user: ["M4 21a8 8 0 0 1 16 0", "M8 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0"],
  flask: ["M9 3h6M10 3v6L4.5 20h15L14 9V3", ""],
  arrow: ["M4 12h15M13 5l7 7-7 7", ""],
  back: ["M20 12H5M11 5l-7 7 7 7", ""],
  eye: ["M2 12c5-8 15-8 20 0c-5 8-15 8-20 0z", "M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0"],
  tab: ["M3 5h18M3 12h5M14 12h7M3 19h11M20 19h1", "M9.5 9h3v6h-3zM15.5 16h3v6h-3z"],
  bass: [
    "M11 13L20.4 3.6M17.4 3.2l3.4 3.4",
    "M15.8 9.4C15 8.2 13.6 8.8 12.4 10C11.4 11 11 8.6 9.2 6.8C7.6 5.4 5.6 7 6.4 9C7 10.6 6.4 11.8 5 12.8C2.4 14.6 1.6 17.6 4 20C6.4 22.4 9.4 21.6 11.2 19C12.2 17.6 13.4 17 15 17.6C17 18.4 18.4 16.6 17 15C15.4 13.2 13 13 14 12C15.2 10.8 16.6 10.6 15.8 9.4zM7 14.6l2.4 2.4l-1.5 1.5l-2.4-2.4z",
  ],
  guitar: [
    "M13 11L20.4 3.6M18 2.6l3.4 3.4",
    "M15.6 8.4C13.8 6.6 11 6.8 9.8 8.8C9.2 10 8.8 10.4 7.6 10.6C5 11 2.8 12.2 2.2 14.6C1.6 17 2.4 18.8 3.8 20.2C5.2 21.6 7 22.4 9.4 21.8C11.8 21.2 13 19 13.4 16.4C13.6 15.2 14 14.8 15.2 14.2C17.2 13 17.4 10.2 15.6 8.4zM8 13.2a2.8 2.8 0 1 0 2.8 2.8a2.8 2.8 0 0 0-2.8-2.8z",
  ],
  trash: ["M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15", ""],
} as const;

export type IconName = keyof typeof SHAPES;

export function Icon(props: { name: IconName }) {
  const shape = () => SHAPES[props.name];
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path class="lines" d={shape()[0]} />
      <path class="filled" fill-rule="evenodd" d={shape()[1]} />
    </svg>
  );
}

/** A button without words: the name is for who does not see it, or waits over it. */
export function IconButton(props: {
  icon: IconName;
  label: string;
  onClick: () => void;
  pressed?: boolean | undefined;
  disabled?: boolean | undefined;
  class?: string | undefined;
}) {
  return (
    <button
      type="button"
      class={`icon-button ${props.class ?? ""}`}
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onClick={() => props.onClick()}
    >
      <Icon name={props.icon} />
    </button>
  );
}

/** One of a few, all in sight. */
export function Segments<T extends string | number | null>(props: {
  label: string;
  /** The label is read too. */
  shown?: boolean;
  /** What it is for. */
  hint?: string;
  value: T;
  options: readonly (readonly [T, string, string?])[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset class="segments">
      <legend classList={{ "hidden-text": !props.shown }}>
        {props.label}
        <Show when={props.hint}>
          <small class="hint">{props.hint}</small>
        </Show>
      </legend>
      <For each={props.options}>
        {([value, text, name]) => (
          <button
            type="button"
            aria-label={name}
            aria-pressed={props.value === value}
            onClick={() => props.onChange(value)}
          >
            {text}
          </button>
        )}
      </For>
    </fieldset>
  );
}
