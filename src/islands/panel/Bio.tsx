import bioCss from "./bio.css?inline";
import { getData } from "./data";
import { injectStyles } from "./style";
import { Todo } from "./parts";

injectStyles("bio", bioCss);

export function Bio() {
  const lines = getData().bio;
  return (
    <ul className="bio">
      {(lines.length ? lines : [{ id: "bio", text: "", todo: true, note: "three lines" }]).map((line) => (
        <li className="bio-line" key={line.id}>
          {line.todo ? <Todo note={line.note} /> : <span>{line.text}</span>}
        </li>
      ))}
    </ul>
  );
}
