/**
 * The case mode: one project, read as a single sheet of data.
 *
 * A case study is opened by picking a tower in the street, and the shell has
 * already said the project's name, its index and how to leave. So the body
 * starts at what the project *is* — one sentence, then the facts as a read, the
 * stack, two frames of it, what it did, and the way out to the live thing.
 *
 * Only two things here are facts this repository owns: the tower's height, from
 * the model's registry, and the project's own URL where the registry proves one.
 * Everything Carter has to write stays a visible TODO(carter) — a case study
 * with an invented number in it is worse than an empty one.
 */

import caseCss from "./case.css?inline";
import { projectOf } from "./data";
import { injectStyles } from "./style";
import { Field, Fields, Machine, Out, Rule, Shot, Todo } from "./parts";

injectStyles("case", caseCss);

/** The host as a person reads it: no scheme, no trailing slash. */
const hostOf = (href: string) =>
  href
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");

export function Case({ id }: { id: string | null }) {
  const project = projectOf(id);

  if (!project) {
    return (
      <div className="case">
        <Machine>no project selected</Machine>
        <Rule />
      </div>
    );
  }

  return (
    <div className="case">
      <p className="case-lede">{project.todo || !project.sentence ? <Todo note="the one sentence" /> : project.sentence}</p>

      <Rule />

      <Fields>
        <Field label="role">
          <Todo note="yours" />
        </Field>
        <Field label="year">
          <Todo note="shipped" />
        </Field>
        <Field label="built at">{project.height || <Todo note="the height" />}</Field>
      </Fields>

      <Rule />

      <Fields>
        <Field label="stack">
          <Todo note="the stack" />
        </Field>
      </Fields>

      <Rule />

      <div className="case-shots">
        <Shot note="a still, 3:2" />
        <Shot note="a still, 3:2" />
      </div>

      <Rule />

      <Fields>
        <Field label="result">
          <Todo note="what it did" />
        </Field>
      </Fields>

      <Rule />

      <Fields>
        <Field label="out">
          {project.href ? (
            <span className="case-out">
              <Out href={project.href}>{hostOf(project.href)}</Out>
              <span className="case-out-note">opens in a new tab</span>
            </span>
          ) : (
            <Todo note="the link out" />
          )}
        </Field>
      </Fields>
    </div>
  );
}
