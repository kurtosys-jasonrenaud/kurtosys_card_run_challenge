import { type Card, rankOf, suitOf } from "@card-run/shared/rules";
import { useEffect, useState } from "react";
import { SUIT_SYMBOLS, cardName } from "./format.ts";

// Pip positions (left %, top %) for 2 to 10, following the traditional layouts.
const L = 30;
const C = 50;
const R = 70;
const PIPS: Record<string, [number, number][]> = {
  "2": [[C, 18], [C, 82]],
  "3": [[C, 18], [C, 50], [C, 82]],
  "4": [[L, 18], [R, 18], [L, 82], [R, 82]],
  "5": [[L, 18], [R, 18], [C, 50], [L, 82], [R, 82]],
  "6": [[L, 18], [R, 18], [L, 50], [R, 50], [L, 82], [R, 82]],
  "7": [[L, 18], [R, 18], [C, 34], [L, 50], [R, 50], [L, 82], [R, 82]],
  "8": [[L, 18], [R, 18], [C, 34], [L, 50], [R, 50], [C, 66], [L, 82], [R, 82]],
  "9": [[L, 18], [R, 18], [L, 39], [R, 39], [C, 50], [L, 61], [R, 61], [L, 82], [R, 82]],
  "10": [[L, 18], [R, 18], [C, 30], [L, 39], [R, 39], [L, 61], [R, 61], [C, 70], [L, 82], [R, 82]],
};

const COURT_NOTES: Record<string, string> = { J: "New route", Q: "Run with someone", K: "Your choice" };

function Face({ card }: { card: Card }) {
  const rank = rankOf(card);
  const suit = suitOf(card);
  if (rank === "Joker" || !suit) {
    return (
      <div className="face face--joker">
        <span className="corner corner--top">Joker</span>
        <svg className="joker-mark" viewBox="0 0 100 100" aria-hidden="true">
          <path d="M50 6 61 38 95 38 67 58 78 92 50 71 22 92 33 58 5 38 39 38Z" />
        </svg>
        <span className="joker-note">Rest</span>
        <span className="corner corner--bottom">Joker</span>
      </div>
    );
  }
  const symbol = SUIT_SYMBOLS[suit];
  const red = suit === "H" || suit === "D";
  const corner = (
    <>
      <span className="corner-rank">{rank}</span>
      <span className="corner-suit">{symbol}</span>
    </>
  );
  return (
    <div className={`face${red ? " face--red" : ""}`}>
      <span className="corner corner--top">{corner}</span>
      {PIPS[rank] ? (
        PIPS[rank].map(([left, top], i) => (
          <span key={i} className={`pip${top > 50 ? " pip--flip" : ""}`} style={{ left: `${left}%`, top: `${top}%` }}>
            {symbol}
          </span>
        ))
      ) : rank === "A" ? (
        <span className="ace">{symbol}</span>
      ) : (
        <span className="court">
          <span className="court-rank">{rank}</span>
          <span className="court-suit">{symbol}</span>
          <span className="court-note">{COURT_NOTES[rank]}</span>
        </span>
      )}
      <span className="corner corner--bottom">{corner}</span>
    </div>
  );
}

interface Props {
  /** Null shows the card back, for a card not drawn yet. */
  card: Card | null;
  /** Start face down and turn over, for a newly revealed card. */
  reveal?: boolean;
  size?: "large" | "small";
  /** Spin once, for a target just hit. */
  celebrate?: boolean;
}

export function PlayingCard({ card, reveal = false, size = "large", celebrate = false }: Props) {
  const [turned, setTurned] = useState(!reveal);
  useEffect(() => {
    if (!reveal) return;
    const timer = setTimeout(() => setTurned(true), 350);
    return () => clearTimeout(timer);
  }, [reveal]);

  return (
    <div
      className={`pcard pcard--${size}${celebrate ? " is-celebrating" : ""}`}
      role="img"
      aria-label={card ? cardName(card) : "Card not drawn yet"}
    >
      <div className={`pcard-inner${card && turned ? " is-up" : ""}`}>
        <div className="pcard-side pcard-back" aria-hidden="true" />
        <div className="pcard-side pcard-front" aria-hidden="true">
          {card && <Face card={card} />}
        </div>
      </div>
    </div>
  );
}
