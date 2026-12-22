import { ApiKeySettings } from '@/components/api-key-settings';
import { SystemStatus } from '@/components/system-status';

export function SystemPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">System status</h1>
      <SystemStatus />
      <ApiKeySettings />
    </div>
  );
}
