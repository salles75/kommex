import type { NextConfig } from 'next';

const site = (process.env.KOMMEX_SITE_URL ?? 'http://127.0.0.1:3000').replace(/\/+$/, '');

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  transpilePackages: ['@kommex/contracts'],
  async redirects() {
    return [
      { source: '/', destination: `${site}/admin`, permanent: false },
      { source: '/login', destination: `${site}/admin/login`, permanent: false },
      { source: '/organizations/:id', destination: `${site}/admin/organizations/:id`, permanent: false },
    ];
  },
};

export default nextConfig;
