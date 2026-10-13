"use client";

import { useEffect, useState } from "react";
import api from "@/lib/api";
import { tokenApi, type WorkspaceOption, type Page } from "@/lib/api-tokens";
import { useAuthStore } from "@/stores/AuthStore";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ResourceAccessScope } from "@/lib/types/platform";

interface Member {
  id: string;
  userId: string;
  role: string;
  accessScope?: ResourceAccessScope | null;
  updatedAt: string;
  accessScopeRevision?: number;
}
interface Environment {
  id: string;
  name: string;
}
async function allPages<T>(path: string, signal: AbortSignal): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;
  do {
    const { data } = await api.get<Page<T>>(path, {
      params: { limit: 100, cursor },
      signal,
    });
    items.push(...data.items);
    cursor = data.pageInfo.nextCursor ?? undefined;
  } while (cursor);
  return items;
}
export function AccessScopeDescription({
  scope,
}: {
  scope?: ResourceAccessScope | null;
}) {
  if (!scope) return <p>Unrestricted environment and namespace access.</p>;
  if (
    !Array.isArray(scope.environments) ||
    scope.environments.some(
      grant =>
        !grant ||
        typeof grant.environmentId !== "string" ||
        !Array.isArray(grant.namespaces) ||
        grant.namespaces.some(name => typeof name !== "string")
    )
  )
    return <p>Access grants are invalid; scoped operations are denied.</p>;
  if (scope.environments.length === 0)
    return <p>No environments or namespaces are granted.</p>;
  return (
    <ul>
      {scope.environments.map(grant => (
        <li key={grant.environmentId}>
          {grant.environmentId}: {grant.namespaces.join(", ")}
        </li>
      ))}
    </ul>
  );
}
export function MemberAccessPanel() {
  const userId = useAuthStore(state => state.user?.id);
  return userId ? <MemberAccessSettings key={userId} /> : null;
}
function MemberAccessSettings() {
  const [workspaces, setWorkspaces] = useState<WorkspaceOption[]>([]);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const items: WorkspaceOption[] = [];
        let cursor: string | undefined;
        do {
          const page = await tokenApi.workspaces(cursor);
          items.push(...page.items);
          cursor = page.pageInfo.nextCursor ?? undefined;
        } while (cursor);
        if (alive) {
          setWorkspaces(items);
          setSelected(previous =>
            items.some(item => item.id === previous)
              ? previous
              : (items[0]?.id ?? "")
          );
        }
      } catch {
        if (alive) setError("Unable to load workspace access.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [refresh]);
  const refreshAccess = () => {
    setWorkspaces([]);
    setError("");
    setRefresh(value => value + 1);
  };
  const workspace = workspaces.find(item => item.id === selected);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Workspace member access</CardTitle>
        <CardDescription>
          Owners and admins manage explicit environment and namespace grants.
          Changes apply to user sessions and existing API tokens on their next
          request.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p role="alert">{error}</p>}
        <label className="block">
          Workspace for member access
          <select
            className="w-full rounded-md border p-2"
            value={selected}
            onChange={event => setSelected(event.target.value)}
          >
            {workspaces.map(item => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <Button variant="outline" onClick={refreshAccess}>
          Refresh access
        </Button>
        {workspace && (
          <WorkspaceMembers
            key={workspace.id}
            workspace={workspace}
            onRefresh={refreshAccess}
          />
        )}
      </CardContent>
    </Card>
  );
}
function WorkspaceMembers({
  workspace,
  onRefresh,
}: {
  workspace: WorkspaceOption;
  onRefresh: () => void;
}) {
  const manager = workspace.role === "owner" || workspace.role === "admin";
  const [members, setMembers] = useState<Member[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(manager);
  useEffect(() => {
    if (!manager) return;
    const controller = new AbortController();
    Promise.all([
      allPages<Member>(
        `/workspaces/${workspace.id}/members`,
        controller.signal
      ),
      allPages<Environment>(
        `/workspaces/${workspace.id}/environments`,
        controller.signal
      ),
    ])
      .then(([members, envs]) => {
        if (!controller.signal.aborted) {
          setMembers(members);
          setEnvironments(envs);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("Unable to load members and environments.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [manager, workspace.id]);
  return (
    <div className="space-y-4">
      <p>Your current access:</p>
      <AccessScopeDescription scope={workspace.accessScope} />
      {!manager && (
        <p>Only workspace owners and admins can change member access.</p>
      )}
      {manager && (
        <>
          <Button variant="outline" disabled={loading} onClick={onRefresh}>
            Refresh members
          </Button>
          {loading && <p role="status">Loading member access...</p>}
          {error && <p role="alert">{error}</p>}
          {!loading &&
            members.map(member => (
              <MemberScopeEditor
                key={`${member.id}:${member.accessScopeRevision ?? 0}:${member.updatedAt}`}
                workspaceId={workspace.id}
                member={member}
                environments={environments}
                onSaved={updated =>
                  setMembers(items =>
                    items.map(item => (item.id === updated.id ? updated : item))
                  )
                }
              />
            ))}
        </>
      )}
    </div>
  );
}
function MemberScopeEditor({
  workspaceId,
  member,
  environments,
  onSaved,
}: {
  workspaceId: string;
  member: Member;
  environments: Environment[];
  onSaved: (member: Member) => void;
}) {
  const [restricted, setRestricted] = useState(!!member.accessScope);
  const [grants, setGrants] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (member.accessScope?.environments ?? []).map(grant => [
        grant.environmentId,
        grant.namespaces.join(", "),
      ])
    )
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const manager = member.role === "owner" || member.role === "admin";
  const valid = Object.values(grants).every(value => {
    const names = value.split(",").map(name => name.trim());
    return (
      names.length > 0 &&
      names.length <= 100 &&
      new Set(names).size === names.length &&
      names.every(
        name =>
          name.length <= 63 && /^[a-z0-9](?:[-a-z0-9]*[a-z0-9])?$/.test(name)
      )
    );
  });
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const accessScope: ResourceAccessScope | null = restricted
        ? {
            environments: Object.entries(grants).map(
              ([environmentId, value]) => ({
                environmentId,
                namespaces: value.split(",").map(name => name.trim()),
              })
            ),
          }
        : null;
      const { data } = await api.patch<Member>(
        `/workspaces/${workspaceId}/members/${member.id}/access-scope`,
        { accessScope, expectedRevision: member.accessScopeRevision ?? 0 }
      );
      onSaved(data);
    } catch {
      setError("Access update failed. Refresh members before retrying.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="space-y-3 rounded-md border p-3"
      onSubmit={event => void save(event)}
    >
      <p className="font-medium">
        {member.userId} ({member.role})
      </p>
      <AccessScopeDescription scope={member.accessScope} />
      {manager ? (
        <p>Owners and admins retain unrestricted access.</p>
      ) : (
        <>
          <label className="block">
            Access for {member.userId}
            <select
              className="w-full rounded-md border p-2"
              disabled={busy}
              value={restricted ? "restricted" : "unrestricted"}
              onChange={event =>
                setRestricted(event.target.value === "restricted")
              }
            >
              <option value="unrestricted">Unrestricted</option>
              <option value="restricted">
                Explicit environment and namespace grants
              </option>
            </select>
          </label>
          {restricted && (
            <fieldset disabled={busy}>
              <legend>Granted environments and namespaces</legend>
              {environments.map(environment => (
                <div key={environment.id} className="space-y-2">
                  <label>
                    <input
                      type="checkbox"
                      checked={environment.id in grants}
                      onChange={event =>
                        setGrants(current => {
                          const next = { ...current };
                          if (event.target.checked) next[environment.id] = "";
                          else delete next[environment.id];
                          return next;
                        })
                      }
                    />
                    {environment.name}
                  </label>
                  {environment.id in grants && (
                    <label className="block">
                      Namespaces for {environment.name} ({member.userId})
                      <Input
                        required
                        value={grants[environment.id]}
                        onChange={event =>
                          setGrants(current => ({
                            ...current,
                            [environment.id]: event.target.value,
                          }))
                        }
                        placeholder="apps, staging"
                      />
                    </label>
                  )}
                </div>
              ))}
              {Object.keys(grants).length === 0 && (
                <p>
                  No environments selected: this member will have no environment
                  access.
                </p>
              )}
            </fieldset>
          )}
          {restricted && !valid && (
            <p role="status">
              Enter unique Kubernetes namespace names separated by commas.
              Wildcards are unavailable.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <Button type="submit" disabled={busy || (restricted && !valid)}>
            Save access for {member.userId}
          </Button>
        </>
      )}
    </form>
  );
}
