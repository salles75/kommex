'use client';

import { useState } from 'react';

import { PlanCard, PeriodToggle } from '@/components/site/plan-card';
import { periodsOf, type BillingPeriod, type PlanDraft } from '@/lib/plans/pricing';
import { cn } from '@/lib/styles';

const LAYOUT: Record<number, string> = {
  1: 'mx-auto max-w-md',
  2: 'mx-auto max-w-4xl md:grid-cols-2',
  3: 'lg:grid-cols-3',
};

export function PlansGrid({ plans }: { plans: PlanDraft[] }): React.ReactNode {
  const periods = new Set(plans.flatMap((plan) => periodsOf(plan)));
  const both = periods.has('monthly') && periods.has('annual');
  const [period, setPeriod] = useState<BillingPeriod>(periods.has('monthly') ? 'monthly' : 'annual');

  return (
    <>
      {both ? (
        <div className="mb-10 flex justify-center">
          <PeriodToggle value={period} onChange={setPeriod} />
        </div>
      ) : null}
      <div className={cn('grid gap-6 xl:gap-8', LAYOUT[plans.length] ?? LAYOUT[3])}>
        {plans.map((plan) => (
          <PlanCard key={plan.tier} plan={plan} period={period} />
        ))}
      </div>
    </>
  );
}
