/** More changes than this and it is not read by anybody. */
const MOST = 400;

/** What the screen says now, in a few words. */
function read(): string {
  const main = document.querySelector("main.stage");
  if (!main) return "";
  const text = (selector: string) =>
    [...main.querySelectorAll(selector)].map((each) => each.textContent?.trim()).join(" ");
  const notes = [...main.querySelectorAll(".series li")]
    .map((each) => {
      const [label = "", under = ""] = [...each.childNodes].map((node) => node.textContent?.trim());
      const state = each.classList.contains("active")
        ? `[${label}]`
        : each.classList.contains("good")
          ? `${label}✓`
          : each.classList.contains("bad")
            ? `${label}✗${under}`
            : label;
      return state;
    })
    .join(" ");
  const phase = main.className.replace(/\b(stage|exercise)\b/g, "").trim();
  return [
    phase.replace(/\s+/g, " "),
    text(".panel .big"),
    text(".panel .feedback > :not(.beats), .panel .feedback:not(:has(> *))"),
    notes,
    main.querySelector(".neck")?.getAttribute("aria-label") ?? "",
  ].join(" | ");
}

/** Writes down what the player sees and when, to compare it with what was played. */
export function watchScreen(now: () => number) {
  const seen: { at: number; text: string }[] = [];
  let frame = 0;
  const look = () => {
    frame = 0;
    const text = read();
    if (text === "" || text === seen.at(-1)?.text || seen.length >= MOST) return;
    seen.push({ at: now(), text });
  };
  const observer = new MutationObserver(() => {
    frame ||= requestAnimationFrame(look);
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["class", "aria-label"],
  });
  look();
  return {
    seen,
    stop() {
      observer.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}
