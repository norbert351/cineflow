import { z } from 'zod';
import type { YouTubeChannelSnapshot, YouTubeVideoSnapshot } from './youtube-data-api.js';

export const youtubeCommentSchema = z.object({
  commentId: z.string().min(1),
  videoId: z.string().min(1),
  text: z.string(),
  likeCount: z.number().int().nonnegative().default(0),
  publishedAt: z.string().optional(),
  authorChannelId: z.string().optional(),
  authorDisplayName: z.string().optional(),
}).strict();
export type YouTubeComment = z.infer<typeof youtubeCommentSchema>;

export const thumbnailObservationSchema = z.object({
  videoId: z.string().min(1),
  composition: z.string().min(2),
  subjectCount: z.number().int().nonnegative().optional(),
  textWords: z.number().int().nonnegative().optional(),
  facePresent: z.boolean().optional(),
  dominantColors: z.array(z.string()).default([]),
  visualDevice: z.string().optional(),
}).strict();
export type ThumbnailObservation = z.infer<typeof thumbnailObservationSchema>;

export interface YouTubeMarketSnapshot {
  capturedAt: string;
  query: string;
  videoCount: number;
  channelCount: number;
  medianViews: number;
  medianViewsPerSubscriber: number;
  outlierCount: number;
  smallChannelCount: number;
  formatCounts: Record<string, number>;
}

export interface MarketIntelligenceInput {
  query: string;
  videos: YouTubeVideoSnapshot[];
  channels: YouTubeChannelSnapshot[];
  comments?: YouTubeComment[];
  previousSnapshot?: YouTubeMarketSnapshot;
  thumbnailObservations?: ThumbnailObservation[];
  capturedAt?: string;
}

const median = (values: number[]): number => {
  const clean = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!clean.length) return 0;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 ? clean[mid]! : (clean[mid - 1]! + clean[mid]!) / 2;
};
const average = (values: number[]): number => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const round = (value: number, places = 2): number => Number(value.toFixed(places));
const cleanText = (value: string): string => value.toLowerCase().replace(/https?:\/\/\S+/g, ' ').replace(/[^a-z0-9\s']/g, ' ').replace(/\s+/g, ' ').trim();
const medianBy = (items: YouTubeVideoSnapshot[], selector: (video: YouTubeVideoSnapshot) => number): number => median(items.map(selector).filter(v => v > 0));

function titleFormat(title: string): string {
  const t = cleanText(title);
  if (/\b(how to|how i|how we)\b/.test(t)) return 'How-to / process';
  if (/\b(why|what happens|what if)\b/.test(t)) return 'Why / what-if explanation';
  if (/\b(top|best|worst|ways|tips|things|mistakes)\b/.test(t)) return 'Ranked list / advice';
  if (/\b(i tried|we tried|testing|experiment|challenge|for 30 days|for a week)\b/.test(t)) return 'Experiment / challenge';
  if (/\b(versus|vs|compared|comparison)\b/.test(t)) return 'Comparison';
  if (/\b(secret|truth|exposed|nobody|hidden|shocking)\b/.test(t)) return 'Curiosity / reveal';
  if (/\b(from .* to|before and after|transformation|journey)\b/.test(t)) return 'Transformation / journey';
  if (/\b(react|reaction|responds)\b/.test(t)) return 'Reaction';
  if (/\b(documentary|story|history|explained)\b/.test(t)) return 'Story / documentary';
  return 'Other / mixed';
}
function titleTemplate(title: string): string {
  return title.replace(/\b(202[0-9]|19[0-9]{2})\b/g, '[year]')
    .replace(/\b\d+(?:[.,]\d+)?\b/g, '[number]')
    .replace(/\s+/g, ' ').trim();
}
function classifyComment(text: string): 'question' | 'objection' | 'request' | 'reaction' {
  const t = cleanText(text);
  if (/\?$/.test(text.trim()) || /\b(how|what|why|where|when|which|who|can someone|does anyone)\b/.test(t)) return 'question';
  if (/\b(but|however|wrong|fake|misleading|disagree|not true|doesnt work|doesn't work|problem|issue)\b/.test(t)) return 'objection';
  if (/\b(please|can you|make a|do a|cover|show us|next video|tutorial|part 2|would love)\b/.test(t)) return 'request';
  return 'reaction';
}
const spamPattern = /(buy followers|free crypto|whatsapp me|telegram me|dm me for|earn \$[0-9]+|promo code|check my channel|subscribe to my channel)/i;
const themeRules: Array<{ name: string; pattern: RegExp }> = [
  { name: 'Cost and affordability', pattern: /\b(price|cost|expensive|cheap|budget|afford|money)\b/ },
  { name: 'Trust and proof', pattern: /\b(proof|source|evidence|real|fake|scam|trust|verify)\b/ },
  { name: 'Beginner guidance', pattern: /\b(beginner|start|starting|basics|explain|learn|tutorial)\b/ },
  { name: 'Missing detail', pattern: /\b(detail|step|example|specific|show|demonstrat|breakdown)\b/ },
  { name: 'Tools and resources', pattern: /\b(tool|software|app|website|resource|link|template)\b/ },
  { name: 'Time and difficulty', pattern: /\b(time|hours|days|easy|hard|difficult|effort)\b/ },
  { name: 'Results and outcomes', pattern: /\b(result|result|work|success|fail|income|revenue|views|growth)\b/ },
];

export function analyzeOutliers(videos: YouTubeVideoSnapshot[], channels: YouTubeChannelSnapshot[]) {
  const channelById = new Map(channels.map(c => [c.channelId, c]));
  const grouped = new Map<string, YouTubeVideoSnapshot[]>();
  for (const video of videos) grouped.set(video.channelId, [...(grouped.get(video.channelId) ?? []), video]);
  return videos.map(video => {
    const peers = grouped.get(video.channelId) ?? [];
    const baseline = medianBy(peers, v => v.viewCount ?? 0);
    const mean = average(peers.map(v => v.viewCount ?? 0).filter(v => v > 0));
    const averageRatio = mean > 0 ? (video.viewCount ?? 0) / mean : 0;
    const ratio = baseline > 0 ? (video.viewCount ?? 0) / baseline : 0;
    const channel = channelById.get(video.channelId);
    return {
      videoId: video.videoId, title: video.title, channelId: video.channelId, channelTitle: video.channelTitle,
      url: video.url, thumbnailUrl: video.thumbnailUrl, views: video.viewCount ?? 0,
      channelMedianViews: Math.round(baseline), channelAverageViews: Math.round(mean),
      outlierRatio: round(averageRatio), outlierRatioToMedian: round(ratio), isOutlier: peers.length >= 3 && ratio >= 2,
      baselineSampleSize: peers.length, subscribers: channel?.subscriberCount ?? null,
      evidenceNote: peers.length < 3 ? 'Insufficient channel sample for a reliable outlier label.' : 'Outlier ratio compares this video with sampled channel average views. Median views are also reported as a robust reference.',
    };
  }).sort((a, b) => b.outlierRatio - a.outlierRatio);
}

export function analyzeSmallChannels(videos: YouTubeVideoSnapshot[], channels: YouTubeChannelSnapshot[]) {
  const byChannel = new Map<string, YouTubeVideoSnapshot[]>();
  for (const v of videos) byChannel.set(v.channelId, [...(byChannel.get(v.channelId) ?? []), v]);
  const rows = channels.filter(c => (c.subscriberCount ?? Infinity) < 10_000).map(channel => {
    const own = byChannel.get(channel.channelId) ?? [];
    const views = own.map(v => v.viewCount ?? 0).filter(v => v > 0);
    const ratio = channel.subscriberCount && channel.subscriberCount > 0 ? median(views) / channel.subscriberCount : 0;
    return { channelId: channel.channelId, channel: channel.title, url: channel.url, subscribers: channel.subscriberCount ?? 0, videoCount: own.length, medianViews: Math.round(median(views)), viewsPerSubscriber: round(ratio), outlierVideos: own.filter(v => v.viewCount && median(views) > 0 && v.viewCount / median(views) >= 2).length, sampleAdequate: own.length >= 3 };
  }).filter(c => c.videoCount > 0).sort((a, b) => b.viewsPerSubscriber - a.viewsPerSubscriber);
  const benchmark = median(rows.map(r => r.viewsPerSubscriber));
  return { thresholdSubscribers: 10_000, sampleCount: rows.length, benchmarkViewsPerSubscriber: round(benchmark), channels: rows.map(r => ({ ...r, aboveSmallChannelMedian: r.viewsPerSubscriber > benchmark })) };
}

export function reverseEngineerCompetitors(videos: YouTubeVideoSnapshot[], channels: YouTubeChannelSnapshot[]) {
  const outliers = analyzeOutliers(videos, channels);
  const outlierIds = new Set(outliers.filter(v => v.isOutlier).map(v => v.videoId));
  const groups = new Map<string, YouTubeVideoSnapshot[]>();
  for (const video of videos) {
    const key = titleFormat(video.title);
    groups.set(key, [...(groups.get(key) ?? []), video]);
  }
  const formats = [...groups.entries()].map(([format, rows]) => {
    const views = rows.map(v => v.viewCount ?? 0).filter(v => v > 0);
    const templates = new Map<string, number>();
    for (const v of rows) templates.set(titleTemplate(v.title), (templates.get(titleTemplate(v.title)) ?? 0) + 1);
    return { format, videoCount: rows.length, channelCount: new Set(rows.map(v => v.channelId)).size, medianViews: Math.round(median(views)), outlierCount: rows.filter(v => outlierIds.has(v.videoId)).length, outlierRate: round(rows.length ? rows.filter(v => outlierIds.has(v.videoId)).length / rows.length : 0), titleTemplates: [...templates.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([template,count])=>({template,count})), examples: rows.slice().sort((a,b)=>(b.viewCount??0)-(a.viewCount??0)).slice(0,5).map(v=>({videoId:v.videoId,title:v.title,url:v.url,thumbnailUrl:v.thumbnailUrl,views:v.viewCount??0})) };
  }).sort((a,b)=>b.outlierRate-a.outlierRate || b.medianViews-a.medianViews);
  return { sampleVideos: videos.length, competitorChannels: new Set(videos.map(v=>v.channelId)).size, formats, strongestVideos: outliers.slice(0,10) };
}

export function mineAudienceComments(commentsInput: YouTubeComment[], videos: YouTubeVideoSnapshot[], channels: YouTubeChannelSnapshot[]) {
  const videoById = new Map(videos.map(v => [v.videoId, v]));
  const channelById = new Map(channels.map(c => [c.channelId, c]));
  const seen = new Set<string>();
  const comments = commentsInput.map(c => youtubeCommentSchema.parse(c)).filter(c => {
    const key = c.videoId + ':' + cleanText(c.text);
    if (!key || spamPattern.test(c.text) || seen.has(key)) return false;
    seen.add(key);
    const video = videoById.get(c.videoId);
    if (!video) return false;
    const owner = channelById.get(video.channelId);
    return !owner || !c.authorChannelId || c.authorChannelId !== owner.channelId;
  }).map(c => ({ ...c, type: classifyComment(c.text), theme: themeRules.find(r => r.pattern.test(cleanText(c.text)))?.name ?? 'General feedback' }));
  const grouped = new Map<string, typeof comments>();
  for (const c of comments) grouped.set(c.theme, [...(grouped.get(c.theme) ?? []), c]);
  const themes = [...grouped.entries()].map(([theme, rows]) => {
    const videosInTheme = new Set(rows.map(r => r.videoId));
    const examples = rows.slice().sort((a,b)=>b.likeCount-a.likeCount).slice(0,3).map(c=>({ text:c.text, likes:c.likeCount, videoId:c.videoId, videoTitle:videoById.get(c.videoId)?.title ?? '', videoUrl:videoById.get(c.videoId)?.url ?? '' }));
    return { theme, commentCount: rows.length, videoCount: videosInTheme.size, totalLikes: rows.reduce((sum,c)=>sum+c.likeCount,0), types: { questions: rows.filter(c=>c.type==='question').length, objections: rows.filter(c=>c.type==='objection').length, requests: rows.filter(c=>c.type==='request').length }, examples, qualifiesAsRecurringTheme: videosInTheme.size >= 3 };
  }).sort((a,b)=>b.totalLikes-a.totalLikes);
  const topEvidence = (type: 'question' | 'objection' | 'request') => comments
    .filter(c => c.type === type)
    .sort((a,b) => b.likeCount - a.likeCount)
    .slice(0,10)
    .map(c => ({ text:c.text, likes:c.likeCount, videoId:c.videoId, videoTitle:videoById.get(c.videoId)?.title ?? '', videoUrl:videoById.get(c.videoId)?.url ?? '' }));
  return {
    sampledComments: comments.length,
    themes: themes.filter(t=>t.qualifiesAsRecurringTheme),
    oneVideoReactions: themes.filter(t=>!t.qualifiesAsRecurringTheme),
    topRequests: topEvidence('request'),
    topQuestions: topEvidence('question'),
    topObjections: topEvidence('objection'),
  };
}

export function analyzeTitleFormulas(videos: YouTubeVideoSnapshot[], outlierIds?: string[]) {
  const winners = new Set(outlierIds ?? []);
  const sample = videos.filter(v => !winners.size || winners.has(v.videoId));
  const groups = new Map<string, YouTubeVideoSnapshot[]>();
  for (const video of sample) {
    const key = titleFormat(video.title) + ' :: ' + titleTemplate(video.title);
    groups.set(key, [...(groups.get(key) ?? []), video]);
  }
  return [...groups.entries()].map(([key, rows]) => ({ formula: key.split(' :: ')[0], template: key.split(' :: ')[1], evidenceCount: rows.length, medianViews: Math.round(median(rows.map(v=>v.viewCount??0))), examples: rows.slice().sort((a,b)=>(b.viewCount??0)-(a.viewCount??0)).slice(0,3).map(v=>({title:v.title,url:v.url,views:v.viewCount??0,videoId:v.videoId})) })).sort((a,b)=>b.medianViews-a.medianViews).slice(0,20);
}

export function analyzeThumbnailResearch(videos: YouTubeVideoSnapshot[], outlierIds: string[], observationsInput: ThumbnailObservation[] = []) {
  const observations = observationsInput.map(o => thumbnailObservationSchema.parse(o));
  const winners = new Set(outlierIds);
  const candidates = videos.filter(v => winners.has(v.videoId) || outlierIds.length === 0).sort((a,b)=>(b.viewCount??0)-(a.viewCount??0)).slice(0,30).map(v => ({ videoId:v.videoId,title:v.title,url:v.url,thumbnailUrl:v.thumbnailUrl??null,views:v.viewCount??0,isOutlier:winners.has(v.videoId) }));
  const groups = new Map<string, ThumbnailObservation[]>();
  for (const o of observations) groups.set(o.composition, [...(groups.get(o.composition)??[]),o]);
  const patterns = [...groups.entries()].map(([composition, rows]) => ({ composition, count:rows.length, outlierCount:rows.filter(o=>winners.has(o.videoId)).length, faceShare:round(rows.filter(o=>o.facePresent===true).length/rows.length), averageTextWords:round(average(rows.map(o=>o.textWords??0))) })).sort((a,b)=>b.outlierCount-a.outlierCount);
  return { candidateCount:candidates.length, candidates, observedPatterns:patterns, visualInspectionRequired:observations.length===0, note:observations.length===0 ? 'Thumbnail URLs are supplied for direct visual inspection. No composition claims are made until images are visually labelled.' : 'Patterns summarize supplied visual observations and are correlational, not proof of click-through causation.' };
}

export function detectSponsorEvidence(videos: YouTubeVideoSnapshot[], sponsorResearch: Array<{title:string;url:string;snippet?:string}> = []) {
  const brands = new Map<string, {brand:string;mentions:number;channels:Set<string>;videoExamples:Array<{title:string;url:string}>;evidenceUrls:Set<string>}>();
  const stop = new Set(['youtube','google','amazon','instagram','tiktok','facebook','twitter','x','discord','patreon','spotify','apple','linkedin','paypal']);
  for (const video of videos) {
    const urls = video.description.match(/https?:\/\/[^\s)]+/g) ?? [];
    for (const url of urls) {
      let host = '';
      try { host = new URL(url).hostname.replace(/^www\./,'').split('.')[0]?.toLowerCase() ?? ''; } catch { continue; }
      if (!host || stop.has(host) || host.length < 3) continue;
      const brand = host.charAt(0).toUpperCase()+host.slice(1);
      const entry = brands.get(host) ?? {brand,mentions:0,channels:new Set<string>(),videoExamples:[],evidenceUrls:new Set<string>()};
      entry.mentions++; entry.channels.add(video.channelId); entry.evidenceUrls.add(url);
      if (entry.videoExamples.length<3) entry.videoExamples.push({title:video.title,url:video.url});
      brands.set(host,entry);
    }
  }
  const observed = [...brands.values()].map(b=>({brand:b.brand,descriptionMentions:b.mentions,channelCount:b.channels.size,videoExamples:b.videoExamples,evidenceUrls:[...b.evidenceUrls].slice(0,5),evidenceType:'description_link',confidence:'observed_link_not_verified_sponsorship'})).sort((a,b)=>b.channelCount-a.channelCount || b.descriptionMentions-a.descriptionMentions);
  const leads = sponsorResearch.map(s=>({brandOrLead:s.title,url:s.url,snippet:s.snippet??'',evidenceType:'web_research_lead',confidence:'unverified_lead'}));
  return { observedBrandLinks:observed, sponsorResearchLeads:leads, limitation:'A link in a description is not proof of a paid sponsorship. Verify sponsor reads or explicit disclosure before pitching.' };
}

function durationSeconds(duration?: string): number {
  const match = duration?.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return 0;
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
}

function scoreRevenueLayers(videos: YouTubeVideoSnapshot[], sponsorEvidence: ReturnType<typeof detectSponsorEvidence>) {
  const descriptions = videos.map(v=>v.description.toLowerCase()).join('\n');
  const links = (descriptions.match(/https?:\/\/[^\s)]+/g) ?? []);
  const sponsorMentions = sponsorEvidence.observedBrandLinks.length;
  const longFormShare = videos.length ? videos.filter(v=>durationSeconds(v.duration)>=480).length/videos.length : 0;
  const layers = [
    {layer:'Sponsors',score:sponsorMentions>=3?100:sponsorMentions>0?50:0,evidence:sponsorMentions+' distinct external brands linked in sampled descriptions. Sponsorship is unverified.'},
    {layer:'Affiliate offers',score:/\b(affiliate|discount code|use my code|partner link)\b/.test(descriptions)?100:links.length>0?50:0,evidence:links.length+' external links observed. Affiliate status needs confirmation.'},
    {layer:'Audience capture',score:/\b(newsletter|join my|community|discord|email list|free guide)\b/.test(descriptions)?100:0,evidence:'Description text checked for newsletter, community and free-resource invitations.'},
    {layer:'Own products and services',score:/\b(course|coaching|consulting|my product|shop now|buy my|work with me)\b/.test(descriptions)?100:0,evidence:'Description text checked for products, courses and services.'},
    {layer:'Long-form ad suitability',score:longFormShare>=0.7?100:longFormShare>0?50:0,evidence:'Share of sampled videos at least eight minutes long. Monetization eligibility and RPM are not visible in public data.'},
  ];
  const weight = (layer: string) => layer === 'Long-form ad suitability' ? 0.5 : 1;
  const weighted = layers.reduce((sum,l)=>sum+l.score*weight(l.layer),0)/(layers.reduce((sum,l)=>sum+weight(l.layer),0)||1);
  return { score:Math.round(weighted), layers };
}

export function scoreRevenueOpportunities(videos: YouTubeVideoSnapshot[], channels: YouTubeChannelSnapshot[], sponsorEvidence: ReturnType<typeof detectSponsorEvidence>) {
  const overall = scoreRevenueLayers(videos,sponsorEvidence);
  const channelComparisons = channels.map(channel => {
    const channelVideos = videos.filter(video=>video.channelId===channel.channelId);
    const channelSponsorEvidence = detectSponsorEvidence(channelVideos);
    return {
      channelId:channel.channelId, channel:channel.title, subscribers:channel.subscriberCount??null,
      videoCount:channelVideos.length, ...scoreRevenueLayers(channelVideos,channelSponsorEvidence),
    };
  }).sort((a,b)=>b.score-a.score);
  return {
    ...overall, channelComparisons,
    channelSubscribers:channels.map(c=>({channelId:c.channelId,channel:c.title,subscribers:c.subscriberCount??null})),
    caveat:'Scores compare visible public signals only, not actual revenue, CPM, RPM, ad status or private YouTube Analytics. Sponsor links are not proof of paid sponsorship.',
  };
}

export function buildTitleRecommendations(videos: YouTubeVideoSnapshot[], outlierIds: string[], query: string) {
  return analyzeTitleFormulas(videos, outlierIds).slice(0, 10).map((formula, index) => ({
    rank: index + 1,
    format: formula.formula,
    reusableTemplate: formula.template
      .replace(/\\[number\\]/g, '[specific number, only if verified]')
      .replace(/\\[year\\]/g, '[relevant year, only if useful]'),
    evidenceCount: formula.evidenceCount,
    sampleMedianViews: formula.medianViews,
    examples: formula.examples,
    adaptationGuidance: 'Adapt this observed structure to the topic "' + query + '". Keep the factual promise specific and supportable. Do not copy a competitor title verbatim or invent results.',
  }));
}

export function buildAudienceContentOpportunities(audience: ReturnType<typeof mineAudienceComments>) {
  const rows = [
    ...audience.topRequests.map(item => ({ ...item, signalType: 'viewer_request' as const })),
    ...audience.topQuestions.map(item => ({ ...item, signalType: 'viewer_question' as const })),
    ...audience.topObjections.map(item => ({ ...item, signalType: 'viewer_objection' as const })),
  ];
  const seen = new Set<string>();
  return rows.filter(item => {
    const key = item.text.toLowerCase().replace(/\\s+/g, ' ').trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a,b) => b.likes - a.likes).slice(0, 20).map((item, index) => ({
    priority: index + 1,
    signalType: item.signalType,
    audienceNeed: item.text,
    likes: item.likes,
    sourceVideo: { videoId: item.videoId, title: item.videoTitle, url: item.videoUrl },
    recommendedAction: item.signalType === 'viewer_objection'
      ? 'Address this objection directly with evidence and a clear explanation.'
      : item.signalType === 'viewer_question'
        ? 'Build a focused video that answers this question with practical examples.'
        : 'Use this request as a candidate topic and verify demand across more videos.',
  }));
}

export function buildMarketSnapshot(input: MarketIntelligenceInput): YouTubeMarketSnapshot {
  const outliers = analyzeOutliers(input.videos,input.channels);
  const small = analyzeSmallChannels(input.videos,input.channels);
  const formats = reverseEngineerCompetitors(input.videos,input.channels).formats;
  return {
    capturedAt:input.capturedAt??new Date().toISOString(), query:input.query, videoCount:input.videos.length,
    channelCount:new Set(input.videos.map(v=>v.channelId)).size,
    medianViews:Math.round(median(input.videos.map(v=>v.viewCount??0))),
    medianViewsPerSubscriber:round(median(input.videos.map(v=>{const c=input.channels.find(ch=>ch.channelId===v.channelId);return c?.subscriberCount ? (v.viewCount??0)/c.subscriberCount : 0;}))),
    outlierCount:outliers.filter(v=>v.isOutlier).length, smallChannelCount:small.sampleCount,
    formatCounts:Object.fromEntries(formats.map(f=>[f.format,f.videoCount])),
  };
}

export function compareMarketSnapshots(current: YouTubeMarketSnapshot, previous?: YouTubeMarketSnapshot) {
  if (!previous) return { baseline:true, message:'This is the first stored snapshot. A later run is needed to measure change.', current };
  const delta = (now:number,before:number) => ({absolute:round(now-before),percent:before>0?round((now-before)/before*100):null});
  const keys = new Set([...Object.keys(current.formatCounts),...Object.keys(previous.formatCounts)]);
  const formatChanges = [...keys].map(format=>({format,previous:previous.formatCounts[format]??0,current:current.formatCounts[format]??0,change:(current.formatCounts[format]??0)-(previous.formatCounts[format]??0)})).sort((a,b)=>Math.abs(b.change)-Math.abs(a.change));
  const medianViews = delta(current.medianViews,previous.medianViews);
  const outlierCount = delta(current.outlierCount,previous.outlierCount);
  const signals: Array<{ signal: string; direction: 'up' | 'down'; strength: 'watch' | 'notable'; detail: string }> = [];
  if (medianViews.percent !== null && Math.abs(medianViews.percent) >= 25) {
    signals.push({ signal: 'sample_median_views', direction: medianViews.percent > 0 ? 'up' : 'down', strength: Math.abs(medianViews.percent) >= 50 ? 'notable' : 'watch', detail: 'Sample median views changed by ' + medianViews.percent + '% between comparable snapshots.' });
  }
  if (Math.abs(outlierCount.absolute) >= 2) {
    signals.push({ signal: 'outlier_count', direction: outlierCount.absolute > 0 ? 'up' : 'down', strength: 'notable', detail: 'The number of sampled outlier videos changed by ' + outlierCount.absolute + '.' });
  }
  for (const change of formatChanges.filter(item => Math.abs(item.change) >= 2).slice(0,5)) {
    signals.push({ signal: 'title_format:' + change.format, direction: change.change > 0 ? 'up' : 'down', strength: 'watch', detail: 'Videos matching this title format changed by ' + change.change + ' in the sample.' });
  }
  return { baseline:false, previousCapturedAt:previous.capturedAt, currentCapturedAt:current.capturedAt, medianViews, medianViewsPerSubscriber:delta(current.medianViewsPerSubscriber,previous.medianViewsPerSubscriber), outlierCount, formatChanges, signals };
}

export function buildYoutubeMarketIntelligence(input: MarketIntelligenceInput) {
  const outliers = analyzeOutliers(input.videos,input.channels);
  const outlierIds = outliers.filter(v=>v.isOutlier).map(v=>v.videoId);
  const snapshot = buildMarketSnapshot(input);
  const audienceCommentMining = mineAudienceComments(input.comments??[],input.videos,input.channels);
  return {
    query:input.query,
    sample:{videos:input.videos.length,channels:new Set(input.videos.map(v=>v.channelId)).size,comments:(input.comments??[]).length},
    outliers:outliers.slice(0,20),
    smallChannelDiscovery:analyzeSmallChannels(input.videos,input.channels),
    competitorReverseEngineering:reverseEngineerCompetitors(input.videos,input.channels),
    audienceCommentMining,
    contentOpportunities:buildAudienceContentOpportunities(audienceCommentMining),
    trendMonitoring:compareMarketSnapshots(snapshot,input.previousSnapshot),
    titleFormulas:analyzeTitleFormulas(input.videos,outlierIds),
    titleRecommendations:buildTitleRecommendations(input.videos,outlierIds,input.query),
    thumbnailResearch:analyzeThumbnailResearch(input.videos,outlierIds,input.thumbnailObservations),
    snapshot,
    limitations:[
      'Public competitor data does not expose private impressions, click-through rate, retention or audience demographics.',
      'Outlier ratios use sampled channel median views. Fewer than three videos is insufficient for a reliable label.',
      'Trend direction requires at least two snapshots collected with comparable query and filters.',
      'Thumbnail composition patterns require actual visual inspection or structured visual observations. No composition claims are inferred from URLs alone.',
    ],
  };
}
