import { addDays, drawDays, isWeekendDraw, runDays, targetFor } from "@card-run/shared/rules";
import type { PageProps } from "../App.tsx";
import { STATUS_LABELS, amountText, cardShort, cardName, shortDate, targetText } from "../format.ts";

export function Calendar({ me }: PageProps) {
  const all = drawDays();
  const drawn = all.filter((d) => me.draws[d]);
  const weeks = new Map<string, string[]>();
  for (const drawDate of drawn) {
    const monday = addDays(drawDate, -((new Date(`${drawDate}T00:00:00Z`).getUTCDay() + 6) % 7));
    weeks.set(monday, [...(weeks.get(monday) ?? []), drawDate]);
  }

  return (
    <section id="calendar" className="band" aria-labelledby="calendar-heading">
      <div className="wrap">
      <h2 id="calendar-heading">Calendar</h2>
      <p className="lede">
        Every card drawn so far and how you did. You have completed <strong>{me.score.completed}</strong>{" "}
        {me.score.completed === 1 ? "target" : "targets"}.
      </p>
      {drawn.length === 0 && <p>No cards have been drawn yet.</p>}
      {[...weeks].map(([monday, drawDates]) => (
        <section key={monday} aria-labelledby={`week-${monday}`}>
          <h3 id={`week-${monday}`}>
            Week {Math.round((Date.parse(monday) - Date.parse(all[0]!)) / 604_800_000) + 1}, from {shortDate(monday)}
          </h3>
          <ul className="calendar">
            {drawDates.map((drawDate) => {
              const card = me.draws[drawDate];
              const days = runDays(drawDate);
              const runText = isWeekendDraw(drawDate) ? `Weekend, ${shortDate(days[0]!)} and ${shortDate(days[1]!)}` : shortDate(days[0]!);
              const result = me.score.targets.find((t) => t.drawDate === drawDate);
              const level = me.levels[drawDate] ?? me.defaultLevel;
              const target = card ? targetFor(card, level, isWeekendDraw(drawDate)) : null;
              return (
                <li key={drawDate} className={result ? `day day--${result.status}` : "day"}>
                  <span className={`mini-card${card && /[HD]$/.test(card) ? " mini-card--red" : ""}`}>
                    {card ? (
                      <>
                        <span aria-hidden="true">{cardShort(card)}</span>
                        <span className="visually-hidden">{cardName(card)}</span>
                      </>
                    ) : (
                      <span className="visually-hidden">Not drawn yet</span>
                    )}
                  </span>
                  <span className="day-text">
                    <span className="day-run">{runText}</span>
                    <span className="day-target">{target ? targetText(target) : "Not drawn yet"}</span>
                  </span>
                  <span className="day-status">
                    {result && result.target.kind !== "rest" && result.applied > 0 && result.status !== "met"
                      ? `${amountText(result.applied, result.target.unit)}, `
                      : ""}
                    {result ? STATUS_LABELS[result.status] : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {all.length > drawn.length && (
        <p className="small">
          {all.length - drawn.length} more {all.length - drawn.length === 1 ? "card" : "cards"} to come.
        </p>
      )}
      </div>
    </section>
  );
}
