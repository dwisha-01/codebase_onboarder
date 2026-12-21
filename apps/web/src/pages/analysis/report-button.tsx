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
    <span className="flex items-center gap-2 sm:ml-auto">
      <Button variant="outline" size="sm" onClick={() => void download()} disabled={busy}>
        {busy ? (
          <Loader2 className="animate-spin" aria-hidden="true" />
        ) : (
          <FileDown aria-hidden="true" />
        )}
        Download report (.md)
      </Button>
      {error && (
        <span role="alert" className="text-destructive text-xs">
          {error}
        </span>
      )}
    </span>
  );
}
