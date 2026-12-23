import { redirect } from 'next/navigation';

export default async function LoginRedirect({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}): Promise<never> {
  const requested = (await searchParams).next;
  const next =
    requested?.startsWith('/') && !requested.startsWith('//')
      ? `?next=${encodeURIComponent(requested)}`
      : '';
  redirect(`/entrar${next}`);
}
