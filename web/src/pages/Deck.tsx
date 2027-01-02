import { type Card, RANKS, SUITS, nextDrawDate, possibleCards, rankOf } from "@card-run/shared/rules";
import type { Leaderboard as Board } from "../api.ts";
import { SUIT_SYMBOLS, shortDate } from "../format.ts";

const SUIT_NAMES = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" } as const;
const isHigh = (card: Card) => ["8", "9", "10"].includes(rankOf(card));
const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

/** All 54 cards with the drawn ones turned over, and the chances for the next draw. */
export function Deck({ board }: { board: Board | null }) {
  if (!board) return null;
  const drawn = new Set(Object.values(board.draws));
  const next = nextDrawDate(board.draws, board.today);
  const pool = next ? possibleCards(next, board.draws) : [];
  const count = (test: (card: Card) => boolean) => pool.filter(test).length;
  const highBlocked = count(isHigh) === 0 && [...drawn].filter(isHigh).length < 12;

  return (
    <section id="deck" className="band band--night" aria-labelledby="deck-heading">
      <div className="wrap">
        <h2 id="deck-heading">The deck</h2>
        <p className="lede">
          {drawn.size} drawn, {54 - drawn.size} left. Drawn cards stay out.
        </p>

        <div className="deck" aria-hidden="true">
          {SUITS.map((suit) => (
            <div key={suit} className={`deck-row${suit === "H" || suit === "D" ? " deck-row--red" : ""}`}>
              <span className="deck-suit">{SUIT_SYMBOLS[suit]}</span>
              {RANKS.map((rank) => (
                <span key={rank} className={`deck-card${drawn.has(`${rank}${suit}`) ? " is-drawn" : ""}`}>
                  {rank}
                </span>
              ))}
            </div>
          ))}
          <div className="deck-row">
            <span className="deck-suit" />
            {(["JK1", "JK2"] as const).map((joker) => (
              <span key={joker} className={`deck-card deck-card--joker${drawn.has(joker) ? " is-drawn" : ""}`}>
                Joker
              </span>
            ))}
          </div>
        </div>
        <ul className="visually-hidden">
          {SUITS.map((suit) => (
            <li key={suit}>
              {SUIT_NAMES[suit]}: {RANKS.filter((rank) => !drawn.has(`${rank}${suit}`)).length} left
            </li>
          ))}
          <li>Jokers: {["JK1", "JK2"].filter((j) => !drawn.has(j as Card)).length} left</li>
        </ul>

        {next && pool.length > 0 && (
          <>
            <h3>{next === board.today ? "This morning's draw" : `Next draw, ${shortDate(next)}`}</h3>
            <dl className="odds">
              <div>
                <dt>A big one (8, 9 or 10)</dt>
                <dd>{percent(count(isHigh), pool.length)}</dd>
              </div>
              <div>
                <dt>A Joker, so a rest day</dt>
                <dd>{percent(count((c) => rankOf(c) === "Joker"), pool.length)}</dd>
              </div>
              <div>
                <dt>A King, your choice</dt>
                <dd>{percent(count((c) => rankOf(c) === "K"), pool.length)}</dd>
              </div>
            </dl>
            {highBlocked && (
              <p className="small">The last card was an 8, 9 or 10, so this one cannot be. It would go back in.</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
