import { canLog, countsForLevel, drawDateFor, isWeekendDraw, runDays, targetFor } from "@card-run/shared/rules";
import { levelOn } from "@card-run/shared/score";
import { useEffect, useState } from "react";
import { type Me, api } from "./api.ts";
import { amountText, shortDate } from "./format.ts";

export interface Activity {
  id: number;
  date: string;
  type: string;
  km: number;
  min: number;
}

interface StravaState {
  connected: boolean;
  activities?: Activity[];
  error?: string;
}

/** Messages for the result Strava sends people back with, in the address after #strava= */
export const RETURN_MESSAGES: Record<string, string> = {
  connected: "Strava is connected. Your progress now shows on Today.",
  denied: "Strava was not connected, because access was not allowed.",
  "missing-scope": "Strava was not connected. Please allow access to your activities and try again.",
  limit: "Strava has reached the number of people this app can connect. You can still log your runs by hand.",
  busy: "Strava is busy right now. Please try again in a few minutes.",
  taken: "That Strava account is already connected to someone else here.",
  "not-linked": "Strava sign-in only works after you join and connect Strava in the You section.",
  expired: "That Strava sign-in took too long. Please try again.",
  failed: "Strava could not be reached. Please try again later, or log your runs by hand.",
};

/** Starts Strava's sign-in page: to connect (signed in) or to sign in (signed out). */
export async function goToStrava(path: "/api/strava/connect" | "/api/strava/start") {
  const { url } = await api<{ url: string }>("POST", path);
  location.assign(url);
}

/**
 * Strava's own "Connect with Strava" button. Put the official file from Strava's brand
 * guidelines at web/public/strava/connect-with-strava.svg; until then a plain button shows.
 */
export function ConnectButton({ path, label = "Connect with Strava" }: { path: "/api/strava/connect" | "/api/strava/start"; label?: string }) {
  const [error, setError] = useState("");
  const [imageMissing, setImageMissing] = useState(false);
  return (
    <>
      <button
        type="button"
        className={imageMissing ? "strava-button" : "strava-image-button"}
        onClick={() => goToStrava(path).catch((e: Error) => setError(e.message))}
      >
        {imageMissing ? (
          label
        ) : (
          <img
            src={`${import.meta.env.BASE_URL}strava/connect-with-strava.svg`}
            alt={label}
            height="48"
            onError={() => setImageMissing(true)}
          />
        )}
      </button>
      {error && (
        <p className="message message--error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

export function useStrava(me: Me) {
  const [state, setState] = useState<StravaState | null>(null);
  useEffect(() => {
    if (!me.stravaConnected) return;
    let live = true;
    api<StravaState>("GET", "/api/strava").then(
      (data) => live && setState(data),
      (e: Error) => live && setState({ connected: true, error: e.message }),
    );
    return () => {
      live = false;
    };
  }, [me.stravaConnected]);
  return me.stravaConnected ? state : null;
}

/** "2.2 of 3 km on Strava", visible only to me. */
export function StravaProgress({ me, strava }: { me: Me; strava: StravaState | null }) {
  const drawDate = drawDateFor(me.today);
  const card = drawDate ? me.draws[drawDate] : undefined;
  if (!strava?.activities || !drawDate || !card) return null;
  const level = me.levels[drawDate] ?? me.defaultLevel;
  const target = targetFor(card, level, isWeekendDraw(drawDate));
  if (target.kind === "rest") return null;
  const days = runDays(drawDate);
  const done = strava.activities
    .filter((a) => days.includes(a.date) && countsForLevel(a.type, level))
    .reduce((sum, a) => sum + a[target.unit], 0);
  return (
    <p className="strava-progress">
      On Strava: {amountText(Math.round(done * 100) / 100, target.unit)}
      {target.kind === "fixed" && ` of ${amountText(target.amount, target.unit)}`}. Only you can see this.
    </p>
  );
}

/** My recent Strava runs, each with a button to add it to the leaderboard. */
export function StravaRuns({ me, setMe, strava }: { me: Me; setMe: (me: Me) => void; strava: StravaState | null }) {
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  if (!strava) return null;
  if (strava.error) return <p className="small">{strava.error}</p>;
  const runs = (strava.activities ?? []).filter((a) => canLog(a.date, me.today));

  async function add(activity: Activity) {
    setMessage(null);
    try {
      setMe(await api<Me>("POST", "/api/strava/publish", { activityId: activity.id }));
      setMessage({ text: `Added your ${activity.type.toLowerCase()} on ${shortDate(activity.date)}.` });
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    }
  }

  return (
    <div className="strava-runs">
      <h3>From Strava</h3>
      {runs.length === 0 ? (
        <p className="small">No runs on Strava for the days you can log yet.</p>
      ) : (
        <ul className="entries">
          {runs.map((a) => {
            const added = me.entries.some((e) => e.activityId === a.id);
            const fits = countsForLevel(a.type, levelOn(me, a.date));
            return (
              <li key={a.id}>
                <span>
                  {shortDate(a.date)}: {a.type}, {amountText(a.km, "km")}, {amountText(a.min, "min")}{" "}
                  <a className="strava-link" href={`https://www.strava.com/activities/${a.id}`} target="_blank" rel="noreferrer">
                    View on Strava
                  </a>
                </span>
                {added ? (
                  <span className="small">Added</span>
                ) : fits ? (
                  <button type="button" className="button button--small" onClick={() => add(a)}>
                    Add<span className="visually-hidden"> {a.type.toLowerCase()} on {shortDate(a.date)} to the leaderboard</span>
                  </button>
                ) : (
                  <span className="small">Walks count for walk or jog</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="message" role="status">
        {message && !message.error ? message.text : ""}
      </p>
      {message?.error && (
        <p className="message message--error" role="alert">
          {message.text}
        </p>
      )}
      <p className="small">Runs you add show on the leaderboard as distance only. Powered by Strava.</p>
    </div>
  );
}
