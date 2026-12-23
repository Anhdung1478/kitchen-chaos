import { z } from "zod";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "./constants";

// Field rules shared by the protocol schemas and the forms (network-protocol.md §1).

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 20;
export const EMAIL_MAX_LENGTH = 254;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const DISPLAY_NAME_MIN_LENGTH = 2;
export const DISPLAY_NAME_MAX_LENGTH = 24;
/** Database column sizes for content ids. */
export const CHEF_ID_MAX_LENGTH = 32;
export const LEVEL_ID_MAX_LENGTH = 48;

export const FIELD_ERROR_CODES = [
  "required",
  "invalid",
  "too_short",
  "too_long",
  "invalid_chars",
  "invalid_format",
  "same_as_username",
  "too_common",
] as const;
export type FieldErrorCode = (typeof FIELD_ERROR_CODES)[number];

export const LOGIN_FIELD_MAX = 254;

/** Digits in the code a password-reset mail carries. */
export const RESET_CODE_LENGTH = 6;

/** The longest password-reset token accepted; the server's own are 43 characters. */
export const RESET_TOKEN_MAX = 128;

/** Well-known weak passwords of 8+ characters, lowercase. */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set(
  (
    "password password1 password12 password123 passw0rd p@ssword p@ssw0rd 12345678 123456789 1234567890 " +
    "123123123 11111111 00000000 22222222 88888888 87654321 987654321 12341234 11223344 1q2w3e4r " +
    "1q2w3e4r5t 1qaz2wsx qwertyui qwertyuio qwertyuiop qwerty12 qwerty123 qwerty1234 qwertyui1 " +
    "asdfghjk asdfghjkl asdfgh123 zxcvbnm1 zxcvbnm123 abc12345 abcd1234 abcdefgh abcdefg1 abc123456 " +
    "iloveyou iloveyou1 iloveyou2 sunshine sunshine1 football football1 baseball princess princess1 " +
    "superman starwars trustno1 letmein1 welcome1 welcome123 monkey123 dragon123 master123 shadow123 " +
    "michael1 jennifer jordan23 charlie1 aa123456 a1234567 a12345678 q1w2e3r4 qazwsxedc 1234qwer " +
    "qwer1234 asdf1234 zaq12wsx admin123 administrator letmein123 changeme changeme1 default1 " +
    "computer internet whatever whatever1 trustno11 passpass password! password0 password2 password99 " +
    "pass1234 pass12345 test1234 testtest test12345 hello123 hello1234 helloworld freedom1 batman123 " +
    "pokemon1 chocolate chocolate1 butterfly basketball soccer123 cheese123 cooking1 kitchen1 " +
    "chefchef 123qwe123 000000000 111111111 123321123 1111111111 0987654321 147258369 159753456 " +
    "987654321a 123456abc 123456a1 1password"
  ).split(" "),
);

const length = (value: string): number => [...value].length;

export function checkUsername(value: string): FieldErrorCode | null {
  const n = length(value);
  if (n === 0) return "required";
  if (n < USERNAME_MIN_LENGTH) return "too_short";
  if (n > USERNAME_MAX_LENGTH) return "too_long";
  if (!/^[A-Za-z0-9_]+$/.test(value)) return "invalid_chars";
  return null;
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

const emailFormat = z.email();

export function checkEmail(value: string): FieldErrorCode | null {
  const email = normalizeEmail(value);
  const n = length(email);
  if (n === 0) return "required";
  if (n > EMAIL_MAX_LENGTH) return "too_long";
  if (!emailFormat.safeParse(email).success) return "invalid_format";
  return null;
}

export function checkPassword(password: string, username: string): FieldErrorCode | null {
  const n = length(password);
  if (n === 0) return "required";
  if (n < PASSWORD_MIN_LENGTH) return "too_short";
  if (n > PASSWORD_MAX_LENGTH) return "too_long";
  if (password.toLowerCase() === username.toLowerCase()) return "same_as_username";
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return "too_common";
  return null;
}

const RESET_CODE_PATTERN = new RegExp(`^[0-9]{${RESET_CODE_LENGTH}}$`);

/** The mailed password-reset code: exactly six digits 0-9, spaces around them ignored. */
export function checkResetCode(value: string): FieldErrorCode | null {
  const code = value.trim();
  if (code === "") return "required";
  return RESET_CODE_PATTERN.test(code) ? null : "invalid_format";
}

/** Trimmed, and with whole letters: some keyboards type a letter and its marks separately. */
export function normalizeDisplayName(value: string): string {
  return value.normalize("NFC").trim();
}

/**
 * What a reader cannot see on its own: spaces, control and format characters, fillers, marks (they
 * need a letter to stand on; the blank Khitan sign is one too), and the blanks of Braille, music
 * and hieroglyphs.
 */
const UNSEEN =
  /[\p{Z}\p{Cc}\p{Cf}\p{M}\p{Default_Ignorable_Code_Point}\u2800\u{1d159}\u{13441}\u{13442}]/gu;

/** For a name being chosen. Joiners inside a name (emoji, some scripts) are part of it and stay. */
export function checkDisplayName(value: string): FieldErrorCode | null {
  const name = normalizeDisplayName(value);
  if (name === "") return "required";
  if (name.replace(UNSEEN, "") === "") return "invalid_chars";
  return checkSavedDisplayName(name);
}

/** The rule every saved name meets. Some were saved before invisible names were refused. */
function checkSavedDisplayName(name: string): FieldErrorCode | null {
  const n = length(name);
  if (n < DISPLAY_NAME_MIN_LENGTH) return "too_short";
  if (n > DISPLAY_NAME_MAX_LENGTH) return "too_long";
  if (/\p{Cc}/u.test(name)) return "invalid_chars";
  return null;
}

/** Adds one custom issue whose message is the failing check's code. */
function checked(check: (value: string) => FieldErrorCode | null) {
  return (value: string, ctx: z.RefinementCtx): void => {
    const code = check(value);
    if (code !== null) ctx.addIssue({ code: "custom", message: code });
  };
}

/** 3–20 characters: A–Z, a–z, 0–9 and underscore. */
export const usernameSchema: z.ZodType<string> = z.string().superRefine(checked(checkUsername));

/** A valid email address of at most 254 characters; the output is trimmed and lowercased. */
export const emailSchema: z.ZodType<string> = z
  .string()
  .superRefine(checked(checkEmail))
  .transform(normalizeEmail);

/** The six digits of a password-reset code; the output is trimmed. */
export const resetCodeSchema: z.ZodType<string> = z
  .string()
  .superRefine(checked(checkResetCode))
  .transform((value) => value.trim());

/**
 * A display name being chosen: 2–24 characters after `normalizeDisplayName`, no control characters
 * and at least one visible one; the output is normalised.
 */
export const displayNameSchema: z.ZodType<string> = z
  .string()
  .superRefine(checked(checkDisplayName))
  .transform(normalizeDisplayName);

/** A display name sent by the server. */
export const savedDisplayNameSchema: z.ZodType<string> = z
  .string()
  .superRefine(checked(checkSavedDisplayName));

const FIELD_ERROR_CODE_SET: ReadonlySet<string> = new Set(FIELD_ERROR_CODES);

export function issuesToFieldErrors(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): Record<string, FieldErrorCode> {
  const errors: Record<string, FieldErrorCode> = {};
  for (const issue of issues) {
    const first = issue.path[0];
    const key = first === undefined ? "_form" : String(first);
    if (Object.hasOwn(errors, key)) continue;
    errors[key] = FIELD_ERROR_CODE_SET.has(issue.message)
      ? (issue.message as FieldErrorCode)
      : "invalid";
  }
  return errors;
}

/** A content id such as "tomato" or "starter-kitchen": lowercase letters, digits and dashes. */
const contentId = (maxLength: number) =>
  z
    .string()
    .min(1)
    .max(maxLength)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, digits and dashes.");

export const chefIdSchema = contentId(CHEF_ID_MAX_LENGTH);
export const levelIdSchema = contentId(LEVEL_ID_MAX_LENGTH);

/** A room code as typed: case-insensitive, so it is trimmed and uppercased before checking. */
export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .length(ROOM_CODE_LENGTH)
  .regex(new RegExp(`^[${ROOM_CODE_ALPHABET}]+$`), "Not a valid room code.");

/** User and match ids are UUIDs. */
export const uuidSchema = z.uuid();
