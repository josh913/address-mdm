import type { Metadata } from 'next';
import { Fraunces, Source_Sans_3 } from 'next/font/google';
import { cookies } from 'next/headers';
import { Footer } from '@/components/footer';
import { Header } from '@/components/header';
import { SESSION_COOKIE, appPassword, readSession } from '@/lib/auth';
import './globals.css';

const display = Fraunces({ subsets: ['latin'], variable: '--font-display', display: 'swap' });
const sans = Source_Sans_3({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });

export const metadata: Metadata = {
  title: 'Address MDM',
  description: 'Master address register for the approved postal areas.',
};

export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const secret = appPassword();
  const signedIn = secret ? await readSession(jar.get(SESSION_COOKIE)?.value, secret) : false;

  return (
    <html lang="en" className={`${display.variable} ${sans.variable}`}>
      <body>
        <a className="skip" href="#content">
          Skip to content
        </a>
        <Header signedIn={signedIn} />
        <div id="content">{children}</div>
        <Footer />
      </body>
    </html>
  );
}
