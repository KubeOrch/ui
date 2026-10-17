"use client";
import { useCallback, useMemo, useState } from "react";
import { useDirectRead } from "@/lib/hooks/useDirectRequest";
import {
  getAgentEvidence,
  type EvidenceEvent,
  type EvidenceKind,
  type EvidenceLog,
  type EvidenceSelection,
} from "@/lib/services/agent-evidence";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

function EvidenceRead({
  selection,
  kind,
  refreshAccess,
}: {
  selection: EvidenceSelection;
  kind: EvidenceKind;
  refreshAccess: () => void;
}) {
  const [window, setWindow] = useState(() => {
    const end = new Date();
    return {
      start: new Date(end.getTime() - 300000).toISOString(),
      end: end.toISOString(),
    };
  });
  const [cursor, setCursor] = useState("");
  const selectionKey = JSON.stringify(selection);
  const selected = useMemo(
    () => JSON.parse(selectionKey) as EvidenceSelection,
    [selectionKey]
  );
  const read = useCallback(
    (signal: AbortSignal) =>
      getAgentEvidence(selected, kind, window, cursor, signal),
    [selected, kind, window, cursor]
  );
  const result = useDirectRead(
    `${JSON.stringify(selected)}:${kind}:${window.start}:${window.end}:${cursor}`,
    read
  );
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Read-only{" "}
        {kind === "logs" ? "structured log facts" : "resource state events"} for
        the selected resource UID. Each read covers at most five minutes; no
        live follow is active.
      </p>
      {kind === "logs" && (
        <p className="text-sm text-muted-foreground">
          Only opted-in kubeorch.workload-log.v1 records are available. Plain
          text, messages and unsupported fields are omitted.
        </p>
      )}
      {result.loading && <p role="status">Loading permitted {kind}...</p>}
      {result.error && (
        <div role="alert" className="space-y-2">
          <p>
            Unable to verify current source access or retained evidence.
            Previous data has been cleared.
          </p>
          <Button variant="outline" onClick={refreshAccess}>
            Refresh current access
          </Button>
        </div>
      )}
      {result.data && (
        <>
          <p className="text-sm">Snapshot received {result.data.receivedAt}</p>
          {result.data.items.length === 0 ? (
            <p>No permitted {kind} in this window.</p>
          ) : (
            <div className="space-y-2">
              {result.data.items.map((item, index) => (
                <pre
                  key={index}
                  className="overflow-auto rounded-md bg-muted p-3 text-sm"
                >
                  {kind === "events"
                    ? `${(item as EvidenceEvent).occurredAt} ${(item as EvidenceEvent).kind} ${JSON.stringify((item as EvidenceEvent).state)}`
                    : `${(item as EvidenceLog).timestamp} ${(item as EvidenceLog).level} ${(item as EvidenceLog).eventCode} count=${(item as EvidenceLog).count} durationMs=${(item as EvidenceLog).durationMs}`}
                </pre>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setCursor("");
                const end = new Date();
                setWindow({
                  start: new Date(end.getTime() - 300000).toISOString(),
                  end: end.toISOString(),
                });
              }}
            >
              Refresh evidence
            </Button>
            {result.data.pageInfo.hasMore && (
              <Button
                variant="outline"
                onClick={() => setCursor(result.data!.pageInfo.nextCursor!)}
              >
                Next evidence page
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
export function AgentEvidencePanel({
  selection,
  refreshAccess,
}: {
  selection: EvidenceSelection;
  refreshAccess: () => void;
}) {
  const [kind, setKind] = useState<EvidenceKind>();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Resource evidence</CardTitle>
        <CardDescription>
          Finite Agent events and optional structured logs
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setKind("events")}>
            Show events
          </Button>
          <Button
            variant="outline"
            disabled={selection.resource.resource !== "pods"}
            onClick={() => setKind("logs")}
          >
            Show structured logs
          </Button>
          {kind && (
            <Button variant="outline" onClick={() => setKind(undefined)}>
              Close evidence
            </Button>
          )}
        </div>
        {kind && (
          <EvidenceRead
            key={`${kind}:${JSON.stringify(selection)}`}
            selection={selection}
            kind={kind}
            refreshAccess={refreshAccess}
          />
        )}
      </CardContent>
    </Card>
  );
}
