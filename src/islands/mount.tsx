import { createRoot } from "react-dom/client";
import CityStage from "./CityStage";
import { stackFallback } from "../lib/mode";

export function mountCity(host: HTMLElement | null) {
  if (!host) {
    stackFallback(new Error("missing #stage"));
    return;
  }
  try {
    createRoot(host).render(<CityStage />);
  } catch (error) {
    stackFallback(error);
  }
}
