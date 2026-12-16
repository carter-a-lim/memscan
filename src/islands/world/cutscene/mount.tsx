import { createRoot } from "react-dom/client";
import Prototype from "./Prototype";

export function mountCutscene(host: HTMLElement | null) {
  if (!host) return;
  createRoot(host).render(<Prototype />);
}
