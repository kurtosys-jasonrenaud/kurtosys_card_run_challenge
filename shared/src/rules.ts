import { challenge } from "./config.ts";

// Cards

export const SUITS = ["S", "H", "D", "C"] as const;
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
export type Suit = (typeof SUITS)[number];
export type Rank = (typeof RANKS)[number];
export type Card = `${Rank}${Suit}` | "JK1" | "JK2";

export const DECK: readonly Card[] = [
  ...SUITS.flatMap((suit) => RANKS.map((rank) => `${rank}${suit}` as Card)),
  "JK1",
  "JK2",
];

export const isCard = (value: unknown): value is Card =>
  typeof value === "string" && (DECK as readonly string[]).includes(value);

export const rankOf = (card: Card): Rank | "Joker" =>
  card.startsWith("JK") ? "Joker" : (card.slice(0, -1) as Rank);

export const suitOf = (card: Card): Suit | null =>
  card.startsWith("JK") ? null : (card.slice(-1) as Suit);

const isHigh = (card: Card) => ["8", "9", "10"].includes(rankOf(card));

// Targets

export type Level = "full" | "half" | "walk";
export const LEVELS: readonly Level[] = ["full", "half", "walk"];
export const isLevel = (value: unknown): value is Level => LEVELS.includes(value as Level);

export type Unit = "km" | "min";

/** Strava activity types that count: runs at every level, and walks or hikes for walk or jog. */
export const countsForLevel = (type: string, level: Level) =>
  ["Run", "TrailRun", "VirtualRun"].includes(type) || (level === "walk" && ["Walk", "Hike"].includes(type));
export const unitFor = (level: Level): Unit => (level === "walk" ? "min" : "km");

export type Target =
  | { kind: "rest" }
  | { kind: "any"; unit: Unit }
  | { kind: "fixed"; unit: Unit; amount: number };

const CARD_VALUE: Partial<Record<Rank, number>> = { A: 1, J: 5, Q: 5 };

export function targetFor(card: Card, level: Level, weekend: boolean): Target {
  const rank = rankOf(card);
  if (rank === "Joker") return { kind: "rest" };
  const unit = unitFor(level);
  if (rank === "K") return { kind: "any", unit };
  const value = CARD_VALUE[rank] ?? Number(rank);
  const amount = level === "full" ? value : level === "half" ? value / 2 : value * 3;
  return { kind: "fixed", unit, amount: weekend ? amount * 2 : amount };
}

export const CARD_NOTES: Partial<Record<Rank | "Joker", string>> = {
  J: "Run a new route",
  Q: "Run with someone",
  K: "Your choice of distance",
  Joker: "Rest",
};

// Dates. A date is a "YYYY-MM-DD" string in challenge time.

const DAY_MS = 86_400_000;

export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** 0 is Sunday, 1 is Monday. */
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

const dateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: challenge.timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's date in challenge time. */
export const localDate = (now: Date) => dateFormat.format(now);

const clockFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: challenge.timeZone,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** Unix seconds at 00:00 challenge time on `date`. */
export function startOfDay(date: string): number {
  const utc = Date.parse(`${date}T00:00:00Z`);
  const part = (type: string, parts: Intl.DateTimeFormatPart[]) => Number(parts.find((p) => p.type === type)!.value);
  const parts = clockFormat.formatToParts(new Date(utc));
  const asLocal = Date.UTC(part("year", parts), part("month", parts) - 1, part("day", parts), part("hour", parts), part("minute", parts));
  return (utc - (asLocal - utc)) / 1000;
}

export const isDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;

export const endDate = addDays(challenge.startDate, challenge.weeks * 7 - 1);
export const inChallenge = (date: string) => date >= challenge.startDate && date <= endDate;

// Schedule: Monday to Thursday cards set the next day's run, Friday's card sets the weekend.

export function runDays(drawDate: string): string[] {
  const day = weekday(drawDate);
  if (day < 1 || day > 5) return [];
  return day === 5 ? [addDays(drawDate, 1), addDays(drawDate, 2)] : [addDays(drawDate, 1)];
}

export const isWeekendDraw = (drawDate: string) => weekday(drawDate) === 5;

/** A weekday inside the challenge whose run days also fall inside it. */
export function isDrawDay(date: string): boolean {
  const days = runDays(date);
  return inChallenge(date) && days.length > 0 && days.every(inChallenge);
}

export function drawDays(): string[] {
  const days: string[] = [];
  for (let date: string = challenge.startDate; date <= endDate; date = addDays(date, 1)) {
    if (isDrawDay(date)) days.push(date);
  }
  return days;
}

/** The draw that sets the run on this date, or null on Mondays (rest day). */
export function drawDateFor(runDate: string): string | null {
  const day = weekday(runDate);
  if (day === 1) return null;
  const drawDate = addDays(runDate, day === 0 ? -2 : -1);
  return isDrawDay(drawDate) ? drawDate : null;
}

/**
 * Days on which a run dated `date` can be logged or undone, inclusive.
 * A target's runs open on its first run day and close at the end of the day after its last.
 * Weekend runs therefore stay open until the end of Monday.
 */
export function logWindow(date: string): { opens: string; closes: string } {
  const drawDate = drawDateFor(date);
  const days = drawDate ? runDays(drawDate) : [date];
  return { opens: days[0]!, closes: addDays(days.at(-1)!, 1) };
}

export function canLog(date: string, today: string): boolean {
  const { closes } = logWindow(date);
  return inChallenge(date) && date <= today && today <= closes;
}

// Office draw

export type Draws = Record<string, Card>;
export type DrawCheck =
  | { ok: true }
  | { ok: false; reason: "not-draw-day" | "future" | "locked" | "already-drawn" | "redraw-high" };

export const DRAW_MESSAGES: Record<Exclude<DrawCheck, { ok: true }>["reason"], string> = {
  "not-draw-day": "Cards are only drawn Monday to Friday during the challenge.",
  future: "You can only enter a card on or after its draw day.",
  locked: "This card can no longer be changed because its run has started.",
  "already-drawn": "That card has already been drawn. Check the card and try again.",
  "redraw-high": "An 8, 9 or 10 cannot follow another 8, 9 or 10. Put it back and draw again.",
};

/**
 * Checks a card drawn in the office before it is saved for `drawDate`.
 * Replacing a card is allowed until its run opens, to fix typos.
 */
export function checkDraw(card: Card, drawDate: string, draws: Draws, today: string): DrawCheck {
  if (!isDrawDay(drawDate)) return { ok: false, reason: "not-draw-day" };
  if (drawDate > today) return { ok: false, reason: "future" };
  if (draws[drawDate] && today >= runDays(drawDate)[0]!) return { ok: false, reason: "locked" };

  const others = Object.entries(draws).filter(([date]) => date !== drawDate);
  if (others.some(([, drawn]) => drawn === card)) return { ok: false, reason: "already-drawn" };

  // Monday is exempt: the rest day separates it from Friday's card.
  const previous = others
    .filter(([date]) => date < drawDate)
    .sort(([a], [b]) => a.localeCompare(b))
    .at(-1)?.[1];
  if (weekday(drawDate) !== 1 && previous && isHigh(previous) && isHigh(card)) {
    const used = new Set(others.map(([, drawn]) => drawn));
    const anyOtherLeft = DECK.some((c) => !used.has(c) && !isHigh(c));
    if (anyOtherLeft) return { ok: false, reason: "redraw-high" };
  }
  return { ok: true };
}

/** Cards that could come up on `drawDate`, after taking out drawn cards and applying the redraw rule. */
export const possibleCards = (drawDate: string, draws: Draws) =>
  DECK.filter((card) => checkDraw(card, drawDate, draws, drawDate).ok);

/** The next draw day still waiting for its card, from `today` on, or null when every card is in. */
export const nextDrawDate = (draws: Draws, today: string) =>
  drawDays().find((date) => date >= today && !draws[date]) ?? null;
