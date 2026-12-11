import { describe, expect, it } from 'vitest';
import { ContinuityProfileService, InMemoryProfileStore } from './profiles.js';

describe('continuity profiles', () => {
  it('stores character references and versions edits', async () => {
    const service = new ContinuityProfileService(new InMemoryProfileStore());
    const character = await service.createCharacter({
      organizationId: 'org-a', projectId: 'project-a', name: 'Mara',
      canonicalTraits: { hair: 'short black', coat: 'dark wool', age: 'mid-40s' },
      referenceAssetIds: ['asset-1', 'asset-1'],
    });
    expect(character.referenceAssetIds).toEqual(['asset-1']);
    const updated = await service.update('org-a', character.id, 1, { description: 'Recurring lead character' });
    expect(updated.version).toBe(2);
    await expect(service.update('org-a', character.id, 1, { name: 'Wrong version' })).rejects.toThrow(/conflict/);
    expect(await service.listCharacters('org-b', 'project-a')).toHaveLength(0);
  });

  it('keeps environment profiles separate from characters', async () => {
    const service = new ContinuityProfileService(new InMemoryProfileStore());
    await service.createEnvironment({
      organizationId: 'org-a', projectId: 'project-a', name: 'Old newsroom',
      canonicalTraits: { era: '1970s', lighting: 'warm practical lamps', palette: 'muted amber' },
    });
    expect(await service.listEnvironments('org-a', 'project-a')).toHaveLength(1);
    expect(await service.listCharacters('org-a', 'project-a')).toHaveLength(0);
  });
});
