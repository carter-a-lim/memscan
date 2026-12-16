import caseCss from "./case.css?inline";
import { projectOf } from "./data";
import { injectStyles } from "./style";
import { Todo } from "./parts";

injectStyles("case", caseCss);

export function Case({ id }: { id: string | null }) {
  const project = projectOf(id);
  return <p className="pnl-machine">{project ? project.label : <Todo note="a project" />}</p>;
}
