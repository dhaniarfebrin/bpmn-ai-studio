// @vitest-environment node
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { id } from '@/i18n/id';

const root = resolve(__dirname, '../..');
const html = readFileSync(resolve(root, 'public/docs/index.html'), 'utf8');
const sitemap = readFileSync(resolve(root, 'public/sitemap.xml'), 'utf8');

describe('public/docs/index.html', () => {
  it('has lang, title and canonical', () => {
    expect(html).toMatch(/<html lang="id">/);
    expect(html).toMatch(/<title>[^<]+<\/title>/);
    expect(html).toContain('<link rel="canonical" href="https://bpmn-ai-studio.pages.dev/docs/" />');
  });

  it('has no script tag (CSP allows only self scripts, the page needs none)', () => {
    expect(html.toLowerCase()).not.toContain('<script');
  });

  it('points every in-page anchor at an existing id', () => {
    const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
    const hrefs = [...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs.length).toBeGreaterThan(0);
    for (const h of hrefs) expect(ids.has(h), `#${h}`).toBe(true);
    for (const s of ['mulai', 'fitur', 'cara-pakai', 'penguji', 'privasi', 'faq']) {
      expect(ids.has(s), s).toBe(true);
    }
  });

  it('is listed in the sitemap', () => {
    expect(sitemap).toContain('<loc>https://bpmn-ai-studio.pages.dev/docs/</loc>');
  });

  it('quotes only UI names that exist in the Indonesian locale', () => {
    const values = new Set(Object.values(id));
    const names = [...html.matchAll(/<kbd>([^<]+)<\/kbd>/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(values.has(n), n).toBe(true);
  });

  it('has images that exist, are described, sized, lazy and small', () => {
    const imgs = [...html.matchAll(/<img\s[^>]*>/g)].map((m) => m[0]);
    expect(imgs.length).toBeGreaterThan(0);
    for (const tag of imgs) {
      const src = /\ssrc="([^"]+)"/.exec(tag)?.[1] ?? '';
      const file = resolve(root, 'public', src.replace(/^\//, ''));
      expect(existsSync(file), src).toBe(true);
      expect(statSync(file).size, src).toBeLessThanOrEqual(150 * 1024);
      expect(/\salt="[^"]+"/.test(tag), `alt ${src}`).toBe(true);
      expect(/\swidth="\d+"/.test(tag), `width ${src}`).toBe(true);
      expect(/\sheight="\d+"/.test(tag), `height ${src}`).toBe(true);
      expect(tag, `lazy ${src}`).toContain('loading="lazy"');
    }
  });

  it('loads no asset from a third party', () => {
    const urls = [...html.matchAll(/<(?:img|link)\s[^>]*?(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
    // Only the canonical link may point to the production origin.
    for (const u of urls.filter((x) => x !== 'https://bpmn-ai-studio.pages.dev/docs/')) expect(u, u).toMatch(/^\//);
  });
});
