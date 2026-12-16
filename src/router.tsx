import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { PendingScreen } from "@/components/pending-screen";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // Standard wären 3 Wiederholungen mit wachsender Wartezeit (zusammen ca. 7 Sekunden). Scheitert eine Abfrage
  // dauerhaft, wirkt das wie endloses Laden. Eine Wiederholung fängt kurze Aussetzer ab und zeigt Fehler schneller.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: 1 } },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    defaultPendingComponent: PendingScreen,
    defaultPendingMs: 250,
  });

  return router;
};
