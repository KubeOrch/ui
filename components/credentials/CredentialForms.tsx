"use client";
import { useState } from "react";
import type {
  WorkspaceRegistry,
  WorkspaceRegistryInput,
} from "@/lib/services/workspace-registries";
import type {
  NotificationChannel,
  CreateChannelRequest,
} from "@/lib/services/notifications";
import {
  NOTIFICATION_CHANNEL_TYPES,
  type NotificationChannelTypeInfo,
} from "@/lib/types/notification";
import {
  NotificationIcon,
  notificationConfig,
} from "@/components/notification/NotificationIcon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Plus, X, ArrowLeft, ExternalLink } from "lucide-react";

type Shared = {
  fresh: boolean;
  busy: boolean;
  close: () => void;
  save: (input: WorkspaceRegistryInput | CreateChannelRequest) => Promise<void>;
};
export function RegistryCredentialForm({
  current,
  fresh,
  busy,
  close,
  save,
}: Shared & { current?: WorkspaceRegistry }) {
  const [name, setName] = useState(current?.name || "");
  const [provider, setProvider] = useState<
    WorkspaceRegistryInput["registryType"]
  >(current?.registryType || "dockerhub");
  const [origin, setOrigin] = useState(current?.registryUrl || "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {fresh
              ? "Fresh registry replacement"
              : current
                ? "Replace registry credentials"
                : "Add registry"}
          </DialogTitle>
          <DialogDescription>
            Enter complete credentials. Saved usernames and tokens are never
            returned. Docker Hub, GHCR and custom Basic authentication are
            supported.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={event => {
            event.preventDefault();
            if (!busy)
              void save({
                name,
                registryType: provider,
                ...(provider === "custom" ? { registryUrl: origin } : {}),
                credentials: { username, password },
              });
          }}
        >
          <div>
            <Label htmlFor="registry-name">Registry name</Label>
            <Input
              id="registry-name"
              value={name}
              onChange={event => setName(event.target.value)}
              required
              maxLength={120}
              disabled={busy}
            />
          </div>
          <div>
            <Label htmlFor="registry-provider">Provider</Label>
            <select
              id="registry-provider"
              value={provider}
              onChange={event =>
                setProvider(event.target.value as typeof provider)
              }
              disabled={busy}
              className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
            >
              <option value="dockerhub">Docker Hub</option>
              <option value="ghcr">GitHub Container Registry</option>
              <option value="custom">Custom registry</option>
            </select>
          </div>
          {provider === "custom" && (
            <div>
              <Label htmlFor="registry-origin">Registry origin</Label>
              <Input
                id="registry-origin"
                value={origin}
                onChange={event => setOrigin(event.target.value)}
                required
                placeholder="https://registry.example.com"
                disabled={busy}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Use an operator-approved origin with no path, query or embedded
                credentials.
              </p>
            </div>
          )}
          <div>
            <Label htmlFor="registry-username">Registry username</Label>
            <Input
              id="registry-username"
              value={username}
              onChange={event => setUsername(event.target.value)}
              required
              autoComplete="off"
              maxLength={256}
              disabled={busy}
            />
          </div>
          <div>
            <Label htmlFor="registry-password">
              Registry password or token
            </Label>
            <Input
              id="registry-password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              required
              autoComplete="new-password"
              type="password"
              maxLength={8192}
              disabled={busy}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={close}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy
                ? "Saving..."
                : fresh
                  ? "Replace with fresh credentials"
                  : "Save registry"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
export function ChannelCredentialForm({
  current,
  fresh,
  busy,
  close,
  save,
}: Shared & { current?: NotificationChannel }) {
  const [selected, setSelected] = useState<
    NotificationChannelTypeInfo | undefined
  >(
    current
      ? NOTIFICATION_CHANNEL_TYPES.find(type => type.type === current.type)
      : undefined
  );
  const [name, setName] = useState(current?.name || "");
  const [enabled, setEnabled] = useState(current?.enabled ?? false);
  const [config, setConfig] = useState<Record<string, string>>({});
  const [headers, setHeaders] = useState<{ key: string; value: string }[]>([]);
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {fresh
              ? "Fresh channel replacement"
              : current
                ? "Replace channel credentials"
                : "Add Notification Channel"}
          </DialogTitle>
          <DialogDescription>
            {selected
              ? "Enter the complete replacement configuration. Saved destination URLs, headers and tokens are never returned."
              : "Choose a notification type to get started."}
          </DialogDescription>
        </DialogHeader>
        {!selected ? (
          <div className="grid grid-cols-2 gap-3 py-4">
            {NOTIFICATION_CHANNEL_TYPES.map(type => (
              <button
                key={type.type}
                disabled={busy}
                onClick={() => {
                  setSelected(type);
                  setConfig({});
                  setHeaders([]);
                }}
                className="flex items-start gap-3 rounded-lg border p-4 text-left transition-all hover:border-foreground/25 hover:bg-muted/50"
              >
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg overflow-hidden ${notificationConfig[type.type].bgColor}`}
                >
                  <NotificationIcon type={type.type} size="md" fillContainer />
                </div>
                <div className="min-w-0">
                  <p className="font-medium text-sm">{type.name}</p>
                  <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                    {type.description}
                  </p>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <form
            className="space-y-4 py-4"
            onSubmit={event => {
              event.preventDefault();
              if (busy) return;
              const values: Record<string, unknown> = { ...config };
              if (selected.type === "webhook" && headers.length) {
                values.headers = Object.fromEntries(
                  headers
                    .filter(header => header.key.trim())
                    .map(header => [header.key, header.value])
                );
              }
              void save({ name, type: selected.type, enabled, config: values });
            }}
          >
            {!current && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setSelected(undefined);
                  setConfig({});
                  setHeaders([]);
                }}
              >
                <ArrowLeft className="mr-2 h-4 w-4" />
                Choose another type
              </Button>
            )}
            <div>
              <Label htmlFor="channel-name">Name</Label>
              <Input
                id="channel-name"
                value={name}
                onChange={event => setName(event.target.value)}
                required
                maxLength={120}
                disabled={busy}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={enabled}
                onChange={event => setEnabled(event.target.checked)}
                disabled={busy}
              />
              Enabled
            </label>
            {selected.fields.map(field => (
              <div key={field.key}>
                <Label htmlFor={`channel-${field.key}`}>{field.label}</Label>
                <Input
                  id={`channel-${field.key}`}
                  value={config[field.key] || ""}
                  onChange={event =>
                    setConfig({ ...config, [field.key]: event.target.value })
                  }
                  placeholder={field.placeholder}
                  type="password"
                  autoComplete="new-password"
                  required={field.required}
                  maxLength={8192}
                  disabled={busy}
                />
                {field.helpText && (
                  <p className="text-xs text-muted-foreground mt-1">
                    {field.helpText}
                  </p>
                )}
              </div>
            ))}
            {selected.type === "webhook" && (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <Label>Custom Headers (optional)</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || headers.length >= 16}
                    onClick={() =>
                      setHeaders([...headers, { key: "", value: "" }])
                    }
                  >
                    <Plus className="mr-1 h-3 w-3" />
                    Add header
                  </Button>
                </div>
                {headers.map((header, index) => (
                  <div key={index} className="flex items-center gap-2 mb-2">
                    <Input
                      aria-label={`Header name ${index + 1}`}
                      value={header.key}
                      maxLength={128}
                      disabled={busy}
                      onChange={event =>
                        setHeaders(
                          headers.map((item, i) =>
                            i === index
                              ? { ...item, key: event.target.value }
                              : item
                          )
                        )
                      }
                      placeholder="Header name"
                    />
                    <Input
                      aria-label={`Header value ${index + 1}`}
                      value={header.value}
                      type="password"
                      autoComplete="new-password"
                      maxLength={8192}
                      disabled={busy}
                      onChange={event =>
                        setHeaders(
                          headers.map((item, i) =>
                            i === index
                              ? { ...item, value: event.target.value }
                              : item
                          )
                        )
                      }
                      placeholder="Value"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove header ${index + 1}`}
                      disabled={busy}
                      onClick={() =>
                        setHeaders(headers.filter((_, i) => i !== index))
                      }
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
            {selected.helpLink && (
              <p className="text-xs text-muted-foreground">
                {selected.helpLink.prefix}{" "}
                <a
                  href={selected.helpLink.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                >
                  {selected.helpLink.linkText}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={close}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy
                  ? "Saving..."
                  : fresh
                    ? "Replace with fresh credentials"
                    : current
                      ? "Save replacement"
                      : "Create channel"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
