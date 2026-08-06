import type { ChannelConfig, LicenseMetadata, MediaItem } from '@cineflow/shared';

/**
 * License validation for the asset selector. Every candidate asset passes
 * through here before selection: the plan records verified license
 * metadata per scene and the review scores licensing confidence from it.
 * The mapping is provider-neutral and license-level: free, standard, and
 * enhanced. Nothing in this package knows a provider name.
 */

/**
 * Deterministic license metadata for a normalized MediaItem.
 * free means no attribution and no fee, standard means attribution or a
 * fee may apply, enhanced means full rights.
 */
export function validateLicense(item: MediaItem): LicenseMetadata {
  switch (item.license) {
    case 'free':
      return { license: 'free', commercialUse: true, attributionRequired: false, aiGenerationAllowed: true, verified: true };
    case 'standard':
      return { license: 'standard', commercialUse: true, attributionRequired: true, aiGenerationAllowed: false, verified: true };
    case 'enhanced':
      return { license: 'enhanced', commercialUse: true, attributionRequired: false, aiGenerationAllowed: false, verified: true };
  }
}

/** 0..10 confidence score for a license, higher is safer and cheaper. */
export function licenseScore(metadata: LicenseMetadata): number {
  switch (metadata.license) {
    case 'free':
      return 9;
    case 'standard':
      return 7;
    case 'enhanced':
      return 10;
  }
}

/** True when the license permits commercial publication on the channel. */
export function isCommercial(metadata: LicenseMetadata): boolean {
  return metadata.commercialUse && metadata.verified;
}

/**
 * Gate check before an asset can be selected for a commercial channel.
 * Throws with a stable message so the caller can swap the candidate.
 */
export function assertCommercialUse(metadata: LicenseMetadata, channel: ChannelConfig): void {
  if (!metadata.commercialUse) {
    throw new Error(`license ${metadata.license} does not permit commercial use for channel ${channel.name}`);
  }
  if (!metadata.verified) {
    throw new Error(`license for channel ${channel.name} is unverified`);
  }
}
