// Pure helpers for tools/mobile-release.mjs, kept apart so they can be tested without a build.

export interface PackageVersion {
  version: string;
  build: string;
}

/** jarsigner exits 0 for an unsigned file, so only its output tells the two apart. */
export function assertJarVerified(output: string, path: string): void {
  if (!/^jar verified\.$/m.test(output)) {
    throw new Error(`Android App Bundle is not signed: ${path}\n${output.trim()}`);
  }
}

/** An app bundle stores its manifest as protobuf: attribute name, 0x1a, value length, value. */
function bundleAttribute(manifest: Buffer, name: string): string {
  const marker = Buffer.concat([Buffer.from(name), Buffer.from([0x1a])]);
  const start = manifest.indexOf(marker);
  if (start < 0) throw new Error(`Android App Bundle manifest has no ${name}.`);
  const lengthAt = start + marker.length;
  const length = manifest[lengthAt] ?? 0;
  return manifest.subarray(lengthAt + 1, lengthAt + 1 + length).toString('utf8');
}

export function androidBundleVersion(manifest: Buffer): PackageVersion {
  return {
    version: bundleAttribute(manifest, 'versionName'),
    build: bundleAttribute(manifest, 'versionCode'),
  };
}

export function assertPackageVersion(
  platform: string,
  found: PackageVersion,
  expected: PackageVersion,
): void {
  if (found.version === expected.version && found.build === expected.build) return;
  throw new Error(
    `The ${platform} package is ${found.version} (${found.build}), but the project is `
      + `${expected.version} (${expected.build}). Build it again before uploading.`,
  );
}

export function exportOptionsForProfile(plist: string, appId: string, profileName: string): string {
  const escapedId = appId.replaceAll('.', '\\.');
  const entry = new RegExp(`(<key>${escapedId}</key>\\s*<string>)[^<]*(</string>)`);
  if (!entry.test(plist)) throw new Error(`iOS export options have no profile for ${appId}.`);
  const escapedName = profileName
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  return plist.replace(entry, (_match, before: string, after: string) => before + escapedName + after);
}

export function androidReleaseName(version: string, versionCode: string, track: string): string {
  return `${version} (${versionCode})${track === 'internal' ? ' - Internal' : ''}`;
}
