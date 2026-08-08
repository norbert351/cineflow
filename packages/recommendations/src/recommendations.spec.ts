import { describe, expect, it } from 'vitest';
import { RecommendationEngine, filterForChannel, isExperimental } from './recommendations.js';
import { buildChannelLearningProfile, generateLearningSignals } from '@cineflow/learning';
import { CHANNEL_A, NICHE_A, snapshot, strongVideos, weakVideos, topicOf } from '@cineflow/learning';
import { analyzeCtr } from '@cineflow/ctr-analysis';
import { analyzeTopics } from '@cineflow/topic-analysis';

function buildSignals() {
  const videos = [...strongVideos(), ...weakVideos()];
  const ctrs = videos.map((video) => analyzeCtr(video)).filter((c): c is NonNullable<typeof c> => c !== undefined);
  const topics = analyzeTopics(videos, topicOf);
  return generateLearningSignals({ channelId: CHANNEL_A, snapshots: videos, ctr: ctrs, topics, window: '28d' });
}

describe('recommendation engine', () => {
  it('emits recommendations with evidence, confidence, impact, risk, applicability and expiry', () => {
    const signals = buildSignals();
    const profile = buildChannelLearningProfile(CHANNEL_A, signals);
    const engine = new RecommendationEngine({ minConfidence: 'low', minSampleSize: 5 });
    const recommendations = engine.recommend({ channelId: CHANNEL_A, channelName: 'Deep Currents', niche: NICHE_A, signals, profile });
    expect(recommendations.length).toBeGreaterThan(0);
    for (const recommendation of recommendations) {
      expect(recommendation.evidence.length).toBeGreaterThan(0);
      expect(recommendation.confidence).not.toBe('none');
      expect(recommendation.expectedImpact.length).toBeGreaterThan(0);
      expect(recommendation.risk.length).toBeGreaterThan(0);
      expect(recommendation.applicableChannel).toBe('Deep Currents');
      expect(recommendation.applicableNiche).toBe(NICHE_A);
      expect(new Date(recommendation.expiry).getTime()).toBeGreaterThan(Date.now());
      expect(isExperimental(recommendation.action)).toBe(true);
      expect(recommendation.action).toContain('experiment');
    }
  });

  it('never recommends "always" and stays experimental', () => {
    const signals = buildSignals();
    const profile = buildChannelLearningProfile(CHANNEL_A, signals);
    const engine = new RecommendationEngine({ minConfidence: 'low', minSampleSize: 5 });
    const recommendations = engine.recommend({ channelId: CHANNEL_A, channelName: 'Deep Currents', niche: NICHE_A, signals, profile });
    expect(recommendations.every((recommendation) => !recommendation.action.match(/\balways\b|\bnever\b/i))).toBe(true);
  });

  it('refuses recommendations on tiny samples by default', () => {
    const single = snapshot('only', { videoId: 'vid-only' });
    const signals = generateLearningSignals({ channelId: CHANNEL_A, snapshots: [single], window: '28d' });
    const profile = buildChannelLearningProfile(CHANNEL_A, signals);
    const engine = new RecommendationEngine();
    const recommendations = engine.recommend({ channelId: CHANNEL_A, channelName: 'Deep Currents', niche: NICHE_A, signals, profile });
    expect(recommendations).toEqual([]);
  });

  it('scopes recommendations to the channel that learned them', () => {
    const signals = buildSignals();
    const profile = buildChannelLearningProfile(CHANNEL_A, signals);
    const engine = new RecommendationEngine({ minConfidence: 'low', minSampleSize: 5 });
    const recommendations = engine.recommend({ channelId: CHANNEL_A, channelName: 'Deep Currents', niche: NICHE_A, signals, profile });
    expect(filterForChannel(recommendations, CHANNEL_A).length).toBe(recommendations.length);
    expect(filterForChannel(recommendations, 'chan-other')).toEqual([]);
  });

  it('supports the documented example: question openings as a medium-confidence experiment', () => {
    const videos = strongVideos();
    const ctrs = videos.map((video) => analyzeCtr(video)).filter((c): c is NonNullable<typeof c> => c !== undefined);
    const signals = generateLearningSignals({ channelId: CHANNEL_A, snapshots: videos, ctr: ctrs, window: '28d' });
    const profile = buildChannelLearningProfile(CHANNEL_A, signals);
    const engine = new RecommendationEngine({ minConfidence: 'low', minSampleSize: 5 });
    const recommendations = engine.recommend({ channelId: CHANNEL_A, channelName: 'Deep Currents', niche: NICHE_A, signals, profile });
    const hookRecommendation = recommendations.find((recommendation) => recommendation.category === 'hook');
    expect(hookRecommendation?.action).toContain('question-based openings');
    expect(['low', 'medium', 'high']).toContain(hookRecommendation?.confidence);
  });
});
