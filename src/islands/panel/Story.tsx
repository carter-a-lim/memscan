import storyCss from "./story.css?inline";
import { storyOf } from "./data";
import { injectStyles } from "./style";
import { Todo } from "./parts";

injectStyles("story", storyCss);

export function Story({ id }: { id: string | null }) {
  const story = storyOf(id);
  return <p className="pnl-machine">{story ? story.heading || "story" : <Todo note="a storefront" />}</p>;
}
