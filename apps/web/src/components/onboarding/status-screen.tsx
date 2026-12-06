import type * as React from 'react';

export function StatusScreen({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-4 py-10 text-center">
      {icon}
      <h1 className="text-balance text-h2 font-bold text-petroleo sm:text-[1.75rem] sm:leading-[1.2]">
        {title}
      </h1>
      {children}
    </section>
  );
}
