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

const claimSubjects: Array<[string, RegExp]> = [
  ['openai', /\bopenai\b/i],
  ['anthropic', /\banthropic\b|\bclaude\b/i],
  ['google-deepmind', /\bgoogle\s+deepmind\b|\bdeepmind\b|\bgemini\b/i],
  ['huggingface', /\bhugging\s*face\b|\bhuggingface\b/i],
  ['mistral', /\bmistral\b/i],
  ['deepseek', /\bdeepseek\b/i],
  ['meta-ai', /\bmeta\s+ai\b|\bai\s+at\s+meta\b|\bllama\b/i],
  ['xai', /\bxai\b|\bx\.ai\b|\bgrok\b/i],
  ['github', /\bgithub\b|\bcopilot\b/i],
  ['microsoft', /\bmicrosoft\b|\bazure\s+ai\b/i],
  ['cursor', /\bcursor\b/i],
];

const claimActions: Array<[string, RegExp]> = [
  ['release', /\breleas(?:e|es|ed|ing)\b|\blaunch(?:es|ed|ing)?\b|\bannounc(?:e|es|ed|ing)\b|\bintroduc(?:e|es|ed|ing)\b|\bship(?:s|ped|ping)?\b|发布|推出|上线|开源/i],
  ['benchmark', /\bbenchmark(?:s|ed|ing)?\b|评测|基准/i],
  ['paper', /\bpaper\b|\bresearch\b|\barxiv\b|论文|研究/i],
  ['funding', /\bfund(?:ing|raise|raised)\b|\binvest(?:ment|s)?\b|融资|投资/i],
  ['acquisition', /\bacquir(?:e|es|ed|ing)\b|\bmerg(?:e|es|ed|ing)\b|收购|并购/i],
  ['security', /\bsecurity\b|\bsafety\b|\bvulnerabilit(?:y|ies)\b|安全|漏洞|风控/i],
  ['partnership', /\bpartner(?:ship|s|ed)?\b|\bcollaborat(?:e|es|ed|ion)\b|合作/i],
];

const claimObjects: Array<[string, RegExp]> = [
  ['realtime-model', /\brealtime\b[\s\S]{0,40}\bmodel\b|\bmodel\b[\s\S]{0,40}\brealtime\b|实时[\s\S]{0,20}模型/i],
  ['coding-agent', /\bcoding\b[\s\S]{0,40}\bagent\b|\bagent\b[\s\S]{0,40}\bcoding\b|编程[\s\S]{0,20}智能体/i],
  ['model', /\bmodel\b|模型|大模型/i],
  ['api', /\bapi\b/i],
  ['agent', /\bagent\b|智能体/i],
  ['benchmark', /\bbenchmark\b|评测|基准/i],
  ['paper', /\bpaper\b|\barxiv\b|论文/i],
  ['security', /\bsecurity\b|\bsafety\b|\bvulnerabilit(?:y|ies)\b|安全|漏洞/i],
  ['funding', /\bfunding\b|\binvestment\b|融资/i],
  ['partnership', /\bpartnership\b|合作/i],
];

function explicitClaimKey(candidate: RawCandidate): string | undefined {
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

function firstMatch(value: string, matchers: Array<[string, RegExp]>): string | undefined {
  return matchers.find(([, pattern]) => pattern.test(value))?.[0];
}

function inferredClaimKey(candidate: RawCandidate): string | undefined {
  const value = `${candidate.title}\n${candidate.content}`;
  const subject = firstMatch(value, claimSubjects);
  const action = firstMatch(value, claimActions);
  const object = firstMatch(value, claimObjects);

  return subject && action && object
    ? `${candidate.topicId ?? 'global'}:claim:${subject}:${action}:${object}`
    : undefined;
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
  const claimIndex = new Map<string, string>();

  for (const candidate of candidates) {
    const topicPrefix = candidate.topicId ?? 'global';
    const title = titleFingerprint(candidate.title);
    const titleKey = title ? `${topicPrefix}:title:${title}` : undefined;
    const explicitKey = explicitClaimKey(candidate);
    const inferredKey = inferredClaimKey(candidate);
    const key =
      explicitKey ??
      (inferredKey ? claimIndex.get(inferredKey) : undefined) ??
      (titleKey ? titleIndex.get(titleKey) : undefined) ??
      candidateDedupeKey(candidate);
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
    if (inferredKey) {
      claimIndex.set(inferredKey, key);
    }
  }

  return Array.from(groups.values());
}
