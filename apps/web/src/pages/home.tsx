import { SystemStatus } from '@/components/system-status';

export function HomePage() {
  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          Understand a codebase before you touch it
        </h1>
        <p className="text-muted-foreground max-w-2xl">
          Paste a public GitHub repository to get its structure, detected static relationships and
          an evidence-grounded Q&amp;A. Analyzed code is never executed.
        </p>
      </section>
      <SystemStatus />
    </div>
  );
}
