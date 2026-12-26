import { artManifest } from './manifest';
import type { ArtKey } from './manifest';

export type { ArtKey } from './manifest';
export { ART_CONTENT_CROP, HERO_WALK_FRAMES, artManifest } from './manifest';

/** Loaded HTMLImageElements, keyed by the same manifest keys the renderer draws with. */
export type ArtLibrary = { readonly [K in ArtKey]: HTMLImageElement };

/** Number of pictures the manifest promises to the renderer. */
export const ART_ASSET_COUNT = Object.keys(artManifest).length;

let library: ArtLibrary | null = null;
let pending: Promise<ArtLibrary> | null = null;

/**
 * Loads every manifest picture once and keeps the decoded elements in memory.
 * Repeated calls share the same in-flight or resolved promise. A failed load
 * rejects with the key and URL of the first missing picture and clears the
 * pending handle so a later gesture can retry.
 */
export function preloadArt(): Promise<ArtLibrary> {
  if (library !== null) {
    return Promise.resolve(library);
  }
  if (pending !== null) {
    return pending;
  }
  const entries = Object.entries(artManifest) as [ArtKey, string][];
  const loads = entries.map(
    ([key, url]) =>
      new Promise<readonly [ArtKey, HTMLImageElement]>((resolve, reject) => {
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => resolve([key, image]);
        image.onerror = () => reject(new Error(`Art asset failed to load: ${key} (${url})`));
        image.src = url;
      }),
  );
  pending = Promise.all(loads)
    .then((pairs) => {
      const loaded = {} as Record<ArtKey, HTMLImageElement>;
      for (const [key, image] of pairs) {
        loaded[key] = image;
      }
      library = loaded as ArtLibrary;
      return library;
    })
    .catch((error: unknown) => {
      pending = null;
      throw error instanceof Error ? error : new Error(String(error));
    });
  return pending;
}

/**
 * Synchronous access for the renderer. The host only draws after preloadArt()
 * has resolved; calling this earlier is a programming error, not a blank frame.
 */
export function getArt(): ArtLibrary {
  if (library === null) {
    throw new Error('Art library is not loaded yet; await preloadArt() before drawing.');
  }
  return library;
}
