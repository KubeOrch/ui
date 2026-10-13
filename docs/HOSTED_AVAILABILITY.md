# Runtime feature availability

The authenticated dashboard reads Core's no-store `/runtime-capabilities` contract.
The response is scoped to the authenticated account in memory and cleared on
logout or account changes; stale requests cannot restore the old state. Routine
same-account JWT refresh keeps verified capabilities and unsaved page state. Execution
actions are disabled until availability is verified, and read failures show a Retry
control. No deployment mode is inferred from a hostname or build-time UI flag.

Hosted direct navigation to legacy dashboard, clusters, resources, builds,
unscoped workflow, registry/notification integrations, monitoring and notifications
renders an explicit unavailable page instead of mounting data/stream effects.
The existing `/dashboard/clusters/new` navigation still presents the workspace
Observe Agent installer, with owner/admin management checks, inside this boundary;
the legacy direct cluster credential form stays unmounted.
Workspace workflow URLs with an explicit `workspaceId`, applications, scoped cost
integration views and plugin catalog retain their normal navigation and their own
server authorization. This boundary depends on the workspace workflow contract in
the same release; it does not grant permission to unscoped Core workflows.

Run/source-build/terminal actions use the same runtime capability checks.
Terminals exchange a session JWT in an HTTP header for an opaque ticket, then use
only that ticket in the WebSocket URL. Hosted denial gives an actionable message,
and disabling the terminal or changing sessions cancels pending ticket requests
before they can open a socket. Notification bell polling and streaming and legacy
search stay stopped while unavailable. In-flight notification streams are aborted
and cannot start a reconnect loop after access is disabled.

Core's hosted gates remain authoritative regardless of client state. A verified
Community response preserves existing direct cluster/build/terminal behavior.
Remaining real Core/Kubernetes/browser acceptance is recorded in the coordinated
feature plan; unit tests do not claim hosted deployment or supported hosted apply.
