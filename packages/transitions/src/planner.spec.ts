import { describe, expect, it } from 'vitest';
import { chooseTransition } from './planner.js';

const BASE = {
  fromEmotion: 'curiosity',
  toEmotion: 'discovery',
  fromRevealStage: 'setup',
  toRevealStage: 'build',
  fromTimeOfDay: 'morning',
  toTimeOfDay: 'morning',
  fromLocation: 'forum',
  toLocation: 'forum',
  silence: false,
};

describe('chooseTransition', () => {
  it('holds at the climax-to-payoff reveal', () => {
    expect(chooseTransition({ ...BASE, fromRevealStage: 'climax', toRevealStage: 'payoff', silence: true })).toBe('hold');
  });

  it('fades into the resolution', () => {
    expect(chooseTransition({ ...BASE, fromRevealStage: 'resolution' })).toBe('fade');
  });

  it('uses invisible cuts for continuity', () => {
    expect(chooseTransition({ ...BASE, fromEmotion: 'wonder', toEmotion: 'wonder' })).toBe('invisible-cut');
  });

  it('whips during tension', () => {
    expect(chooseTransition({ ...BASE, fromEmotion: 'tension' })).toBe('whip');
  });

  it('match cuts curiosity to discovery', () => {
    expect(chooseTransition(BASE)).toBe('match-cut');
  });

  it('cross dissolves on location change', () => {
    expect(chooseTransition({ ...BASE, toLocation: 'colosseum' })).toBe('cross-dissolve');
  });
});
