import { Image } from 'react-native';

const prefetched = new Set<string>();

/** Decode remote images before they hit the screen. Failures can be retried. */
export function prefetchRemoteImages(urls: Array<string | null | undefined>): void {
  for (const url of urls) {
    if (!url || !/^https?:\/\//i.test(url) || prefetched.has(url)) continue;
    prefetched.add(url);
    Image.prefetch(url).catch(() => {
      prefetched.delete(url);
    });
  }
}
