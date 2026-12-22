import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { copyText } from '@/lib/notify';
import { cn } from '@/lib/utils';

/** Copy-to-clipboard icon button: shows a check for a moment and confirms with a toast. */
export function CopyButton({
  text,
  label,
  what,
  className,
}: {
  text: string;
  /** Accessible name, e.g. "Copy install command". */
  label: string;
  /** Toast wording, e.g. "Command" → "Command copied". */
  what?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn('size-7 shrink-0', className)}
      aria-label={copied ? `Copied: ${label.replace(/^Copy /, '')}` : label}
      title={label}
      onClick={() => void copyText(text, what).then((ok) => setCopied(ok))}
    >
      {copied ? (
        <Check className="text-success size-3.5" aria-hidden="true" />
      ) : (
        <Copy className="size-3.5" aria-hidden="true" />
      )}
    </Button>
  );
}

/** Command or file content with a copy button. */
export function CodeBlock({ text, label }: { text: string; label: string }) {
  return (
    <div className="bg-code-bg flex items-start gap-2 rounded-md border border-border px-3 py-2">
      <pre
        tabIndex={0}
        aria-label={label}
        className="min-w-0 flex-1 overflow-x-auto rounded font-mono text-sm whitespace-pre"
      >
        {text}
      </pre>
      <CopyButton text={text} label={`Copy ${label}`} what={capitalize(label)} />
    </div>
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
