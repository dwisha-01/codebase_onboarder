import { useDocumentTitle } from '@/lib/document-title';
import { ApiKeySettings } from '@/components/api-key-settings';
import { SystemStatus } from '@/components/system-status';

export function SystemPage() {
  useDocumentTitle('Status');
  return (
    <div className="flex max-w-3xl flex-col gap-6 pt-2">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-semibold tracking-tight">Status</h1>
        <p className="text-muted-foreground">
          What works on this computer right now, and how to turn on the rest.
        </p>
      </div>
      <SystemStatus />
      <ApiKeySettings />
    </div>
  );
}
