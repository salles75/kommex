import type { Metadata } from 'next';

import '@/app/globals.css';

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
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
