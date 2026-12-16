import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";

const NAME = "maps_validate_address";
const DESCRIPTION =
  "Validate, standardize, and geocode a postal address using Google Address Validation API. Returns delivery verdict, standardized postal address, component-level confirmation metadata, geocode with place ID, and optional USPS CASS data for US addresses.";

const SCHEMA = {
  addressLines: z
    .array(z.string().min(1))
    .min(1)
    .describe("Unstructured postal address lines (e.g., ['1600 Amphitheatre Pkwy', 'Mountain View, CA 94043'])"),
  regionCode: z.string().optional().describe("CLDR region code (e.g., 'US', 'IT', 'GB')"),
  locality: z.string().optional().describe("Optional city or town name"),
  postalCode: z.string().optional().describe("Optional postal/ZIP code"),
  administrativeArea: z.string().optional().describe("Optional state, province, or region"),
  enableUspsCass: z
    .boolean()
    .optional()
    .describe("Enable USPS CASS processing for US and Puerto Rico addresses"),
};

/**
 * @brief Zod-inferred parameter type for `maps_validate_address`.
 * @satisfies DES-002, REQ-273
 */
export type ValidateAddressParams = z.infer<z.ZodObject<typeof SCHEMA>>;

/**
 * @brief MCP tool handler executing Google Address Validation for the active request context.
 * @details Instantiates a fresh `PlacesSearcher` with `getCurrentApiKey()` (DES-003), delegates to
 * `validateAddress`, and returns standardized JSON or `isError: true` per DES-008. Complexity: O(components).
 * @param params {ValidateAddressParams} Validated address validation parameters.
 * @return {Promise<{ content: any[]; isError?: boolean }>} Standard MCP text response payload.
 * @satisfies DES-002, DES-003, DES-008, REQ-273
 */
async function ACTION(params: ValidateAddressParams): Promise<{ content: any[]; isError?: boolean }> {
  try {
    const apiKey = getCurrentApiKey();
    const placesSearcher = new PlacesSearcher(apiKey);
    const result = await placesSearcher.validateAddress(params);

    if (!result.success) {
      return {
        content: [{ type: "text", text: result.error || "Failed to validate address" }],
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
      content: [{ type: "text", text: `Error validating address: ${errorMessage}` }],
    };
  }
}

/**
 * @brief MCP tool descriptor for `maps_validate_address`.
 * @satisfies DES-002, REQ-273, REQ-279
 */
export const ValidateAddress = {
  NAME,
  DESCRIPTION,
  SCHEMA,
  ACTION,
};
