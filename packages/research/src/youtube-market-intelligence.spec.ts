import { describe, expect, it } from 'vitest';
import {
  analyzeOutliers, analyzeSmallChannels, analyzeTitleFormulas, analyzeThumbnailResearch,
  buildYoutubeMarketIntelligence, compareMarketSnapshots, mineAudienceComments,
} from './youtube-market-intelligence.js';
import type { YouTubeChannelSnapshot, YouTubeVideoSnapshot } from './youtube-data-api.js';

const channels: YouTubeChannelSnapshot[] = [
  { channelId:'c1', title:'Small Lab', description:'', subscriberCount:1000, videoCount:5, url:'https://youtube.com/channel/c1', collectedAt:'2026-12-01T00:00:00.000Z' },
  { channelId:'c2', title:'Large Lab', description:'', subscriberCount:100000, videoCount:5, url:'https://youtube.com/channel/c2', collectedAt:'2026-12-01T00:00:00.000Z' },
];
const videos: YouTubeVideoSnapshot[] = [
  ...[100,120,110,900,130].map((views,i)=>({videoId:'s'+i,title:i===3?'I Tried This for 30 Days':'How to build better habits '+i,description:'',channelId:'c1',channelTitle:'Small Lab',viewCount:views,likeCount:10,commentCount:4,duration:'PT12M',tags:[],url:'https://youtube.com/watch?v=s'+i,collectedAt:'2026-12-01T00:00:00.000Z',thumbnailUrl:'https://img.youtube.com/s'+i+'.jpg'})),
  ...[10000,11000,9000,12000,10000].map((views,i)=>({videoId:'l'+i,title:'Why this method works '+i,description:i===0?'Sponsor: https://acme.example/offer':'',channelId:'c2',channelTitle:'Large Lab',viewCount:views,likeCount:100,commentCount:20,duration:'PT9M',tags:[],url:'https://youtube.com/watch?v=l'+i,collectedAt:'2026-12-01T00:00:00.000Z'})),
];

describe('YouTube market intelligence', () => {
  it('finds outliers against each channel median, not raw channel size', () => {
    const result=analyzeOutliers(videos,channels);
    expect(result.find(v=>v.videoId==='s3')?.isOutlier).toBe(true);
    expect(result.find(v=>v.videoId==='l2')?.isOutlier).toBe(false);
  });

  it('surfaces small channels using views-per-subscriber and sample adequacy', () => {
    const result=analyzeSmallChannels(videos,channels);
    expect(result.channels[0]?.channelId).toBe('c1');
    expect(result.channels[0]?.sampleAdequate).toBe(true);
    expect(result.thresholdSubscribers).toBe(10000);
  });

  it('builds competitor format evidence and title templates from sampled winners', () => {
    const result=analyzeTitleFormulas(videos,['s3']);
    expect(result.length).toBeGreaterThan(0);
    expect(result[0]?.evidenceCount).toBe(1);
  });

  it('returns thumbnail candidates and refuses to invent visual patterns without observations', () => {
    const result=analyzeThumbnailResearch(videos,['s3']);
    expect(result.candidates[0]?.videoId).toBe('s3');
    expect(result.visualInspectionRequired).toBe(true);
    expect(result.observedPatterns).toHaveLength(0);
  });

  it('mines questions, objections and requests while excluding creator replies and spam', () => {
    const comments = [
      ...['How do I start?', 'What tools should I use?', 'Can you show a beginner tutorial?'].map((text,i)=>({commentId:'a'+i,videoId:'s0',text,likeCount:10})),
      {commentId:'b1',videoId:'s1',text:'Please make a part 2 tutorial',likeCount:8},
      {commentId:'spam',videoId:'s1',text:'DM me on whatsapp for free crypto',likeCount:999},
      {commentId:'owner',videoId:'s1',text:'Thanks for watching',likeCount:3,authorChannelId:'c1'},
    ];
    const result=mineAudienceComments(comments,videos,channels);
    expect(result.sampledComments).toBe(4);
    expect(result.topRequests.length).toBeGreaterThan(0);
  });

  it('counts repeated audience needs across different videos while deduplicating within a video', () => {
    const comments = ['How do I start?', 'How do I start?', 'How do I start?'].map((text, index) => ({
      commentId: 'repeat-' + index, videoId: 's' + index, text, likeCount: 5,
    }));
    const result = mineAudienceComments(comments, videos, channels);
    expect(result.sampledComments).toBe(3);
    expect(result.themes.some(theme => theme.qualifiesAsRecurringTheme)).toBe(true);
    expect(result.topQuestions).toHaveLength(3);
  });

  it('compares historical snapshots and reports first run as a baseline', () => {
    const current={capturedAt:'2026-12-02T00:00:00.000Z',query:'habits',videoCount:10,channelCount:2,medianViews:1000,medianViewsPerSubscriber:1,outlierCount:2,smallChannelCount:1,formatCounts:{'How-to / process':5}};
    const previous={...current,capturedAt:'2026-12-01T00:00:00.000Z',medianViews:500,outlierCount:1,formatCounts:{'How-to / process':3}};
    expect(compareMarketSnapshots(current).baseline).toBe(true);
    const comparison=compareMarketSnapshots(current,previous);
    expect(comparison.baseline).toBe(false);
    if (!comparison.baseline) {
      const medianViews = comparison.medianViews;
      expect(medianViews).toBeDefined();
      if (!medianViews) throw new Error('Expected median view comparison for a non-baseline snapshot');
      expect(medianViews.percent).toBe(100);
    }
  });

  it('returns all nine intelligence workstreams in one report', () => {
    const result=buildYoutubeMarketIntelligence({query:'habits',videos,channels});
    expect(result.outliers).toBeDefined();
    expect(result.smallChannelDiscovery).toBeDefined();
    expect(result.competitorReverseEngineering).toBeDefined();
    expect(result.audienceCommentMining).toBeDefined();
    expect(result.trendMonitoring).toBeDefined();
    expect(result.titleFormulas).toBeDefined();
    expect(result.thumbnailResearch).toBeDefined();
    expect(result.contentOpportunities).toBeDefined();
    expect(result.titleRecommendations).toBeDefined();
    expect(result.titleRecommendations.some(item => item.reusableTemplate.includes('[specific number, only if verified]'))).toBe(true);
    expect('sponsorIntelligence' in result).toBe(false);
    expect('revenueIntelligence' in result).toBe(false);
  });
});
