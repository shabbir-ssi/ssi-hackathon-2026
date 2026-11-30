import "server-only";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { answers, questions } from "../db/schema";

/**
 * Answer reuse (AC-27): the same question on the same upload, after normalising case, spacing and
 * punctuation, returns the stored answer with zero model calls. The key carries the deploy (answer-key.ts).
 */
export async function findCachedAnswer<T>(
  database: Db,
  uploadId: string,
  normalized: string,
): Promise<T | undefined> {
  const [row] = await database
    .select({ result: answers.result })
    .from(questions)
    .innerJoin(answers, eq(answers.questionId, questions.id))
    .where(and(eq(questions.uploadId, uploadId), eq(questions.normalized, normalized)));
  return row?.result as T | undefined;
}

export interface SavedAnswer {
  uploadId: string;
  normalized: string;
  visitor: string;
  result: unknown;
  /** The answer's verdict; only `answered` is saved (stored in the `verified_by` column). */
  verdict: string;
  costUsd: number;
}

export async function saveAnswer(database: Db, saved: SavedAnswer): Promise<void> {
  await database.transaction(async (tx) => {
    const [question] = await tx
      .insert(questions)
      .values({ uploadId: saved.uploadId, normalized: saved.normalized, visitorHash: saved.visitor })
      .onConflictDoNothing()
      .returning({ id: questions.id });
    if (!question) return;
    await tx.insert(answers).values({
      questionId: question.id,
      result: saved.result,
      verifiedBy: saved.verdict,
      interpretation: {},
      costUsd: saved.costUsd.toFixed(6),
    });
  });
}
