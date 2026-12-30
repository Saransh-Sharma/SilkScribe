import { createRoot, hydrateRoot } from "react-dom/client";
import type { ReactElement } from "react";
import "./site.css";

export function mount(app: ReactElement) {
  const root = document.getElementById("root")!;
  if (root.hasChildNodes()) hydrateRoot(root, app);
  else createRoot(root).render(app);
}
import "./editorial.css";
import "./journey.css";
