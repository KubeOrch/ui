# Workspace cluster access

The UI has two separate read-only connection paths:

- `/dashboard/inventory?workspaceId=...` reads canonical outbound Observe Agent snapshots through `lib/services/cluster-inventory.ts`. The installer at `/dashboard/clusters/new?workspaceId=...` registers one environment and namespace. Agent credentials are shown once and do not become Core direct credentials.
- `/dashboard/direct-clusters?workspaceId=...` manages finite Community direct connections through `lib/services/direct-clusters.ts`. Core must advertise `workspaceDirectClustersAvailable: true`, which requires a valid operator allowlist and encryption configuration. Hosted mode and unconfigured Community instances keep this family closed.

Direct connections fix the workspace, environment, namespace and approved HTTPS IP endpoint at creation. Current unrestricted workspace owners/admins manage them; current members read within their namespace grants. Only a static Bearer token and PEM CA are accepted. Credential inputs are write only, clear on submission/context changes, and never initialize from a GET response.

Metadata reads do not contact Kubernetes. A user must select **Read resources** or **Refresh resources** to request a fresh positive summary of Pods, Services, Deployments and Jobs. The read is bounded to 128 objects per type and 512 total. It exposes no Secret data, raw specs, labels, annotations, logs, exec, metrics, mutation or workflow deployment path.

Mutations use a UUID `Idempotency-Key`; updates, rotation, revocation, replacement and archive also use `If-Match` with the reviewed revision. An uncertain request retries its exact frozen input and key. Current account, session epoch, canonical workspace and role/grants fence pending requests and data.

Original owners can review ID/date/revision metadata for unassigned legacy cluster/resource records. An unrestricted owner/admin may replace their legacy connection using fresh supported input, preserving its ID while erasing old defaults, sharing and configuration. An unrestricted original owner can archive legacy metadata. Unknown namespaces and stored raw resource contents are never guessed or copied.

The old global cluster/resource services, persisted default/selected cluster store, metrics consumers, log/terminal clients and global cluster search have been retired. Existing legacy URLs offer canonical alternatives. Workspace application/workflow drafting remains separate and does not implicitly execute through a direct connection.
