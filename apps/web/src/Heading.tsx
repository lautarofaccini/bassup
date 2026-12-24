import { Show } from "solid-js";

/** How much smaller the second name of a note is. */
const SECOND = 0.42;

/** The big text. Its size depends on its length, so it takes a single line. */
export function Heading(props: { text: string | number }) {
  /** "C (Do)" has a name and another one. */
  const parts = () => /^(\S+) (\(.+\))$/.exec(String(props.text));
  const main = () => parts()?.[1] ?? String(props.text);
  const second = () => parts()?.[2];
  const letters = () => Math.max(2, main().length, SECOND * (second()?.length ?? 0));
  return (
    <h1 style={{ "--letters": letters() }}>
      {main()}
      <Show when={second()}>
        {" "}
        <span class="second">{second()}</span>
      </Show>
    </h1>
  );
}
