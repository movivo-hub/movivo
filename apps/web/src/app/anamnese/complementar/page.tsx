import type { Metadata } from 'next';
import { connection } from 'next/server';

import { ComplementaryEntry } from '@/components/onboarding/complementary-entry';

export const metadata: Metadata = {
  title: { absolute: 'Movivo - Complete seu perfil' },
  robots: { index: false },
};

export default async function ComplementaryAnamnesisPage() {
  await connection();
  return <ComplementaryEntry />;
}
