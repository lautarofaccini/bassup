import { expect, test } from "vitest";
import { watchPlucks } from "../src/index.ts";

/** An input that reports these levels every 40 ms. */
function hear(levels: readonly number[]) {
  let now = 0;
  let send = (_: number) => {};
  const watch = watchPlucks(
    {
      now: () => now,
      onLevel: (listener) => {
        send = listener;
        return () => {};
      },
    },
    () => 0.01,
  );
  for (const level of levels) {
    now += 0.04;
    send(level);
  }
  return watch;
}
const ringing = Array.from({ length: 25 }, (_, i) => 0.3 * 0.97 ** i);

test("a string that rings on is not a pluck", () => {
  expect(hear(ringing).isPluck(0.9, 0.17)).toBe(false);
});

test("the same string plucked again is", () => {
  expect(hear([...ringing, 0.4, 0.38]).isPluck(1, 0.4)).toBe(true);
});

test("and any note after muted strings", () => {
  expect(hear([...ringing.slice(0, 15), 0.005, 0.004, 0.015]).isPluck(0.71, 0.015)).toBe(true);
});

test("without reports, it believes the note", () => {
  expect(hear([]).isPluck(1, 0.1)).toBe(true);
});
