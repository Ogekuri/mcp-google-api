import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";

const NAME = "maps_autocomplete";
const DESCRIPTION =
  "Autocomplete place names, addresses, and optional search queries using Google Places API (New). Supports optional circular or rectangular locationBias or locationRestriction (mutually exclusive), includedPrimaryTypes, includedRegionCodes, languageCode, regionCode, sessionToken, and includeQueryPredictions.";

const AREA_FILTER_SCHEMA = z
  .object({
    circle: z
      .object({
        latitude: z.number().describe("Center latitude"),
        longitude: z.number().describe("Center longitude"),
        radius: z.number().positive().describe("Circle radius in meters"),
      })
      .optional()
      .describe("Circular geographic filter"),
    rectangle: z
      .object({
        low: z
          .object({
            latitude: z.number().describe("Southwest corner latitude"),
            longitude: z.number().describe("Southwest corner longitude"),
          })
          .describe("Southwest viewport corner"),
        high: z
          .object({
            latitude: z.number().describe("Northeast corner latitude"),
            longitude: z.number().describe("Northeast corner longitude"),
          })
          .describe("Northeast viewport corner"),
      })
      .optional()
      .describe("Rectangular viewport filter"),
  })
  .describe("Geographic area filter specifying either circle or rectangle");

const SCHEMA = {
  input: z.string().min(1).describe("Partial text input to autocomplete (e.g., 'Piazza Castello Tor')"),
  locationBias: AREA_FILTER_SCHEMA.optional().describe(
    "Prefer predictions in this area (mutually exclusive with locationRestriction)"
  ),
  locationRestriction: AREA_FILTER_SCHEMA.optional().describe(
    "Restrict predictions strictly to this area (mutually exclusive with locationBias)"
  ),
  includedPrimaryTypes: z
    .array(z.string())
    .max(5)
    .optional()
    .describe("Up to 5 primary place types to filter predictions (e.g., ['restaurant', 'cafe'])"),
  includedRegionCodes: z
    .array(z.string())
    .max(15)
    .optional()
    .describe("Up to 15 CLDR two-character region codes (e.g., ['it', 'fr'])"),
  languageCode: z.string().optional().describe("BCP-47 language code for predictions (e.g., 'en', 'it')"),
  regionCode: z.string().optional().describe("CLDR region code used to format responses (e.g., 'US', 'IT')"),
  sessionToken: z.string().optional().describe("Opaque UUID session token linking autocomplete calls with place details"),
  includeQueryPredictions: z
    .boolean()
    .optional()
    .describe("When true, include both place predictions and query predictions"),
};

/**
 * @brief Zod-inferred parameter type for `maps_autocomplete`.
 * @satisfies DES-002, REQ-271
 */
export type AutocompleteParams = z.infer<z.ZodObject<typeof SCHEMA>>;

/**
 * @brief MCP tool handler executing Places Autocomplete (New) for the active request context.
 * @details Instantiates a fresh `PlacesSearcher` with `getCurrentApiKey()` (DES-003), delegates to
 * `autocomplete`, and formats JSON or `isError: true` responses per DES-008. Complexity: O(suggestions).
 * @param params {AutocompleteParams} Validated autocomplete parameters.
 * @return {Promise<{ content: any[]; isError?: boolean }>} Standard MCP text response payload.
 * @satisfies DES-002, DES-003, DES-008, REQ-271, REQ-272
 */
async function ACTION(params: AutocompleteParams): Promise<{ content: any[]; isError?: boolean }> {
  try {
    const apiKey = getCurrentApiKey();
    const placesSearcher = new PlacesSearcher(apiKey);
    const result = await placesSearcher.autocomplete(params);

    if (!result.success) {
      return {
        content: [{ type: "text", text: result.error || "Failed to autocomplete places" }],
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
      content: [{ type: "text", text: `Error autocompleting places: ${errorMessage}` }],
    };
  }
}

/**
 * @brief MCP tool descriptor for `maps_autocomplete`.
 * @satisfies DES-002, REQ-271, REQ-272, REQ-279
 */
export const Autocomplete = {
  NAME,
  DESCRIPTION,
  SCHEMA,
  ACTION,
};
