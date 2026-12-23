import type { Metadata } from 'next';

import '@/app/(site)/site.css';
import './admin.css';

export const metadata: Metadata = {
  title: 'Painel do sistema',
  description: 'Painel do criador para empresas, planos e downloads.',
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <div className="admin-panel">{children}</div>;
}
