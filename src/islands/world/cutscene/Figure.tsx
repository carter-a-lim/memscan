/**
 * Carter's figure: the stylised silhouette in the flat ink and halftone
 * vocabulary, the wrist watch, and the hologram quad the panel projects onto.
 */
import { SketchGate } from "./figure/SketchGate";

const gate = () => typeof location !== "undefined" && new URLSearchParams(location.search).has("gate");

export function Figure() {
  return <group name="cutscene-figure">{gate() ? <SketchGate /> : null}</group>;
}
