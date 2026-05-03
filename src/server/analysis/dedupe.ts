import type { RawCandidate } from '../../shared/types.js';

export interface CandidateGroup {
  key: string;
  title: string;
  items: RawCandidate[];
}

const trackingParams = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'ref',
  'fbclid',
  'gclid',
]);

export function canonicalizeUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  url.hash = '';

  if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.slice(0, -1);
  }

  for (const param of Array.from(url.searchParams.keys())) {
    if (trackingParams.has(param.toLowerCase())) {
      url.searchParams.delete(param);
    }
  }

  url.searchParams.sort();
  return url.toString();
}

function titleFingerprint(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ')
    .split(' ')
    .filter((part) => part.length > 2)
    .slice(0, 8)
    .join(' ');
}

export function groupCandidates(candidates: RawCandidate[]): CandidateGroup[] {
  const groups = new Map<string, CandidateGroup>();

  for (const candidate of candidates) {
    let urlKey: string;
    try {
      urlKey = canonicalizeUrl(candidate.url);
    } catch {
      urlKey = candidate.url.trim().toLowerCase();
    }

    const key = `${candidate.topicId ?? 'global'}:${urlKey}:${titleFingerprint(candidate.title)}`;
    const existing = groups.get(key);

    if (existing) {
      existing.items.push(candidate);
      continue;
    }

    groups.set(key, {
      key,
      title: candidate.title,
      items: [candidate],
    });
  }

  return Array.from(groups.values());
}
