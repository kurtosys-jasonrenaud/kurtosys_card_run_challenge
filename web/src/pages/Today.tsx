import { challenge } from "@card-run/shared/config";
import {
  type Level,
  LEVELS,
  addDays,
  canLog,
  countsForLevel,
  drawDateFor,
  endDate,
  isDrawDay,
  isWeekendDraw,
  runDays,
  targetFor,
  unitFor,
  weekday,
} from "@card-run/shared/rules";
import { levelOn } from "@card-run/shared/score";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { PageProps } from "../App.tsx";
import { type Card, type Me, api } from "../api.ts";
import { LEVEL_LABELS, STATUS_LABELS, amountText, cardNote, longDate, shortDate, targetText } from "../format.ts";
import { PlayingCard } from "../PlayingCard.tsx";
import { StravaActivities, useStrava } from "../Strava.tsx";

/** True the first time this device sees a card, so it turns over once. */
function useReveal(drawDate: string | null, card: Card | undefined) {
  const key = `card-run-seen:${drawDate}`;
  const [reveal] = useState(() => Boolean(card) && !localStorage.getItem(key));
  useEffect(() => {
    if (card) localStorage.setItem(key, "1");
  }, [card, key]);
  return reveal;
}

/** True for a moment when the target goes from not done to done while the page is open. */
function useCelebrate(done: boolean) {
  const was = useRef(done);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const justDone = done && !was.current;
    was.current = done;
    if (!justDone) return;
    setOn(true);
    const timer = setTimeout(() => setOn(false), 1400);
    return () => clearTimeout(timer);
  }, [done]);
  return on;
}

const runLabel = (drawDate: string, today: string) => {
  if (isWeekendDraw(drawDate)) return runDays(drawDate).includes(today) ? "This weekend's run" : "The weekend's run";
  const runDay = runDays(drawDate)[0]!;
  if (runDay === today) return "Today's run";
  return runDay === addDays(today, 1) ? "Tomorrow's run" : `Run on ${shortDate(runDay)}`;
};

function Target({ me, drawDate, card }: { me: Me; drawDate: string; card: Card }) {
  const level = me.levels[drawDate] ?? me.defaultLevel;
  const target = targetFor(card, level, isWeekendDraw(drawDate));
  const note = cardNote(card, isWeekendDraw(drawDate));
  return (
    <>
      <p className="target-figure">{targetText(target)}</p>
      <p className="target-note">
        {LEVEL_LABELS[level]}
        {note && `. ${note}`}
      </p>
    </>
  );
}

function LevelPicker({ me, drawDate, setMe }: PageProps & { drawDate: string }) {
  const [error, setError] = useState("");
  const level = me.levels[drawDate] ?? me.defaultLevel;
  async function choose(next: Level) {
    setError("");
    try {
      setMe(await api<Me>("PUT", `/api/levels/${drawDate}`, { level: next }));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <fieldset className="segmented">
      <legend>Level for this run</legend>
      {LEVELS.map((option) => (
        <label key={option}>
          <input
            type="radio"
            name={`level-${drawDate}`}
            value={option}
            checked={level === option}
            onChange={() => choose(option)}
          />
          <span>{LEVEL_LABELS[option]}</span>
        </label>
      ))}
      {error && (
        <p className="message message--error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

function LogRun({ me, setMe }: PageProps) {
  const dates = [me.today, addDays(me.today, -1), addDays(me.today, -2)].filter((d) => canLog(d, me.today));
  const [date, setDate] = useState(dates[0] ?? "");
  const [amount, setAmount] = useState("");
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  if (dates.length === 0) return null;
  const unit = unitFor(levelOn(me, date || dates[0]!));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      setMe(await api<Me>("POST", "/api/entries", { date, [unit]: amount }));
      setMessage({ text: `Logged ${amountText(Number(amount), unit)} for ${shortDate(date)}.` });
      setAmount("");
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="disclosure">
      <summary>Log a run by hand</summary>
      <p className="small">For a run that is not on Strava, such as on a treadmill.</p>
      <form className="log-form" onSubmit={submit} aria-label="Log a run by hand">
        {dates.length > 1 && (
          <label className="log-day">
            Day
            <select value={date} onChange={(e) => setDate(e.target.value)}>
              {dates.map((d) => (
                <option key={d} value={d}>
                  {d === me.today ? `Today, ${shortDate(d)}` : shortDate(d)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          {unit === "km" ? "Distance (km)" : "Time (minutes)"}
          <input
            type="number"
            inputMode="decimal"
            min="0.01"
            max={unit === "km" ? 200 : 1440}
            step="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <button className="button button--primary" disabled={busy}>
          Log run
        </button>
      </form>
      <p className="message" role="status">
        {message && !message.error ? message.text : ""}
      </p>
      {message?.error && (
        <p className="message message--error" role="alert">
          {message.text}
        </p>
      )}
    </details>
  );
}

/** Runs added for the days that are still open, newest first, each with Undo. */
function YourRuns({ me, setMe }: PageProps) {
  const [error, setError] = useState("");
  const open = me.entries.filter((e) => canLog(e.date, me.today)).sort((a, b) => b.date.localeCompare(a.date));
  if (open.length === 0) return <p className="small">Nothing added for the days that are still open.</p>;

  async function undo(id: string) {
    setError("");
    try {
      setMe(await api<Me>("DELETE", `/api/entries/${id}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <ul className="entries">
        {open.map((entry) => (
          <li key={entry.id}>
            <span>
              <strong>
                {entry.km > 0 && amountText(entry.km, "km")}
                {entry.km > 0 && entry.min > 0 && ", "}
                {entry.min > 0 && amountText(entry.min, "min")}
              </strong>{" "}
              <span className="small">
                {shortDate(entry.date)}, {entry.source === "strava" ? "from Strava" : "by hand"}
              </span>
            </span>
            <button type="button" className="button" onClick={() => undo(entry.id)}>
              Undo<span className="visually-hidden"> run on {shortDate(entry.date)}</span>
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p className="message message--error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

export function Today({ me, setMe }: PageProps) {
  const { today, draws } = me;
  const currentDraw = drawDateFor(today);
  const nextDraw = isDrawDay(today) ? today : null;
  const nextCard = nextDraw ? draws[nextDraw] : undefined;
  const isMonday = weekday(today) === 1;
  const started = today >= challenge.startDate;
  const finished = today > endDate;

  // The big card: today's run, or on a Monday the card for Tuesday.
  const heroDraw = isMonday ? nextDraw : currentDraw;
  const heroCard = heroDraw ? draws[heroDraw] : undefined;
  const heroReveal = useReveal(heroDraw, heroCard);
  const nextReveal = useReveal(nextDraw, nextCard);
  const result = me.score.targets.find((t) => t.drawDate === currentDraw);
  const celebrate = useCelebrate(result?.status === "met" || result?.status === "caught-up");
  const strava = useStrava(me);
  const heroDays = heroDraw && !isMonday ? runDays(heroDraw) : [];

  let kicker = "";
  let title = "";
  if (!started) [kicker, title] = ["Get ready", `Starts ${longDate(challenge.startDate)}`];
  else if (finished) [kicker, title] = ["That's a wrap", "The challenge has finished"];
  else if (isMonday) [kicker, title] = ["Monday", "Rest day"];
  else if (currentDraw) kicker = runLabel(currentDraw, today);

  return (
    <>
      <section id="today" className="band band--night hero" aria-labelledby="today-heading">
        <div className="wrap">
          <p className="eyebrow">{longDate(today)}</p>
          <h2 id="today-heading" className={title ? "hero-title" : "hero-kicker"}>
            {title || kicker}
          </h2>

          {started && !finished && <PlayingCard card={heroCard ?? null} reveal={heroReveal} celebrate={celebrate} />}
          {!started && <PlayingCard card={null} />}

          {started && !finished && heroDraw && heroCard && (
            <>
              {isMonday && <p className="hero-kicker">{runLabel(heroDraw, today)}</p>}
              <Target me={me} drawDate={heroDraw} card={heroCard} />
              {!isMonday && result && result.target.kind !== "rest" && (
                <>
                  <p className={`progress progress--${result.status}`} role="status">
                    {result.sameDay > 0
                      ? `${amountText(result.sameDay, result.target.unit)} added. ${STATUS_LABELS[result.status]}.`
                      : "Nothing added yet."}
                  </p>
                  {me.stravaConnected ? (
                    <StravaActivities
                      me={me}
                      setMe={setMe}
                      strava={strava}
                      only={(a) => heroDays.includes(a.date) && countsForLevel(a.type, levelOn(me, a.date))}
                      empty={result.sameDay > 0 ? undefined : "Your run shows here once it is on Strava."}
                      dark
                    />
                  ) : (
                    <p className="small">
                      <a href="#you">Connect Strava</a> to add your runs.
                    </p>
                  )}
                </>
              )}
              {result?.target.kind !== "rest" && <LevelPicker me={me} setMe={setMe} drawDate={heroDraw} />}
            </>
          )}
          {started && !finished && heroDraw && !heroCard && (
            <p className="target-note">
              {isMonday ? "Tomorrow's card is drawn in the office this morning." : "This run's card has not been entered yet."}
            </p>
          )}
          {!started && (
            <p className="target-note">The first card is drawn in the office that morning. Choose your level below.</p>
          )}
          {finished && (
            <p className="target-note">
              Thank you for taking part. See the final <a href="#leaderboard">leaderboard</a>.
            </p>
          )}
          {me.isAdmin && nextDraw && !nextCard && (
            <p>
              <a className="button button--light" href="#admin">
                Enter today's card
              </a>
            </p>
          )}
        </div>
      </section>

      {started && today <= addDays(endDate, 1) && (
        <section className="band" aria-labelledby="runs-heading">
          <div className="wrap">
            <h3 id="runs-heading" className="section-title">Your runs</h3>
            <YourRuns me={me} setMe={setMe} />
            <StravaActivities me={me} setMe={setMe} strava={strava} only={(a) => !heroDays.includes(a.date)} />
            <LogRun me={me} setMe={setMe} />
            {me.stravaConnected && <p className="small powered">Powered by Strava</p>}
            {!isMonday && nextDraw && (
              <div className="next">
                <h3>{runLabel(nextDraw, today)}</h3>
                {nextCard ? (
                  <div className="next-row">
                    <PlayingCard card={nextCard} reveal={nextReveal} size="small" />
                    <div>
                      <Target me={me} drawDate={nextDraw} card={nextCard} />
                      <LevelPicker me={me} setMe={setMe} drawDate={nextDraw} />
                    </div>
                  </div>
                ) : (
                  <p>The next card is drawn in the office this morning.</p>
                )}
              </div>
            )}
            <p className="small">Choose a level that suits you, rest when you need to, and stop if you feel unwell.</p>
          </div>
        </section>
      )}
    </>
  );
}
