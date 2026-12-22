import { Download } from 'lucide-react';
import {
  OS_LABEL,
  SECTION_ORDER,
  SECTION_TITLE,
  setupGuideMarkdown,
  type BreakRisk,
  type EvidenceRef,
  type Os,
  type SetupGuideResponse,
  type SetupStep,
} from '@onboarder/shared';
import { useMemo } from 'react';
import { useLocation, useSearch } from 'wouter';
import { CodeBlock } from '@/components/code-block';
import { FileLink } from '@/components/file-link';
import { StaticNote } from '@/components/static-note';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { downloadBlob } from '@/lib/diagram';
import { detectOs, parseOs } from '@/lib/os';
import { useSetupGuide } from '@/lib/queries';
import { cn } from '@/lib/utils';

const OSES: Os[] = ['windows', 'macos', 'linux'];

function OsSwitch({ value, onChange }: { value: Os; onChange: (os: Os) => void }) {
  return (
    <div
      role="group"
      aria-label="Operating system"
      className="bg-muted inline-flex rounded-md p-0.5"
    >
      {OSES.map((os) => (
        <button
          key={os}
          type="button"
          aria-pressed={value === os}
          onClick={() => onChange(os)}
          className={cn(
            ' rounded px-3 py-1 text-sm',
            value === os
              ? 'bg-background font-medium shadow-sm'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {OS_LABEL[os]}
        </button>
      ))}
    </div>
  );
}

function EvidenceLinks({ id, evidence }: { id: string; evidence: EvidenceRef[] }) {
  if (evidence.length === 0) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      {evidence.map((e) => (
        <span key={`${e.path}:${e.line}:${e.label}`} className="flex items-center gap-1">
          <FileLink analysisId={id} path={e.path} line={e.line} />
          <span className="text-muted-foreground">{e.label}</span>
        </span>
      ))}
    </span>
  );
}

/** "Backed by evidence" with the files, or "Inferred" with the reason. Never "verified". */
function Basis({
  id,
  step,
}: {
  id: string;
  step: Pick<SetupStep, 'basis' | 'inferredReason' | 'evidence'>;
}) {
  return (
    <div className="flex flex-wrap items-start gap-x-2 gap-y-1 text-xs">
      {step.basis === 'evidence' ? (
        <Badge variant="success">Backed by evidence</Badge>
      ) : (
        <Badge variant="warning">Inferred</Badge>
      )}
      {step.basis === 'inferred' && step.inferredReason && (
        <span className="text-muted-foreground">{step.inferredReason}</span>
      )}
      <EvidenceLinks id={id} evidence={step.evidence} />
    </div>
  );
}

function StepItem({ id, step, index, os }: { id: string; step: SetupStep; index: number; os: Os }) {
  const commands = step.commands.filter((c) => c.os.includes(os));
  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-muted-foreground text-sm tabular-nums">{index}.</span>
        <h4 className="text-sm font-semibold">{step.title}</h4>
        {step.cwd && <Badge variant="outline">in {step.cwd}</Badge>}
      </div>
      {step.detail && <p className="text-muted-foreground text-sm break-words">{step.detail}</p>}
      {commands.map((c) => (
        <CodeBlock key={c.text} text={c.text} label={`command: ${c.text.split('\n')[0]}`} />
      ))}
      {commands.length === 0 && step.commands.length > 0 && (
        <p className="text-muted-foreground text-xs">No command for {OS_LABEL[os]}.</p>
      )}
      <Basis id={id} step={step} />
    </li>
  );
}

function RiskItem({ id, risk }: { id: string; risk: BreakRisk }) {
  return (
    <li className="flex flex-col gap-1 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={risk.severity === 'warning' ? 'warning' : 'outline'}>
          {risk.severity === 'warning' ? 'Warning' : 'Note'}
        </Badge>
        <span className="text-sm font-medium">{risk.title}</span>
      </div>
      <p className="text-sm break-words">{risk.detail}</p>
      {risk.suggestion && (
        <p className="text-muted-foreground text-xs">Suggestion: {risk.suggestion}</p>
      )}
      <div className="text-xs">
        <EvidenceLinks id={id} evidence={risk.evidence.slice(0, 8)} />
      </div>
    </li>
  );
}

function Overview({ id, guide }: { id: string; guide: SetupGuideResponse }) {
  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-sm">Stack</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 px-4 text-sm">
        <ul className="flex flex-col gap-1.5">
          {guide.stacks.map((s) => (
            <li key={`${s.id}:${s.root}`} className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{s.name}</Badge>
              <span>{s.tool}</span>
              {s.basis === 'inferred' && <Badge variant="warning">Inferred</Badge>}
              {s.root && <Badge variant="outline">in {s.root}</Badge>}
              <span className="text-xs">
                <EvidenceLinks id={id} evidence={s.evidence} />
              </span>
            </li>
          ))}
        </ul>
        {guide.runtimes.length > 0 && (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
            {guide.runtimes.map((r) => (
              <div key={r.runtime} className="contents">
                <dt className="text-muted-foreground">{r.runtime}</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  <span className="font-mono">{r.version}</span>
                  {r.basis === 'evidence' ? (
                    <span className="text-xs">
                      <EvidenceLinks id={id} evidence={r.evidence} />
                    </span>
                  ) : (
                    <Badge variant="warning">Inferred</Badge>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

function EnvVars({ id, guide }: { id: string; guide: SetupGuideResponse }) {
  if (guide.envVars.length === 0) return null;
  return (
    <section aria-label="Environment variables" className="flex flex-col gap-2">
      <h3 className="text-base font-semibold">Environment variables</h3>
      <div
        tabIndex={0}
        role="region"
        aria-label="Environment variables table"
        className="overflow-x-auto rounded-md border border-border"
      >
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="text-muted-foreground text-xs">
            <tr className="border-b">
              <th className="px-3 py-2 font-medium">Name</th>
              <th className="px-3 py-2 font-medium">Documented</th>
              <th className="px-3 py-2 font-medium">Used in code</th>
            </tr>
          </thead>
          <tbody>
            {guide.envVars.map((v) => (
              <tr key={v.name} className="border-b last:border-0 align-top">
                <td className="px-3 py-2 font-mono text-xs">{v.name}</td>
                <td className="px-3 py-2 text-xs">
                  {v.documented ? (
                    <EvidenceLinks id={id} evidence={v.documentedIn} />
                  ) : v.platform ? (
                    <span className="text-muted-foreground">Set by the platform</span>
                  ) : (
                    <Badge variant={v.hasDefaultInCode ? 'outline' : 'warning'}>
                      {v.hasDefaultInCode ? 'No (has a default)' : 'Not documented'}
                    </Badge>
                  )}
                </td>
                <td className="px-3 py-2 text-xs">
                  {v.usedIn.length === 0 ? (
                    <span className="text-muted-foreground">Not found in code</span>
                  ) : (
                    <span className="flex flex-wrap gap-x-2">
                      {v.usedIn.slice(0, 3).map((u) => (
                        <FileLink
                          key={`${u.path}:${u.line}`}
                          analysisId={id}
                          path={u.path}
                          line={u.line}
                        />
                      ))}
                      {v.usedIn.length > 3 && (
                        <span className="text-muted-foreground">+{v.usedIn.length - 3} more</span>
                      )}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {guide.envScanTruncated && (
        <p className="text-muted-foreground text-xs">
          The code scan for environment variables stopped at its size limit; some uses may be
          missing.
        </p>
      )}
    </section>
  );
}

function PortsAndServices({ id, guide }: { id: string; guide: SetupGuideResponse }) {
  if (guide.ports.length === 0 && guide.services.length === 0) return null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {guide.ports.length > 0 && (
        <section aria-label="Ports" className="flex flex-col gap-2">
          <h3 className="text-base font-semibold">Ports</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {guide.ports.map((p) => (
              <li key={`${p.port}:${p.label}`} className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-medium">{p.port}</span>
                <span>{p.label}</span>
                <span className="text-xs">
                  {p.evidence.slice(0, 2).map((e) => (
                    <FileLink
                      key={`${e.path}:${e.line}`}
                      analysisId={id}
                      path={e.path}
                      line={e.line}
                    />
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {guide.services.length > 0 && (
        <section aria-label="Required services" className="flex flex-col gap-2">
          <h3 className="text-base font-semibold">Required services</h3>
          <ul className="flex flex-col gap-1.5 text-sm">
            {guide.services.map((s) => (
              <li key={s.id} className="flex flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{s.name}</span>
                  {s.source === 'compose' ? (
                    <Badge variant="outline">compose service “{s.composeService}”</Badge>
                  ) : (
                    <Badge variant="warning">only a dependency</Badge>
                  )}
                </span>
                <span className="text-xs">
                  <EvidenceLinks id={id} evidence={s.evidence} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function SetupTab({ id }: { id: string }) {
  const guide = useSetupGuide(id);
  const search = useSearch();
  const [location, navigate] = useLocation();
  const os = useMemo(() => parseOs(new URLSearchParams(search).get('os')) ?? detectOs(), [search]);
  const setOs = (next: Os) => {
    const params = new URLSearchParams(search);
    params.set('os', next);
    navigate(`${location}?${params.toString()}`, { replace: true });
  };

  if (guide.isPending)
    return <LoadingBlock rows={8} label="Building the setup guide" shape="document" />;
  if (guide.isError) return <ErrorState error={guide.error} onRetry={() => void guide.refetch()} />;
  const data = guide.data;
  const empty = data.stacks.length === 0 && data.steps.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <StaticNote text={data.note} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <OsSwitch value={os} onChange={setOs} />
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            downloadBlob(
              `${data.repository.owner}-${data.repository.name}-setup-${os}.md`.replace(
                /[^A-Za-z0-9._-]+/g,
                '-',
              ),
              new Blob([setupGuideMarkdown(data, { os })], { type: 'text/markdown;charset=utf-8' }),
            )
          }
        >
          <Download aria-hidden="true" />
          Download as Markdown
        </Button>
      </div>

      {empty ? (
        <EmptyState title="No setup steps could be derived">
          No Node.js, Python, Java, Go or Docker project files were found at the top of the
          repository. The Overview tab lists every run signal that was detected.
        </EmptyState>
      ) : (
        <>
          <Overview id={id} guide={data} />
          {SECTION_ORDER.map((section) => {
            const steps = data.steps.filter((s) => s.section === section);
            if (steps.length === 0) return null;
            return (
              <section
                key={section}
                aria-label={SECTION_TITLE[section]}
                className="flex flex-col gap-3"
              >
                <h3 className="text-base font-semibold">{SECTION_TITLE[section]}</h3>
                <ol className="flex flex-col gap-4">
                  {steps.map((step, i) => (
                    <StepItem key={step.id} id={id} step={step} index={i + 1} os={os} />
                  ))}
                </ol>
              </section>
            );
          })}
        </>
      )}

      <EnvVars id={id} guide={data} />
      <PortsAndServices id={id} guide={data} />

      <section aria-label="Likely to break" className="flex flex-col gap-2">
        <h3 className="text-base font-semibold">Likely to break ({data.likelyToBreak.length})</h3>
        {data.likelyToBreak.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            None of the checks found a problem (env documentation, versions, lockfiles, missing
            files, ports, Windows scripts).
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {data.likelyToBreak.map((r) => (
              <RiskItem key={r.id} id={id} risk={r} />
            ))}
          </ul>
        )}
      </section>

      {data.generated && (
        <section aria-label="Suggested Docker files" className="flex flex-col gap-2">
          <h3 className="text-base font-semibold">Suggested Docker files</h3>
          <div
            role="note"
            className="rounded-md border border-note-border bg-note text-note-foreground p-2 text-xs"
          >
            {data.generated.label} The repository has no Dockerfile.
          </div>
          {data.generated.files.map((f) => (
            <details key={f.filename} className="rounded-md border p-2">
              <summary className="cursor-pointer text-sm font-medium">
                {f.filename}{' '}
                <span className="text-muted-foreground font-normal">(generated suggestion)</span>
              </summary>
              <div className="mt-2">
                <CodeBlock text={f.content} label={`generated ${f.filename}`} />
              </div>
            </details>
          ))}
        </section>
      )}
    </div>
  );
}
