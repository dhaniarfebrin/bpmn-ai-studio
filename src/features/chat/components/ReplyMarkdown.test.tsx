import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ReplyMarkdown } from './ReplyMarkdown';

afterEach(cleanup);

const draw = (text: string) => render(<ReplyMarkdown text={text} />).container;

describe('ReplyMarkdown', () => {
  it('lays out headings, numbered and nested lists', () => {
    const view = draw('## Findings\n\n1. Intake\n   - Scan\n   - File\n2. Review\n\n### Next');
    expect(screen.getByRole('heading', { level: 2, name: 'Findings' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Next' })).toBeTruthy();
    expect(view.querySelectorAll('ol > li')).toHaveLength(2);
    expect(view.querySelectorAll('ol > li > ul > li')).toHaveLength(2);
    expect(view.querySelector('[node]')).toBeNull();
  });

  it('keeps an escaped pipe in its cell and <br> as a line break in a table', () => {
    const view = draw('| A | B |\n|---|---|\n| x \\| y | one<br>two |');
    expect(screen.getAllByRole('cell').map((c) => c.textContent)).toEqual(['x | y', 'one\ntwo']);
    expect(view.querySelectorAll('td br')).toHaveLength(1);
  });

  it('shows code blocks as written, "•" and newlines included', () => {
    const view = draw('```\n• a\nb <br>\n```\n\nand `x|y`');
    expect(view.querySelector('pre > code')!.textContent).toBe('• a\nb <br>\n');
    expect(view.querySelectorAll('pre br')).toHaveLength(0);
    expect(view.querySelector('p > code')!.textContent).toBe('x|y');
  });

  it('keeps a single newline as a line break and "•" lines as a list', () => {
    const view = draw('first\nsecond\n• one\n• two');
    expect(view.querySelectorAll('p br')).toHaveLength(1);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['one', 'two']);
  });

  it('never turns raw HTML into elements', () => {
    const view = draw('<img src="https://x.test/a.png" onerror="alert(1)">\n\nhi <script>alert(1)</script> <b>b</b>');
    expect(view.querySelector('img, script, b')).toBeNull();
  });

  it('opens web and mail links in a new tab, and leaves other links unclickable', () => {
    const view = draw('[web](https://example.com) [mail](mailto:a@example.com) [js](javascript:alert(1)) [rel](/x)');
    const links = [...view.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://example.com', 'mailto:a@example.com']);
    for (const link of links) {
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
    }
    expect(screen.getByText('js').tagName).toBe('SPAN');
  });

  it('does not load images', () => {
    const view = draw('![a chart](https://x.test/a.png)');
    expect(view.querySelector('img')).toBeNull();
    expect(view.textContent).toBe('a chart');
  });
});
