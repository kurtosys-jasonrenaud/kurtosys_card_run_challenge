import { challenge } from "@card-run/shared/config";
import { LEVELS, drawDateFor, isWeekendDraw, targetFor } from "@card-run/shared/rules";
import { type FormEvent, useEffect, useState } from "react";
import type { PageProps } from "../App.tsx";
import { type Leaderboard, type Me, api } from "../api.ts";
import { LEVEL_LABELS, cardName, longDate, targetText } from "../format.ts";
import { PlayingCard } from "../PlayingCard.tsx";
import { ConnectButton } from "../Strava.tsx";

/** Today's run for anyone who has not signed in: the card and its target at each level. */
function useTodaysCard() {
  const [board, setBoard] = useState<Leaderboard | null>(null);
  useEffect(() => {
    api<Leaderboard>("GET", "/api/leaderboard").then(setBoard, () => {});
  }, []);
  const drawDate = board ? drawDateFor(board.today) : null;
  const card = drawDate ? board?.draws[drawDate] : undefined;
  return drawDate && card ? { drawDate, card } : null;
}

export function Join() {
  const today = useTodaysCard();
  return (
    <>
      <section id="top" className="band band--night hero" aria-labelledby="join-heading">
        <div className="wrap">
          <p className="eyebrow">Office running challenge</p>
          <h2 id="join-heading" className="hero-title">
            One card a day sets everyone's run
          </h2>
          {today ? (
            <>
              <p className="hero-kicker">{isWeekendDraw(today.drawDate) ? "This weekend's run" : "Today's run"}</p>
              <PlayingCard card={today.card} />
              <ul className="level-targets" aria-label={`Targets for the ${cardName(today.card).toLowerCase()}`}>
                {LEVELS.map((level) => (
                  <li key={level}>
                    <strong>{targetText(targetFor(today.card, level, isWeekendDraw(today.drawDate)))}</strong>
                    <span>{LEVEL_LABELS[level]}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <div className="hero-cards" aria-hidden="true">
                <PlayingCard card="QH" size="small" />
                <PlayingCard card="7S" />
                <PlayingCard card="AD" size="small" />
              </div>
              <p className="target-note">
                Four weeks from {longDate(challenge.startDate)}. Add each run from Strava, catch up when life gets in
                the way, and climb the leaderboard.
              </p>
            </>
          )}
          <div className="hero-action">
            <ConnectButton path="/api/strava/start" label="Sign in with Strava" />
            <p className="small">Join, or sign in again on another phone. We only read your activities.</p>
          </div>
        </div>
      </section>
    </>
  );
}

/** After the first Strava sign-in: the name others will see. Strava names are never shown. */
export function ChooseName({ setMe }: Pick<PageProps, "setMe">) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { name } = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      setMe(await api<Me>("PATCH", "/api/me", { name }));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <section id="top" className="band" aria-labelledby="name-heading">
      <div className="wrap">
        <h2 id="name-heading">Choose your name</h2>
        <p>
          This is how you appear on the leaderboard, which anyone with the site link can see. A nickname is fine, and
          you can change it later.
        </p>
        {error && (
          <p className="message message--error" role="alert">
            {error}
          </p>
        )}
        <form className="stack" onSubmit={submit}>
          <label>
            Your name, as others will see it
            <input name="name" required minLength={2} maxLength={40} autoComplete="name" />
          </label>
          <button className="button button--primary" disabled={busy}>
            Join the challenge
          </button>
        </form>
      </div>
    </section>
  );
}
