import type { Metadata } from 'next';
import { connection } from 'next/server';

import { AnamneseEntry } from '@/components/onboarding/anamnese-entry';

export const metadata: Metadata = {
  title: { absolute: 'Movivo - Anamnese' },
  robots: { index: false },
};

export default async function AnamnesePage() {
  await connection();
  return <AnamneseEntry />;
}
