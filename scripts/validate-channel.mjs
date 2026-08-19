import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
// try to load from workspace dist
import('/home/ubuntu/cineflow/packages/shared/dist/index.js').then((m) => {
  const raw = JSON.parse(readFileSync('configs/channels/documentary-deep-currents.json', 'utf8'));
  const parsed = m.channelConfigSchema.safeParse(raw);
  if (!parsed.success) {
    console.log('INVALID:', JSON.stringify(parsed.error.issues.map(i => i.path.join('.') + ' ' + i.message), null, 1));
  } else {
    console.log('VALID channel config');
    console.log('voiceProfile:', parsed.data.voiceProfile.voiceCharacter.slice(0, 60));
    console.log('editorialStyle:', parsed.data.editorialStyle.visualLanguage.slice(0, 60));
    console.log('voice provider:', parsed.data.voice.provider);
  }
}).catch(e => console.log('LOAD ERR:', e.message));
