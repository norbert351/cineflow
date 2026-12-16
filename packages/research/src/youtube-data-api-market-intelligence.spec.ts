import { describe, expect, it } from 'vitest';
import { YouTubeDataApi } from './youtube-data-api.js';

describe('YouTubeDataApi market research extensions', () => {
  it('returns thumbnail URLs with public video statistics', async () => {
    const api = new YouTubeDataApi({ apiKey:'test', fetcher: async () => new Response(JSON.stringify({ items:[{ id:'v1', snippet:{ title:'A title', channelId:'c1', channelTitle:'Channel', thumbnails:{ high:{url:'https://img.youtube.com/v1.jpg'} } }, statistics:{viewCount:'120'}, contentDetails:{duration:'PT9M'} }] }), {status:200}) });
    const [video] = await api.getVideos(['v1']);
    expect(video?.thumbnailUrl).toBe('https://img.youtube.com/v1.jpg');
    expect(video?.viewCount).toBe(120);
  });

  it('supports channel-scoped search and collects top-level public comments', async () => {
    const urls: string[] = [];
    const api = new YouTubeDataApi({ apiKey:'test', fetcher: async input => {
      urls.push(String(input));
      if(String(input).includes('/search?')) return new Response(JSON.stringify({items:[{id:{videoId:'v1'},snippet:{channelId:'c1'}}]}),{status:200});
      return new Response(JSON.stringify({items:[{id:'comment-1',snippet:{topLevelComment:{snippet:{textOriginal:'How did you do this?',likeCount:12,publishedAt:'2026-12-01T00:00:00Z',authorChannelId:{value:'viewer1'},authorDisplayName:'Viewer'}}}}]}),{status:200});
    }});
    const search = await api.searchVideos('test query',{channelId:'c1',order:'date'});
    const comments = await api.getComments(search.videoIds[0] ?? '');
    expect(urls[0]).toContain('channelId=c1');
    expect(comments.comments[0]?.text).toBe('How did you do this?');
    expect(comments.comments[0]?.likeCount).toBe(12);
    expect(api.quota().unitsUsed).toBe(101);
  });
});
