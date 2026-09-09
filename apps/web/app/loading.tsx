import { LoadingState } from '@/components/ui/feedback';

export default function Loading(): React.ReactNode {
  return (
    <div className="grid min-h-screen place-items-center p-6">
      <LoadingState label="Carregando Kommex..." />
    </div>
  );
}
