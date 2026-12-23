import type { Metadata } from 'next';
import Link from 'next/link';

import { PlansGrid } from '@/components/site/plans-grid';
import { Button } from '@/components/ui/button';
import { activePlans } from '@/lib/platform/plans';
import type { PlanDraft } from '@/lib/plans/pricing';

export const metadata: Metadata = {
  title: 'Planos',
  description: 'Conheça os planos Prata, Ouro e Diamante do Kommex.',
};

export const dynamic = 'force-dynamic';

async function loadPlans(): Promise<PlanDraft[] | null> {
  try {
    return await activePlans();
  } catch (error) {
    console.error('[site] planos', error);
    return null;
  }
}

export default async function PlansPage(): Promise<React.ReactNode> {
  const plans = await loadPlans();

  return (
    <main>
      <section className="border-b border-border bg-primary-soft">
        <div className="mx-auto w-full max-w-[1600px] px-5 py-14 sm:px-8 sm:py-20 lg:px-12 xl:px-16">
          <p className="text-sm font-semibold text-primary">Planos</p>
          <h1 className="mt-3 max-w-2xl text-4xl font-semibold leading-[1.06] tracking-[-0.04em] text-foreground sm:text-5xl xl:text-[3.5rem]">
            Escolha o plano certo para sua loja
          </h1>
          <p className="mt-4 max-w-[54ch] text-base leading-relaxed text-muted sm:text-lg">
            Compare o que entra em cada plano e comece com os módulos que fazem sentido para a sua rotina.
          </p>
        </div>
      </section>

      <section className="mx-auto w-full max-w-[1600px] px-5 py-14 sm:px-8 sm:py-20 lg:px-12 xl:px-16">
        {plans && plans.length > 0 ? (
          <PlansGrid plans={plans} />
        ) : (
          <div className="mx-auto max-w-xl rounded-3xl border border-border bg-surface px-6 py-12 text-center sm:px-10">
            <h2 className="text-2xl font-semibold tracking-[-0.02em]">
              {plans ? 'Os planos aparecem aqui em breve' : 'Não foi possível mostrar os planos agora'}
            </h2>
            <p className="mt-3 text-muted">
              {plans
                ? 'Enquanto isso, quem já tem conta entra direto no Kommex.'
                : 'Tente de novo em alguns minutos. Quem já tem conta pode entrar normalmente.'}
            </p>
            <Button asChild className="mt-7">
              <Link href="/entrar">Entrar</Link>
            </Button>
          </div>
        )}
      </section>
    </main>
  );
}
