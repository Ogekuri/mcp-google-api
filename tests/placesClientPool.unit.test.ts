/**
 * @fileoverview HDT unit suite for bounded LRU `PlacesClient` pooling and shutdown cleanup.
 * @satisfies DES-003, DES-005, DES-006, REQ-016, REQ-017, REQ-018, REQ-019, REQ-096, REQ-247
 */
import assert from "node:assert/strict";
import test from "node:test";
import type { PlacesClient } from "@googlemaps/places";
import { BaseMcpServer } from "../src/core/BaseMcpServer.js";
import {
  NewPlacesService,
  closePlacesClientPool,
  configurePlacesClientPool,
  getPlacesClientPoolSize,
  resetPlacesClientPool,
} from "../src/services/NewPlacesService.js";
import { PlacesSearcher } from "../src/services/PlacesSearcher.js";

interface FakePlacesClient {
  apiKey: string;
  id: number;
  closed: boolean;
  closeCalls: number;
  close(): Promise<void>;
}

function createFakeFactory() {
  let nextId = 1;
  const created: FakePlacesClient[] = [];

  const factory = (apiKey: string): PlacesClient => {
    const fake: FakePlacesClient = {
      apiKey,
      id: nextId++,
      closed: false,
      closeCalls: 0,
      async close() {
        fake.closed = true;
        fake.closeCalls += 1;
      },
    };
    created.push(fake);
    return fake as unknown as PlacesClient;
  };

  return { created, factory };
}

test("NewPlacesService pools PlacesClient per exact API key and isolates distinct keys", async () => {
  // @satisfies DES-003, DES-005, DES-006, REQ-016, REQ-017, REQ-018, REQ-019
  await resetPlacesClientPool();
  const { created, factory } = createFakeFactory();
  configurePlacesClientPool({ maxSize: 32, factory });

  try {
    const s1 = new NewPlacesService("key-alpha");
    const s2 = new NewPlacesService("key-alpha");
    const s3 = new NewPlacesService("key-beta");
    const searcher = new PlacesSearcher("key-alpha");

    const c1 = (s1 as unknown as { client: FakePlacesClient }).client;
    const c2 = (s2 as unknown as { client: FakePlacesClient }).client;
    const c3 = (s3 as unknown as { client: FakePlacesClient }).client;
    const c4 = (searcher as unknown as { newPlacesService: { client: FakePlacesClient } }).newPlacesService.client;

    assert.equal(c1, c2, "same API key must reuse pooled PlacesClient");
    assert.equal(c1, c4, "PlacesSearcher per-invocation instantiation must reuse pooled PlacesClient");
    assert.notEqual(c1, c3, "distinct API keys must stay strictly isolated");
    assert.equal(c1.apiKey, "key-alpha");
    assert.equal(c3.apiKey, "key-beta");
    assert.equal(created.length, 2);
    assert.equal(getPlacesClientPoolSize(), 2);

    // Empty key rejects before touching the pool
    assert.throws(() => new NewPlacesService(""), { message: "Google Maps API Key is required" });
    assert.equal(created.length, 2);
    assert.equal(getPlacesClientPoolSize(), 2);
  } finally {
    await resetPlacesClientPool();
  }
});

test("NewPlacesService LRU pool evicts least-recently-used client and calls close()", async () => {
  // @satisfies DES-003, REQ-096
  await resetPlacesClientPool();
  const { created, factory } = createFakeFactory();
  configurePlacesClientPool({ maxSize: 2, factory });

  try {
    new NewPlacesService("key-1");
    new NewPlacesService("key-2");
    // Refresh key-1 recency so key-2 becomes least-recently-used
    new NewPlacesService("key-1");
    // Adding key-3 should evict key-2 and invoke close()
    new NewPlacesService("key-3");

    assert.equal(getPlacesClientPoolSize(), 2);
    assert.equal(created.length, 3);
    assert.equal(created[0].closed, false, "refreshed key-1 must remain open");
    assert.equal(created[1].closed, true, "evicted LRU key-2 must be closed");
    assert.equal(created[1].closeCalls, 1);
    assert.equal(created[2].closed, false, "newly added key-3 must remain open");
  } finally {
    await resetPlacesClientPool();
  }
});

test("instance client override does not corrupt pooled client and closePlacesClientPool closes all entries", async () => {
  // @satisfies DES-003, REQ-096, REQ-247
  await resetPlacesClientPool();
  const { created, factory } = createFakeFactory();
  configurePlacesClientPool({ maxSize: 4, factory });

  try {
    const first = new NewPlacesService("key-shared");
    const pooledClient = (first as unknown as { client: FakePlacesClient }).client;
    const mockOverride = { searchText: async () => [{ places: [] }] };
    (first as unknown as { client: unknown }).client = mockOverride;

    const second = new NewPlacesService("key-shared");
    const secondClient = (second as unknown as { client: FakePlacesClient }).client;
    assert.equal(secondClient, pooledClient, "instance client override must not mutate pool");
    assert.notEqual(secondClient, mockOverride);

    new NewPlacesService("key-other");
    assert.equal(getPlacesClientPoolSize(), 2);

    await closePlacesClientPool();
    assert.equal(getPlacesClientPoolSize(), 0);
    assert.equal(created.every((c) => c.closed && c.closeCalls === 1), true);
  } finally {
    await resetPlacesClientPool();
  }
});

test("BaseMcpServer.stopHttpServer closes pooled PlacesClient channels during soft-shutdown", async () => {
  // @satisfies REQ-096, REQ-247
  await resetPlacesClientPool();
  const { created, factory } = createFakeFactory();
  configurePlacesClientPool({ maxSize: 4, factory });

  const server = new BaseMcpServer("pool-shutdown-test", []);
  try {
    await server.startHttpServer(0, "127.0.0.1");
    new NewPlacesService("key-http-1");
    new NewPlacesService("key-http-2");
    assert.equal(getPlacesClientPoolSize(), 2);

    await server.stopHttpServer({ timeoutMs: 2000 });
    assert.equal(getPlacesClientPoolSize(), 0);
    assert.equal(created.length, 2);
    assert.equal(created[0].closed, true);
    assert.equal(created[1].closed, true);
  } finally {
    await server.stopHttpServer({ timeoutMs: 1000 }).catch(() => undefined);
    await resetPlacesClientPool();
  }
});
