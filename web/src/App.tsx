import { useEffect, useState } from "react";
import { type Leaderboard as Board, type Me, api, getToken, setOnSignedOut, setToken } from "./api.ts";
import { cardName } from "./format.ts";
import { Admin } from "./pages/Admin.tsx";
import { Calendar } from "./pages/Calendar.tsx";
import { ChooseName, Join } from "./pages/Join.tsx";
import { Deck } from "./pages/Deck.tsx";
import { Leaderboard } from "./pages/Leaderboard.tsx";
import { Privacy } from "./pages/Privacy.tsx";
import { Profile } from "./pages/Profile.tsx";
import { Rules } from "./pages/Rules.tsx";
import { Today } from "./pages/Today.tsx";
import { RETURN_MESSAGES } from "./Strava.tsx";
import { theme } from "./theme.ts";

const SECTIONS: [string, string][] = [
  ["today", "Today"],
  ["leaderboard", "Leaderboard"],
  ["calendar", "Calendar"],
  ["rules", "Rules"],
  ["you", "You"],
];

/** Reads and clears the result Strava sends people back with (#strava=...). */
function readStravaReturn() {
  const params = new URLSearchParams(location.hash.slice(1));
  const result = params.get("strava");
  if (result) history.replaceState(null, "", location.pathname + location.search);
  return result ? { result, code: params.get("code") ?? "" } : null;
}

// One swap per page load, even when React runs effects twice in development.
let codeSwap: Promise<{ token: string }> | null = null;

export interface PageProps {
  me: Me;
  setMe: (me: Me) => void;
}

function ShareButton({ me }: { me: Me | null }) {
  const [status, setStatus] = useState("");
  async function share() {
    const url = `${location.origin}${location.pathname}`;
    const card = me?.draws[me.today];
    const text = card
      ? `Today's card is the ${cardName(card).toLowerCase()}. Join the ${theme.siteName} challenge.`
      : `Join the ${theme.siteName} challenge: a card drawn in the office sets each run.`;
    try {
      if (navigator.share) await navigator.share({ title: theme.siteName, text, url });
      else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        setStatus("Link copied");
        setTimeout(() => setStatus(""), 3000);
      }
    } catch {
      // The person closed the share sheet.
    }
  }
  return (
    <>
      <button type="button" className="share" onClick={share}>
        Share
      </button>
      <span className="visually-hidden" role="status">
        {status}
      </span>
      {status && <span className="share-status" aria-hidden="true">{status}</span>}
    </>
  );
}

export function App() {
  const [stravaReturn] = useState(readStravaReturn);
  const [notice, setNotice] = useState(() =>
    stravaReturn && stravaReturn.result !== "signed-in" ? (RETURN_MESSAGES[stravaReturn.result] ?? RETURN_MESSAGES.failed!) : "",
  );
  const [signedIn, setSignedIn] = useState(() => Boolean(getToken()));
  const [me, setMeState] = useState<Me | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [changes, setChanges] = useState(0);

  // Any change to my data may move the leaderboard, so it reloads too.
  const setMe = (next: Me) => {
    setMeState(next);
    setChanges((n) => n + 1);
  };

  useEffect(() => {
    setOnSignedOut(() => {
      setSignedIn(false);
      setMeState(null);
    });
  }, []);

  useEffect(() => {
    if (stravaReturn?.result !== "signed-in") return;
    codeSwap ??= api<{ token: string }>("POST", "/api/strava/session", { code: stravaReturn.code });
    codeSwap.then(
      ({ token }) => {
        setToken(token);
        setSignedIn(true);
      },
      (e: Error) => setNotice(e.message),
    );
  }, [stravaReturn]);

  // One leaderboard request serves both the signed-out card and the standings. It reloads after any
  // change, and on signing in or out so my own row is marked.
  const [board, setBoard] = useState<Board | null>(null);
  const [boardError, setBoardError] = useState("");
  useEffect(() => {
    let live = true;
    api<Board>("GET", "/api/leaderboard").then(
      (data) => {
        if (!live) return;
        setBoard(data);
        setBoardError("");
      },
      (e: Error) => live && setBoardError(e.message),
    );
    return () => {
      live = false;
    };
  }, [changes, signedIn]);

  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    api<Me>("GET", "/api/me").then(
      (data) => {
        if (!live) return;
        setMeState(data);
        setError("");
      },
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [signedIn, attempt]);

  let body;
  if (!signedIn) {
    body = (
      <>
        <Join board={board} />
        <Leaderboard board={board} error={boardError} />
        <Deck board={board} />
      </>
    );
  }
  else if (!me) {
    body = error ? (
      <section className="band">
        <div className="wrap">
          <p role="alert">{error}</p>
          <button type="button" className="button" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </div>
      </section>
    ) : (
      <p className="loading" role="status">
        Loading
      </p>
    );
  } else if (!me.name) {
    body = <ChooseName setMe={setMe} />;
  } else {
    body = (
      <>
        <Today me={me} setMe={setMe} />
        <Leaderboard board={board} error={boardError} />
        <Deck board={board} />
        <Calendar me={me} setMe={setMe} />
      </>
    );
  }

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <h1 className="site-name">
            <a href="#">{theme.siteName}</a>
          </h1>
          {me?.name && (
            <a className="who" href="#you" aria-label={`Signed in as ${me.name}. Go to You`}>
              {me.name}
            </a>
          )}
          <ShareButton me={me} />
        </div>
        {me?.name && (
          <nav aria-label="Sections">
            <ul className="jump">
              {SECTIONS.map(([id, label]) => (
                <li key={id}>
                  <a href={`#${id}`}>{label}</a>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </header>
      <main id="main" tabIndex={-1}>
        {notice && (
          <div className="notice" role="status">
            <div className="wrap row">
              <p>{notice}</p>
              <button type="button" className="button button--small" onClick={() => setNotice("")}>
                Close
              </button>
            </div>
          </div>
        )}
        {body}
        <Rules />
        {me?.name && <Profile me={me} setMe={setMe} onSignedOut={() => setSignedIn(false)} />}
        {me?.isAdmin && <Admin me={me} setMe={setMe} />}
        <Privacy />
      </main>
      <footer className="footer">
        <div className="wrap">
          <p>
            {theme.siteName}: a running challenge for the office. <a href="#privacy">Privacy</a>
          </p>
        </div>
      </footer>
    </>
  );
}
