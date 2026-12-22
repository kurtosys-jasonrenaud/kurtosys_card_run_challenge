import { challenge } from "@card-run/shared/config";
import { type FormEvent, useState } from "react";
import { api, setToken } from "../api.ts";
import { longDate } from "../format.ts";
import { PlayingCard } from "../PlayingCard.tsx";
import { ConnectButton } from "../Strava.tsx";

export function Join({ onSignedIn }: { onSignedIn: () => void }) {
  const [recoveryCode, setRecoveryCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>, path: string) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      const result = await api<{ token: string; recoveryCode?: string }>("POST", path, form);
      setToken(result.token);
      if (result.recoveryCode) setRecoveryCode(result.recoveryCode);
      else onSignedIn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (recoveryCode) {
    return (
      <section id="top" className="band band--night hero" aria-labelledby="code-heading">
        <div className="wrap">
          <h2 id="code-heading" className="hero-title">
            Save your recovery code
          </h2>
          <p className="target-note">
            Use it to sign in on another phone or computer. We only show it once and cannot see it again.
          </p>
          <p className="recovery-code" aria-label={`Recovery code ${recoveryCode.split("").join(" ")}`}>
            {recoveryCode}
          </p>
          <div className="row row--center">
            <button
              type="button"
              className="button button--outline-light"
              onClick={() => navigator.clipboard?.writeText(recoveryCode).then(() => setCopied(true))}
            >
              {copied ? "Copied" : "Copy code"}
            </button>
            <button type="button" className="button button--light" onClick={onSignedIn}>
              I have saved it
            </button>
          </div>
        </div>
      </section>
    );
  }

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
            Four weeks from {longDate(challenge.startDate)}. Log each run, catch up when life gets in the way, and climb
            the leaderboard.
          </p>
        </div>
      </section>

      <section className="band" aria-labelledby="join-form-heading">
        <div className="wrap">
          <h2 id="join-form-heading">Join</h2>
          {error && (
            <p className="message message--error" role="alert">
              {error}
            </p>
          )}
          <form className="stack" onSubmit={(e) => submit(e, "/api/join")}>
            <label>
              Invite code
              <input name="inviteCode" required autoComplete="off" autoCapitalize="off" spellCheck={false} />
            </label>
            <label>
              Your name, as others will see it
              <input name="name" required minLength={2} maxLength={40} autoComplete="name" />
            </label>
            <button className="button button--primary" disabled={busy}>
              Join the challenge
            </button>
          </form>

          <h3>Already joined?</h3>
          <form className="stack" onSubmit={(e) => submit(e, "/api/recover")}>
            <label>
              Recovery code
              <input name="recoveryCode" required autoComplete="off" autoCapitalize="characters" spellCheck={false} />
            </label>
            <button className="button" disabled={busy}>
              Sign in
            </button>
          </form>
          <p className="small">Connected Strava after joining? You can sign in with it instead.</p>
          <ConnectButton path="/api/strava/start" label="Sign in with Strava" />
        </div>
      </section>
    </>
  );
}
