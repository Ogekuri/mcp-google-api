/**
 * @file concurrency.ts
 * @brief Shared bounded-concurrency asynchronous mapping utility.
 * @details Executes async work over an input sequence using a fixed-size worker
 * pool so outbound API fan-out remains bounded while preserving exact input
 * ordering and fail-fast error propagation. Complexity: O(N) time overhead,
 * O(N) output space, O(concurrency) active promises.
 * @satisfies REQ-023, REQ-032, REQ-056, REQ-062, REQ-066, REQ-077, LIM-006
 */

/**
 * @brief Maps an input sequence asynchronously with a strict upper bound on concurrent in-flight promises.
 * @details Normalizes `concurrency` to at least 1 (`Math.max(1, Math.floor(concurrency))`, or 1 when
 * non-finite/non-positive; `Infinity` spawns up to `items.length` workers) and starts at most
 * `Math.min(limit, items.length)` workers that pull the next unclaimed index in order. Output slots
 * mirror input indices regardless of completion order. On the first mapper rejection, workers stop
 * claiming new indices and the returned promise rejects fail-fast with that error.
 * Complexity: O(N) scheduling overhead, O(N) output storage. Side effects: invokes `mapper` for each item.
 * @param items {readonly T[]} Input items to process.
 * @param concurrency {number} Maximum number of concurrent mapper executions (clamped to >= 1).
 * @param mapper {(item: T, index: number) => Promise<R>} Async transform function applied to each item.
 * @return {Promise<R[]>} Mapped results in exact input order.
 * @throws {unknown} Re-throws the first rejection produced by `mapper`.
 * @satisfies REQ-023, REQ-032, REQ-056, REQ-062, REQ-066, REQ-077, LIM-006
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) {
    return [];
  }

  const normalizedLimit = Number.isFinite(concurrency)
    ? Math.max(1, Math.floor(concurrency))
    : concurrency === Infinity
      ? items.length
      : 1;
  const workerCount = Math.min(normalizedLimit, items.length);

  const results: R[] = [];
  results.length = items.length;

  let nextIndex = 0;
  let aborted = false;

  const runWorker = async (): Promise<void> => {
    while (!aborted) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      if (currentIndex >= items.length) {
        return;
      }
      try {
        results[currentIndex] = await mapper(items[currentIndex], currentIndex);
      } catch (error) {
        aborted = true;
        throw error;
      }
    }
  };

  const workers: Promise<void>[] = [];
  for (let i = 0; i < workerCount; i++) {
    workers.push(runWorker());
  }

  await Promise.all(workers);
  return results;
}
