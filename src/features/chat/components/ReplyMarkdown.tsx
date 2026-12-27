import { memo, type ComponentProps, type ElementType } from 'react';
import Markdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
}

const BR = /^<br\s*\/?>$/i;
const SAFE_URL = /^(?:https?:|mailto:)/i;
// "•" is not a Markdown list marker. Fenced code is matched first so that it stays as written.
const DOT_BULLET = /(^ {0,3}(```|~~~)[\s\S]*?^ {0,3}\2)|^([ \t]*)•[ \t]+/gm;

// A single newline stays a line break, and a literal <br> is one too (raw HTML itself is never enabled).
function lineBreaks() {
  const walk = (node: MdNode) => {
    if (!node.children) return;
    node.children = node.children.flatMap((child): MdNode[] => {
      if (child.type === 'html' && BR.test(child.value ?? '')) return [{ type: 'break' }];
      if (child.type === 'text') {
        return (child.value ?? '')
          .split('\n')
          .flatMap((value, i) => (i ? [{ type: 'break' }, { type: 'text', value }] : [{ type: 'text', value }]));
      }
      walk(child);
      return [child];
    });
  };
  return walk;
}

// react-markdown's own `node` prop never reaches the DOM.
function domProps<P extends ExtraProps>(props: P): Omit<P, 'node'> {
  const rest = { ...props };
  delete rest.node;
  return rest;
}

// An element with the panel's classes.
function styled<T extends ElementType>(Tag: T, className: string) {
  return function Styled(props: ComponentProps<T> & ExtraProps) {
    const Element = Tag as ElementType;
    return <Element {...domProps(props)} className={className} />;
  };
}

const HEADING = '!mt-4 font-semibold text-slate-900 first:!mt-0';

const components: Components = {
  h1: styled('h1', `${HEADING} text-[15px]`),
  h2: styled('h2', `${HEADING} text-[15px]`),
  h3: styled('h3', HEADING),
  h4: styled('h4', HEADING),
  h5: styled('h5', HEADING),
  h6: styled('h6', HEADING),
  strong: styled('strong', 'font-semibold'),
  ul: styled('ul', 'list-disc pl-[18px]'),
  ol: styled('ol', 'list-decimal pl-[22px]'),
  li: styled('li', 'my-[3px] [&>*+*]:mt-1.5'),
  blockquote: styled('blockquote', 'border-l-2 border-[var(--hair-2)] pl-3 text-slate-600 [&>*+*]:mt-1.5'),
  hr: styled('hr', '!my-3 border-hair'),
  code: styled('code', 'rounded bg-surface-3 px-1 py-px font-mono text-[0.9em]'),
  pre: styled(
    'pre',
    'overflow-x-auto rounded-lg border border-hair bg-surface-2 px-3 py-2 text-[13px] leading-relaxed [overflow-wrap:normal] [&>code]:bg-transparent [&>code]:p-0',
  ),
  table: (props) => (
    <div className="reply-table overflow-x-auto rounded-lg border border-hair">
      <table {...domProps(props)} className="w-full border-collapse text-left text-[13px]" />
    </div>
  ),
  thead: styled('thead', 'bg-surface-2'),
  tr: styled('tr', 'border-t border-hair first:border-t-0'),
  th: styled('th', 'min-w-[100px] px-2.5 py-1.5 align-top font-semibold'),
  td: styled('td', 'px-2.5 py-1.5 align-top'),
  a: ({ href, children }) =>
    href ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className="text-[var(--accent)] underline">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  // Images are never loaded: a remote one would tell its server that the reply was read.
  img: ({ alt }) => <>{alt}</>,
};

/** One reply of the Assistant, laid out from its Markdown. Memoised: a growing draft must not parse old replies again. */
export const ReplyMarkdown = memo(function ReplyMarkdown({ text }: { text: string }) {
  return (
    <div className="assistant-reply break-words [&>*+*]:mt-1.5">
      <Markdown
        remarkPlugins={[remarkGfm, lineBreaks]}
        components={components}
        urlTransform={(url) => (SAFE_URL.test(url) ? url : '')}
      >
        {text.replace(DOT_BULLET, (_match, fence: string | undefined, _mark, indent: string) => fence ?? `${indent}- `)}
      </Markdown>
    </div>
  );
});
