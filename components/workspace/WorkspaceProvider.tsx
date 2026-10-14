"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkspaceStore } from "@/stores/WorkspaceStore";
import { getWorkspace, listWorkspaces } from "@/lib/services/platform";
import type { Workspace } from "@/lib/types/platform";
import { useScopedRead } from "@/lib/hooks/useScopedRead";

export interface WorkspaceContextValue {
  userId: string | null;
  workspace?: Workspace;
  workspaces: Workspace[];
  loading: boolean;
  error?: string;
  hasMore: boolean;
  loadMore: () => void;
  retry: () => void;
  select: (id: string) => void;
}
const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);
export const useWorkspace = () => useContext(WorkspaceContext);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const userId = useAuthStore(state =>
    state.isAuthenticated ? state.user?.id || null : null
  );
  const stored = useWorkspaceStore();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [selection, setSelection] = useState<{
    userId: string | null;
    id: string;
    source: string;
  } | null>(null);
  const [pagination, setPagination] = useState({ userId, cursor: "" });
  const [known, setKnown] = useState<{
    userId: string | null;
    items: Workspace[];
  }>({ userId, items: [] });
  useEffect(() => {
    setKnown({ userId, items: [] });
    setPagination({ userId, cursor: "" });
  }, [userId]);
  const cursor = pagination.userId === userId ? pagination.cursor : "";
  const readPage = useCallback(
    () => listWorkspaces({ limit: 25, ...(cursor ? { cursor } : {}) }),
    [cursor]
  );
  const page = useScopedRead(
    userId ? `${userId}:workspaces:${cursor}` : null,
    readPage
  );
  const options = useMemo(() => {
    const previous = known.userId === userId ? known.items : [];
    return [
      ...new Map(
        [...previous, ...(page.data?.items || [])].map(item => [item.id, item])
      ).values(),
    ];
  }, [known, userId, page.data]);
  useEffect(() => {
    if (page.data)
      setKnown(previous => ({
        userId,
        items: [
          ...new Map(
            [
              ...(previous.userId === userId ? previous.items : []),
              ...page.data!.items,
            ].map(item => [item.id, item])
          ).values(),
        ],
      }));
  }, [page.data, userId]);
  const requested =
    (selection?.userId === userId && selection.source === params.toString()
      ? selection.id
      : null) ||
    params.get("workspaceId") ||
    (stored.userId === userId ? stored.activeWorkspaceId : null) ||
    options[0]?.id;
  const readSelected = useCallback(() => getWorkspace(requested!), [requested]);
  const selected = useScopedRead(
    userId && requested ? `${userId}:workspace:${requested}` : null,
    readSelected
  );
  useEffect(() => {
    if (selected.data && userId)
      useWorkspaceStore.getState().select(selected.data.id);
  }, [selected.data, userId, requested]);
  const select = (id: string) => {
    setSelection({ userId, id, source: params.toString() });
    useWorkspaceStore.getState().select(id);
    const query = new URLSearchParams(params.toString());
    query.set("workspaceId", id);
    query.delete("environmentId");
    query.delete("namespace");
    query.delete("cursor");
    query.delete("environmentCursor");
    query.delete("clusterId");
    query.delete("resourceId");
    query.delete("applicationId");
    query.delete("applicationCursor");
    query.delete("importId");
    // Details belong to one tenant: a switch returns to that tenant's list.
    const route = pathname.startsWith("/dashboard/applications/")
      ? "/dashboard/applications"
      : pathname.startsWith("/dashboard/build/")
        ? "/dashboard/build"
        : pathname.startsWith("/dashboard/imports/")
          ? "/dashboard/imports"
          : pathname;
    router.push(`${route}?${query.toString()}`);
  };
  return (
    <WorkspaceContext.Provider
      value={{
        userId,
        workspace: selected.data,
        workspaces: options,
        loading: page.loading || selected.loading,
        error: page.error || selected.error,
        hasMore: !!page.data?.pageInfo.hasMore,
        loadMore: () => {
          const next = page.data?.pageInfo.nextCursor;
          if (next) setPagination({ userId, cursor: next });
        },
        retry: () => {
          page.retry();
          selected.retry();
        },
        select,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}
