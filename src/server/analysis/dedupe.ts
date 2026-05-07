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

const titleStopWords = new Set([
  'the',
  'for',
  'and',
  'with',
  'from',
  'into',
  'about',
  'this',
  'that',
  'new',
]);

export function canonicalizeUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  url.hash = '';

  if (url.protocol === 'http:' || url.protocol === 'https:') {
    url.protocol = 'https:';
  }

  if (url.hostname.startsWith('m.')) {
    url.hostname = url.hostname.slice(2);
  } else if (url.hostname.startsWith('mobile.')) {
    url.hostname = url.hostname.slice(7);
  }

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
    .filter((part) => part.length > 2 && !titleStopWords.has(part))
    .slice(0, 8)
    .join(' ');
}

function claimKey(candidate: RawCandidate): string | undefined {
  const rawClaimKey = candidate.rawJson.claimKey;
  if (typeof rawClaimKey !== 'string') {
    return undefined;
  }

  const normalized = rawClaimKey
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5:_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return normalized ? `${candidate.topicId ?? 'global'}:claim:${normalized}` : undefined;
}

export function candidateDedupeKey(candidate: RawCandidate): string {
  const topicPrefix = candidate.topicId ?? 'global';

  if (candidate.dedupeKey?.trim()) {
    return `${topicPrefix}:url:${candidate.dedupeKey.trim()}`;
  }

  try {
    return `${topicPrefix}:url:${canonicalizeUrl(candidate.url)}`;
  } catch {
    if (candidate.externalId?.trim()) {
      return `${topicPrefix}:native:${candidate.platform ?? 'unknown'}:${candidate.externalId.trim()}`;
    }

    return `${topicPrefix}:title:${titleFingerprint(candidate.title)}`;
  }
}

export function groupCandidates(candidates: RawCandidate[]): CandidateGroup[] {
  const groups = new Map<string, CandidateGroup>();
  const titleIndex = new Map<string, string>();

  for (const candidate of candidates) {
    const topicPrefix = candidate.topicId ?? 'global';
    const title = titleFingerprint(candidate.title);
    const titleKey = title ? `${topicPrefix}:title:${title}` : undefined;
    const key =
      claimKey(candidate) ??
      (titleKey ? titleIndex.get(titleKey) : undefined) ?? candidateDedupeKey(candidate);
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
    if (titleKey) {
      titleIndex.set(titleKey, key);
    }
  }

  return Array.from(groups.values());
}
