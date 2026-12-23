import type { Metadata } from 'next';

import './admin.css';

export const metadata: Metadata = {
  title: 'Painel do sistema',
  description: 'Painel do criador para empresas e contas.',
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <div className="admin-panel">{children}</div>;
}
