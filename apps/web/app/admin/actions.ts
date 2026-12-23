'use server';

import { redirect } from 'next/navigation';

import { done, fail } from '@/app/admin/feedback';
import { setCompanyPlan } from '@/lib/platform/companies';
import { requireSystemSession } from '@/lib/platform/guard';
import {
  authenticateOperator,
  createAccount,
  createTenant,
  deleteAccount,
  ensureSystemOwner,
  readText,
  updateAccount,
  updateTenant,
} from '@/lib/platform/panel';
import { clearSession, sessionConfigured, writeSession } from '@/lib/platform/session';

export async function loginAction(form: FormData): Promise<void> {
  if (!sessionConfigured()) {
    redirect(
      '/admin/login?erro=' +
        encodeURIComponent('Configure PLATFORM_DATABASE_URL e PLATFORM_SESSION_SECRET no ambiente deste painel.'),
    );
  }
  try {
    await ensureSystemOwner();
    const id = await authenticateOperator(readText(form, 'email'), readText(form, 'password'));
    await writeSession(id);
  } catch (error) {
    fail('/admin/login', error);
  }
  redirect('/admin');
}

export async function logoutAction(): Promise<void> {
  await clearSession();
  redirect('/admin/login');
}

const guard = requireSystemSession;

function companyPath(organizationId: string): string {
  return `/admin/empresas/${organizationId}`;
}

export async function createOrganizationAction(form: FormData): Promise<void> {
  await guard();
  let id = '';
  try {
    id = await createTenant({
      company: readText(form, 'company'),
      email: readText(form, 'email'),
      password: readText(form, 'password'),
    });
  } catch (error) {
    fail('/admin/empresas?nova=1', error);
  }
  const plan = readText(form, 'plan');
  if (plan) {
    try {
      await setCompanyPlan(id, plan);
    } catch (error) {
      fail(companyPath(id), error);
    }
  }
  done(companyPath(id), 'Empresa criada. O acesso já entra no Kommex instalado.');
}

export async function updateOrganizationAction(form: FormData): Promise<void> {
  await guard();
  const organizationId = readText(form, 'organizationId');
  try {
    await updateTenant({
      organizationId,
      company: readText(form, 'company'),
      email: readText(form, 'email'),
      password: readText(form, 'password'),
    });
  } catch (error) {
    fail(companyPath(organizationId), error);
  }
  done(companyPath(organizationId), 'Dados da empresa salvos.');
}

export async function createAccountAction(form: FormData): Promise<void> {
  await guard();
  const organizationId = readText(form, 'organizationId');
  try {
    await createAccount({
      organizationId,
      name: readText(form, 'name'),
      email: readText(form, 'email'),
      password: readText(form, 'password'),
      owner: form.get('owner') === 'on',
      role: readText(form, 'role'),
    });
  } catch (error) {
    fail(companyPath(organizationId), error);
  }
  done(companyPath(organizationId), 'Conta adicionada.');
}

export async function updateAccountAction(form: FormData): Promise<void> {
  await guard();
  const organizationId = readText(form, 'organizationId');
  try {
    await updateAccount({
      organizationId,
      userId: readText(form, 'userId'),
      name: readText(form, 'name'),
      email: readText(form, 'email'),
      password: readText(form, 'password'),
      owner: form.get('owner') === 'on',
      role: readText(form, 'role'),
    });
  } catch (error) {
    fail(companyPath(organizationId), error);
  }
  done(companyPath(organizationId), 'Conta salva.');
}

export async function deleteAccountAction(form: FormData): Promise<void> {
  await guard();
  const organizationId = readText(form, 'organizationId');
  try {
    await deleteAccount(organizationId, readText(form, 'userId'));
  } catch (error) {
    fail(companyPath(organizationId), error);
  }
  done(companyPath(organizationId), 'Acesso removido.');
}
