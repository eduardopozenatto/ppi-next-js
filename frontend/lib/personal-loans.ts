export function personalLoansPage(page: string | null | undefined) {
  return page && /^\d{1,7}$/.test(page) && Number(page) <= 1_000_000 ? Math.max(1, Number(page)) : 1;
}

export function personalLoansQuery(history: boolean, page: number) {
  const params = new URLSearchParams();
  if (history) params.set("aba", "historico");
  if (page > 1) params.set("pagina", String(page));
  return params;
}

export function personalLoansHref(history: boolean, page: number) {
  const query = personalLoansQuery(history, page).toString();
  return query ? `/loans?${query}` : "/loans";
}
