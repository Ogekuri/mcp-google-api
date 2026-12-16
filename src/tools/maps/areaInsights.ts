import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";

const NAME = "maps_area_insights";
const DESCRIPTION =
  "Compute aggregate place density counts (INSIGHT_COUNT) and/or matching place resource IDs (INSIGHT_PLACES) inside a circle or polygon using Google Places Aggregate (Area Insights) API. Specify exactly one of circle or polygon; open polygon rings are automatically closed.";

const INSIGHT_TYPES = ["INSIGHT_COUNT", "INSIGHT_PLACES"] as const;

const OPERATING_STATUSES = [
  "OPERATING_STATUS_OPERATIONAL",
  "OPERATING_STATUS_PERMANENTLY_CLOSED",
  "OPERATING_STATUS_TEMPORARILY_CLOSED",
] as const;

const PRICE_LEVELS = [
  "PRICE_LEVEL_FREE",
  "PRICE_LEVEL_INEXPENSIVE",
  "PRICE_LEVEL_MODERATE",
  "PRICE_LEVEL_EXPENSIVE",
  "PRICE_LEVEL_VERY_EXPENSIVE",
] as const;

const SCHEMA = {
  insights: z
    .array(z.enum(INSIGHT_TYPES))
    .min(1)
    .describe("Insights to compute: INSIGHT_COUNT, INSIGHT_PLACES, or both"),
  includedTypes: z
    .array(z.string().min(1))
    .min(1)
    .describe("One or more Places API (New) types to include (e.g., ['restaurant', 'cafe'])"),
  excludedTypes: z
    .array(z.string().min(1))
    .optional()
    .describe("Optional Places API (New) types to exclude"),
  operatingStatus: z
    .array(z.enum(OPERATING_STATUSES))
    .optional()
    .describe("Optional operating status filters"),
  priceLevels: z
    .array(z.enum(PRICE_LEVELS))
    .optional()
    .describe("Optional price level filters"),
  ratingFilter: z
    .object({
      minRating: z.number().min(1).max(5).optional().describe("Minimum rating (1.0-5.0)"),
      maxRating: z.number().min(1).max(5).optional().describe("Maximum rating (1.0-5.0)"),
    })
    .optional()
    .describe("Optional minimum/maximum rating bounds"),
  circle: z
    .object({
      latitude: z.number().describe("Circle center latitude"),
      longitude: z.number().describe("Circle center longitude"),
      radius: z.number().positive().describe("Circle radius in meters"),
    })
    .optional()
    .describe("Circular area filter (mutually exclusive with polygon)"),
  polygon: z
    .array(
      z.object({
        latitude: z.number().describe("Vertex latitude"),
        longitude: z.number().describe("Vertex longitude"),
      })
    )
    .min(3)
    .optional()
    .describe("Polygon area vertices (at least 3 points; open rings are auto-closed; mutually exclusive with circle)"),
};

/**
 * @brief Zod-inferred parameter type for `maps_area_insights`.
 * @satisfies DES-002, REQ-274, REQ-275
 */
export type AreaInsightsParams = z.infer<z.ZodObject<typeof SCHEMA>>;

/**
 * @brief MCP tool handler executing Google Area Insights for the active request context.
 * @details Instantiates a fresh `PlacesSearcher` with `getCurrentApiKey()` (DES-003), delegates to
 * `computeAreaInsights`, and returns formatted JSON or `isError: true` per DES-008. Complexity: O(places + vertices).
 * @param params {AreaInsightsParams} Validated area insights parameters.
 * @return {Promise<{ content: any[]; isError?: boolean }>} Standard MCP text response payload.
 * @satisfies DES-002, DES-003, DES-008, REQ-274, REQ-275
 */
async function ACTION(params: AreaInsightsParams): Promise<{ content: any[]; isError?: boolean }> {
  try {
    const apiKey = getCurrentApiKey();
    const placesSearcher = new PlacesSearcher(apiKey);
    const result = await placesSearcher.computeAreaInsights(params);

    if (!result.success) {
      return {
        content: [{ type: "text", text: result.error || "Failed to compute area insights" }],
        isError: true,
      };
    }

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result.data, null, 2),
        },
      ],
      isError: false,
    };
  } catch (error: any) {
    const errorMessage = error instanceof Error ? error.message : JSON.stringify(error);
    return {
      isError: true,
      content: [{ type: "text", text: `Error computing area insights: ${errorMessage}` }],
    };
  }
}

/**
 * @brief MCP tool descriptor for `maps_area_insights`.
 * @satisfies DES-002, REQ-274, REQ-275, REQ-279
 */
export const AreaInsights = {
  NAME,
  DESCRIPTION,
  SCHEMA,
  ACTION,
};
