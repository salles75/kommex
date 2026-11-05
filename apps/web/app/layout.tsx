import type { Metadata } from 'next';
import { Public_Sans, Source_Serif_4 } from 'next/font/google';

import '@/app/globals.css';
import { PwaRegister } from '@/components/layout/pwa-register';
import { ThemeSync } from '@/components/layout/theme-sync';

const sans = Public_Sans({
  subsets: ['latin'],
  variable: '--font-public',
});

const display = Source_Serif_4({
  subsets: ['latin'],
  variable: '--font-source-serif',
});

export const metadata: Metadata = {
  title: {
    default: 'Kommex',
    template: '%s | Kommex',
  },
  description: 'Gestão comercial, estoque e vendas em um só lugar.',
  applicationName: 'Kommex',
  appleWebApp: { capable: true, title: 'Kommex' },
};

const themeScript = `(function(){try{var saved=localStorage.getItem("kommex-theme");var theme=saved==="dark"?"dark":"light";var root=document.documentElement;root.dataset.theme=theme;root.style.colorScheme=theme;}catch(e){}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" className={`${sans.variable} ${display.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans antialiased">
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <ThemeSync />
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
