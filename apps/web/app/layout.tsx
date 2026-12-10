import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/inter';
import './styles.css';

export const metadata: Metadata = {
  title: 'ShreeNovaTech | Real Estate CRM',
  description: 'Manage Smarter. Sell Faster. Grow Together.',
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
