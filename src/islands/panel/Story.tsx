/**
 * The story mode: a storefront in the alley, shutter up.
 *
 * A heading (the shell prints it in the header), three short paragraphs, one
 * photograph and one hard fact. Every word here is Carter's, so an unwritten
 * paragraph prints TODO(carter) with the note that says what belongs in it, and
 * a written one replaces its placeholder in place — the three slots never move.
 */

import storyCss from "./story.css?inline";
import { storyOf } from "./data";
import { injectStyles } from "./style";
import { Field, Fields, Machine, Rule, Shot, Todo } from "./parts";

injectStyles("story", storyCss);

/** What each of the three paragraphs has to say, in the order they read. */
const NOTES = ["the shop", "what happened there", "what is left of it"] as const;

export function Story({ id }: { id: string | null }) {
  const story = storyOf(id);
  if (!story) return <Machine>no storefront selected</Machine>;

  const copy = story.paragraphs;

  return (
    <>
      <div className="story">
        <p className="story-p">{copy[0] || <Todo note={NOTES[0]} />}</p>
        <Shot note="a photograph" src={story.image} wide />
        <p className="story-p">{copy[1] || <Todo note={NOTES[1]} />}</p>
        <p className="story-p">{copy[2] || <Todo note={NOTES[2]} />}</p>
      </div>
      <Rule />
      <Fields>
        <Field label="one fact">
          <Todo note="the number" />
        </Field>
      </Fields>
    </>
  );
}
