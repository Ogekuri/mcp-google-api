# Tool Catalog

21 MCP tools, all prefixed `maps_`. The exposed set can be reduced with the `mcp-google-api tools <list|*>` command (see [CONFIGURATION.md](CONFIGURATION.md)).

## Local search and details (Places API — New)

### `maps_search_places`

Text Search (New) over REST (`places:searchText`) with **server-side filters** and **paginated results** — the primary tool for structured searches.

| Parameter | Type | Notes |
| --- | --- | --- |
| `query` | string (required) | Free-text query |
| `priceLevels` | enum array | Cumulative price filter applied by the API: `PRICE_LEVEL_FREE`, `PRICE_LEVEL_INEXPENSIVE`, `PRICE_LEVEL_MODERATE`, `PRICE_LEVEL_EXPENSIVE`, `PRICE_LEVEL_VERY_EXPENSIVE` |
| `minRating` | number 1.0–5.0 | Rating filter applied by the API |
| `includedType` | string | **One type per call** (Text Search contract), e.g. `restaurant`, `cafe`, `bakery` |
| `strictTypeFiltering` | boolean | Strict matching of `includedType` |
| `openNow` | boolean | Only currently open venues |
| `locationBias` | object | `{ latitude, longitude, radius? }` circular bias (radius in meters, default 5000; mutually exclusive with `locationRestriction`) |
| `locationRestriction` | object | `{ low: { latitude, longitude }, high: { latitude, longitude } }` rectangular strict bounds (mutually exclusive with `locationBias`) |
| `pageSize` | 1–20 | Result count per page (default 10; up to 60 total across paginated calls) |
| `pageToken` | string | `nextPageToken` from a previous page response to retrieve the next page |
| `languageCode` | string | Result language (`en`, `it`, `ja`, …; default `"en"`) |
| `regionCode` | string | CLDR region code for response formatting (`US`, `IT`, …) |
| `rankPreference` | enum | `RELEVANCE` (default) or `DISTANCE` |
| `includeRaw` | boolean | Attaches the original payload: `raw_place` per result, the whole page `raw_response`, and the `field_mask` actually sent |

Output: `{ results[], nextPageToken?, field_mask, raw_response? }`. Each result includes `place_id`, `name`, `address`, `location`, `primary_type`, `types`, `business_status`, `google_maps_uri`, `price_level`, **`price_range` (original Money structure: `startPrice`/`endPrice` → `currencyCode`/`units`/`nanos`)**, `rating`, `total_ratings`, `regular_opening_hours`, `current_opening_hours`.

### `maps_autocomplete`

Places Autocomplete (New) over REST (`places:autocomplete`) for partial place names, addresses, and optional search query predictions.

| Parameter | Type | Notes |
| --- | --- | --- |
| `input` | string (required) | Partial input string |
| `locationBias` | object | `{ circle }` or `{ rectangle }` bias (mutually exclusive with `locationRestriction`) |
| `locationRestriction` | object | `{ circle }` or `{ rectangle }` strict bounds (mutually exclusive with `locationBias`) |
| `includedPrimaryTypes` | string array | Up to 5 primary place types |
| `includedRegionCodes` | string array | Up to 15 CLDR region codes |
| `languageCode` | string | BCP-47 language code |
| `regionCode` | string | CLDR region code |
| `sessionToken` | string | Session token linking autocomplete calls with place details |
| `includeQueryPredictions` | boolean | Include query predictions alongside place predictions |

Output: `{ suggestions[], field_mask }` with normalized place (`type: "place"`, `place_id`, `text`, `main_text`, `secondary_text`, `types`, `distance_meters`) and query (`type: "query"`, `text`, `main_text`, `secondary_text`) entries.

### `maps_search_nearby`

Search Nearby (New) around a center (`center.value` address/landmark/coordinates, `radius` in meters), with `keyword` (type), `openNow`, and `minRating` filters (post-filtering), plus optional `languageCode` (default `"en"`), `regionCode`, and `rankPreference` (`POPULARITY` or `DISTANCE`).

### `maps_place_details`

Place Details (New) for `placeId`: contact data, website, opening hours (regular + current with `periods`), reviews with attribution, photos (`maxPhotos` 0–10), `price_range`, `business_status`, `types`, and optional `languageCode` (default `"en"`) and `regionCode`. With `includeRaw: true` it attaches `raw_place` and `field_mask`.

### `maps_explore_area`

Explores an area by category (defaults `restaurant`, `cafe`, `tourist_attraction`) with the top-N results per type.

### `maps_compare_places`

Compares up to N venues from one query: type, opening hours, contacts, prices, options.

### `maps_search_along_route`

Searches venues along a route (origin → destination).

### `maps_local_rank_tracker`

Tracks a venue rank over a grid of points (ARP/ATRP/SoLV) for 1-3 keywords.

## Address Validation & Area Insights

### `maps_validate_address`

Google Address Validation API (`v1:validateAddress`) for standardizing and validating postal addresses (`addressLines`, optional `regionCode`, `locality`, `postalCode`, `administrativeArea`, `enableUspsCass`). Returns `verdict`, standardized `address`, `geocode`, `metadata`, and optional `uspsData`.

### `maps_area_insights`

Google Places Aggregate / Area Insights API (`v1:computeInsights`) for aggregate place counts (`INSIGHT_COUNT`) and/or place resource IDs (`INSIGHT_PLACES`) within an exclusive `circle` or `polygon` (open polygon rings are automatically closed). Supports `includedTypes`, `excludedTypes`, `operatingStatus`, `priceLevels`, and `ratingFilter`.

## Geocoding

- `maps_geocode` — address/name → coordinates + `place_id`
- `maps_reverse_geocode` — coordinates → address
- `maps_batch_geocode` — up to 50 batched requests

## Navigation

- `maps_directions` — route A→B with travel mode, departure/arrival times, `avoid_tolls`/`avoid_highways`/`avoid_ferries` (driving-only), `computeAlternativeRoutes`, `transitPreferences` (transit-only), and `includeTolls` (`tollInfo`)
- `maps_distance_matrix` — origin/destination matrix (Routes API)
- `maps_plan_route` — multi-stop itinerary with intermediate waypoint optimization

## Environment

- `maps_elevation` — elevation for point coordinates
- `maps_timezone` — time zone and local time
- `maps_weather` — current weather and forecasts
- `maps_air_quality` — air quality
- `maps_static_map` — static map (PNG image)

## Common conventions

- Coordinates in input: `{ latitude, longitude }` or a `"lat,lng"` string where documented.
- Every tool returns JSON in `content[0].text`; failures set `isError: true`.
- Raw API fields (e.g. Money `price_range`) are **preserved verbatim**, never converted into plain numbers.
