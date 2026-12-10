import type { en } from "./en";

export type Lang = "en" | "vi";

/** The shape of `T` with every leaf widened to `string`. */
export type DeepStrings<T> = { [K in keyof T]: T[K] extends string ? string : DeepStrings<T[K]> };

/** Union of the dotted paths of every string leaf. */
export type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

/** Union of the dotted paths of every object whose children are exactly `one` and `other`. */
export type PluralPaths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? never
    : keyof T[K] extends "one" | "other"
      ? `${P}${K}`
      : PluralPaths<T[K], `${P}${K}.`>;
}[keyof T & string];

export type Messages = DeepStrings<typeof en>;
export type MessageKey = Leaves<typeof en>;
export type PluralBase = PluralPaths<typeof en>;
export type Params = Readonly<Record<string, string | number>>;

export interface T {
  (key: MessageKey, params?: Params): string;
  has(key: string): key is MessageKey;
  plural(base: PluralBase, count: number, params?: Params): string;
  lang: Lang;
}
