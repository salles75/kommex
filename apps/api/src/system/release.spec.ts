import { compareVersions, parseReleaseManifest, versionIsNewer } from './release';

describe('release versions', () => {
  it('orders dotted numeric versions', () => {
    expect(compareVersions('0.1.0', '0.1.0')).toBe(0);
    expect(compareVersions('0.2.0', '0.1.9')).toBe(1);
    expect(compareVersions('0.1.10', '0.1.9')).toBe(1);
    expect(compareVersions('0.9.0', '1.0')).toBe(-1);
    expect(versionIsNewer('0.2.0', '0.1.0')).toBe(true);
    expect(versionIsNewer('0.1.0', '0.1.0')).toBe(false);
    expect(versionIsNewer('nota', '0.1.0')).toBe(false);
  });

  it('accepts a published manifest and rejects a credentialed url', () => {
    expect(
      parseReleaseManifest({
        version: '0.2.0',
        releasedAt: '2026-11-12T19:00:00.000Z',
        notes: 'Cupom térmico',
        sha256: 'a'.repeat(64),
        url: 'http://127.0.0.1:3011/packages/kommex-0.2.0.tar',
      }).version,
    ).toBe('0.2.0');

    expect(() =>
      parseReleaseManifest({
        version: '0.2.0',
        releasedAt: '2026-11-12T19:00:00.000Z',
        notes: '',
        sha256: 'a'.repeat(64),
        url: 'https://user:secret@example.com/kommex.tar',
      }),
    ).toThrow();
  });
});
