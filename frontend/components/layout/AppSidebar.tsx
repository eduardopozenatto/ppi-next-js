"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { NAV_ITEMS, navVisible } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { getStaticUrl } from "@/lib/static-url";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { useCart } from "@/contexts/CartContext";
import { useUnreadNotifications } from "@/contexts/NotificationsContext";

function SidebarUserAvatar({ name, avatarUrl }: { name: string; avatarUrl?: string | null }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = getStaticUrl(avatarUrl);

  if (!src || src === failedSrc) {
    return (
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary)]/10 font-semibold text-[var(--color-primary)] text-sm">
        {name?.charAt(0).toUpperCase() || "U"}
      </div>
    );
  }

  return (
    <Image
      src={src}
      width={40}
      height={40}
      alt={name}
      onError={() => setFailedSrc(src)}
      className="h-10 w-10 shrink-0 rounded-full object-cover border border-[var(--color-border)]"
    />
  );
}

export function AppSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, logout } = useAuth();
  const { totalCount: cartCount } = useCart();

  if (!user) return null;

  const main = NAV_ITEMS.filter((i) => i.section === "main" && navVisible(i, user));
  const admin = NAV_ITEMS.filter((i) => i.section === "admin" && navVisible(i, user));
  const footer = NAV_ITEMS.filter((i) => i.section === "footer" && navVisible(i, user));

  let activePath = pathname;
  if (pathname.startsWith("/inventory/") && pathname !== "/inventory/new" &&
    (!user.userPermissions.manipular_estoque || searchParams.has("catalogo"))) {
    activePath = "/items";
  } else if (pathname === "/admin/settings" || pathname.startsWith("/admin/settings/")) {
    activePath = "/settings";
  }

  function renderItem(item: (typeof NAV_ITEMS)[number]) {
    const active = activePath === item.href || activePath.startsWith(`${item.href}/`);
    return <SidebarLink key={item.id} item={item} current={active ? (pathname === item.href ? "page" : "location") : undefined}
      cartCount={cartCount} onNavigate={onNavigate} />;
  }

  return (
    <div className="flex min-h-full flex-col gap-4 pb-2">
      <div className="flex flex-col gap-0.5">
        {main.map(renderItem)}
      </div>

      {admin.length > 0 ? (
        <div className="flex flex-col gap-0.5">
          <p className="px-3 pb-1 text-xs font-semibold text-[var(--color-text-subtle)]">
            Administração
          </p>
          {admin.map(renderItem)}
        </div>
      ) : null}

      <hr className="mx-3 border-[var(--color-border)]" />

      <div className="flex flex-col gap-0.5">
        {footer.map(renderItem)}
      </div>

      <div className="mt-auto flex flex-col gap-3">
        <div className="hidden lg:block"><ThemeToggle /></div>
        <div className="border-t border-[var(--color-border)] px-2 pt-3">
          <div className="flex items-center gap-3">
            <SidebarUserAvatar name={user.name} avatarUrl={user.avatarUrl} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-[var(--color-text)]">{user.name}</p>
              <p className={cn("truncate text-xs font-medium capitalize sm:text-sm", user.tag?.colorClass || "text-[var(--color-text-muted)]")}>
                {user.tag?.name || "Sem tag"}
              </p>
              <button
                type="button"
                onClick={logout}
                className="mt-1 text-xs font-semibold text-[var(--color-primary)] hover:underline"
              >
                Sair
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SidebarLink({
  item,
  current,
  cartCount,
  onNavigate,
}: {
  item: (typeof NAV_ITEMS)[number];
  current?: "page" | "location";
  cartCount: number;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={item.href}
      aria-current={current}
      onNavigate={onNavigate}
      className={cn(
        "flex min-h-11 lg:min-h-10 w-full max-w-full items-center gap-3 rounded-md border-l-[3px] px-3 py-2 transition-colors",
        current
          ? "border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-text)]"
          : "border-transparent text-[var(--color-text)] hover:bg-[var(--color-border)]/55"
      )}
    >
      <Image
        src={item.iconSrc}
        alt=""
        width={20}
        height={20}
        className={cn("theme-icon shrink-0", current ? "opacity-100" : "opacity-80")}
        aria-hidden
      />
      <span className="truncate text-sm font-medium">{item.label}</span>
      {item.id === "notifications" && <UnreadBadge />}
      {item.id === "carshop" && <SidebarBadge count={cartCount} description="no carrinho" />}
    </Link>
  );
}

function UnreadBadge() {
  const { data } = useUnreadNotifications();
  return <SidebarBadge count={data ?? 0} description="sem ler" />;
}

function SidebarBadge({ count, description }: { count: number; description: string }) {
  if (count <= 0) return null;

  return (
    <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--color-danger)] px-1.5 text-xs font-semibold text-white [.dark_&]:text-slate-950">
      <span aria-hidden="true">{count > 99 ? "99+" : count}</span>
      <span className="sr-only">{count} {description}</span>
    </span>
  );
}
