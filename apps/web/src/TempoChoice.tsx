import type { JSX } from "solid-js";
import { IconButton } from "./icons.tsx";
import { t } from "./settings.ts";

/** Slower and faster, around how fast it goes now. */
export function TempoChoice(props: {
  text: JSX.Element;
  by: number;
  onChange: (by: number) => void;
  names?: readonly [string, string];
  children?: JSX.Element;
}) {
  return (
    <div class="bpm">
      <IconButton
        icon="minus"
        label={props.names?.[0] ?? t().slower}
        onClick={() => props.onChange(-props.by)}
      />
      <strong>{props.text}</strong>
      <IconButton
        icon="plus"
        label={props.names?.[1] ?? t().faster}
        onClick={() => props.onChange(props.by)}
      />
      {props.children}
    </div>
  );
}
