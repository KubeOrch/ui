"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useWorkspace } from "./WorkspaceProvider";
import { ReadState, WorkspaceReadState } from "./WorkspaceReadState";
import {
  listApplications,
  listEnvironments,
  getEnvironment,
} from "@/lib/services/platform";
import { useScopedRead } from "@/lib/hooks/useScopedRead";
import type { Environment } from "@/lib/types/platform";
import { PageContainer } from "@/components/layout/PageContainer";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function ApplicationsView() {
  const context = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  const workspace = context?.workspace;
  const scope =
    context?.userId && workspace && !context.error
      ? `${context.userId}:${workspace.id}`
      : null;
  const environmentId = params.get("environmentId") || "";
  const cursor = params.get("cursor") || "";
  const environmentCursor = params.get("environmentCursor") || "";
  const readEnvironments = useCallback(
    () =>
      listEnvironments(workspace!.id, {
        limit: 25,
        ...(environmentCursor ? { cursor: environmentCursor } : {}),
      }),
    [workspace?.id, environmentCursor]
  );
  const environments = useScopedRead(
    scope ? `${scope}:environments:${environmentCursor}` : null,
    readEnvironments
  );
  const [known, setKnown] = useState<{
    scope: string | null;
    items: Environment[];
  }>({ scope, items: [] });
  useEffect(() => {
    setKnown({ scope, items: [] });
  }, [scope]);
  useEffect(() => {
    if (environments.data)
      setKnown(previous => ({
        scope,
        items: [
          ...new Map(
            [
              ...(previous.scope === scope ? previous.items : []),
              ...environments.data!.items,
            ].map(item => [item.id, item])
          ).values(),
        ],
      }));
  }, [environments.data, scope]);
  const readSelected = useCallback(
    () => getEnvironment(workspace!.id, environmentId),
    [workspace?.id, environmentId]
  );
  const selected = useScopedRead(
    scope && environmentId ? `${scope}:environment:${environmentId}` : null,
    readSelected
  );
  const options = useMemo(
    () => [
      ...new Map(
        [
          ...(known.scope === scope ? known.items : []),
          ...(environments.data?.items || []),
          ...(selected.data ? [selected.data] : []),
        ].map(item => [item.id, item])
      ).values(),
    ],
    [known, scope, environments.data, selected.data]
  );
  const readApplications = useCallback(
    () =>
      listApplications(workspace!.id, {
        limit: 25,
        ...(cursor ? { cursor } : {}),
        ...(environmentId ? { environmentId } : {}),
      }),
    [workspace?.id, cursor, environmentId]
  );
  const applications = useScopedRead(
    scope && (!environmentId || selected.data)
      ? `${scope}:applications:${environmentId}:${cursor}`
      : null,
    readApplications
  );
  const navigate = (changes: Record<string, string | null>) => {
    const query = new URLSearchParams(params.toString());
    if (workspace) query.set("workspaceId", workspace.id);
    for (const [key, value] of Object.entries(changes)) {
      if (value) query.set(key, value);
      else query.delete(key);
    }
    router.push(`/dashboard/applications?${query.toString()}`);
  };
  const unavailable =
    !context?.userId || context.loading || context.error || !workspace;
  return (
    <PageContainer
      title="Applications"
      description="Browse saved application definitions by workspace and environment"
      breadcrumbs={[
        { label: "Dashboard", href: "/dashboard" },
        { label: "Applications" },
      ]}
    >
      {unavailable ? (
        <WorkspaceReadState context={context} />
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="application-environment">Environment</Label>
            <Select
              value={environmentId || "all"}
              onValueChange={value =>
                navigate({
                  environmentId: value === "all" ? null : value,
                  cursor: null,
                })
              }
            >
              <SelectTrigger
                id="application-environment"
                className="w-full md:w-72"
              >
                <SelectValue placeholder="Select environment" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All environments</SelectItem>
                {options.map(item => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {environments.loading && (
              <p role="status" className="text-sm text-muted-foreground">
                Loading environments...
              </p>
            )}
            {environments.error && (
              <ReadState
                error
                message={environments.error}
                retry={environments.retry}
              />
            )}
            {!environments.loading &&
              !environments.error &&
              !options.length && (
                <p className="text-sm text-muted-foreground">
                  No environments available
                </p>
              )}
            {environments.data?.pageInfo.hasMore && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  navigate({
                    environmentCursor: environments.data!.pageInfo.nextCursor,
                  })
                }
              >
                Load more environments
              </Button>
            )}
          </div>
          {selected.error ? (
            <ReadState
              error
              message={`Environment unavailable: ${selected.error}`}
              retry={selected.retry}
            />
          ) : selected.loading || applications.loading ? (
            <ReadState message="Loading applications..." />
          ) : applications.error ? (
            <ReadState
              error
              message={applications.error}
              retry={applications.retry}
            />
          ) : (
            <>
              {!applications.data?.items.length ? (
                <ReadState message="No applications in this selection. Application definitions can be created through the API." />
              ) : (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {applications.data.items.map(application => (
                    <Card key={application.id}>
                      <CardHeader>
                        <CardTitle>
                          <Link
                            href={`/dashboard/applications/${encodeURIComponent(application.id)}?workspaceId=${encodeURIComponent(workspace!.id)}${environmentId ? `&environmentId=${encodeURIComponent(environmentId)}` : ""}`}
                          >
                            {application.name}
                          </Link>
                        </CardTitle>
                        <CardDescription>
                          {application.description || "No description"}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-2">
                        <Badge variant="outline">{application.status}</Badge>
                        <p className="text-sm text-muted-foreground">
                          Environment:{" "}
                          {options.find(
                            item => item.id === application.environmentId
                          )?.name || application.environmentId}
                        </p>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                {cursor && (
                  <Button
                    variant="outline"
                    onClick={() => navigate({ cursor: null })}
                  >
                    First page
                  </Button>
                )}
                {applications.data?.pageInfo.hasMore && (
                  <Button
                    variant="outline"
                    onClick={() =>
                      navigate({
                        cursor: applications.data!.pageInfo.nextCursor,
                      })
                    }
                  >
                    Next page
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </PageContainer>
  );
}
