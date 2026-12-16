/**
 * Carter's figure, as a greybox until the design is settled.
 *
 * `?gate` keeps the skinned-ink proof available for whenever the real body
 * needs re-judging; everything else is boxes on the skeleton.
 */
import { Greybox } from "./figure/blockout";
import { SketchGate } from "./figure/SketchGate";

const gate = () => typeof location !== "undefined" && new URLSearchParams(location.search).has("gate");

export function Figure() {
  return (
    <group name="cutscene-figure">
      {gate() ? <SketchGate /> : <Greybox />}
    </group>
  );
}
