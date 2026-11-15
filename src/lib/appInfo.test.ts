import { describe, expect, it } from 'vitest';
import { APP_INFO, versionLabel } from './appInfo';

describe('appInfo', () => {
  it('has a version and a commit', () => {
    expect(APP_INFO.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(APP_INFO.commit.length).toBeGreaterThan(0);
    expect(versionLabel()).toBe(`${APP_INFO.version} (${APP_INFO.commit})`);
  });

  it('uses https for web links and a well formed mailto', () => {
    const { email, ...web } = APP_INFO.links;
    for (const url of Object.values(web)) expect(new URL(url).protocol).toBe('https:');
    expect(email).toMatch(/^mailto:[^@\s]+@[^@\s]+\.[a-z]+$/);
  });

  it('lists third-party licenses', () => {
    for (const item of APP_INFO.thirdParty) expect(item.license.length).toBeGreaterThan(0);
  });
});
