declare module 'yt-search' {
  export interface YTSearchAuthor {
    name?: string;
    url?: string;
  }

  export interface YTSearchVideo {
    videoId?: string;
    title?: string;
    author?: YTSearchAuthor;
    timestamp?: string;
    seconds?: number;
    thumbnail?: string;
    image?: string;
    description?: string;
    url?: string;
    views?: number;
  }

  export interface YTSearchResponse {
    videos?: YTSearchVideo[];
  }

  export default function yts(query: string): Promise<YTSearchResponse>;
}
