import { challenge } from "@card-run/shared/config";
import { endDate } from "@card-run/shared/rules";
import { longDate } from "../format.ts";

const ROWS: [string, string, string, string][] = [
  ["Ace", "1 km", "0.5 km", "3 min"],
  ["2 to 10", "The card's value in km", "Half the value in km", "The value times 3 min"],
  ["Jack: run a new route", "5 km", "2.5 km", "15 min"],
  ["Queen: run with someone", "5 km", "2.5 km", "15 min"],
  ["King: your choice", "Any distance", "Any distance", "Any time"],
  ["Joker", "Rest", "Rest", "Rest"],
];

export function Rules() {
  return (
    <section id="rules" className="band band--cloud" aria-labelledby="rules-heading">
      <div className="wrap">
      <h2 id="rules-heading">How it works</h2>
      <p className="lede">
        The challenge runs from {longDate(challenge.startDate)} to {longDate(endDate)}.
      </p>
      <ol className="steps">
        <li>A card is drawn each weekday morning. It sets the next day's run, and Friday's card covers the weekend.</li>
        <li>Do the run, then add it here from Strava by the end of the next day.</li>
        <li>Every target you hit counts on the leaderboard. Missed one? Extra distance later catches it up.</li>
      </ol>

      <details className="disclosure">
      <summary>Show all the rules</summary>
      <h3>When you run</h3>
      <table className="rules-table">
        <thead>
          <tr>
            <th scope="col">Card drawn on</th>
            <th scope="col">Run on</th>
            <th scope="col">Distance</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Monday</td>
            <td>Tuesday</td>
            <td>Card value</td>
          </tr>
          <tr>
            <td>Tuesday</td>
            <td>Wednesday</td>
            <td>Card value</td>
          </tr>
          <tr>
            <td>Wednesday</td>
            <td>Thursday</td>
            <td>Card value</td>
          </tr>
          <tr>
            <td>Thursday</td>
            <td>Friday</td>
            <td>Card value</td>
          </tr>
          <tr>
            <td>Friday</td>
            <td>Saturday, Sunday or split over both</td>
            <td>Card value doubled</td>
          </tr>
        </tbody>
      </table>
      <p>Monday is a rest day.</p>

      <h3>What each card means</h3>
      <div className="scroll-x" role="region" aria-label="Card values" tabIndex={0}>
        <table className="rules-table">
          <thead>
            <tr>
              <th scope="col">Card</th>
              <th scope="col">Full deck</th>
              <th scope="col">Half deck</th>
              <th scope="col">Walk or jog</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(([card, ...values]) => (
              <tr key={card}>
                <th scope="row">{card}</th>
                {values.map((v, i) => (
                  <td key={i}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Friday's card doubles every distance and time for the weekend. A Joker on Friday means the whole weekend off.
      </p>

      <h3>Levels</h3>
      <p>
        Half deck is the default. You can change the level for any run until it closes, and every level counts the
        same on the leaderboard.
      </p>

      <h3>Adding your runs</h3>
      <ul>
        <li>Add a run on the day or by the end of the next day. Weekend runs stay open until the end of Monday.</li>
        <li>Runs and walks come from Strava. A run that is not on Strava, such as on a treadmill, can be logged by hand.</li>
        <li>You can undo a run while it is still open.</li>
        <li>Several runs on one day add up. GPS is not perfect, so 2% short still counts.</li>
        <li>
          Missed a target? Extra distance on a later day, including rest days, catches up your earliest missed target.
          It never counts towards targets still to come.
        </li>
      </ul>

      <h3>The draw</h3>
      <ul>
        <li>The deck has 54 cards, including two Jokers. Drawn cards stay out.</li>
        <li>
          If an 8, 9 or 10 follows another 8, 9 or 10, it goes back and another card is drawn. This does not apply on
          Mondays, or when only 8s, 9s and 10s are left.
        </li>
      </ul>

      <h3>The leaderboard</h3>
      <p>
        You are ranked by targets completed, not by distance or speed. People with the same number share a rank.
      </p>

      <h3>Look after yourself</h3>
      <p>
        Choose a level that suits you, rest when you need to, and stop if you feel unwell. Missing a day is fine.
      </p>
      </details>
      </div>
    </section>
  );
}
