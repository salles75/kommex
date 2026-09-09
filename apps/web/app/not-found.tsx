import Link from 'next/link';

import { Button } from '@/components/ui/button';

export default function NotFound(): React.ReactNode {
  return (
    <main className="grid min-h-screen place-items-center p-6">
      <section className="max-w-md text-center">
        <p className="text-sm font-semibold text-primary">Erro 404</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Página não encontrada</h1>
        <p className="mt-3 text-muted">
          O endereço informado não existe ou não está mais disponível.
        </p>
        <Button asChild className="mt-6">
          <Link href="/dashboard">Voltar ao dashboard</Link>
        </Button>
      </section>
    </main>
  );
}
