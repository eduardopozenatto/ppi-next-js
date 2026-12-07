import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import type { ApiResponse, PaginatedResponse } from "@/types/api";
import type { Tag } from "@/types/settings";
import type { User } from "@/types/user";

type PermissionOrigin = "all" | "custom" | "default";

export function useUserDirectory<T extends User>(search: string, tag: string, origin: PermissionOrigin = "all") {
  const term = search.trim();
  const filterKey = JSON.stringify([term, tag, origin]);
  const [position, setPosition] = useState({ filterKey, page: 1 });
  const filterChanged = position.filterKey !== filterKey;
  if (filterChanged) setPosition({ filterKey, page: 1 });
  const page = filterChanged ? 1 : position.page;
  const requestKey = JSON.stringify([filterKey, page]);
  const [snapshot, setSnapshot] = useState<{ key: string; result: PaginatedResponse<T> }>();
  const [failedKey, setFailedKey] = useState<string>();
  const [tags, setTags] = useState<Tag[]>();
  const [tagError, setTagError] = useState(false);
  const [tagRevision, setTagRevision] = useState(0);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let current = true;
    api.get<ApiResponse<Tag[]>>("/tags")
      .then(response => {
        if (!current) return;
        setTags(response.data);
        setTagError(false);
      })
      .catch(() => { if (current) setTagError(true); });
    return () => { current = false; };
  }, [tagRevision]);

  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(() => {
      api.post<PaginatedResponse<T>>("/users/search", {
        search: term,
        tagId: tag === "all" ? undefined : tag === "none" ? null : tag,
        origin: origin === "all" ? undefined : origin,
        page,
      }).then(result => {
        if (!current) return;
        setFailedKey(undefined);
        const lastPage = Math.max(1, result.totalPages);
        if (page > lastPage) setPosition({ filterKey, page: lastPage });
        else setSnapshot({ key: requestKey, result });
      }).catch(() => { if (current) setFailedKey(requestKey); });
    }, 200);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [filterKey, origin, page, requestKey, revision, tag, term]);

  const result = snapshot?.key === requestKey ? snapshot.result : undefined;
  const loadError = failedKey === requestKey || tagError;

  function refresh() {
    setRevision(value => value + 1);
  }

  function retry() {
    refresh();
    if (tagError) setTagRevision(value => value + 1);
  }

  return {
    users: result?.data ?? [],
    tags: tags ?? [],
    total: result?.total ?? 0,
    totalPages: result?.totalPages ?? 0,
    page,
    setPage: (page: number) => setPosition({ filterKey, page }),
    loading: !loadError && (!result || !tags),
    loadError,
    refresh,
    retry,
  };
}
