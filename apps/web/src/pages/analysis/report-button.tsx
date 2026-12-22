import { FileDown, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { downloadBlob } from '@/lib/diagram';
import { describeError } from '@/lib/errors';

/** Downloads the server-generated Markdown report of this analysis. */
export function ReportButton({ id }: { id: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      const report = await api.report({ params: { id } });
      downloadBlob(
        report.filename,
        new Blob([report.markdown], { type: 'text/markdown;charset=utf-8' }),
      );
    } catch (e) {
      setError(describeError(e).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="flex shrink-0 flex-col items-stretch gap-2">
      <Button
        variant="outline"
        size="sm"
        onClick={() => void download()}
        disabled={busy}
        className="lg:w-full lg:justify-start"
        aria-label="Download report (.md)"
      >
        {busy ? (
          <Loader2 className="animate-spin" aria-hidden="true" />
        ) : (
          <FileDown aria-hidden="true" />
        )}
        <span className="hidden sm:inline">Download report</span>
        <span className="sm:hidden">Report</span>
      </Button>
      {error && (
        <span role="alert" className="text-destructive text-xs">
          {error}
        </span>
      )}
    </span>
  );
}
