import { createRoot } from "react-dom/client";
import WorldStage from "./world/Stage";
import { stackFallback } from "../lib/mode";

export function mountCity(host: HTMLElement | null) {
  if (!host) {
    stackFallback(new Error("missing #stage"));
    return;
  }
  try {
    createRoot(host).render(<WorldStage />);
  } catch (error) {
    stackFallback(error);
  }
}
