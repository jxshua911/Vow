export type GoalResourceType = 'youtube' | 'instagram' | 'image' | 'video' | 'podcast' | 'link';

/** Determine a goal resource's presentation type from its URL. */
export function inferGoalResourceType(value: string): GoalResourceType {
  const url = String(value || '').trim().toLowerCase();
  if (url.includes('youtube.com/') || url.includes('youtu.be/')) return 'youtube';
  if (url.includes('instagram.com/')) return 'instagram';
  if (
    url.includes('open.spotify.com/episode') ||
    url.includes('open.spotify.com/show') ||
    url.includes('podcasts.apple.com/') ||
    url.includes('podbean.com/') ||
    url.includes('pocketcasts.com/')
  ) return 'podcast';
  if (/\.(mp4|webm|mov|m4v)(\?.*)?$/.test(url)) return 'video';
  if (/\.(png|jpe?g|webp|gif)(\?.*)?$/.test(url)) return 'image';
  return 'link';
}
