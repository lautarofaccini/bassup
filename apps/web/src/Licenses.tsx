import { createResource } from "solid-js";
import { Inner } from "./Shell.tsx";
import { t } from "./settings.ts";

const read = async () => (await fetch("/licenses.txt")).text();

export function Licenses(props: { onBack: () => void }) {
  const [text] = createResource(() => read().catch(() => ""));
  return (
    <Inner title={t().licenses} onBack={props.onBack}>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, also with the keyboard. */}
      <pre class="licenses" tabindex="0">
        {text()}
      </pre>
    </Inner>
  );
}
