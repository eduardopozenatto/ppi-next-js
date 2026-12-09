const itemPath = /^\/inventory\/[A-Za-z0-9_-]{1,128}$/;

export function inventoryReturnPath(value: string | null): string | null {
  return value && itemPath.exec(value)?.[0] === value ? value : null;
}

export function authenticatedReturnPath(value: string | null): string | null {
  if (value === "/notifications#avisos-de-novos-itens") return "/settings?aba=notificacoes";
  if (value === "/notifications" || value === "/settings?aba=notificacoes") return value;
  return inventoryReturnPath(value);
}

export function inventoryLabelUrl(id: string, frontendUrl: string): string | null {
  const path = inventoryReturnPath(`/inventory/${id}`);
  if (!path) return null;

  try {
    const base = new URL(frontendUrl);
    if (!["http:", "https:"].includes(base.protocol) ||
        base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
      return null;
    }
    return new URL(path, base).href;
  } catch {
    return null;
  }
}
