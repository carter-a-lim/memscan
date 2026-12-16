/**
 * The bio: the three lines off the wrist, read while falling.
 *
 * This is the one mode that is not read at rest. It opens mid-air, over a running
 * cutscene, so it has no room for furniture: three rows, a hairline between them,
 * a mark in the gutter, and nothing above the first row. The shell's header
 * already carries the name and the count, so the body starts at the content.
 *
 * Every line goes through the payload, and a line Carter has not written prints
 * `TODO(carter)` with its note — never invented copy, and never the note beside
 * copy that exists. The heights are held under 170 px on purpose: the rules live
 * in `bio.css`, which keeps each row to one 15 px line box.
 */

import bioCss from "./bio.css?inline";
import { getData, type BioLine } from "./data";
import { injectStyles } from "./style";
import { Todo } from "./parts";

injectStyles("bio", bioCss);

/** Three, in the order the registry lists them, and no more. */
const LINES = 3;

export function Bio() {
  const lines = getData().bio.slice(0, LINES);
  const rows: BioLine[] = lines.length ? lines : [{ id: "bio-empty", text: "", todo: true, note: "three lines" }];

  return (
    <ol className="bio">
      {rows.map((line) => (
        <li className="bio-row" key={line.id}>
          {line.todo || !line.text ? <Todo note={line.note} /> : <p className="bio-text">{line.text}</p>}
        </li>
      ))}
    </ol>
  );
}
