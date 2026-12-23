'use client';

import { useMemo, useState } from 'react';

import { savePlanAction } from '@/app/admin/platform-actions';
import { SubmitButton } from '@/app/admin/ui';
import { PeriodToggle, PlanCard } from '@/components/site/plan-card';
import { Field, Input, Textarea } from '@/components/ui/fields';
import {
  PLAN_NAMES,
  formatBRL,
  periodsOf,
  priceBreakdown,
  readPlanForm,
  type BillingPeriod,
  type DiscountKind,
  type PeriodPrice,
  type PlanDraft,
} from '@/lib/plans/pricing';
import { cn } from '@/lib/styles';

type PeriodState = { price: string; discountOn: boolean; kind: DiscountKind; value: string };

function toInput(value: string | null): string {
  return value === null ? '' : value.replace('.', ',');
}

function periodState(period: PeriodPrice): PeriodState {
  return {
    price: toInput(period.price),
    discountOn: Boolean(period.discount),
    kind: period.discount?.kind ?? 'percent',
    value: toInput(period.discount?.value ?? null),
  };
}

export function PlanEditor({ plan }: { plan: PlanDraft }): React.ReactNode {
  const [description, setDescription] = useState(plan.description);
  const [features, setFeatures] = useState(plan.features.join('\n'));
  const [monthly, setMonthly] = useState(periodState(plan.monthly));
  const [annual, setAnnual] = useState(periodState(plan.annual));
  const [featured, setFeatured] = useState(plan.featured);
  const [active, setActive] = useState(plan.active);
  const [period, setPeriod] = useState<BillingPeriod>('monthly');
  const [touched, setTouched] = useState(false);

  const { draft, errors } = useMemo(() => {
    const values: Record<string, string> = {
      description,
      features,
      monthlyPrice: monthly.price,
      monthlyDiscountKind: monthly.kind,
      monthlyDiscountValue: monthly.value,
      annualPrice: annual.price,
      annualDiscountKind: annual.kind,
      annualDiscountValue: annual.value,
    };
    const checks: Record<string, boolean> = {
      monthlyDiscountOn: monthly.discountOn,
      annualDiscountOn: annual.discountOn,
      featured,
      active,
    };
    return readPlanForm(
      plan.tier,
      (key) => values[key] ?? '',
      (key) => checks[key] ?? false,
    );
  }, [plan.tier, description, features, monthly, annual, featured, active]);

  const hasErrors = Object.keys(errors).length > 0;
  const periods = periodsOf(draft);
  const show = touched || hasErrors;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(21rem,26rem)] 2xl:grid-cols-[minmax(0,1fr)_28rem]">
      <form
        action={savePlanAction}
        className="grid content-start gap-6 rounded-3xl border border-border bg-surface p-5 sm:p-7"
        onChange={() => setTouched(true)}
      >
        <input type="hidden" name="tier" value={plan.tier} />

        <div className="flex flex-wrap gap-x-8 gap-y-3">
          <Toggle name="active" checked={active} onChange={setActive} label="Mostrar no site" hint="Aparece em /planos." />
          <Toggle
            name="featured"
            checked={featured}
            onChange={setFeatured}
            label="Mais popular"
            hint="Só um plano leva o selo; os outros perdem ao salvar."
          />
        </div>
        {show && errors.active ? <p className="-mt-3 text-sm text-danger" role="alert">{errors.active}</p> : null}
        {featured && !active ? (
          <p className="-mt-3 text-sm text-muted">O selo só aparece quando o plano estiver no site.</p>
        ) : null}

        <Field id="description" label="Descrição" error={show ? errors.description : undefined} hint="Uma frase para o dono de loja.">
          <Textarea
            id="description"
            name="description"
            value={description}
            maxLength={400}
            rows={2}
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>

        <Field id="features" label="Recursos" error={show ? errors.features : undefined} hint="Um por linha, até 20.">
          <Textarea
            id="features"
            name="features"
            value={features}
            rows={6}
            onChange={(event) => setFeatures(event.target.value)}
          />
        </Field>

        <div className="grid gap-6 lg:grid-cols-2">
          <PeriodFields
            prefix="monthly"
            title="Mensal"
            state={monthly}
            onChange={setMonthly}
            price={draft.monthly}
            priceError={show ? errors.monthlyPrice : undefined}
            discountError={show ? errors.monthlyDiscount : undefined}
          />
          <PeriodFields
            prefix="annual"
            title="Anual"
            state={annual}
            onChange={setAnnual}
            price={draft.annual}
            priceError={show ? errors.annualPrice : undefined}
            discountError={show ? errors.annualDiscount : undefined}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
          <SubmitButton disabled={hasErrors}>Salvar {PLAN_NAMES[plan.tier]}</SubmitButton>
          {hasErrors ? <span className="text-sm text-muted">Corrija os campos marcados para salvar.</span> : null}
        </div>
      </form>

      <aside className="xl:sticky xl:top-8 xl:self-start">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Prévia no site</h2>
            <p className="text-sm text-muted">{active ? 'Como o card vai aparecer em /planos.' : 'Fora do site até você ativar.'}</p>
          </div>
          {periods.length === 2 ? <PeriodToggle value={period} onChange={setPeriod} /> : null}
        </div>
        <div className={cn('mx-auto max-w-md xl:max-w-none', !active && 'opacity-70')}>
          <PlanCard plan={draft} period={period} preview />
        </div>
      </aside>
    </div>
  );
}

function Toggle({
  name,
  checked,
  onChange,
  label,
  hint,
}: {
  name: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input
        type="checkbox"
        name={name}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className="relative mt-0.5 h-6 w-11 shrink-0 rounded-full bg-border transition-colors peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-primary/30 after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5"
      />
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  );
}

function PeriodFields({
  prefix,
  title,
  state,
  onChange,
  price,
  priceError,
  discountError,
}: {
  prefix: 'monthly' | 'annual';
  title: string;
  state: PeriodState;
  onChange: (state: PeriodState) => void;
  price: PeriodPrice;
  priceError?: string;
  discountError?: string;
}) {
  const breakdown = price.price !== null ? priceBreakdown(price.price, price.discount) : null;
  return (
    <fieldset className="grid content-start gap-4 rounded-2xl border border-border p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <Field id={`${prefix}Price`} label="Preço" hint="Em branco: sem cobrança neste período." error={priceError}>
        <div className="relative">
          <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-sm text-muted">R$</span>
          <Input
            id={`${prefix}Price`}
            name={`${prefix}Price`}
            inputMode="decimal"
            placeholder="0,00"
            className="pl-10"
            value={state.price}
            onChange={(event) => onChange({ ...state, price: event.target.value })}
          />
        </div>
      </Field>

      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          name={`${prefix}DiscountOn`}
          checked={state.discountOn}
          onChange={(event) => onChange({ ...state, discountOn: event.target.checked })}
          className="size-4 accent-[var(--primary)]"
        />
        Dar desconto
      </label>

      {state.discountOn ? (
        <div className="grid gap-3">
          <div role="radiogroup" aria-label={`Tipo do desconto ${title.toLowerCase()}`} className="flex gap-2">
            {(['percent', 'amount'] as const).map((kind) => (
              <label
                key={kind}
                className={cn(
                  'flex min-h-10 flex-1 cursor-pointer items-center justify-center rounded-full border text-sm font-semibold',
                  state.kind === kind ? 'border-primary bg-primary-soft text-primary' : 'border-border text-muted',
                )}
              >
                <input
                  type="radio"
                  name={`${prefix}DiscountKind`}
                  value={kind}
                  checked={state.kind === kind}
                  onChange={() => onChange({ ...state, kind })}
                  className="sr-only"
                />
                {kind === 'percent' ? 'Em %' : 'Em R$'}
              </label>
            ))}
          </div>
          <Field id={`${prefix}DiscountValue`} label={state.kind === 'percent' ? 'Desconto (%)' : 'Desconto (R$)'} error={discountError}>
            <Input
              id={`${prefix}DiscountValue`}
              name={`${prefix}DiscountValue`}
              inputMode="decimal"
              placeholder={state.kind === 'percent' ? '10' : '20,00'}
              value={state.value}
              onChange={(event) => onChange({ ...state, value: event.target.value })}
            />
          </Field>
        </div>
      ) : null}

      {breakdown ? (
        <dl className="grid grid-cols-3 gap-2 rounded-xl bg-surface-subtle px-3 py-2.5 text-xs">
          <div>
            <dt className="text-muted">Original</dt>
            <dd className="mt-0.5 font-semibold tabular-nums">{formatBRL(breakdown.original)}</dd>
          </div>
          <div>
            <dt className="text-muted">Desconto</dt>
            <dd className="mt-0.5 font-semibold tabular-nums">{formatBRL(breakdown.discount)}</dd>
          </div>
          <div>
            <dt className="text-muted">Final</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-primary">{formatBRL(breakdown.final)}</dd>
          </div>
        </dl>
      ) : null}
    </fieldset>
  );
}
