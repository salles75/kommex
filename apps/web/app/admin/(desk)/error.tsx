'use client';

import { ErrorState } from '@/components/ui/feedback';

export default function DeskError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="rounded-3xl border border-border bg-surface">
      <ErrorState
        message="O painel não conseguiu falar com a nuvem agora. Confira a conexão e tente de novo."
        onRetry={reset}
      />
    </div>
  );
}
