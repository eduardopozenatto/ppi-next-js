"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useToast } from "@/components/shared/Toast";
import { useAuth } from "@/hooks/useAuth";
import { BASE_URL } from "@/lib/api/client";
import { loanPopupsEnabled } from "@/lib/loan-popups";
import { useRefreshNotifications } from "@/contexts/NotificationsContext";

const LoanUpdatesContext = createContext({ loans: 0, queue: 0 });

export function LiveUpdatesProvider({ children }: { children: ReactNode }) {
  const { user, refreshUser } = useAuth();
  const userId = user?.id;
  const watchesQueue = user?.userPermissions?.aprovar_emprestimos === true;
  const pathname = usePathname();
  const { addToast } = useToast();
  const refreshNotifications = useRefreshNotifications();
  const [loans, setLoans] = useState(0);
  const [queue, setQueue] = useState(0);

  useEffect(() => {
    if (userId != null) void refreshUser();
  }, [pathname, refreshUser, userId]);

  useEffect(() => {
    if (userId == null) return;

    function refreshLoans() {
      setLoans(value => value + 1);
      setQueue(value => value + 1);
    }

    function refreshVisibleSessionAndLoans() {
      if (document.visibilityState !== "visible") return;
      void refreshUser();
      refreshLoans();
    }

    function refreshVisible() {
      if (document.visibilityState !== "visible") return;
      refreshVisibleSessionAndLoans();
      refreshNotifications();
    }

    const interval = window.setInterval(refreshVisible, 30_000);
    window.addEventListener("online", refreshVisible);
    window.addEventListener("focus", refreshVisibleSessionAndLoans);
    document.addEventListener("visibilitychange", refreshVisibleSessionAndLoans);
    const seenDecisions = new Set<string>();
    const stream = typeof EventSource === "undefined" ? null :
      new EventSource(`${BASE_URL}/notifications/live`, { withCredentials: true });

    if (stream) {
      // The API may have changed while the stream was disconnected.
      stream.onopen = () => { void refreshUser(); refreshNotifications(); refreshLoans(); };
      stream.onerror = () => { void refreshUser(); };
      stream.onmessage = ({ data }) => {
        let event;
        try { event = JSON.parse(data); } catch { return; }
        switch (event?.type) {
          case "session": void refreshUser(); break;
          case "notifications": refreshNotifications(); break;
          case "loans": setLoans(value => value + 1); break;
          case "queue": setQueue(value => value + 1); break;
          case "decision": {
            if (typeof event.notificationId !== "string" ||
                (event.decision !== "approval" && event.decision !== "rejection") ||
                seenDecisions.has(event.notificationId)) return;
            seenDecisions.add(event.notificationId);
            if (seenDecisions.size > 100) {
              const oldest = seenDecisions.values().next().value;
              if (oldest) seenDecisions.delete(oldest);
            }
            if (loanPopupsEnabled(userId)) addToast({
              title: event.decision === "approval" ? "Seu empréstimo foi aprovado" : "Seu empréstimo foi rejeitado",
              message: "Confira os detalhes em Notificações.",
              variant: event.decision === "approval" ? "success" : "info",
            });
            break;
          }
        }
      };
    }

    return () => {
      stream?.close();
      window.clearInterval(interval);
      window.removeEventListener("online", refreshVisible);
      window.removeEventListener("focus", refreshVisibleSessionAndLoans);
      document.removeEventListener("visibilitychange", refreshVisibleSessionAndLoans);
    };
    // The server scopes queue events to permissions held when the stream opens.
  }, [addToast, refreshNotifications, refreshUser, userId, watchesQueue]);

  return <LoanUpdatesContext.Provider value={{ loans, queue }}>{children}</LoanUpdatesContext.Provider>;
}

export function useLoanUpdate(scope: "loans" | "queue") {
  return useContext(LoanUpdatesContext)[scope];
}
