"use client";
import { useEffect, useState } from "react";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  agentInstallationApi,
  OBSERVE_RESOURCES,
  type AgentEnrollment,
  type InstallationInput,
  type InstallationPreview,
} from "@/lib/agent-installation";
import { listEnvironments } from "@/lib/services/platform";
import type { Environment } from "@/lib/types/platform";
import { useSearchParams } from "next/navigation";
import { useAuthStore } from "@/stores/AuthStore";
import { useWorkflowIdentityStore } from "@/lib/workflow-identity";

export function AgentInstallationPanel() {
  const context = useWorkspace();
  const params = useSearchParams();
  const account = useAuthStore(state =>
    state.isAuthenticated && state.token ? state.user?.id : null
  );
  const epoch = useWorkflowIdentityStore(state => state.revision);
  const workspace = context?.workspace;
  if (
    !workspace ||
    !account ||
    context.userId !== account ||
    context.loading ||
    context.error ||
    (params.get("workspaceId") && params.get("workspaceId") !== workspace.id)
  )
    return null;
  return (
    <Installer
      key={`${account}:${epoch}:${workspace.id}:${workspace.role}:${JSON.stringify(workspace.accessScope || null)}`}
      workspaceId={workspace.id}
      canManage={
        workspace.accessScope == null &&
        (workspace.role === "owner" || workspace.role === "admin")
      }
    />
  );
}
function Installer({
  workspaceId,
  canManage,
}: {
  workspaceId: string;
  canManage: boolean;
}) {
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [environment, setEnvironment] = useState("");
  const [name, setName] = useState("observe-agent");
  const [namespace, setNamespace] = useState("default");
  const [selection, setSelection] = useState([
    "pods",
    "services",
    "deployments",
  ]);
  const [enrollment, setEnrollment] = useState<AgentEnrollment | null>(null);
  const [preview, setPreview] = useState<InstallationPreview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState<InstallationInput>({
    endpoint: "",
    releaseName: "kubeorch",
    installationNamespace: "kubeorch-agent",
    imageRepository: "",
    imageDigest: "",
    tlsSecretName: "agent-tls",
    enrollmentSecretName: "agent-enrollment",
    controlPlaneCIDRs: [],
    kubeAPICIDRs: [],
    controlPlanePort: 443,
    kubeAPIPort: 443,
  });
  useEffect(() => {
    let alive = true;
    if (canManage)
      void (async () => {
        const all: Environment[] = [];
        let cursor: string | undefined;
        do {
          const page = await listEnvironments(workspaceId, {
            ...(cursor ? { cursor } : {}),
          });
          all.push(...page.items);
          cursor = page.pageInfo.nextCursor ?? undefined;
        } while (cursor);
        if (alive) {
          setEnvironments(all);
          setEnvironment(all[0]?.id ?? "");
        }
      })().catch(() => {
        if (alive) setError("Unable to load environments.");
      });
    return () => {
      alive = false;
    };
  }, [workspaceId, canManage]);
  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch {
      setError(
        "Agent operation failed. Check permissions, scope, image digest and destination network settings."
      );
    } finally {
      setBusy(false);
    }
  }
  const update = (
    key: keyof InstallationInput,
    value: string | string[] | number
  ) => {
    setPreview(null);
    setInput(old => ({ ...old, [key]: value }));
  };
  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle>Outbound Observe agent</CardTitle>
        <CardDescription>
          Connect one environment and namespace using an outbound mTLS agent.
          Review its read-only permissions before installation.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!canManage ? (
          <p>Owner or admin role is required to register and install agents.</p>
        ) : (
          <>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            {!enrollment ? (
              <>
                <Label htmlFor="agent-environment">Environment</Label>
                <select
                  id="agent-environment"
                  className="w-full rounded-md border p-2"
                  value={environment}
                  onChange={e => setEnvironment(e.target.value)}
                >
                  {environments.map(env => (
                    <option key={env.id} value={env.id}>
                      {env.name}
                    </option>
                  ))}
                </select>
                <Label htmlFor="agent-name">Agent name</Label>
                <Input
                  id="agent-name"
                  value={name}
                  onChange={e => setName(e.target.value)}
                />
                <Label htmlFor="agent-namespace">Observed namespace</Label>
                <Input
                  id="agent-namespace"
                  value={namespace}
                  onChange={e => setNamespace(e.target.value)}
                />
                <fieldset>
                  <legend>Resources to observe</legend>
                  <div className="grid gap-2 md:grid-cols-3">
                    {OBSERVE_RESOURCES.map(resource => (
                      <label key={resource.resource} className="flex gap-2">
                        <input
                          type="checkbox"
                          checked={selection.includes(resource.resource)}
                          onChange={e =>
                            setSelection(old =>
                              e.target.checked
                                ? [...old, resource.resource]
                                : old.filter(item => item !== resource.resource)
                            )
                          }
                        />
                        {resource.resource}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <p className="text-sm text-muted-foreground">
                  No Secret reads, write operations, logs, exec or cluster-wide
                  permissions are granted.
                </p>
                <Button
                  disabled={
                    busy ||
                    !environment ||
                    !name ||
                    !namespace ||
                    !selection.length
                  }
                  onClick={() =>
                    void act(async () =>
                      setEnrollment(
                        await agentInstallationApi.create(workspaceId, {
                          name,
                          environmentId: environment,
                          namespace,
                          resources: OBSERVE_RESOURCES.filter(resource =>
                            selection.includes(resource.resource)
                          ),
                        })
                      )
                    )
                  }
                >
                  Create agent registration
                </Button>
              </>
            ) : (
              <>
                <p>
                  Registration: {enrollment.registration.id}. Certificate URI:
                  spiffe://kubeorch/agent/{enrollment.registration.id}
                </p>
                {enrollment.enrollmentSecret && (
                  <div>
                    <Label htmlFor="agent-secret">
                      One-time enrollment secret
                    </Label>
                    <Input
                      id="agent-secret"
                      readOnly
                      value={enrollment.enrollmentSecret}
                    />
                    <p className="text-sm text-muted-foreground">
                      Save this as the enrollment-token key in the existing
                      enrollment Secret. It is shown only in this session and
                      never included in Helm values.
                    </p>
                    <Button
                      variant="outline"
                      onClick={() =>
                        setEnrollment(old =>
                          old ? { ...old, enrollmentSecret: "" } : null
                        )
                      }
                    >
                      Hide enrollment secret
                    </Button>
                  </div>
                )}
                {(
                  [
                    ["endpoint", "Core mTLS HTTPS endpoint"],
                    ["releaseName", "Helm release name"],
                    ["installationNamespace", "Installation namespace"],
                    ["imageRepository", "Agent image repository"],
                    ["imageDigest", "Immutable image sha256 digest"],
                    ["tlsSecretName", "Existing TLS Secret name"],
                    ["enrollmentSecretName", "Existing enrollment Secret name"],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key}>
                    <Label htmlFor={`install-${key}`}>{label}</Label>
                    <Input
                      id={`install-${key}`}
                      value={input[key]}
                      onChange={e => update(key, e.target.value)}
                    />
                  </div>
                ))}
                {(
                  [
                    ["controlPlaneCIDRs", "Core destination CIDRs"],
                    ["kubeAPICIDRs", "Kubernetes API destination CIDRs"],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key}>
                    <Label htmlFor={`install-${key}`}>{label}</Label>
                    <Input
                      id={`install-${key}`}
                      value={input[key].join(",")}
                      placeholder="192.0.2.1/32"
                      onChange={e =>
                        update(
                          key,
                          e.target.value
                            .split(",")
                            .map(v => v.trim())
                            .filter(Boolean)
                        )
                      }
                    />
                  </div>
                ))}
                {(
                  [
                    ["controlPlanePort", "Core TLS destination port"],
                    ["kubeAPIPort", "Kubernetes API destination port"],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key}>
                    <Label htmlFor={`install-${key}`}>{label}</Label>
                    <Input
                      id={`install-${key}`}
                      type="number"
                      min={1}
                      max={65535}
                      value={input[key]}
                      onChange={e => update(key, Number(e.target.value))}
                    />
                  </div>
                ))}
                <p className="text-sm text-muted-foreground">
                  Use an image you built and published to your own registry.
                  Provision the selected namespace, TLS certificate and
                  referenced Secrets before installation. Destination CIDRs
                  depend on your CNI and service translation.
                </p>
                <Button
                  disabled={busy}
                  onClick={() =>
                    void act(async () =>
                      setPreview(
                        await agentInstallationApi.preview(
                          workspaceId,
                          enrollment.registration.id,
                          input
                        )
                      )
                    )
                  }
                >
                  Preview RBAC and install command
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      await agentInstallationApi.revoke(
                        workspaceId,
                        enrollment.registration.id
                      );
                      setEnrollment(null);
                      setPreview(null);
                    })
                  }
                >
                  Revoke registration
                </Button>
                {preview && (
                  <div className="space-y-3">
                    <p>{preview.secretInstructions}</p>
                    <Label>RBAC preview</Label>
                    <pre className="overflow-auto rounded-md bg-muted p-3 text-xs">
                      {preview.rbacYaml}
                    </pre>
                    <Label>Save as install-values.json</Label>
                    <pre className="overflow-auto rounded-md bg-muted p-3 text-xs">
                      {JSON.stringify(preview.helmValues, null, 2)}
                    </pre>
                    <Label>Run from the Agent checkout</Label>
                    <pre className="overflow-auto rounded-md bg-muted p-3 text-xs">
                      {preview.command}
                    </pre>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
