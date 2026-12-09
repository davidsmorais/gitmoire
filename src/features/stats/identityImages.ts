import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { seededWizardAvatar } from 'dark-magic-avatars';
import { WizardAvatar } from '@/features/agents/wizard/WizardAvatar';
import { forgeAvatarFor } from '@/features/forge/avatars';

const PHOTO_TIMEOUT_MS = 2500;
const WIZARD_SIZE = 160;
const PHOTO_SIZE = 160;

const cache = new Map<string, Promise<CanvasImageSource>>();

const normalize = (email: string): string => email.trim().toLowerCase();

const loadImage = (url: string, timeoutMs: number, anonymous: boolean): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    const image = new Image();
    let done = false;
    const finish = (value: HTMLImageElement | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    if (anonymous) image.crossOrigin = 'anonymous';
    image.onload = () => finish(image.naturalWidth > 0 ? image : null);
    image.onerror = () => finish(null);
    image.src = url;
  });

export const wizardMarkup = (seed: string): string =>
  renderToStaticMarkup(createElement(WizardAvatar, { avatar: seededWizardAvatar(seed), size: WIZARD_SIZE, title: '' }));

export const wizardImage = async (seed: string): Promise<CanvasImageSource> => {
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(wizardMarkup(seed))}`;
  const image = await loadImage(url, 4000, false);
  if (!image) throw new Error('Could not draw the wizard avatar');
  return image;
};

const emailHash = async (email: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
};

export const photoCandidates = async (email: string, oid?: string): Promise<string[]> => {
  const urls: string[] = [];
  const forge = oid ? forgeAvatarFor(email, oid) : null;
  if (forge) {
    const resolved = await forge.catch(() => null);
    if (resolved) urls.push(resolved);
  }
  try {
    urls.push(`https://www.gravatar.com/avatar/${await emailHash(email)}?s=${PHOTO_SIZE}&d=404`);
  } catch {
    return urls;
  }
  return urls;
};

const loadPhoto = async (email: string, oid?: string): Promise<HTMLImageElement | null> => {
  for (const url of await photoCandidates(email, oid)) {
    const image = await loadImage(url, PHOTO_TIMEOUT_MS, true);
    if (image) return image;
  }
  return null;
};

export const loadIdentityImage = (email: string, name: string, oid?: string): Promise<CanvasImageSource> => {
  const key = normalize(email) || `name:${name.trim().toLowerCase()}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const promise = (async () => {
    const wizard = wizardImage(normalize(email) || name || 'wizard');
    const photo = normalize(email) ? await loadPhoto(normalize(email), oid).catch(() => null) : null;
    return photo ?? wizard;
  })();
  cache.set(key, promise);
  promise.catch(() => cache.delete(key));
  return promise;
};

export const loadAvatarMap = async (
  people: readonly { email: string; name?: string; oid?: string }[],
): Promise<Record<string, CanvasImageSource>> => {
  const unique = new Map<string, { email: string; name: string; oid?: string }>();
  for (const person of people) {
    const key = normalize(person.email);
    if (key && !unique.has(key)) unique.set(key, { email: key, name: person.name ?? key, oid: person.oid });
  }
  const entries = await Promise.all(
    [...unique.values()].map(async (person) => {
      try {
        return [person.email, await loadIdentityImage(person.email, person.name, person.oid)] as const;
      } catch {
        return null;
      }
    }),
  );
  return Object.fromEntries(entries.filter((entry): entry is readonly [string, CanvasImageSource] => entry !== null));
};

export const resetIdentityImageCache = (): void => cache.clear();
