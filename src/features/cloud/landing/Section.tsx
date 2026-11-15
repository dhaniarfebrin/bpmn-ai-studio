import type { ReactNode } from 'react';

interface Props {
  title: string;
  testId: string;
  children: ReactNode;
  /** Sub heading under the title. */
  sub?: string;
  /** Anchor id for the header links. */
  id?: string;
  /** Classes for the full-width band behind the section. */
  band?: string;
  /** Light text on a dark band. */
  dark?: boolean;
}

/** A landing section: a full-width band with a heading (and optional sub heading) and its content in the shared page width. */
export function Section({ title, testId, children, sub, id, band = '', dark = false }: Props) {
  return (
    <section id={id} className={`scroll-mt-4 ${band}`} data-testid={testId}>
      <div className="mx-auto max-w-6xl px-6 py-16 md:py-24">
        <h2
          data-reveal="title"
          className="text-center text-3xl font-bold leading-[1.1] tracking-tight md:text-[44px]"
        >
          {title}
        </h2>
        {sub && (
          <p
            data-reveal="sub"
            className={`mx-auto mt-3 max-w-[560px] text-center text-lg leading-relaxed ${dark ? 'text-slate-300' : 'text-slate-600'}`}
          >
            {sub}
          </p>
        )}
        <div className={sub ? 'mt-8 md:mt-14' : 'mt-10 md:mt-14'}>{children}</div>
      </div>
    </section>
  );
}
