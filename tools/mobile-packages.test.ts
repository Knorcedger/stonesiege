import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  androidBundleVersion,
  androidReleaseName,
  assertJarVerified,
  assertPackageVersion,
  exportOptionsForProfile,
} from './mobile-packages.ts';

const APP_ID = 'com.stonesiege.app';
const exportOptions = readFileSync(new URL('../ios/ExportOptions.plist', import.meta.url), 'utf8');

describe('mobile release packages', () => {
  it('accepts only a signed bundle', () => {
    expect(() => assertJarVerified('\njar verified.\n\nWarning: \n', 'app.aab')).not.toThrow();
    expect(() => assertJarVerified('no manifest.\n\njar is unsigned.\n', 'app.aab')).toThrow('not signed');
  });

  it('reads the version from a bundle manifest', () => {
    const manifest = Buffer.from(
      'versionCode\x1a\x0212"\x02\x08\x02(\x082\x04versionName\x1a\x050.1.3(\x08',
      'latin1',
    );
    expect(androidBundleVersion(manifest)).toEqual({ version: '0.1.3', build: '12' });
    expect(() => androidBundleVersion(Buffer.from('empty'))).toThrow('versionName');
  });

  it('refuses a package from another version or build', () => {
    const expected = { version: '0.1.3', build: '8' };
    expect(() => assertPackageVersion('Android', { ...expected }, expected)).not.toThrow();
    expect(() => assertPackageVersion('Android', { version: '0.1.2', build: '8' }, expected)).toThrow('0.1.2 (8)');
    expect(() => assertPackageVersion('Android', { version: '0.1.3', build: '7' }, expected)).toThrow('0.1.3 (7)');
  });

  it('puts the chosen profile in the real export options', () => {
    const changed = exportOptionsForProfile(exportOptions, APP_ID, 'Store $& <2027>');
    expect(changed).toContain('<string>Store $&amp; &lt;2027&gt;</string>');
    expect(changed).not.toContain('StoneSiege App Store 2026');
    expect(exportOptionsForProfile(exportOptions, APP_ID, 'StoneSiege App Store 2026')).toBe(exportOptions);
    expect(() => exportOptionsForProfile('<dict/>', APP_ID, 'Any')).toThrow(APP_ID);
  });

  it('marks only internal releases as internal', () => {
    expect(androidReleaseName('0.1.3', '8', 'internal')).toBe('0.1.3 (8) - Internal');
    expect(androidReleaseName('0.1.3', '8', 'production')).toBe('0.1.3 (8)');
  });
});
