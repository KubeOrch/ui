"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CheckCircle2, Trash2, Undo2 } from "lucide-react";
import type { SecretFieldState } from "@/lib/notifications/channel-form";

interface SecretInputProps {
  id: string;
  label: string;
  placeholder?: string;
  helpText?: string;
  required?: boolean;
  /** Show a control that clears the stored secret on save. */
  allowRemove?: boolean;
  state: SecretFieldState;
  onChange: (next: SecretFieldState) => void;
}

/**
 * Input for a value the API never returns. When a secret is already stored the
 * field renders empty with a "Configured" indicator; typing a value rotates it
 * and the remove control clears it.
 */
export function SecretInput({
  id,
  label,
  placeholder,
  helpText,
  required,
  allowRemove,
  state,
  onChange,
}: SecretInputProps) {
  const [isReplacing, setIsReplacing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Move focus into the field the user just revealed so keyboard users land
  // where they can type the new value.
  useEffect(() => {
    if (isReplacing) {
      inputRef.current?.focus();
    }
  }, [isReplacing]);

  const statusId = `${id}-status`;
  const helpId = helpText ? `${id}-help` : undefined;
  const describedBy = [statusId, helpId].filter(Boolean).join(" ");

  const showInput = !state.configured || isReplacing;

  const startReplacing = () => {
    setIsReplacing(true);
    onChange({ ...state, markedForRemoval: false });
  };

  const cancelReplacing = () => {
    setIsReplacing(false);
    onChange({ ...state, value: "" });
  };

  const markForRemoval = () => {
    setIsReplacing(false);
    onChange({ ...state, value: "", markedForRemoval: true });
  };

  const undoRemoval = () => {
    onChange({ ...state, markedForRemoval: false });
  };

  let status: string;
  if (state.markedForRemoval) {
    status = `${label} will be removed when you save`;
  } else if (showInput && state.configured) {
    status = `Enter a new ${label} to replace the stored one`;
  } else if (state.configured) {
    status = `${label} is configured. The stored value is never displayed.`;
  } else {
    status = `${label} is not configured`;
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={showInput ? id : undefined}>
          {label}
          {required && (
            <span aria-hidden="true" className="text-destructive">
              *
            </span>
          )}
        </Label>

        <div className="flex items-center gap-1">
          {state.configured && !state.markedForRemoval && !isReplacing && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={startReplacing}
            >
              Replace
            </Button>
          )}
          {state.configured && isReplacing && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={cancelReplacing}
            >
              Cancel
            </Button>
          )}
          {allowRemove &&
            state.configured &&
            !state.markedForRemoval &&
            !isReplacing && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                onClick={markForRemoval}
              >
                <Trash2 className="mr-1 h-3 w-3" aria-hidden="true" />
                Remove
              </Button>
            )}
          {state.markedForRemoval && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={undoRemoval}
            >
              <Undo2 className="mr-1 h-3 w-3" aria-hidden="true" />
              Undo
            </Button>
          )}
        </div>
      </div>

      {showInput && !state.markedForRemoval ? (
        <Input
          id={id}
          type="password"
          value={state.value}
          onChange={e => onChange({ ...state, value: e.target.value })}
          placeholder={placeholder}
          aria-describedby={describedBy}
          autoComplete="new-password"
          ref={inputRef}
        />
      ) : (
        <div className="flex h-9 items-center gap-2 rounded-md border border-dashed px-3 text-sm text-muted-foreground">
          {state.markedForRemoval ? (
            <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>
            {state.markedForRemoval ? "Marked for removal" : "Configured"}
          </span>
        </div>
      )}

      <p id={statusId} role="status" className="sr-only">
        {status}
      </p>

      {helpText && (
        <p id={helpId} className="text-xs text-muted-foreground mt-1">
          {helpText}
        </p>
      )}
    </div>
  );
}
