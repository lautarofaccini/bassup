import { isDesktop } from "@bassup/audio";

declare const __BUILD__: string;

/** The commit it was built from. */
export const BUILD = __BUILD__;

/** On the web, in a computer where the desktop app can be installed. */
export const canInstall = () => !isDesktop() && /windows nt/i.test(navigator.userAgent);

/** Where the app runs. */
export function platform(): "desktop" | "android" | "ios" | "web" {
  if (isDesktop()) return "desktop";
  if (/android/i.test(navigator.userAgent)) return "android";
  return /iphone|ipad/i.test(navigator.userAgent) ? "ios" : "web";
}
