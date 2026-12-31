import {
  useEffect,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { useSettingsStore } from "@/stores/settingsStore";

const reduce =
  typeof window === "undefined"
    ? null
    : window.matchMedia("(prefers-reduced-motion: reduce)");
function subscribe(update: () => void) {
  if (!reduce) return () => {};
  reduce.addEventListener("change", update);
  document.addEventListener("visibilitychange", update);
  return () => {
    reduce.removeEventListener("change", update);
    document.removeEventListener("visibilitychange", update);
  };
}
function enabled() {
  return !!reduce && !reduce.matches && !document.hidden;
}

export function useMovement(host: RefObject<Element>, enabledHere = true) {
  const paused = useSettingsStore((s) => s.settings?.field_profile?.paused);
  const allowed = useSyncExternalStore(subscribe, enabled, () => false);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!host.current || !enabledHere || paused || !allowed) return;
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(entry.isIntersecting),
    );
    observer.observe(host.current);
    return () => observer.disconnect();
  }, [host, enabledHere, paused, allowed]);
  return enabledHere && allowed && !paused && visible;
}
