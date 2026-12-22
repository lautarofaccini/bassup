import * as v from "valibot";

export const localized = v.strictObject({
  es: v.pipe(v.string(), v.nonEmpty()),
  en: v.pipe(v.string(), v.nonEmpty()),
});
