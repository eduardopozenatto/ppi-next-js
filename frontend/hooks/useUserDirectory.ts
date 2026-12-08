import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import type { ApiResponse, PaginatedResponse } from "@/types/api";
import { useAuth } from "@/hooks/useAuth";
import type { Tag } from "@/types/settings";

type TagOption = Pick<Tag, "id" | "name" | "color"> & { assignable: boolean };

type PermissionOrigin = "all" | "custom" | "default";
export type UserDirectorySort = "recent" | "name-asc" | "name-desc";

export function useUserDirectory<T>(search: string, selectedTags: string[], origin: PermissionOrigin = "all") {
  const { user } = useAuth();
  const userId = user?.id;
  const canManageUsers = user?.userPermissions.gerenciar_usuarios === true;
  const canManageAccess = user?.userPermissions.gerenciar_acessos === true;
  const term = search.trim();
  const [sort, setSort] = useState<UserDirectorySort>("recent");
  const tagKey = JSON.stringify([...new Set(selectedTags)].sort());
  const filterKey = JSON.stringify([term, tagKey, origin, sort]);
  const [position, setPosition] = useState({ filterKey, page: 1 });
  const filterChanged = position.filterKey !== filterKey;
  if (filterChanged) setPosition({ filterKey, page: 1 });
  const page = filterChanged ? 1 : position.page;
  const requestKey = JSON.stringify([filterKey, page]);
  const [snapshot, setSnapshot] = useState<{ key: string; result: PaginatedResponse<T> }>();
  const [failedKey, setFailedKey] = useState<string>();
  const [tags, setTags] = useState<TagOption[]>();
  const [tagError, setTagError] = useState(false);
  const [tagRevision, setTagRevision] = useState(0);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let current = true;
    if (!canManageUsers && !canManageAccess) return;
    api.get<ApiResponse<TagOption[]>>("/users/tag-options", { cache: "no-store" })
      .then(response => {
        if (!current) return;
        setTags(response.data);
        setTagError(false);
      })
      .catch(() => { if (current) setTagError(true); });
    return () => { current = false; };
  }, [tagRevision, userId, canManageUsers, canManageAccess]);

  useEffect(() => {
    let current = true;
    if (!canManageUsers && !canManageAccess) return;
    const timer = window.setTimeout(() => {
      const selection: string[] = JSON.parse(tagKey);
      api.post<PaginatedResponse<T>>("/users/search", {
        search: term,
        tagIds: selection.filter(tag => tag !== "none"),
        includeUntagged: selection.includes("none"),
        origin: origin === "all" ? undefined : origin,
        sort,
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
  }, [filterKey, origin, page, requestKey, revision, sort, tagKey, term, userId, canManageUsers, canManageAccess]);

  const result = snapshot?.key === requestKey ? snapshot.result : undefined;
  const loadError = failedKey === requestKey;

  function refresh() {
    setRevision(value => value + 1);
  }

  function retry() {
    refresh();

  }

  return {
    users: result?.data ?? [],
    tags: tags ?? [],
    total: result?.total ?? 0,
    totalPages: result?.totalPages ?? 0,
    page,
    sort,
    setSort,
    setPage: (page: number) => setPosition({ filterKey, page }),
    loading: !loadError && !result,
    tagsReady: !!tags && !tagError,
    tagError,
    retryTags: () => setTagRevision(value => value + 1),
    loadError,
    refresh,
    retry,
  };
}
