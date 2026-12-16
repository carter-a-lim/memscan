/**
 * The reading surface's chrome, in one place: the hologram's bio card, the
 * case study and the cards passing on the walls are one typographic system.
 *
 * Chakra Petch, display uppercase with a 2–3 px cyan/magenta split, 1 px
 * hairlines, 16 px cut corners, body 14–17 px at 46 ch, and every unfinished
 * line a visible TODO(carter) in the same red as the rest of the site.
 */

export const CHROME = {
  ink: "#05060F",
  paper: "#FFF4DC",
  sodium: "#FFC24A",
  cyan: "#35E0E0",
  magenta: "#FF2A5A",
  /** The placeholder is a designer's note, not lorem. */
  todo: "#FF2A5A"
} as const;

/** A lit surface's own type: ink on the light, never paper on dark. */
export const SURFACE: React.CSSProperties = {
  position: "absolute",
  transformOrigin: "50% 50%",
  fontFamily: '"Chakra Petch", sans-serif',
  color: CHROME.ink,
  fontWeight: 700,
  lineHeight: 1.15,
  letterSpacing: "0.02em",
  textTransform: "uppercase",
  pointerEvents: "none",
  display: "none"
};

export const TITLE: React.CSSProperties = {
  fontSize: "clamp(14px, 2.1vw, 34px)",
  letterSpacing: "0.06em"
};

export const LINE: React.CSSProperties = {
  fontSize: "clamp(9px, 1.05vw, 17px)",
  fontWeight: 500,
  textTransform: "none",
  letterSpacing: "0.01em",
  maxWidth: "46ch"
};

export const RULE: React.CSSProperties = {
  height: 1,
  background: CHROME.ink,
  opacity: 0.55,
  margin: "0.6em 0"
};

export const TODO: React.CSSProperties = {
  color: CHROME.todo,
  fontSize: "0.78em",
  letterSpacing: "0.1em",
  fontWeight: 500
};
