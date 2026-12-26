import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'PyFlix — Download for Android',
  description:
    'Discover movies, Nollywood hits, cartoons, and anime, and download straight to your phone with zero API keys.',
  manifest: '/manifest.json',
  icons: { icon: '/pyflix-logo.png', apple: '/pyflix-logo.png' }
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
