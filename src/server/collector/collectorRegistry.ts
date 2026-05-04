import type { SourceCollectInput, SourceCollectResult, SourceCollector } from './sourceCollector.js';

export class UnsupportedSourcePlatformError extends Error {
  constructor(platform: string) {
    super(`Collector for platform "${platform}" is not enabled`);
  }
}

export function createCollectorRegistry(collectors: SourceCollector[]) {
  const byPlatform = new Map<string, SourceCollector>(collectors.map((collector) => [collector.platform, collector]));

  return {
    async collect(input: SourceCollectInput): Promise<SourceCollectResult> {
      const collector = byPlatform.get(input.source.platform);
      if (!collector) {
        throw new UnsupportedSourcePlatformError(input.source.platform);
      }
      return collector.collect(input);
    },
  };
}
