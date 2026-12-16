/**
 * The menu: the site's index, in four tabs.
 *
 * The strip is a real tablist and the keyboard is the first input, not the
 * second. Arrows move selection and focus together, Home and End take the ends,
 * Enter or Space take the tab focus is already on, and Tab leaves the strip
 * downwards into the panel — the panel itself takes focus so a keyboard visitor
 * lands in the content instead of skipping past it.
 *
 * Only the open panel is in the DOM, and it is the one its tab names.
 */

import { useEffect, useRef } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import menuCss from "./menu.css?inline";
import { TABS, type MenuTab } from "./state";
import { getData, pad } from "./data";
import { injectStyles } from "./style";
import { Machine, Out, Rule, Todo } from "./parts";

injectStyles("menu", menuCss);

const ROLES = 3;
const SCHOOLS = 2;

/** The three things no repository proves: their labels are facts, the values aren't. */
const SOCIALS = ["Email", "LinkedIn", "X"];

export function Menu({ tab, onTab }: { tab: MenuTab; onTab: (tab: MenuTab) => void }) {
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const panel = useRef<HTMLDivElement | null>(null);
  const current = Math.max(
    0,
    TABS.findIndex((item) => item.id === tab)
  );

  /** Select a tab by index and keep the keyboard where the selection went. */
  const take = (index: number) => {
    const next = (index + TABS.length) % TABS.length;
    onTab(TABS[next].id);
    tabs.current[next]?.focus();
  };

  const onKeys = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const held = tabs.current.findIndex((el) => el !== null && el === document.activeElement);
    const from = held >= 0 ? held : current;
    let to: number;
    switch (event.key) {
      case "ArrowRight":
        to = from + 1;
        break;
      case "ArrowLeft":
        to = from - 1;
        break;
      case "Home":
        to = 0;
        break;
      case "End":
        to = TABS.length - 1;
        break;
      case "Enter":
      case " ":
        to = from;
        break;
      default:
        return;
    }
    event.preventDefault();
    take(to);
  };

  // A tab opens at its own top: the body scrolls, and the next tab is a new read.
  useEffect(() => {
    const body = panel.current?.closest(".pnl-body");
    if (body instanceof HTMLElement) body.scrollTop = 0;
  }, [tab]);

  return (
    <>
      <div className="pnl-tabs" role="tablist" aria-label="Menu" onKeyDown={onKeys}>
        {TABS.map((item, index) => (
          <button
            key={item.id}
            ref={(el) => {
              tabs.current[index] = el;
            }}
            role="tab"
            id={`pnl-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={tab === item.id ? `pnl-panel-${item.id}` : undefined}
            tabIndex={tab === item.id ? 0 : -1}
            className="pnl-tab"
            type="button"
            onClick={(event) => {
              onTab(item.id);
              event.currentTarget.focus();
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div
        className="pnl-tabpanel menu-panel"
        key={tab}
        ref={panel}
        id={`pnl-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`pnl-tab-${tab}`}
        tabIndex={0}
      >
        {tab === "dossier" ? <Dossier /> : null}
        {tab === "loadout" ? <Loadout /> : null}
        {tab === "achievements" ? <Achievements /> : null}
        {tab === "links" ? <Links /> : null}
      </div>
    </>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="menu-sec">
      <h3 className="menu-h">
        <span>{label}</span>
      </h3>
      {children}
    </section>
  );
}

/** A run of unwritten rows, numbered in the machine's voice. */
function TodoRows({ count, note }: { count: number; note: string }) {
  return (
    <ol className="menu-rows">
      {Array.from({ length: count }, (_, i) => (
        <li className="menu-row" key={i}>
          <span className="menu-k" aria-hidden="true">
            {pad(i + 1)}
          </span>
          <Todo note={note} />
        </li>
      ))}
    </ol>
  );
}

function Dossier() {
  const { cv } = getData();
  return (
    <div className="menu-doc">
      <Section label="experience">
        <TodoRows count={ROLES} note="role · company · years" />
      </Section>
      <Section label="education">
        <TodoRows count={SCHOOLS} note="school · degree · year" />
      </Section>
      <Section label="cv">
        <div className="menu-cv">
          {cv ? (
            <>
              <Out href={cv}>CV (pdf)</Out>
              <Machine>Technical-Resume-April-2026.pdf</Machine>
            </>
          ) : (
            <Todo note="the résumé, as a pdf" />
          )}
        </div>
      </Section>
    </div>
  );
}

function Loadout() {
  const stack = getData().stack;
  return (
    <div className="menu-doc">
      <div className="menu-cap">
        <Machine>this site · package.json</Machine>
      </div>
      {stack.length ? (
        <ul className="menu-rows menu-stack-list">
          {stack.map((row) => (
            <li className="menu-stack" key={row.name}>
              <span className="menu-stack-n">{row.name}</span>
              <span className="menu-stack-v">
                <Machine>{row.version}</Machine>
              </span>
              <p className="menu-stack-w">{row.what}</p>
            </li>
          ))}
        </ul>
      ) : (
        <div className="menu-row">
          <Todo note="the stack" />
        </div>
      )}
      <div className="menu-own">
        <Todo note="his own tools" />
      </div>
    </div>
  );
}

function Achievements() {
  return (
    <div className="menu-doc">
      <Machine>0 entries · awaiting source</Machine>
      <Rule />
      <p className="menu-say">Entries stay out until Carter writes them.</p>
    </div>
  );
}

function Links() {
  const links = getData().links;
  return (
    <div className="menu-doc">
      <ul className="menu-rows">
        {links.map((link) => (
          <li className="menu-link" key={link.id}>
            <span className="menu-link-l">
              <Out href={link.href}>{link.label}</Out>
            </span>
            <span className="menu-link-v">
              <Machine>{link.note}</Machine>
            </span>
          </li>
        ))}
        {SOCIALS.map((label) => (
          <li className="menu-link" key={label}>
            <span className="menu-link-n">{label}</span>
            <span className="menu-link-v">
              <Todo note="the address" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
