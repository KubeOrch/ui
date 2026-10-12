import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useWorkspace } from "./WorkspaceProvider";
import type { WorkspaceContextValue } from "./WorkspaceProvider";

export function ReadState({
  message,
  error = false,
  retry,
}: {
  message: string;
  error?: boolean;
  retry?: () => void;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center justify-center py-12 gap-4">
        <p
          role={error ? "alert" : "status"}
          className={error ? "text-destructive" : "text-muted-foreground"}
        >
          {message}
        </p>
        {retry && (
          <Button variant="outline" onClick={retry}>
            Retry
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
export function WorkspaceReadState({
  context,
}: {
  context: WorkspaceContextValue | null;
}) {
  if (!context?.userId)
    return <ReadState message="Sign in to view workspaces." />;
  if (context.error)
    return <ReadState error message={context.error} retry={context.retry} />;
  if (context.loading) return <ReadState message="Loading workspace..." />;
  if (!context.workspace)
    return (
      <ReadState message="No workspaces available. Ask a workspace owner to add you or create one through the API." />
    );
  return null;
}
