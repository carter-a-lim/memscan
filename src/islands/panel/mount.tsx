/**
 * The lazy half: the surface's stylesheet and its React tree.
 *
 * Both arrive together, in one async chunk, the first time anything asks for the
 * panel. Nothing here is referenced by first paint — `boot.tsx` is what a route
 * loads, and it holds the store, the key binding and the payload and nothing else.
 */

import panelCss from "./panel.css?inline";
import { createRoot } from "react-dom/client";
import { Panel } from "./Panel";
import { injectStyles } from "./style";

export function mountPanel() {
  if (document.getElementById("panel-root")) return;
  injectStyles("panel", panelCss);

  const host = document.createElement("div");
  host.id = "panel-root";
  document.body.append(host);
  createRoot(host).render(<Panel />);
}
