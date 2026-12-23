import { LoadingState } from '@/components/ui/feedback';

export default function Loading() {
  return (
    <div aria-busy="true">
      <div className="mb-8 h-10 w-56 animate-pulse rounded-full bg-surface-subtle motion-reduce:animate-none" />
      <LoadingState label="Carregando o painel..." />
    </div>
  );
}
