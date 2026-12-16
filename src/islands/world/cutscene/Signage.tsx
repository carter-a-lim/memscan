/**
 * Beat 2's glances: physical signage on the neighbouring buildings. One fact per
 * board, in the site's own type, on a lit face beside the roof — the camera's
 * two glances land on them during the run.
 *
 * The same facts are in beat 3's stream and in the DOM record, because a glance
 * can be missed.
 */
import { SIGNAGE_ITEMS } from "./content";

export function Signage() {
  void SIGNAGE_ITEMS;
  return <group name="cutscene-signage" />;
}
