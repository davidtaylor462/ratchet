import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Nav } from '@/components/ui';
import './globals.css';

export const metadata: Metadata = { title: 'Ratchet' };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <main className="max-w-5xl mx-auto p-6">
          <Nav />
          {children}
        </main>
      </body>
    </html>
  );
}
