import type { Metadata } from 'next';

import './globals.css';

export const metadata: Metadata = {
  title: 'Kommex — contas',
  description: 'Painel do criador para empresas e contas.',
};

const themeScript = `(function(){try{var saved=localStorage.getItem("kommex-theme");var theme=saved==="dark"?"dark":"light";var root=document.documentElement;root.dataset.theme=theme;root.style.colorScheme=theme;}catch(e){}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {children}
      </body>
    </html>
  );
}
