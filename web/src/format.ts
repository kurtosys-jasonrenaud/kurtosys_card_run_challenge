import { type Card, type Level, type Target, rankOf, suitOf } from "@card-run/shared/rules";
import type { Status } from "@card-run/shared/score";

const RANK_NAMES: Record<string, string> = {
  A: "Ace",
  "2": "Two",
  "3": "Three",
  "4": "Four",
  "5": "Five",
  "6": "Six",
  "7": "Seven",
  "8": "Eight",
  "9": "Nine",
  "10": "Ten",
  J: "Jack",
  Q: "Queen",
  K: "King",
};
const SUIT_NAMES = { S: "spades", H: "hearts", D: "diamonds", C: "clubs" } as const;
// U+FE0E asks for the text symbol, so phones do not swap in a coloured emoji.
export const SUIT_SYMBOLS = { S: "\u2660\uFE0E", H: "\u2665\uFE0E", D: "\u2666\uFE0E", C: "\u2663\uFE0E" } as const;

export function cardName(card: Card): string {
  const rank = rankOf(card);
  const suit = suitOf(card);
  return rank === "Joker" || !suit ? "Joker" : `${RANK_NAMES[rank]} of ${SUIT_NAMES[suit]}`;
}

/** Short form for tables, such as "7♥". */
export function cardShort(card: Card): string {
  const suit = suitOf(card);
  return suit ? `${rankOf(card)}${SUIT_SYMBOLS[suit]}` : "Joker";
}

const number = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 2 });

export function targetText(target: Target): string {
  if (target.kind === "rest") return "Rest";
  if (target.kind === "any") return target.unit === "km" ? "Any distance" : "Any time";
  return target.unit === "km" ? `${number(target.amount)} km` : `${number(target.amount)} min`;
}

/** What the card asks for beyond the distance, if anything. */
export function cardNote(card: Card, weekend: boolean): string {
  const rank = rankOf(card);
  if (rank === "Joker") return weekend ? "Rest all weekend" : "Rest day";
  return { J: "Run a new route", Q: "Run with someone", K: "Any amount you choose" }[rank as "J"] ?? "";
}

export const amountText = (amount: number, unit: "km" | "min") => `${number(amount)} ${unit}`;

export const LEVEL_LABELS: Record<Level, string> = {
  full: "Full deck",
  half: "Half deck",
  walk: "Walk or jog",
};

export const STATUS_LABELS: Record<Status, string> = {
  met: "Done",
  "caught-up": "Caught up",
  open: "Open",
  short: "Short",
  miss: "Missed",
  rest: "Rest",
};

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const longFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

/** "Tue 12 Jan" for a "YYYY-MM-DD" date. */
export const shortDate = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));
/** "Tuesday 12 January". */
export const longDate = (date: string) => longFormat.format(new Date(`${date}T00:00:00Z`));
