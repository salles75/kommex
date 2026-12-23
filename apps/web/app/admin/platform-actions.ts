'use server';

import { revalidatePath } from 'next/cache';

import { done, fail } from '@/app/admin/feedback';
import { resetOwnerPassword, setCompanyActive, setCompanyPlan } from '@/lib/platform/companies';
import { PanelError, readText } from '@/lib/platform/core';
import { requireSystemSession } from '@/lib/platform/guard';
import { savePlan } from '@/lib/platform/plans';
import { deleteRelease, publishRelease, unpublishRelease } from '@/lib/platform/releases';
import { isPlanTier, readPlanForm } from '@/lib/plans/pricing';

function companyPath(organizationId: string): string {
  return `/admin/empresas/${organizationId}`;
}

export async function setCompanyActiveAction(form: FormData): Promise<void> {
  await requireSystemSession();
  const organizationId = readText(form, 'organizationId');
  const active = readText(form, 'active') === 'true';
  try {
    await setCompanyActive(organizationId, active);
  } catch (error) {
    fail(companyPath(organizationId), error);
  }
  done(
    companyPath(organizationId),
    active ? 'Empresa ativada. O acesso voltou.' : 'Empresa desativada. Os dados continuam guardados.',
  );
}

export async function setCompanyPlanAction(form: FormData): Promise<void> {
  await requireSystemSession();
  const organizationId = readText(form, 'organizationId');
  try {
    await setCompanyPlan(organizationId, readText(form, 'plan'));
  } catch (error) {
    fail(companyPath(organizationId), error);
  }
  done(companyPath(organizationId), 'Plano da empresa salvo.');
}

export async function resetOwnerPasswordAction(form: FormData): Promise<void> {
  await requireSystemSession();
  const organizationId = readText(form, 'organizationId');
  try {
    await resetOwnerPassword(organizationId, String(form.get('password') ?? ''), String(form.get('confirm') ?? ''));
  } catch (error) {
    fail(companyPath(organizationId), error);
  }
  done(companyPath(organizationId), 'Senha redefinida. Passe a nova senha ao proprietário.');
}

export async function savePlanAction(form: FormData): Promise<void> {
  await requireSystemSession();
  const tier = readText(form, 'tier');
  if (!isPlanTier(tier)) fail('/admin/planos', new PanelError('Plano inválido.'));
  const path = `/admin/planos?plano=${tier}`;
  const { draft, errors } = readPlanForm(
    tier,
    (key) => readText(form, key),
    (key) => form.get(key) === 'on',
  );
  const first = Object.values(errors)[0];
  try {
    if (first) throw new PanelError(first);
    await savePlan(draft);
  } catch (error) {
    fail(path, error);
  }
  revalidatePath('/planos');
  done(path, 'Plano salvo. O site já mostra a versão nova.');
}

export async function publishReleaseAction(form: FormData): Promise<void> {
  await requireSystemSession();
  try {
    await publishRelease(readText(form, 'id'));
  } catch (error) {
    fail('/admin/downloads', error);
  }
  revalidatePath('/download');
  done('/admin/downloads', 'Versão publicada em /download.');
}

export async function unpublishReleaseAction(): Promise<void> {
  await requireSystemSession();
  try {
    await unpublishRelease();
  } catch (error) {
    fail('/admin/downloads', error);
  }
  revalidatePath('/download');
  done('/admin/downloads', 'O download saiu do ar.');
}

export async function deleteReleaseAction(form: FormData): Promise<void> {
  await requireSystemSession();
  try {
    await deleteRelease(readText(form, 'id'));
  } catch (error) {
    fail('/admin/downloads', error);
  }
  done('/admin/downloads', 'Versão excluída.');
}
