'use client';

import { useEffect } from 'react';

import { ErrorState } from '@/components/ui/feedback';
import { describeFailure } from '@/lib/failure';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="grid min-h-screen place-items-center p-6">
      <ErrorState
        title="Não foi possível abrir esta página"
        message={describeFailure(error, 'Ocorreu um erro inesperado. Tente novamente.')}
        onRetry={reset}
      />
    </div>
  );
}
