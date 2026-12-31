import { challenge } from "@card-run/shared/config";
import { type FormEvent, useState } from "react";
import type { PageProps } from "../App.tsx";
import { type Me, api } from "../api.ts";
import { longDate } from "../format.ts";
import { PlayingCard } from "../PlayingCard.tsx";
import { ConnectButton } from "../Strava.tsx";

export function Join() {
  return (
    <>
      <section id="top" className="band band--night hero" aria-labelledby="join-heading">
        <div className="wrap">
          <p className="eyebrow">Office running challenge</p>
          <h2 id="join-heading" className="hero-title">
            One card a day sets everyone's run
          </h2>
          <div className="hero-cards" aria-hidden="true">
            <PlayingCard card="QH" size="small" />
            <PlayingCard card="7S" />
            <PlayingCard card="AD" size="small" />
          </div>
          <p className="target-note">
            Four weeks from {longDate(challenge.startDate)}. Add each run from Strava, catch up when life gets in the
            way, and climb the leaderboard.
          </p>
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
        <p>This is how others see you on the leaderboard. You can change it later.</p>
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
