import { expect, test } from "vitest";
import { playOrder } from "../src/index.ts";

/** "|: a b[1] :|2 c[2]": the marks of each bar, separated by spaces. */
const order = (text: string) =>
  playOrder(
    text.split(" ").map((bar) => ({
      isStart: bar.startsWith("|:"),
      times: Number(/:\|(\d)/.exec(bar)?.[1] ?? 0),
      endings: [...(/\[(\d+)\]/.exec(bar)?.[1] ?? "")].reduce((sum, n) => sum + 2 ** (+n - 1), 0),
    })),
  ).join("");

test("writes out the repeats", () => {
  expect(order("a b c")).toBe("012");
  expect(order("a |:b c:|2 d")).toBe("012123");
  expect(order("a b:|3 c d:|2")).toBe("0101012323");
});

test("each turn has its ending", () => {
  expect(order("|:a b[1]:|2 c[2] d")).toBe("01023");
  expect(order("|:a b[1]:|2 c[2]:|2 d[3] e:|2")).toBe("0102034" + "4");
  expect(order("|:a b[12]:|3 c[3]")).toBe("010102");
});
