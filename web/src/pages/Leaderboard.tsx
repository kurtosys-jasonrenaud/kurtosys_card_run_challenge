import { type Status, streak } from "@card-run/shared/score";
import type { Leaderboard as Board } from "../api.ts";
import { STATUS_LABELS, amountText, cardShort, shortDate } from "../format.ts";

const MARKS: Record<Status, string> = { met: "Done", "caught-up": "Late", open: "", short: "Short", miss: "", rest: "Rest" };

const MARATHON_KM = 42.195;

export function Leaderboard({ board, error }: { board: Board | null; error: string }) {
  const total = board ? board.rows.reduce((sum, row) => sum + row.totalKm, 0) : 0;
  const marathons = Math.floor(total / MARATHON_KM);
  const drawDates = board ? Object.keys(board.draws).sort().filter((d) => d < board.today || d === board.today) : [];

  return (
    <section id="leaderboard" className="band band--cloud" aria-labelledby="leaderboard-heading">
      <div className="wrap">
      <h2 id="leaderboard-heading">Leaderboard</h2>
      <p className="lede">Ranked by targets completed. A weekend counts as one target. Jokers and rest days do not count.</p>
      {total > 0 && (
        <p className="office-total">
          Together we have covered <strong>{amountText(Math.round(total), "km")}</strong>.
          {marathons > 0 && ` That's more than ${marathons === 1 ? "a marathon" : `${marathons} marathons`}.`}
        </p>
      )}
      {error && (
        <p className="message message--error" role="alert">
          {error}
        </p>
      )}
      {!board && !error && <p role="status">Loading</p>}
      {board && board.rows.length === 0 && <p>Nobody has joined yet.</p>}
      {board && board.rows.length > 0 && (
        <>
          <table className="standings">
            <caption className="visually-hidden">Standings</caption>
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Name</th>
                <th scope="col" className="num">
                  Targets
                </th>
                <th scope="col" className="num">
                  Distance
                </th>
              </tr>
            </thead>
            <tbody>
              {board.rows.map((row) => (
                <tr key={row.name} className={row.me ? "is-me" : undefined} aria-current={row.me ? "true" : undefined}>
                  <td>{row.rank}</td>
                  <th scope="row">
                    {row.name}
                    {row.me && <span className="you"> (you)</span>}
                    {streak(row.days) >= 3 && <span className="streak">{streak(row.days)} in a row</span>}
                  </th>
                  <td className="num">{row.completed}</td>
                  <td className="num">{amountText(row.totalKm, "km")}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {drawDates.length > 0 && (
            <>
              <h3 id="days-heading">Day by day</h3>
              <p className="small">
                Late means caught up later with extra distance. Scroll sideways to see every day.
              </p>
              <div className="scroll-x" role="region" aria-labelledby="days-heading" tabIndex={0}>
                <table className="matrix">
                  <thead>
                    <tr>
                      <th scope="col">Name</th>
                      {drawDates.map((d) => (
                        <th scope="col" key={d}>
                          <span className="matrix-card">{cardShort(board.draws[d]!)}</span>
                          <span className="matrix-date">{shortDate(d)}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {board.rows.map((row) => (
                      <tr key={row.name} className={row.me ? "is-me" : undefined}>
                        <th scope="row">{row.name}</th>
                        {drawDates.map((d) => {
                          const status = row.days[d];
                          return (
                            <td key={d} className={status ? `cell cell--${status}` : "cell"}>
                              {status ? MARKS[status] || <span className="visually-hidden">{STATUS_LABELS[status]}</span> : (
                                <span className="visually-hidden">Not started</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
      </div>
    </section>
  );
}
