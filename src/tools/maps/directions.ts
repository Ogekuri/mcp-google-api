import { z } from "zod";
import { PlacesSearcher } from "../../services/PlacesSearcher.js";
import { getCurrentApiKey } from "../../utils/requestContext.js";

const NAME = "maps_directions";
const DESCRIPTION =
  "Get step-by-step navigation directions between two points with route details. Use when the user asks 'how do I get from A to B?' and needs the route summary, total distance, estimated travel time, or turn-by-turn instructions. Supports departure/arrival times and multiple travel modes.";

const SCHEMA = {
  origin: z.string().describe("Starting point address or coordinates"),
  destination: z.string().describe("Destination address or coordinates"),
  mode: z
    .enum(["driving", "walking", "bicycling", "transit"])
    .default("driving")
    .describe("Travel mode for directions"),
  departure_time: z.string().optional().describe("Departure time (ISO string format)"),
  arrival_time: z.string().optional().describe("Arrival time (ISO string format)"),
  avoid_tolls: z
    .boolean()
    .optional()
    .describe('Avoid toll roads where reasonable. Only supported with mode "driving".'),
  avoid_highways: z
    .boolean()
    .optional()
    .describe('Avoid highways where reasonable. Only supported with mode "driving".'),
  avoid_ferries: z
    .boolean()
    .optional()
    .describe('Avoid ferries where reasonable. Only supported with mode "driving".'),
  computeAlternativeRoutes: z
    .boolean()
    .optional()
    .describe("When true, request alternative routes in addition to the primary route"),
  transitPreferences: z
    .object({
      allowedTravelModes: z
        .array(z.enum(["BUS", "SUBWAY", "TRAIN", "LIGHT_RAIL", "RAIL"]))
        .optional()
        .describe("Allowed transit vehicle modes"),
      routingPreference: z
        .enum(["LESS_WALKING", "FEWER_TRANSFERS"])
        .optional()
        .describe("Transit routing preference"),
    })
    .optional()
    .describe('Transit routing preferences. Only supported with mode "transit".'),
  includeTolls: z
    .boolean()
    .optional()
    .describe("When true, request toll computation (extraComputations: TOLLS) and return route tollInfo"),
};

export type DirectionsParams = z.infer<z.ZodObject<typeof SCHEMA>>;

async function ACTION(params: any): Promise<{ content: any[]; isError?: boolean }> {
  try {
    // Create a new PlacesSearcher instance with the current request's API key
    const apiKey = getCurrentApiKey();
    const placesSearcher = new PlacesSearcher(apiKey);
    const result = await placesSearcher.getDirections(
      params.origin,
      params.destination,
      params.mode,
      params.departure_time,
      params.arrival_time,
      params.avoid_tolls,
      params.avoid_highways,
      {
        avoid_ferries: params.avoid_ferries,
        computeAlternativeRoutes: params.computeAlternativeRoutes,
        transitPreferences: params.transitPreferences,
        includeTolls: params.includeTolls,
      }
    );

    if (!result.success) {
      return {
        content: [{ type: "text", text: result.error || "Failed to get directions" }],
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
      content: [{ type: "text", text: `Error getting directions: ${errorMessage}` }],
    };
  }
}

export const Directions = {
  NAME,
  DESCRIPTION,
  SCHEMA,
  ACTION,
};
