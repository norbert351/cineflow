import { describe, expect, it } from 'vitest';
import { planComposition } from './planner.js';

describe('planComposition', () => {
  it('uses rule of thirds with shallow depth for close-ups', () => {
    const plan = planComposition({ cameraLanguage: 'close-up', emotion: 'empathy', visualComplexity: 0.4, primarySubject: 'arch', location: 'forum' });
    expect(plan.subjectPlacement).toBe('rule-of-thirds');
    expect(plan.depth).toBeLessThan(0.5);
    expect(plan.foreground).toBe('arch');
  });

  it('centers wide shots with deep negative space', () => {
    const plan = planComposition({ cameraLanguage: 'wide-shot', emotion: 'awe', visualComplexity: 0.7, primarySubject: 'aqueduct', location: 'valley' });
    expect(plan.subjectPlacement).toBe('center');
    expect(plan.negativeSpace).toBeGreaterThan(0.5);
    expect(plan.background).toBe('valley');
  });

  it('anchors static complex shots on the left third', () => {
    const plan = planComposition({ cameraLanguage: 'static', emotion: 'curiosity', visualComplexity: 0.8, primarySubject: 'diagram', location: 'screen' });
    expect(plan.subjectPlacement).toBe('left-third');
  });
});
