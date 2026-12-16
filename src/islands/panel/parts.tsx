/**
 * The panel's shared vocabulary: the placeholder, the hairline, the machine's
 * voice, a labelled field, a link out and an empty frame where a photograph goes.
 *
 * Four modes are four arrangements of these seven parts, so the surface cannot
 * drift into being four different surfaces. None of them carries a colour of its
 * own; the stylesheet holds the ladder.
 */

import type { ReactNode } from "react";

/** An unwritten line. A designer's note in the site's red, never invented copy. */
export function Todo({ note }: { note: string }) {
  return (
    <span className="pnl-todo">
      <span className="pnl-todo-mark">TODO(carter)</span>
      <span className="pnl-todo-note">{note}</span>
    </span>
  );
}

/** The one rule the panel draws: a hairline, no gradient, no shadow. */
export function Rule() {
  return <hr className="pnl-rule" />;
}

/** The machine talking to itself: lowercase, abbreviated, monospace. */
export function Machine({ children }: { children: ReactNode }) {
  return <p className="pnl-machine">{children}</p>;
}

/** A label and its value, in the panel's two-column read. */
export function Fields({ children }: { children: ReactNode }) {
  return <dl className="pnl-fields">{children}</dl>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pnl-field">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** A link that leaves the site, or one that stays. No arrow on it. */
export function Out({ href, children }: { href: string; children: ReactNode }) {
  const external = /^https?:/.test(href);
  return (
    <a className="pnl-out" href={href} target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined}>
      {children}
    </a>
  );
}

/**
 * A frame for an image: held empty, with the note saying what belongs in it,
 * until Carter's own photograph exists. The moment it does, the same frame
 * carries it and the note goes away — the layout never learns a second shape.
 */
export function Shot({ note, src = null, wide = false }: { note: string; src?: string | null; wide?: boolean }) {
  return (
    <figure className={wide ? "pnl-shot pnl-shot--wide" : "pnl-shot"}>
      {src ? <img className="pnl-shot-img" src={src} alt={note} loading="lazy" decoding="async" /> : <Todo note={note} />}
    </figure>
  );
}
