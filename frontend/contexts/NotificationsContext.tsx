"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api/client";
import type { ApiResponse, PaginatedResponse } from "@/types/api";
import type { LabNotification } from "@/types/notification";

function notificationResource<T>(read: () => Promise<T>) {
  let snapshot: { data: T | undefined; error: boolean } = { data: undefined, error: false };
  let version = 0;
  let pending: Promise<void> | undefined;
  const listeners = new Set<() => void>();

  function publish(next: typeof snapshot) {
    snapshot = next;
    listeners.forEach(listener => listener());
  }

  function refresh() {
    if (!listeners.size || pending) return;
    const requestVersion = version;
    pending = read()
      .then(data => { if (version === requestVersion) publish({ data, error: false }); })
      .catch(() => { if (version === requestVersion) publish({ ...snapshot, error: true }); })
      .finally(() => { if (version === requestVersion) pending = undefined; });
  }

  return {
    snapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      refresh();
      return () => { listeners.delete(listener); };
    },
    refresh,
    invalidate(update?: (data: T) => T) {
      version += 1;
      pending = undefined;
      if (update && snapshot.data !== undefined) publish({ ...snapshot, data: update(snapshot.data) });
      refresh();
    },
  };
}

function createNotificationsStore() {
  return {
    list: notificationResource(() => api.get<PaginatedResponse<LabNotification>>("/notifications?limit=100").then(res => res.data)),
    unread: notificationResource(() => api.get<ApiResponse<{ unread: number }>>("/notifications?unread_count=true").then(res => res.data.unread)),
  };
}

type UpdateList = (notifications: LabNotification[]) => LabNotification[];

const NotificationsContext = createContext<{
  store: ReturnType<typeof createNotificationsStore>;
  notifyChange: (update?: UpdateList) => void;
  refreshFromServer: () => void;
} | null>(null);

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return <NotificationsScope key={user?.id} userId={user?.id}>{children}</NotificationsScope>;
}

function NotificationsScope({ userId, children }: { userId?: number; children: ReactNode }) {
  const [store] = useState(createNotificationsStore);
  const channel = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    if (userId == null) return;
    const connection = typeof BroadcastChannel === "undefined"
      ? null
      : new BroadcastChannel("labcontrol-notifications");
    channel.current = connection;
    if (connection) {
      connection.onmessage = ({ data }) => {
        if (data?.domain !== "notifications" || data?.userId !== userId) return;
        store.list.invalidate();
        store.unread.invalidate();
      };
    }

    function revalidateVisible() {
      if (document.visibilityState !== "visible") return;
      store.list.refresh();
      store.unread.refresh();
    }
    document.addEventListener("visibilitychange", revalidateVisible);
    window.addEventListener("focus", revalidateVisible);
    return () => {
      document.removeEventListener("visibilitychange", revalidateVisible);
      window.removeEventListener("focus", revalidateVisible);
      connection?.close();
      channel.current = null;
    };
  }, [store, userId]);

  function notifyChange(update?: UpdateList) {
    store.list.invalidate(update);
    store.unread.invalidate();
    if (userId != null) channel.current?.postMessage({ domain: "notifications", userId });
  }

  const refreshFromServer = useCallback(() => {
    store.list.invalidate();
    store.unread.invalidate();
  }, [store]);

  return <NotificationsContext.Provider value={{ store, notifyChange, refreshFromServer }}>{children}</NotificationsContext.Provider>;
}

function useNotificationsContext() {
  const value = useContext(NotificationsContext);
  if (!value) throw new Error("As notificações exigem NotificationsProvider.");
  return value;
}

export function useNotificationList() {
  const { store, notifyChange } = useNotificationsContext();
  const snapshot = useSyncExternalStore(store.list.subscribe, store.list.snapshot, store.list.snapshot);
  return { ...snapshot, retry: store.list.refresh, notifyChange };
}

export function useUnreadNotifications() {
  const { store } = useNotificationsContext();
  const snapshot = useSyncExternalStore(store.unread.subscribe, store.unread.snapshot, store.unread.snapshot);
  return { ...snapshot, retry: store.unread.refresh };
}

export function useRefreshNotifications() {
  return useNotificationsContext().refreshFromServer;
}
