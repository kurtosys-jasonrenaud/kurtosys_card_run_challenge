import {
  type Card,
  type Draws,
  type Level,
  type Target,
  drawDateFor,
  inChallenge,
  isWeekendDraw,
  logWindow,
  runDays,
  targetFor,
  unitFor,
} from "./rules.ts";

/** One run: a published Strava activity or a manual log. */
export interface Entry {
  date: string;
  km: number;
  min: number;
}

export interface Person {
  defaultLevel: Level;
  /** Level chosen per target, keyed by draw date. */
  levels: Record<string, Level>;
  entries: Entry[];
}

export type Status = "met" | "caught-up" | "open" | "short" | "miss" | "rest";

export interface TargetResult {
  drawDate: string;
  card: Card;
  level: Level;
  target: Target;
  sameDay: number;
  applied: number;
  status: Status;
}

/** 2% allowance for GPS error. */
const TOLERANCE = 0.98;
/** A King needs anything above zero. */
const ANY = 0.01;

const need = (r: TargetResult) =>
  r.target.kind === "fixed" ? r.target.amount : r.target.kind === "any" ? ANY : 0;
const done = (r: TargetResult) => r.applied >= need(r) * TOLERANCE;
const round = (n: number) => Math.round(n * 100) / 100;

export const levelOn = (person: Person, date: string) => {
  const drawDate = drawDateFor(date);
  return (drawDate && person.levels[drawDate]) || person.defaultLevel;
};

/**
 * Scores every target whose run has started. Each day's distance (or minutes, for walk or jog)
 * goes to that day's target first. Anything left over catches up earlier missed targets in the
 * same unit, oldest first. It never fills targets that come later.
 */
export function scorePerson(person: Person, draws: Draws, today: string) {
  const results: TargetResult[] = Object.keys(draws)
    .sort()
    .filter((drawDate) => runDays(drawDate)[0]! <= today)
    .map((drawDate) => {
      const card = draws[drawDate]!;
      const level = person.levels[drawDate] ?? person.defaultLevel;
      const target = targetFor(card, level, isWeekendDraw(drawDate));
      return { drawDate, card, level, target, sameDay: 0, applied: 0, status: "miss" };
    });

  const totals = new Map<string, number>();
  let totalKm = 0;
  for (const entry of person.entries) {
    if (!inChallenge(entry.date) || entry.date > today) continue;
    totalKm += entry.km;
    const amount = entry[unitFor(levelOn(person, entry.date))];
    totals.set(entry.date, (totals.get(entry.date) ?? 0) + amount);
  }

  for (const date of [...totals.keys()].sort()) {
    let left = totals.get(date)!;
    const unit = unitFor(levelOn(person, date));
    const own = results.find((r) => r.drawDate === drawDateFor(date));
    const take = (r: TargetResult) => {
      const add = Math.max(0, Math.min(left, need(r) - r.applied));
      r.applied += add;
      left -= add;
    };
    if (own && own.target.kind !== "rest") {
      own.sameDay += left;
      take(own);
    }
    for (const r of results) {
      if (left <= 0) break;
      if (r === own || r.target.kind === "rest" || r.target.unit !== unit || done(r)) continue;
      if (runDays(r.drawDate).at(-1)! >= date) continue;
      take(r);
    }
  }

  for (const r of results) {
    r.sameDay = round(r.sameDay);
    r.applied = round(r.applied);
    if (r.target.kind === "rest") r.status = "rest";
    else if (done(r)) r.status = r.sameDay >= need(r) * TOLERANCE ? "met" : "caught-up";
    else if (today <= logWindow(runDays(r.drawDate)[0]!).closes) r.status = "open";
    else r.status = r.applied > 0 ? "short" : "miss";
  }

  const completed = results.filter((r) => r.status === "met" || r.status === "caught-up").length;
  return { targets: results, completed, totalKm: round(totalKm) };
}

/** Ranks by targets completed. Ties share a rank (1, 1, 3); names break the display order. */
export function rank<T extends { name: string; completed: number }>(rows: T[]) {
  const sorted = [...rows].sort((a, b) => b.completed - a.completed || a.name.localeCompare(b.name));
  return sorted.map((row) => ({
    ...row,
    rank: 1 + sorted.filter((other) => other.completed > row.completed).length,
  }));
}

/** Targets completed in a row, counting back from the latest. Open targets and rest days do not break it. */
export function streak(days: Record<string, Status>): number {
  let count = 0;
  for (const date of Object.keys(days).sort().reverse()) {
    const status = days[date];
    if (status === "met" || status === "caught-up") count++;
    else if (status !== "open" && status !== "rest") break;
  }
  return count;
}
