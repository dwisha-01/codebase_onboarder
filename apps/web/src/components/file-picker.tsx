import { Search } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { resolveFile } from '@/lib/file-match';

/** Text box with suggestions (native datalist) that picks one repository file. */
export function FilePicker({
  label,
  files,
  onPick,
  initial = '',
  action = 'Go',
  placeholder = 'Type a file path or name…',
}: {
  label: string;
  files: readonly string[];
  onPick: (path: string) => void;
  initial?: string;
  action?: string;
  placeholder?: string;
}) {
  const id = useId();
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const suggestions =
    text.trim().length >= 2
      ? files.filter((f) => f.toLowerCase().includes(text.trim().toLowerCase())).slice(0, 50)
      : [];
  const submit = () => {
    const match = resolveFile(text, files);
    if (match) {
      setError(null);
      setText(match);
      onPick(match);
    } else {
      setError(
        text.trim()
          ? 'No single file matches. Pick one from the suggestions.'
          : 'Type a file path.',
      );
    }
  };
  return (
    <form
      className="flex min-w-0 flex-1 flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Label htmlFor={`${id}-input`}>{label}</Label>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            id={`${id}-input`}
            list={`${id}-list`}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            placeholder={placeholder}
            className="pl-8 font-mono text-xs"
            aria-invalid={!!error}
            aria-describedby={error ? `${id}-error` : undefined}
            autoComplete="off"
          />
          <datalist id={`${id}-list`}>
            {suggestions.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </div>
        <Button type="submit" variant="secondary">
          {action}
        </Button>
      </div>
      {error && (
        <p id={`${id}-error`} className="text-destructive text-xs">
          {error}
        </p>
      )}
    </form>
  );
}
