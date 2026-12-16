/**
 * @fileoverview HDT unit suite for GoogleMapsTools coordinate parsing and timezone timestamp handling.
 * @satisfies REQ-019, REQ-049, LIM-002
 */
import assert from "node:assert/strict";
import test from "node:test";
import { GoogleMapsTools } from "../src/services/toolclass.js";

test("GoogleMapsTools.getLocation throws properly closed error message on invalid coordinates", async () => {
  // @satisfies LIM-002
  // Arrange
  const tools = new GoogleMapsTools("test-key");

  // Act & Assert
  await assert.rejects(
    async () => tools.getLocation({ value: "bad", isCoordinates: true }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.ok(
        error.message.includes('(e.g., "25.033,121.564")'),
        `Expected closing parenthesis in coordinate error message, got: ${error.message}`
      );
      return true;
    }
  );
});

test("GoogleMapsTools.getTimezone respects Unix epoch 0 and defaults to Date.now() when undefined", async () => {
  // @satisfies REQ-049
  // Arrange
  const tools = new GoogleMapsTools("test-key");
  const capturedTimestamps: number[] = [];
  (tools as unknown as { client: { timezone: (req: any) => Promise<any> } }).client = {
    timezone: async (req: any) => {
      capturedTimestamps.push(req.params.timestamp);
      return {
        data: {
          status: "OK",
          timeZoneId: "UTC",
          timeZoneName: "Coordinated Universal Time",
          rawOffset: 0,
          dstOffset: 0,
        },
      };
    },
  };

  // Act: explicit epoch 0 must be forwarded as timestamp 0 and produce 1970-01-01T00:00:00.000
  const epochResult = await tools.getTimezone(0, 0, 0);

  // Assert
  assert.equal(capturedTimestamps[0], 0);
  assert.equal(epochResult.localTime, "1970-01-01T00:00:00.000");

  // Act: undefined timestamp falls back to current epoch seconds (stubbed deterministically)
  const originalNow = Date.now;
  Date.now = () => 1_700_000_000_000;
  try {
    const defaultResult = await tools.getTimezone(0, 0, undefined);

    // Assert
    assert.equal(capturedTimestamps[1], 1_700_000_000);
    assert.equal(defaultResult.localTime, "2023-11-14T22:13:20.000");
  } finally {
    Date.now = originalNow;
  }
});
