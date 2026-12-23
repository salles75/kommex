'use server';

import { redirect } from 'next/navigation';

import {
  PanelError,
  assertSystemSession,
  authenticateOperator,
  createAccount,
  createTenant,
  deleteAccount,
  ensureSystemOwner,
  readText,
  updateAccount,
  updateTenant,
} from '@/lib/platform/panel';
import { clearSession, readOperatorId, sessionConfigured, writeSession } from '@/lib/platform/session';

function fail(path: string, error: unknown): never {
  const message = error instanceof PanelError ? error.message : 'Não foi possível concluir.';
  redirect(`${path}?erro=${encodeURIComponent(message)}`);
}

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

async function guard(): Promise<void> {
  const id = await readOperatorId();
  if (!id || !(await assertSystemSession(id))) {
    await clearSession();
    redirect('/admin/login');
  }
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
    fail('/admin', error);
  }
  redirect(`/admin/organizations/${id}`);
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
    fail(`/admin/organizations/${organizationId}`, error);
  }
  redirect(`/admin/organizations/${organizationId}`);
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
    fail(`/admin/organizations/${organizationId}`, error);
  }
  redirect(`/admin/organizations/${organizationId}`);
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
    fail(`/admin/organizations/${organizationId}`, error);
  }
  redirect(`/admin/organizations/${organizationId}`);
}

export async function deleteAccountAction(form: FormData): Promise<void> {
  await guard();
  const organizationId = readText(form, 'organizationId');
  try {
    await deleteAccount(organizationId, readText(form, 'userId'));
  } catch (error) {
    fail(`/admin/organizations/${organizationId}`, error);
  }
  redirect(`/admin/organizations/${organizationId}`);
}
