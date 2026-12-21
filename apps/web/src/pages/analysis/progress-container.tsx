import type { AnalysisStatus } from '@onboarder/shared';
import { Link } from 'wouter';
import { ProgressScreen } from './progress';

/** Progress screen with a way back home; shown until the dashboard tabs can be used. */
export function ProgressScreenContainer({ status }: { status: AnalysisStatus }) {
  return (
    <div className="flex flex-col gap-4">
      <Link href="/" className="text-muted-foreground hover:text-foreground self-start text-sm">
        ← All analyses
      </Link>
      <ProgressScreen status={status} />
    </div>
  );
}
