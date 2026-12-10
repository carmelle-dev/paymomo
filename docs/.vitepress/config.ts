import { defineConfig } from 'vitepress';

export default defineConfig({
  title: 'paymomo',
  description: 'One TypeScript API for Mobile Money payments',
  // Served from https://carmelle-dev.github.io/paymomo/
  base: '/paymomo/',
  themeConfig: {
    nav: [{ text: 'Guide', link: '/getting-started' }],
    sidebar: [
      {
        text: 'Guide',
        items: [
          { text: 'Getting started', link: '/getting-started' },
          { text: 'Webhooks', link: '/webhooks' },
          { text: 'Statuses', link: '/statuses' },
          { text: 'Errors', link: '/errors' },
        ],
      },
      {
        text: 'Providers',
        items: [
          { text: 'FedaPay', link: '/providers/fedapay' },
          { text: 'MTN MoMo', link: '/providers/mtn' },
        ],
      },
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/carmelle-dev/paymomo' }],
    search: { provider: 'local' },
  },
});
