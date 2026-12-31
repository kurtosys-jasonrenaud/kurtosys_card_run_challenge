import { LEVELS, type Level } from "@card-run/shared/rules";
import { type FormEvent, useState } from "react";
import type { PageProps } from "../App.tsx";
import { type Me, api, setToken } from "../api.ts";
import { LEVEL_LABELS } from "../format.ts";
import { ConnectButton } from "../Strava.tsx";

export function Profile({ me, setMe, onSignedOut }: PageProps & { onSignedOut: () => void }) {
  const [name, setName] = useState(me.name);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  async function disconnect() {
    setMessage(null);
    try {
      setMe(await api<Me>("DELETE", "/api/strava"));
      setConfirmDisconnect(false);
      setMessage({ text: "Strava disconnected. We deleted everything we had from it." });
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    }
  }

  async function save(body: { name?: string; defaultLevel?: Level }, done: string) {
    setMessage(null);
    try {
      setMe(await api<Me>("PATCH", "/api/me", body));
      setMessage({ text: done });
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    }
  }

  async function leave(method: "POST" | "DELETE", path: string) {
    try {
      await api(method, path);
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
      return;
    }
    setToken(null);
    onSignedOut();
    scrollTo(0, 0);
  }

  return (
    <section id="you" className="band" aria-labelledby="you-heading">
      <div className="wrap">
      <h2 id="you-heading">You</h2>
      <p className="message" role="status">
        {message && !message.error ? message.text : ""}
      </p>
      {message?.error && (
        <p className="message message--error" role="alert">
          {message.text}
        </p>
      )}

      <form
        className="stack"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void save({ name }, "Name saved.");
        }}
      >
        <label>
          Display name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            minLength={2}
            maxLength={40}
            aria-describedby="name-public"
          />
        </label>
        <p id="name-public" className="small">
          Shown on the public leaderboard.
        </p>
        <button className="button" disabled={name.trim() === me.name}>
          Save name
        </button>
      </form>

      <fieldset className="segmented">
        <legend>Default level for new runs</legend>
        {LEVELS.map((level) => (
          <label key={level}>
            <input
              type="radio"
              name="default-level"
              checked={me.defaultLevel === level}
              onChange={() => save({ defaultLevel: level }, `Default level set to ${LEVEL_LABELS[level].toLowerCase()}.`)}
            />
            <span>{LEVEL_LABELS[level]}</span>
          </label>
        ))}
      </fieldset>
      <p className="small">You can still change the level for each run in Today, above.</p>

      <h3>Strava</h3>
      {me.stravaConnected ? (
        <>
          <p>
            Connected. Your Strava runs show on Today, ready to add.
          </p>
          {confirmDisconnect ? (
            <>
              <p>
                Disconnecting removes the runs you added from Strava. Runs you logged by hand stay. To sign in again
                later, use Sign in with Strava.
              </p>
              <div className="row">
                <button type="button" className="button" onClick={disconnect}>
                  Yes, disconnect
                </button>
                <button type="button" className="button" onClick={() => setConfirmDisconnect(false)}>
                  Stay connected
                </button>
              </div>
            </>
          ) : (
            <button type="button" className="button" onClick={() => setConfirmDisconnect(true)}>
              Disconnect Strava
            </button>
          )}
        </>
      ) : (
        <>
          <p>Connect again to see your progress and add your Strava runs.</p>
          <ConnectButton path="/api/strava/connect" />
        </>
      )}

      <details className="disclosure">
      <summary>Account</summary>
      <h3>Signing in</h3>
      <p>Use Sign in with Strava on another device. Signing out here signs you out on every device.</p>
      <button type="button" className="button" onClick={() => leave("POST", "/api/signout")}>
        Sign out on all devices
      </button>

      <h3>Delete my account</h3>
      <p>This removes your name and runs and disconnects Strava straight away. It cannot be undone.</p>
      {confirmDelete ? (
        <div className="row">
          <button type="button" className="button button--danger" onClick={() => leave("DELETE", "/api/me")}>
            Yes, delete everything
          </button>
          <button type="button" className="button" onClick={() => setConfirmDelete(false)}>
            Keep my account
          </button>
        </div>
      ) : (
        <button type="button" className="button button--danger" onClick={() => setConfirmDelete(true)}>
          Delete my account
        </button>
      )}

      <h3>About</h3>
      <p className="small">
        Your ID is <code>{me.id}</code>. The organiser needs it to give you access to card entry.
        {me.isAdmin && (
          <>
            {" "}
            You can <a href="#admin">enter the office cards</a>.
          </>
        )}
      </p>
      </details>
      <p className="small">
        <a href="#privacy">Privacy: what we store and why</a>
      </p>
      </div>
    </section>
  );
}
