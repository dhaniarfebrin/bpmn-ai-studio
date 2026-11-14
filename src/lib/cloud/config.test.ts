import { describe, expect, it } from 'vitest';
import { getCloudConfig } from './config';

const full = {
  VITE_API_URL: 'https://api.example.test/',
  VITE_FIREBASE_API_KEY: 'k',
  VITE_FIREBASE_AUTH_DOMAIN: 'p.firebaseapp.com',
  VITE_FIREBASE_PROJECT_ID: 'p',
};

describe('getCloudConfig', () => {
  it('is off without VITE_API_URL', () => {
    expect(getCloudConfig({ ...full, VITE_API_URL: undefined })).toBeNull();
    expect(getCloudConfig({})).toBeNull();
  });
  it('is off when a sign-in setting is missing', () => {
    expect(getCloudConfig({ ...full, VITE_FIREBASE_PROJECT_ID: '' })).toBeNull();
  });
  it('trims the trailing slash of the API url', () => {
    expect(getCloudConfig(full)?.apiUrl).toBe('https://api.example.test');
  });
});
