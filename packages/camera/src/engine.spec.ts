import { describe, expect, it } from 'vitest';
import { cameraDiversity, chooseCamera } from './engine.js';

describe('chooseCamera', () => {
  it('uses static for maps and diagrams', () => {
    expect(chooseCamera({ purpose: 'show the route', emotion: 'curiosity', visualType: 'map' })).toBe('static');
    expect(chooseCamera({ purpose: 'explain the mechanism', emotion: 'wonder', visualType: 'diagram' })).toBe('static');
  });

  it('pushes in on reveals', () => {
    expect(chooseCamera({ purpose: 'reveal the answer', emotion: 'awe', revealStage: 'climax' })).toBe('push-in');
  });

  it('goes close for emotional beats', () => {
    expect(chooseCamera({ purpose: 'make the viewer feel it', emotion: 'empathy' })).toBe('close-up');
  });

  it('uses handheld for tension', () => {
    expect(chooseCamera({ purpose: 'the conflict escalates', emotion: 'tension', energy: 0.9 })).toBe('handheld');
  });

  it('orbits for curiosity', () => {
    expect(chooseCamera({ purpose: 'explore the unknown', emotion: 'curiosity' })).toBe('orbit');
  });

  it('avoids repeating the previous language', () => {
    const first = chooseCamera({ purpose: 'establish scale', emotion: 'wonder' });
    const second = chooseCamera({ purpose: 'establish scale', emotion: 'wonder', previousLanguages: [first] });
    expect(second).not.toBe(first);
  });
});

describe('cameraDiversity', () => {
  it('counts distinct languages', () => {
    expect(cameraDiversity([
      { cameraLanguage: 'wide-shot' },
      { cameraLanguage: 'close-up' },
      { cameraLanguage: 'wide-shot' },
    ])).toBe(2);
  });
});
