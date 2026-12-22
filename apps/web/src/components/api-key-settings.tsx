import { useQueryClient } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiKey, setApiKey } from '@/lib/api-key';

/** Lets the user enter the API key of a server started with API_KEY (stored in this browser). */
export function ApiKeySettings() {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(() => getApiKey());
  const [value, setValue] = useState('');
  const apply = (key: string | null) => {
    setApiKey(key);
    setSaved(getApiKey());
    setValue('');
    void queryClient.invalidateQueries();
  };
  return (
    <details open={!!saved} className="rounded-lg border border-border">
      <summary className="text-muted-foreground hover:text-foreground cursor-pointer rounded-lg px-5 py-3 text-sm font-medium">
        <KeyRound className="mr-1.5 inline size-4 align-[-3px]" aria-hidden="true" />
        Connecting to someone else’s server?
      </summary>
      <div className="flex flex-col gap-3 border-t border-border px-5 py-4">
        <p className="text-muted-foreground text-sm">
          Only needed if the person running the server gave you an access key. On your own computer
          you can skip this. The key is kept in this browser only.
        </p>
        <form
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) apply(value.trim());
          }}
        >
          <div className="flex flex-1 flex-col gap-1.5">
            <Label htmlFor="api-key">{saved ? 'Replace the saved key' : 'Key'}</Label>
            <Input
              id="api-key"
              type="password"
              autoComplete="off"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={saved ? '•••••••• (saved)' : 'Paste the key from the server owner'}
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={!value.trim()}>
              Save key
            </Button>
            {saved && (
              <Button type="button" variant="outline" onClick={() => apply(null)}>
                Remove
              </Button>
            )}
          </div>
        </form>
        <p className="text-muted-foreground mt-2 text-xs" aria-live="polite">
          {saved ? 'A key is saved in this browser.' : 'No key saved.'}
        </p>
      </div>
    </details>
  );
}
