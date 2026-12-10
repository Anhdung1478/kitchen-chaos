import { z } from "zod";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "./constants";

// Field rules shared by the protocol schemas and the forms (network-protocol.md §1).
// Milestone 2 adds the remaining password rules (not equal to the username, not on the
// common-password list) with their own tests.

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

/** 3–20 characters: A–Z, a–z, 0–9 and underscore. */
export const usernameSchema = z
  .string()
  .min(USERNAME_MIN_LENGTH)
  .max(USERNAME_MAX_LENGTH)
  .regex(/^[A-Za-z0-9_]+$/, "Use only letters, digits and underscores.");

/** A valid email address of at most 254 characters, trimmed and lowercased. */
export const emailSchema = z.string().trim().toLowerCase().max(EMAIL_MAX_LENGTH).pipe(z.email());

/** 8–128 characters. */
export const passwordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

/** 2–24 characters after trimming, with no control characters. */
export const displayNameSchema = z
  .string()
  .trim()
  .min(DISPLAY_NAME_MIN_LENGTH)
  .max(DISPLAY_NAME_MAX_LENGTH)
  .regex(/^[^\p{Cc}]*$/u, "Control characters are not allowed.");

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
