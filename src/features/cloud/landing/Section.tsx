import type { ReactNode } from 'react';

/** A landing section: a heading and its content in the shared page width. */
export function Section({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-6" data-testid={testId}>
      <h2 className="text-center text-2xl font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}
