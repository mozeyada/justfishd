import { ClerkProvider } from '@clerk/nextjs';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import type { ReactNode } from 'react';

import { Header } from '../components/header';
import { Providers } from './providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'JustFishd',
  description: 'Fresh whole fish marketplace, South-East Queensland',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ClerkProvider>
          <Providers>
            <Suspense fallback={<div aria-hidden />}>
              <Header />
            </Suspense>
            {children}
          </Providers>
        </ClerkProvider>
      </body>
    </html>
  );
}
