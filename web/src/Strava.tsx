import { canLog, countsForLevel } from "@card-run/shared/rules";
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
  limit: "Strava has reached the number of people this app can connect. Please tell the organiser.",
  busy: "Strava is busy right now. Please try again in a few minutes.",
  taken: "That Strava account is already connected to someone else here.",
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

/**
 * My Strava runs that can still be added, each with an Add button. Added runs leave this list
 * and show under Your runs instead, where they can be undone.
 */
export function StravaActivities({
  me,
  setMe,
  strava,
  only,
  empty,
  dark,
}: {
  me: Me;
  setMe: (me: Me) => void;
  strava: StravaState | null;
  only: (activity: Activity) => boolean;
  empty?: string;
  dark?: boolean;
}) {
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  if (!strava) return null;
  if (strava.error) return <p className="small">{strava.error}</p>;
  if (!strava.activities) return null;
  const runs = strava.activities.filter(
    (a) => canLog(a.date, me.today) && only(a) && !me.entries.some((e) => e.activityId === a.id),
  );

  async function add(activity: Activity) {
    setMessage(null);
    try {
      setMe(await api<Me>("POST", "/api/strava/publish", { activityId: activity.id }));
      setMessage({ text: `Added your ${amountText(activity.km, "km")} ${activity.type.toLowerCase()}.` });
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    }
  }

  return (
    <div className={dark ? "activities activities--dark" : "activities"}>
      {runs.length === 0
        ? empty && <p className="small">{empty}</p>
        : (
          <ul>
            {runs.map((a) => (
              <li key={a.id}>
                <div>
                  <strong>
                    {a.type}, {amountText(a.km, "km")}
                  </strong>
                  <span className="small">
                    {shortDate(a.date)}, {amountText(a.min, "min")}.{" "}
                    <a className="strava-link" href={`https://www.strava.com/activities/${a.id}`} target="_blank" rel="noreferrer">
                      View on Strava
                    </a>
                  </span>
                </div>
                {countsForLevel(a.type, levelOn(me, a.date)) ? (
                  <button
                    type="button"
                    className={dark ? "button button--light" : "button button--primary"}
                    onClick={() => add(a)}
                  >
                    Add<span className="visually-hidden"> {a.type.toLowerCase()} on {shortDate(a.date)}</span>
                  </button>
                ) : (
                  <span className="small">Counts at walk or jog</span>
                )}
              </li>
            ))}
          </ul>
        )}
      {/* The run moving to Your runs shows success; screen readers hear it. */}
      <p className="visually-hidden" role="status">
        {message && !message.error ? message.text : ""}
      </p>
      {message?.error && (
        <p className="message message--error" role="alert">
          {message.text}
        </p>
      )}
    </div>
  );
}
