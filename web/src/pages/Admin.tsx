import {
  type Card,
  DRAW_MESSAGES,
  RANKS,
  SUITS,
  type Suit,
  checkDraw,
  drawDays,
  runDays,
} from "@card-run/shared/rules";
import { type FormEvent, useState } from "react";
import type { PageProps } from "../App.tsx";
import { type Me, api } from "../api.ts";
import { SUIT_SYMBOLS, cardName, cardShort, longDate, shortDate } from "../format.ts";
import { PlayingCard } from "../PlayingCard.tsx";

const SUIT_LABELS: Record<Suit, string> = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" };

export function Admin({ me, setMe }: PageProps) {
  // Days that can still take a card: drawn on or before today, and not yet locked.
  const days = drawDays().filter((d) => d <= me.today && (!me.draws[d] || me.today < runDays(d)[0]!));
  const [date, setDate] = useState(days.at(-1) ?? "");
  const [rank, setRank] = useState<string>("A");
  const [suit, setSuit] = useState<Suit | "Joker">("S");
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const used = new Set(Object.entries(me.draws).filter(([d]) => d !== date).map(([, c]) => c));
  const card: Card =
    suit === "Joker" ? (used.has("JK1") ? "JK2" : "JK1") : (`${rank}${suit}` as Card);
  const check = date ? checkDraw(card, date, me.draws, me.today) : null;

  async function save(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    try {
      await api("PUT", `/api/draws/${date}`, { card });
      setMe(await api<Me>("GET", "/api/me"));
      setMessage({ text: `Saved the ${cardName(card).toLowerCase()} for ${longDate(date)}.` });
    } catch (e) {
      setMessage({ text: (e as Error).message, error: true });
    }
  }

  return (
    <section id="admin" className="band band--cloud" aria-labelledby="admin-heading">
      <div className="wrap">
      <h2 id="admin-heading">Enter the office card</h2>
      {days.length === 0 ? (
        <p>There is no card to enter today. Cards are drawn Monday to Friday during the challenge.</p>
      ) : (
        <form className="stack" onSubmit={save}>
          <label>
            Draw day
            <select value={date} onChange={(e) => setDate(e.target.value)}>
              {days.map((d) => (
                <option key={d} value={d}>
                  {shortDate(d)}
                  {me.draws[d] ? `, currently ${cardShort(me.draws[d])}` : ""}
                </option>
              ))}
            </select>
          </label>

          <fieldset className="segmented segmented--wrap">
            <legend>Suit</legend>
            {[...SUITS, "Joker" as const].map((s) => (
              <label key={s}>
                <input type="radio" name="suit" checked={suit === s} onChange={() => setSuit(s)} />
                <span>{s === "Joker" ? "Joker" : `${SUIT_SYMBOLS[s]} ${SUIT_LABELS[s]}`}</span>
              </label>
            ))}
          </fieldset>

          {suit !== "Joker" && (
            <label>
              Card
              <select value={rank} onChange={(e) => setRank(e.target.value)}>
                {RANKS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
          )}

          <PlayingCard card={card} size="small" />

          {check && !check.ok && (
            <p className="message message--error" role="alert">
              {DRAW_MESSAGES[check.reason]}
            </p>
          )}
          <button className="button button--primary" disabled={!check?.ok}>
            Save card
          </button>
        </form>
      )}
      <p className="message" role="status">
        {message && !message.error ? message.text : ""}
      </p>
      {message?.error && (
        <p className="message message--error" role="alert">
          {message.text}
        </p>
      )}

      <h3>Cards drawn</h3>
      {Object.keys(me.draws).length === 0 ? (
        <p>No cards yet.</p>
      ) : (
        <ul className="drawn">
          {Object.entries(me.draws)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([d, c]) => (
              <li key={d}>
                {shortDate(d)}: {cardName(c)}
              </li>
            ))}
        </ul>
      )}
      <p className="small">You can change a card until its run starts, to fix a mistake.</p>
      </div>
    </section>
  );
}
