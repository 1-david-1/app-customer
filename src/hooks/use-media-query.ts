import { useSyncExternalStore } from "react";

/** true, solange die Bedingung gilt (z. B. "(min-width: 1024px)"). Reagiert auf Größenänderungen. Auf dem Server: false. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Große Bildschirme (ab 1024 px): Details öffnen rechts im Panel, sonst als Overlay. */
export const useIsDesktop = () => useMediaQuery("(min-width: 1024px)");
