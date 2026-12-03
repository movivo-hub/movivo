import type { Metadata } from 'next';
import Image from 'next/image';

import { InviteForm } from '@/components/dashboard/system/invite-form';

export const metadata: Metadata = {
  title: { absolute: 'Movivo - Convite para a equipe' },
  robots: { index: false, follow: false, nocache: true },
};

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <main className="login-fixed grid min-h-dvh place-items-center bg-background px-4 py-10 text-foreground">
      <section
        aria-labelledby="invite-title"
        className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-sm"
      >
        <div className="flex flex-col items-center justify-center gap-2 bg-petroleo px-6 py-8">
          <Image
            src="/brand/movivo-logo-horizontal.svg"
            alt="MOVIVO"
            width={176}
            height={46}
            unoptimized
            className="h-auto w-44"
          />
        </div>
        <div className="p-6 sm:p-8">
          <h1 id="invite-title" className="text-h3 font-semibold">
            Convite para a equipe
          </h1>
          <InviteForm token={token} />
        </div>
      </section>
    </main>
  );
}
