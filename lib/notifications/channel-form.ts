import type {
  ChannelHeaderInput,
  CreateChannelRequest,
  NotificationChannel,
  UpdateChannelRequest,
} from "@/lib/services/notifications";
import type {
  NotificationChannelTypeInfo,
  NotificationFormField,
} from "@/lib/types/notification";
import {
  HEADER_SECRET_PREFIX,
  headerSecretKey,
} from "@/lib/types/notification";

/**
 * State of a single write-only field. `value` only ever holds what the user
 * typed in this session — a stored secret is never loaded into it.
 */
export interface SecretFieldState {
  value: string;
  /** Core reports a secret is stored under this key. */
  configured: boolean;
  /** User asked to clear the stored secret on save. */
  markedForRemoval: boolean;
}

export interface HeaderRowState {
  /** Stable key for React lists; not sent to the API. */
  id: string;
  name: string;
  /** Name the header had when the form opened, "" for rows added locally. */
  originalName: string;
  value: string;
  configured: boolean;
}

export interface ChannelFormState {
  name: string;
  /** Non-secret field values, keyed by field key. */
  values: Record<string, string>;
  secrets: Record<string, SecretFieldState>;
  headers: HeaderRowState[];
}

let headerRowCounter = 0;

function nextHeaderRowId(): string {
  headerRowCounter += 1;
  return `header-${headerRowCounter}`;
}

export function createHeaderRow(): HeaderRowState {
  return {
    id: nextHeaderRowId(),
    name: "",
    originalName: "",
    value: "",
    configured: false,
  };
}

function emptySecret(configured: boolean): SecretFieldState {
  return { value: "", configured, markedForRemoval: false };
}

export function buildCreateFormState(
  typeInfo: NotificationChannelTypeInfo
): ChannelFormState {
  const values: Record<string, string> = {};
  const secrets: Record<string, SecretFieldState> = {};

  for (const field of typeInfo.fields) {
    if (field.secret) {
      secrets[field.key] = emptySecret(false);
    } else {
      values[field.key] = "";
    }
  }

  return { name: "", values, secrets, headers: [] };
}

/**
 * Edit state. Non-secret metadata is prefilled from the redacted config;
 * secret inputs start empty and only carry a `configured` indicator.
 */
export function buildEditFormState(
  channel: NotificationChannel,
  typeInfo: NotificationChannelTypeInfo
): ChannelFormState {
  const configured = new Set(channel.configuredSecrets ?? []);
  const values: Record<string, string> = {};
  const secrets: Record<string, SecretFieldState> = {};

  for (const field of typeInfo.fields) {
    if (field.secret) {
      secrets[field.key] = emptySecret(configured.has(field.key));
    } else {
      const raw = channel.config?.[field.key];
      values[field.key] = typeof raw === "string" ? raw : "";
    }
  }

  const headerNames = new Set<string>(channel.config?.headerNames ?? []);
  for (const key of configured) {
    if (key.startsWith(HEADER_SECRET_PREFIX)) {
      headerNames.add(key.slice(HEADER_SECRET_PREFIX.length));
    }
  }

  const headers: HeaderRowState[] = [...headerNames].map(name => ({
    id: nextHeaderRowId(),
    name,
    originalName: name,
    value: "",
    configured: configured.has(headerSecretKey(name)),
  }));

  return { name: channel.name, values, secrets, headers };
}

function secretIsSatisfied(state: SecretFieldState): boolean {
  if (state.value.trim()) return true;
  return state.configured && !state.markedForRemoval;
}

/** Returns the first validation error, or null when the form can be saved. */
export function validateChannelForm(
  state: ChannelFormState,
  typeInfo: NotificationChannelTypeInfo
): string | null {
  if (!state.name.trim()) {
    return "Name is required";
  }

  for (const field of typeInfo.fields) {
    if (!field.required) continue;

    if (field.secret) {
      if (!secretIsSatisfied(state.secrets[field.key] ?? emptySecret(false))) {
        return `${field.label} is required`;
      }
    } else if (!state.values[field.key]?.trim()) {
      return `${field.label} is required`;
    }
  }

  if (typeInfo.supportsCustomHeaders) {
    const seen = new Set<string>();
    for (const row of state.headers) {
      const name = row.name.trim();
      if (!name) {
        return "Header name is required";
      }
      if (seen.has(name.toLowerCase())) {
        return `Duplicate header "${name}"`;
      }
      seen.add(name.toLowerCase());

      // A renamed header cannot inherit the previous value.
      const keepsStoredValue = row.configured && name === row.originalName;
      if (!row.value.trim() && !keepsStoredValue) {
        return `Value for header "${name}" is required`;
      }
    }
  }

  return null;
}

function collectConfig(
  state: ChannelFormState,
  fields: NotificationFormField[]
): Record<string, unknown> {
  const config: Record<string, unknown> = {};
  for (const field of fields) {
    if (field.secret) continue;
    const value = state.values[field.key]?.trim();
    if (value) {
      config[field.key] = value;
    }
  }
  return config;
}

function collectHeaders(
  state: ChannelFormState,
  typeInfo: NotificationChannelTypeInfo
): ChannelHeaderInput[] | undefined {
  if (!typeInfo.supportsCustomHeaders) return undefined;

  return state.headers
    .filter(row => row.name.trim())
    .map(row => {
      const name = row.name.trim();
      const header: ChannelHeaderInput = { name };
      // Only send a value the user typed. An untouched, still-named header
      // keeps whatever Core stores.
      if (row.value.trim() || !(row.configured && name === row.originalName)) {
        header.value = row.value;
      }
      return header;
    });
}

export function buildCreatePayload(
  state: ChannelFormState,
  typeInfo: NotificationChannelTypeInfo
): CreateChannelRequest {
  const secrets: Record<string, string> = {};
  for (const [key, field] of Object.entries(state.secrets)) {
    if (field.value.trim()) {
      secrets[key] = field.value;
    }
  }

  const payload: CreateChannelRequest = {
    name: state.name.trim(),
    type: typeInfo.type,
    config: collectConfig(state, typeInfo.fields),
    secrets,
  };

  const headers = collectHeaders(state, typeInfo);
  if (headers && headers.length > 0) {
    payload.headers = headers;
  }

  return payload;
}

/**
 * Update payload. Secret keys are present only when the user typed a
 * replacement or explicitly asked for removal, so a metadata-only edit leaves
 * every configured secret untouched.
 */
export function buildUpdatePayload(
  state: ChannelFormState,
  typeInfo: NotificationChannelTypeInfo
): UpdateChannelRequest {
  const payload: UpdateChannelRequest = {
    name: state.name.trim(),
    config: collectConfig(state, typeInfo.fields),
  };

  const secrets: Record<string, string> = {};
  const removeSecrets: string[] = [];

  for (const [key, field] of Object.entries(state.secrets)) {
    if (field.value.trim()) {
      secrets[key] = field.value;
    } else if (field.markedForRemoval && field.configured) {
      removeSecrets.push(key);
    }
  }

  if (Object.keys(secrets).length > 0) {
    payload.secrets = secrets;
  }
  if (removeSecrets.length > 0) {
    payload.removeSecrets = removeSecrets;
  }

  const headers = collectHeaders(state, typeInfo);
  if (headers) {
    payload.headers = headers;
  }

  return payload;
}

/** Human-readable state of a secret input, used for the accessible status. */
export function describeSecretState(
  field: SecretFieldState
): "empty" | "configured" | "replacing" | "removing" {
  if (field.value.trim()) return "replacing";
  if (field.markedForRemoval) return "removing";
  if (field.configured) return "configured";
  return "empty";
}
