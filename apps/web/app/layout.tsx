import type { Metadata } from 'next';
import { Public_Sans, Source_Serif_4 } from 'next/font/google';

import '@/app/globals.css';
import { FieldHistory } from '@/components/layout/field-history';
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
};

const themeScript = `
  try {
    const saved = localStorage.getItem("kommex-theme");
    if (saved === "dark" || saved === "light") document.documentElement.dataset.theme = saved;
  } catch {}
`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" className={`${sans.variable} ${display.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans antialiased">
        <ThemeSync />
        <FieldHistory />
        {children}
      </body>
    </html>
  );
}
