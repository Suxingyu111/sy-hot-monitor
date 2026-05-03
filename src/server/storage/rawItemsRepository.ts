import type { RawCandidate } from '../../shared/types.js';
import { createId, type AppDatabase } from './database.js';

export function createRawItemsRepository(db: AppDatabase) {
  const insertRawItem = db.prepare(
    `INSERT INTO raw_items (
      id,
      source_id,
      topic_id,
      url,
      title,
      content,
      published_at,
      collected_at,
      score,
      raw_json
    ) VALUES (
      @id,
      @sourceId,
      @topicId,
      @url,
      @title,
      @content,
      @publishedAt,
      @collectedAt,
      @score,
      @rawJson
    )`,
  );

  const saveManyInTransaction = db.transaction(
    (candidates: RawCandidate[]): RawCandidate[] =>
      candidates.map((candidate) => {
        const savedCandidate: RawCandidate = {
          ...candidate,
          id: createId('raw'),
        };

        insertRawItem.run({
          id: savedCandidate.id,
          sourceId: savedCandidate.sourceId ?? null,
          topicId: savedCandidate.topicId ?? null,
          url: savedCandidate.url,
          title: savedCandidate.title,
          content: savedCandidate.content,
          publishedAt: savedCandidate.publishedAt ?? null,
          collectedAt: savedCandidate.collectedAt,
          score: savedCandidate.score,
          rawJson: JSON.stringify(savedCandidate.rawJson),
        });

        return savedCandidate;
      }),
  );

  return {
    saveMany(candidates: RawCandidate[]): RawCandidate[] {
      if (candidates.length === 0) {
        return [];
      }

      return saveManyInTransaction(candidates);
    },
  };
}
