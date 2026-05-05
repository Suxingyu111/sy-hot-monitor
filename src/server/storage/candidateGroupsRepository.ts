import type { CandidateGroup } from '../analysis/dedupe.js';
import { scoreGroupHeat } from '../analysis/heatScore.js';
import { maxAcceptedAgeHours } from '../collector/freshness.js';
import type { RawCandidate } from '../../shared/types.js';
import type { AppDatabase } from './database.js';

export type CandidateGroupStatus = 'pending' | 'analyzed' | 'ignored' | 'merged';

export interface CandidateGroupRecord {
  groupKey: string;
  topicId?: string;
  title: string;
  status: CandidateGroupStatus;
  priorityScore: number;
  preAnalysisHeatScore: number;
  firstSeenAt: string;
  lastSeenAt: string;
  freshnessStatusCounts: Record<string, number>;
  sourcePlatforms: string[];
  sourceTypes: string[];
  authorityLevels: string[];
  keywordValues: string[];
  rawItemIds: string[];
  analysisAttempts: number;
  lastAnalysisError: string;
}

interface CandidateGroupRow {
  group_key: string;
  topic_id: string | null;
  title: string;
  status: CandidateGroupStatus;
  priority_score: number;
  pre_analysis_heat_score: number;
  first_seen_at: string;
  last_seen_at: string;
  freshness_status_counts: string;
  source_platforms: string;
  source_types: string;
  authority_levels: string;
  keyword_values: string;
  raw_item_ids: string;
  analysis_attempts: number;
  last_analysis_error: string;
}

function parseJsonObject(value: string): Record<string, number> {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? Object.fromEntries(
          Object.entries(parsed as Record<string, unknown>).filter(
            (entry): entry is [string, number] =>
              typeof entry[1] === 'number' && Number.isFinite(entry[1]),
          ),
        )
      : {};
  } catch {
    return {};
  }
}

function parseStringArray(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : [];
  } catch {
    return [];
  }
}

function mergeUnique(...arrays: string[][]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];

  for (const item of arrays.flat()) {
    if (seen.has(item)) {
      continue;
    }

    seen.add(item);
    merged.push(item);
  }

  return merged;
}

function freshnessStatusCounts(items: RawCandidate[]): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const item of items) {
    const status = item.freshnessStatus ?? 'unknown';
    counts[status] = (counts[status] ?? 0) + 1;
  }

  return counts;
}

function mergeCounts(
  left: Record<string, number>,
  right: Record<string, number>,
): Record<string, number> {
  const merged = { ...left };

  for (const [key, value] of Object.entries(right)) {
    merged[key] = (merged[key] ?? 0) + value;
  }

  return merged;
}

function keywordValues(items: RawCandidate[]): string[] {
  const values: string[] = [];

  for (const item of items) {
    const value = item.rawJson.keywordValue;
    if (typeof value === 'string' && value.trim()) {
      values.push(value.trim());
    }
  }

  return mergeUnique(values);
}

function rowToRecord(row: CandidateGroupRow): CandidateGroupRecord {
  return {
    groupKey: row.group_key,
    topicId: row.topic_id ?? undefined,
    title: row.title,
    status: row.status,
    priorityScore: row.priority_score,
    preAnalysisHeatScore: row.pre_analysis_heat_score,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    freshnessStatusCounts: parseJsonObject(row.freshness_status_counts),
    sourcePlatforms: parseStringArray(row.source_platforms),
    sourceTypes: parseStringArray(row.source_types),
    authorityLevels: parseStringArray(row.authority_levels),
    keywordValues: parseStringArray(row.keyword_values),
    rawItemIds: parseStringArray(row.raw_item_ids),
    analysisAttempts: row.analysis_attempts,
    lastAnalysisError: row.last_analysis_error,
  };
}

function groupMetadata(group: CandidateGroup, now: Date) {
  const rawItemIds = group.items
    .map((item) => item.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
  const priorityScore = scoreGroupHeat(group.items, now);

  return {
    topicId: group.items[0]?.topicId,
    title: group.title,
    priorityScore,
    preAnalysisHeatScore: priorityScore,
    freshnessStatusCounts: freshnessStatusCounts(group.items),
    sourcePlatforms: mergeUnique(
      group.items
        .map((item) => item.platform)
        .filter((platform): platform is NonNullable<RawCandidate['platform']> =>
          typeof platform === 'string',
        ),
    ),
    sourceTypes: mergeUnique(group.items.map((item) => item.sourceType)),
    authorityLevels: mergeUnique(
      group.items
        .map((item) => item.authorityLevel)
        .filter((authority): authority is NonNullable<RawCandidate['authorityLevel']> =>
          typeof authority === 'string',
        ),
    ),
    keywordValues: keywordValues(group.items),
    rawItemIds,
  };
}

function pendingCutoff(now: Date): string {
  return new Date(
    now.getTime() - maxAcceptedAgeHours * 60 * 60 * 1000,
  ).toISOString();
}

export function createCandidateGroupsRepository(db: AppDatabase) {
  const findByKey = db.prepare(
    `SELECT * FROM candidate_groups WHERE group_key = @groupKey LIMIT 1`,
  );
  const insertGroup = db.prepare(
    `INSERT INTO candidate_groups (
      group_key,
      topic_id,
      title,
      status,
      priority_score,
      pre_analysis_heat_score,
      first_seen_at,
      last_seen_at,
      freshness_status_counts,
      source_platforms,
      source_types,
      authority_levels,
      keyword_values,
      raw_item_ids,
      analysis_attempts,
      last_analysis_error,
      created_at,
      updated_at
    ) VALUES (
      @groupKey,
      @topicId,
      @title,
      'pending',
      @priorityScore,
      @preAnalysisHeatScore,
      @seenAt,
      @seenAt,
      @freshnessStatusCounts,
      @sourcePlatforms,
      @sourceTypes,
      @authorityLevels,
      @keywordValues,
      @rawItemIds,
      0,
      '',
      @seenAt,
      @seenAt
    )`,
  );
  const updateGroup = db.prepare(
    `UPDATE candidate_groups
    SET
      topic_id = COALESCE(topic_id, @topicId),
      title = @title,
      status = @status,
      priority_score = @priorityScore,
      pre_analysis_heat_score = @preAnalysisHeatScore,
      last_seen_at = @seenAt,
      freshness_status_counts = @freshnessStatusCounts,
      source_platforms = @sourcePlatforms,
      source_types = @sourceTypes,
      authority_levels = @authorityLevels,
      keyword_values = @keywordValues,
      raw_item_ids = @rawItemIds,
      updated_at = @seenAt
    WHERE group_key = @groupKey`,
  );
  const listPendingGroups = db.prepare(
    `SELECT * FROM candidate_groups
    WHERE status = 'pending'
      AND last_seen_at >= @cutoff
    ORDER BY priority_score DESC, last_seen_at DESC, group_key ASC
    LIMIT @limit`,
  );
  const updateStatus = db.prepare(
    `UPDATE candidate_groups
    SET
      status = @status,
      analysis_attempts = analysis_attempts + @attemptIncrement,
      last_analysis_error = @lastAnalysisError,
      updated_at = @updatedAt
    WHERE group_key = @groupKey`,
  );

  const upsertPendingGroupsInTransaction = db.transaction(
    (groups: CandidateGroup[], now: Date): void => {
      const seenAt = now.toISOString();

      for (const group of groups) {
        const metadata = groupMetadata(group, now);
        if (metadata.rawItemIds.length === 0) {
          continue;
        }

        const existingRow = findByKey.get({ groupKey: group.key }) as
          | CandidateGroupRow
          | undefined;

        if (!existingRow) {
          insertGroup.run({
            groupKey: group.key,
            topicId: metadata.topicId ?? null,
            title: metadata.title,
            priorityScore: metadata.priorityScore,
            preAnalysisHeatScore: metadata.preAnalysisHeatScore,
            seenAt,
            freshnessStatusCounts: JSON.stringify(metadata.freshnessStatusCounts),
            sourcePlatforms: JSON.stringify(metadata.sourcePlatforms),
            sourceTypes: JSON.stringify(metadata.sourceTypes),
            authorityLevels: JSON.stringify(metadata.authorityLevels),
            keywordValues: JSON.stringify(metadata.keywordValues),
            rawItemIds: JSON.stringify(metadata.rawItemIds),
          });
          continue;
        }

        const existing = rowToRecord(existingRow);
        const status =
          existing.status === 'analyzed' || existing.status === 'merged'
            ? existing.status
            : 'pending';

        updateGroup.run({
          groupKey: group.key,
          topicId: metadata.topicId ?? null,
          title: existing.title || metadata.title,
          status,
          priorityScore: Math.max(existing.priorityScore, metadata.priorityScore),
          preAnalysisHeatScore: Math.max(
            existing.preAnalysisHeatScore,
            metadata.preAnalysisHeatScore,
          ),
          seenAt,
          freshnessStatusCounts: JSON.stringify(
            mergeCounts(existing.freshnessStatusCounts, metadata.freshnessStatusCounts),
          ),
          sourcePlatforms: JSON.stringify(
            mergeUnique(existing.sourcePlatforms, metadata.sourcePlatforms),
          ),
          sourceTypes: JSON.stringify(mergeUnique(existing.sourceTypes, metadata.sourceTypes)),
          authorityLevels: JSON.stringify(
            mergeUnique(existing.authorityLevels, metadata.authorityLevels),
          ),
          keywordValues: JSON.stringify(mergeUnique(existing.keywordValues, metadata.keywordValues)),
          rawItemIds: JSON.stringify(mergeUnique(existing.rawItemIds, metadata.rawItemIds)),
        });
      }
    },
  );

  return {
    upsertPendingGroups(groups: CandidateGroup[], now: Date): void {
      if (groups.length === 0) {
        return;
      }

      upsertPendingGroupsInTransaction(groups, now);
    },

    listPending(options: { now: Date; limit: number }): CandidateGroupRecord[] {
      const rows = listPendingGroups.all({
        cutoff: pendingCutoff(options.now),
        limit: Math.max(1, Math.floor(options.limit)),
      }) as CandidateGroupRow[];

      return rows.map(rowToRecord);
    },

    markAnalyzed(groupKey: string, updatedAt: Date): void {
      updateStatus.run({
        groupKey,
        status: 'analyzed',
        attemptIncrement: 1,
        lastAnalysisError: '',
        updatedAt: updatedAt.toISOString(),
      });
    },

    markIgnored(groupKey: string, reason: string, updatedAt: Date): void {
      updateStatus.run({
        groupKey,
        status: 'ignored',
        attemptIncrement: 1,
        lastAnalysisError: reason,
        updatedAt: updatedAt.toISOString(),
      });
    },

    markAnalysisError(groupKey: string, errorMessage: string, updatedAt: Date): void {
      updateStatus.run({
        groupKey,
        status: 'pending',
        attemptIncrement: 1,
        lastAnalysisError: errorMessage,
        updatedAt: updatedAt.toISOString(),
      });
    },
  };
}
