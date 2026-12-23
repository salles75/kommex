'use client';

import { IconPlus } from '@tabler/icons-react';
import { useState } from 'react';

import { createOrganizationAction } from '@/app/admin/actions';
import { SubmitButton } from '@/app/admin/ui';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/fields';
import { Modal } from '@/components/ui/modal';
import { PLAN_NAMES, PLAN_TIERS } from '@/lib/plans/pricing';

export function NewCompany({ initiallyOpen }: { initiallyOpen: boolean }): React.ReactNode {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <IconPlus className="size-4" aria-hidden="true" />
        Nova empresa
      </Button>
      <Modal
        open={open}
        title="Nova empresa"
        description="O e-mail e a senha viram o acesso do proprietário no Kommex instalado. O resto do cadastro fica com a loja."
        onClose={() => setOpen(false)}
      >
        <form action={createOrganizationAction} className="grid gap-5">
          <Field id="new-company" label="Empresa" required>
            <Input id="new-company" name="company" required minLength={2} maxLength={160} autoFocus />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="new-email" label="E-mail de entrada" required>
              <Input id="new-email" name="email" type="email" required placeholder="dono@loja.com.br" />
            </Field>
            <Field id="new-password" label="Senha" hint="Pelo menos 8 caracteres." required>
              <Input id="new-password" name="password" type="password" required minLength={8} autoComplete="new-password" />
            </Field>
          </div>
          <Field id="new-plan" label="Plano" hint="Dá para trocar depois.">
            <Select id="new-plan" name="plan" defaultValue="">
              <option value="">Sem plano por enquanto</option>
              {PLAN_TIERS.map((tier) => (
                <option key={tier} value={tier}>
                  {PLAN_NAMES[tier]}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex flex-col-reverse gap-2 border-t border-border pt-5 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <SubmitButton pendingLabel="Criando...">Criar empresa</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}
