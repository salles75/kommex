import type { Metadata } from 'next';
import { Public_Sans, Source_Serif_4 } from 'next/font/google';

import '@/app/globals.css';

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
    const dark = saved === "dark" || (!saved && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  } catch {}
`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" className={`${sans.variable} ${display.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
