import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { AuthGate } from "@/components/layout/AuthGate";
import { LiveUpdatesProvider } from "@/contexts/LiveUpdatesContext";
import { NotificationsProvider } from "@/contexts/NotificationsContext";
import { CartProvider } from "@/contexts/CartContext";

export default function AuthenticatedLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGate>
      <CartProvider>
        <NotificationsProvider>
          <LiveUpdatesProvider>
            <AppShell>{children}</AppShell>
          </LiveUpdatesProvider>
        </NotificationsProvider>
      </CartProvider>
    </AuthGate>
  );
}
