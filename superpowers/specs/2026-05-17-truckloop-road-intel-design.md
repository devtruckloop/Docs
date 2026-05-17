# TruckLoop Road Intel — Design Spec

**Version:** 1.0  
**Date:** 2026-05-17  
**Status:** Approved — ready for implementation planning  
**Audience:** Developer new to trucking industry

---

## 1. What We Are Building

TruckLoop Road Intel is a route-based safety intelligence layer that sits on top of the existing HERE truck routing in the TruckLoop iOS app. After a driver creates a route, the system checks three things near that route:

1. **Truck parking availability** — Can the driver actually park there right now?
2. **Safety risk at stops** — Are there elevated theft or incident reports near planned stops?
3. **Weigh station status** — Is there a weigh station ahead with recent delay reports?

This is implemented as two connected systems:

- **DynamicRoadIntelligenceService** — a net-new backend service (Postgres + PostGIS) that ingests WZDx feeds, State 511 APIs, bridge clearance data, and driver confirmations, then scores and normalizes events against the route corridor.
- **TruckLoop Road Intel modules** — three backend providers (Parking, Safety, Weigh Station) that consume the above service and return a unified `RoadIntelAlert[]` to the iOS app.

The iOS app receives one clean normalized alert list. It does not care whether data came from WZDx, 511NY, CrimeoMeter, or drivers.

---

## 2. What Is NOT Being Built

The following are explicitly out of scope for V1.0 and must not appear in the codebase:

- Fuel pricing or fuel quality (already handled by existing Fuel feature)
- Restaurant, shower, or truck stop reviews
- Load board integrations (DAT, Coyote)
- PrePass or Drivewyze bypass approval (Phase 2 — requires commercial partnership)
- HAAS Alert integration (Phase 3 — requires commercial partnership)
- Claims of "safe route," "guaranteed parking," or "bypass approved"
- NBI/FHWA data used as the sole bridge clearance authority for routing decisions
- Hard rerouting based on a single driver report

---

## 3. Codebase Context

TruckLoop is a **native iOS Swift app** with no existing backend server. The app communicates directly with Firebase Auth, the HERE SDK, and remote APIs via `URLSession`. Road Intel requires standing up a net-new backend service.

### What already exists in the iOS app

| Component | File location | Relevant capability |
|---|---|---|
| `HereRoutingService` | `Sources/Core/Services/` | Calculates truck routes; returns `HereRouteResult` with `polylineCoordinates` |
| `PlanTripViewModel` | `Sources/Features/PlanTrip/` | Orchestrates route lifecycle; the correct place to trigger Road Intel after HERE resolves |
| `MapSheetViewModel` | `Sources/Features/Map/` | Controls overlay sheet slot above map; push `roadIntel` sheet ID here |
| `NearbyBoundsViewModel` | `Sources/Features/Nearby/` | Tracks `loadCenter` + `radiusMeters`; weigh station markers can use this spatial context |
| `TripLocalDataSource` | `Sources/Features/Trip/` | SwiftData CRUD; attach `roadIntelAlerts` to `TripModel` for offline recall |
| `ConnectivityService` | `Sources/Core/Services/` | `isConnected` bool + Combine publisher; gate live Road Intel calls behind this |
| `NetworkClient` | `Sources/Core/Network/` | Firebase-token-injecting URLSession; use for Road Intel API calls |

### What is net-new

- Postgres + PostGIS backend service with 9 database tables
- WZDx registry sync job + Work Zone Feed ingestion job
- State 511 sync jobs (Iowa, NY, PA, Bay Area pilot)
- Bridge obstacle + weigh station databases
- Confidence scoring engine
- `POST /api/road-intel/route` endpoint
- `RoadIntelService` (iOS) — calls the endpoint, caches response
- `RoadIntelCard` (iOS SwiftUI) — reusable alert card component
- Driver confirmation UI + backend endpoint

---

## 4. Trucking Concepts the Developer Must Understand

### 4.1 Why truck routing differs from car routing

Trucks are subject to physical and legal restrictions that cars are not: bridge height limits, posted weight limits, hazmat corridor restrictions, truck-prohibited roads, and oversize/overweight permit requirements. A GPS route that is valid for a car may result in a bridge strike, a legal violation, or a failed DOT inspection for a truck. HERE's truck routing engine accounts for vehicle height, width, length, gross weight, axle weight, trailer count, and hazmat flag — this is why TruckLoop stores the full truck profile during onboarding.

### 4.2 Hours of Service (HOS) rules

Federal regulations limit truck drivers to 11 hours of driving within a 14-hour on-duty window, followed by a mandatory 10-hour off-duty rest period. Drivers must also take a 30-minute break after 8 hours of driving. This means a driver who cannot find parking at the end of their shift may be forced to drive past their legal limit or park illegally. Parking availability is not a convenience feature — it is a safety and compliance feature.

### 4.3 Weigh stations

Weigh stations are roadside facilities where authorities check commercial trucks for compliance: weight, dimensions, permits, driver credentials, and vehicle safety. Most states require trucks to pull in when a weigh station is open. Bypass programs (Drivewyze, PrePass) allow pre-screened, compliant trucks to skip the station — but TruckLoop cannot claim bypass eligibility without an official commercial integration. For V1.0, the app only shows driver-reported status and a reminder to follow posted signs.

### 4.4 Why truck parking is a crisis

The American Transportation Research Institute (ATRI) reports that over 98% of truck drivers experience difficulty finding safe, legal parking. Truck stops fill up by early evening. A driver who arrives at a full truck stop at 11pm may have no legal alternative within range before their HOS clock expires. The TPIMS system (Truck Parking Information and Management Systems) is a federally funded initiative providing real-time parking availability for participating rest areas — but coverage is not national.

### 4.5 Bridge clearances

Bridge clearances have three distinct values that must not be conflated:
- **Measured clearance**: the physical height of the opening
- **Posted clearance**: the legal posted limit (in New York, must be posted 1 foot below actual measured clearance — a 13'9" bridge is legally posted as 12'9")
- **Legal clearance**: the enforceable restriction for routing

FHWA's National Bridge Inventory (NBI) is updated annually and explicitly states it should not be used for route clearance purposes. State/local DOT bridge data is the authority. When sources conflict, always use the lowest (most conservative) clearance value.

### 4.6 Safety at stops

Truck drivers stop overnight with valuable cargo and personal belongings. Theft, cargo theft, and assault are real risks at certain stops. The app must never use inflammatory language ("dangerous area," "gang area," "do not stop here"). All safety copy must be neutral and advisory: "Safety caution area," "Higher theft reports nearby," "Safer stop available ahead."

---

## 5. Source-of-Truth Hierarchy

| Priority | Source | Use | Trust level |
|---|---|---|---|
| 1 | HERE Routing API v8 | Base truck-legal route | High |
| 2 | WZDx Work Zone Feed | Active construction, lane closures, detours | High if fresh |
| 3 | WZDx Device Feed | Arrow boards, beacons, work-zone equipment | High for validation |
| 4 | State 511 APIs | Crashes, roadwork, winter conditions, closures | High if official |
| 5 | HAAS Alert | Emergency vehicles, tow trucks, roadside hazards | Phase 3 only |
| 6 | Driver confirmations | Community validation layer | Medium after repeated confirmations |
| 7 | Old cached data | Backup only | Low unless recently refreshed |

For bridge clearance specifically:

| Rank | Source | Trust |
|---|---|---|
| 1 | State/local DOT bridge data | Highest — use as routing authority |
| 2 | Local city/county low-bridge datasets | High — urban hazard cross-check |
| 3 | Commercial low-clearance vendors | Medium — must audit before use |
| 4 | FHWA/NBI | Medium — national baseline and QA only |
| 5 | Driver reports | Low/medium — advisory, needs verification |

---

## 6. Required APIs & Data Sources

### 6.1 HERE Routing API v8

**What it is:** The existing truck routing engine already integrated via the HERE iOS SDK. Road Intel uses the same route polyline output.

**Access:** Already integrated. HERE API key is in the existing app.

**Required truck parameters for Road Intel context:**
```
vehicle[height], vehicle[width], vehicle[length],
vehicle[grossWeight], vehicle[weightPerAxle],
vehicle[trailerCount], vehicle[hazardousGoods],
spans=notices
```

**Critical gotcha:** HERE uses metric units. Convert truck dimensions from imperial to metric before every routing request. If HERE returns a `critical` notice (violated vehicle restriction), show a hard warning — never silently accept the route.

**Reroute with avoid areas when a hard block is detected:**
```
avoid[areas]=bbox:sw_lng,sw_lat,ne_lng,ne_lat
avoid[segments]=segment_id
```

---

### 6.2 USDOT WZDx Feed Registry

**What it is:** A metadata registry of work-zone feeds published by state DOTs and agencies. Not itself a live feed — it tells the system where the feeds are.

**Access:** Public. No key required.  
Registry URL: `https://data.transportation.gov/api/views/69qe-yiui/rows.json`

**Sync job:** `SyncWzdxRegistryJob` — runs every 24 hours. Stores feed URLs, state, owner agency, version, update frequency.

**Gotcha:** WZDx v4.2 has Work Zone Feed and Device Feed. `RoadRestrictionFeed` is a previous v4.0 schema — do not design the system around it as the main current source.

---

### 6.3 WZDx Work Zone Feed

**What it is:** GeoJSON feed providing active and planned work zones, lane closures, and detours. Published by individual state DOTs.

**Access:** URLs discovered via registry (§6.2). Some feeds require agency-specific API keys; store keys in `data_sources.api_key_secret_name`.

**Poll frequency:** Every 5–15 minutes for active corridor states; every 60 minutes for low-priority regions.

**Fields to normalize:** `source_event_id`, `event_type`, `status`, `start_time`, `end_time`, `last_updated`, `geometry`, `road_name`, `direction`, `lanes_closed`, `all_lanes_closed`, `description`.

---

### 6.4 WZDx Device Feed

**What it is:** GeoJSON feed providing location and status of physical field devices deployed in work zones (arrow boards, smart cones, beacons, work trucks).

**Use:** Validation signal only. If WZDx says a lane is closed AND a device feed shows an active arrow board nearby, confidence increases. If no active device is found, confidence decreases — but do not automatically delete the closure.

**Device types to care about:** arrow_board, flashing_beacon, smart_cone, work_truck_with_lights, temporary_traffic_control, dynamic_message_sign.

---

### 6.5 State 511 APIs — Pilot States

**511NY**
- Key required. Throttled at 10 calls/60 seconds.
- Sign up: `https://511ny.org/developers`
- Endpoint: `GET https://511ny.org/api/getevents?key={key}&format=json`
- Sync job: `Sync511NyEventsJob` — every 5–10 minutes
- Data: events, roadwork, closures, winter road conditions, alerts

**Iowa 511**
- ESRI feature services require no credentials.
- WZDx and Waze CIFS feeds also available.
- Best first pilot state — strong public documentation, multiple feed types.
- Sync job: `SyncIowa511Job` — every 5–10 minutes

**511 SF Bay / MTC**
- Free token required. Attribution required in data records and legal pages.
- Sign up: `https://511.org/open-data/token`
- Use for Bay Area testing.

**511PA**
- Low bridge layer available — but 511PA is NOT a legal routing authority for oversize/overweight trucks. Use as warning/supporting data only.
- Do not treat 511PA bridge data as the sole clearance source. Pennsylvania's official permit routing system (APRAS) is the legal authority for overweight/overheight trucks.

---

### 6.6 TPIMS (Truck Parking Information and Management Systems)

**What it is:** State/corridor-based real-time truck parking availability feeds. Updated every 1–5 minutes. Published as JSON.

**Access:** State-by-state. Developer spec: `https://trucksparkhere.com` — search for TPIMS developer interface doc.

**Key response fields:** `siteId`, `timeStamp`, `reportedAvailable`, direction, highway.

**Gotcha:** TPIMS is not national. Use where available; fall back to driver confirmations where not.

**Staleness rule:** Mark stale after 10 minutes without refresh. Never show stale data as current.

---

### 6.7 CrimeoMeter

**What it is:** Crime incident and statistics API. Provides crime index scores and recent incident data by lat/lon, radius, and date range.

**Access:** API key required. Sign up: `https://www.crimeometer.com`

**Endpoints:**
- Crime Data API: incidents by lat/lon, date range, distance
- Crime Stats API: safety/crime index for a specific location

**Use for:** Area-level safety score for planned stops. Cache results 24 hours. Not a live police scanner — treat as historical risk pattern + area-level score.

**Risk score thresholds:** 0–30 low / 31–60 medium / 61–80 high / 81–100 severe. Only surface medium+ to the driver.

---

### 6.8 Drivewyze / PrePass (Phase 2)

**What it is:** Commercial weigh station bypass and safety programs. Provides per-site status (open/closed), bypass eligibility, and in-cab instructions for enrolled vehicles.

**Access:** Commercial partnership required. No free public API.  
Drivewyze developer contact: `https://drivewyze.com`  
PrePass developer portal: `https://prepass.com/developers`

**Important:** Do not ship any Drivewyze/PrePass code in V1.0. Do not tell a driver they can bypass a station unless the enrolled legal bypass provider gives that instruction.

---

### 6.9 HAAS Alert (Phase 3)

**What it is:** Safety Cloud that sends real-time alerts about emergency vehicles, tow trucks, utility crews, snowplows, construction vehicles, and active roadside hazards.

**Access:** Commercial partnership required. No free public API. Contact via `https://haasalert.com`.

**Status:** Phase 3 only. No stub code in V1.0.

---

## 7. Backend Architecture

### 7.1 Service overview

`DynamicRoadIntelligenceService` is a standalone backend service. Technology: Node.js or Python — the choice does not affect the schema or API contract but must be decided before Sprint 1. Postgres 15+, PostGIS 3.4+.

The service:
1. Runs ingestion jobs for WZDx, 511, TPIMS, CrimeoMeter on their respective schedules
2. Stores normalized events in the road_events / road_intel_events tables
3. Exposes `POST /api/road-intel/route` which accepts a HERE polyline and returns `RoadIntelAlert[]`
4. Accepts driver confirmation submissions at `POST /api/road-intel/confirm`

### 7.2 Database schema

```sql
-- Source registry
CREATE TABLE data_sources (
  id UUID PRIMARY KEY,
  source_type TEXT NOT NULL, -- WZDX, 511, HAAS, DRIVER, TPIMS, CRIMEOMETER
  agency_name TEXT,
  state_code TEXT,
  feed_url TEXT,
  requires_api_key BOOLEAN DEFAULT FALSE,
  api_key_secret_name TEXT,
  format TEXT, -- geojson, json, xml
  wzdx_version TEXT,
  expected_update_interval_minutes INTEGER,
  is_active BOOLEAN DEFAULT TRUE,
  last_success_at TIMESTAMP,
  last_failure_at TIMESTAMP,
  failure_count INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Dynamic road events (WZDx, 511)
CREATE TABLE road_events (
  id UUID PRIMARY KEY,
  source_id UUID REFERENCES data_sources(id),
  source_event_id TEXT NOT NULL,
  event_type TEXT, -- work-zone, detour, lane-closure, road-closure
  status TEXT,     -- planned, active, completed, cancelled, unknown
  severity TEXT,   -- info, caution, major, hard_block
  road_name TEXT,
  direction TEXT,
  description TEXT,
  start_time TIMESTAMP,
  end_time TIMESTAMP,
  source_last_updated_at TIMESTAMP,
  ingested_at TIMESTAMP DEFAULT NOW(),
  expires_at TIMESTAMP,
  confidence_score NUMERIC,
  raw_payload JSONB
);

CREATE TABLE road_event_geometries (
  id UUID PRIMARY KEY,
  road_event_id UUID REFERENCES road_events(id),
  geom GEOGRAPHY(GEOMETRY, 4326)
);
CREATE INDEX idx_road_event_geometries_geom
  ON road_event_geometries USING GIST (geom);

-- WZDx device feed
CREATE TABLE device_observations (
  id UUID PRIMARY KEY,
  source_id UUID REFERENCES data_sources(id),
  device_id TEXT,
  device_type TEXT,
  status TEXT, -- active, inactive, unknown
  geom GEOGRAPHY(POINT, 4326),
  heading NUMERIC,
  speed_kph NUMERIC,
  observed_at TIMESTAMP,
  raw_payload JSONB
);

-- Bridge clearance
CREATE TABLE bridge_obstacles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  structure_id TEXT,
  source_name TEXT NOT NULL,
  source_type TEXT NOT NULL, -- official_state, official_local, fhwa_nbi, commercial, driver_report
  owner_agency TEXT,
  state TEXT,
  road_name TEXT,
  direction TEXT,
  here_segment_id TEXT,
  geom GEOMETRY(Point, 4326),
  measured_clearance_ft NUMERIC(5,2),
  posted_clearance_ft NUMERIC(5,2),
  legal_clearance_ft NUMERIC(5,2),
  routing_clearance_ft NUMERIC(5,2),
  clearance_type TEXT, -- measured, posted, legal, estimated, unknown
  load_posting_status TEXT,
  max_weight_lbs INTEGER,
  source_rank INTEGER NOT NULL,
  confidence_score NUMERIC(4,2),
  conflict_flag BOOLEAN DEFAULT FALSE,
  manual_review_required BOOLEAN DEFAULT FALSE,
  source_updated_at TIMESTAMP,
  ingested_at TIMESTAMP DEFAULT now(),
  raw_payload JSONB
);
CREATE INDEX idx_bridge_obstacles_geom ON bridge_obstacles USING GIST (geom);

-- Weigh stations
CREATE TABLE weigh_stations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id TEXT,
  source_name TEXT NOT NULL,
  source_type TEXT NOT NULL,
  name TEXT,
  state TEXT,
  highway TEXT,
  mile_marker NUMERIC(8,2),
  direction TEXT,
  geom GEOMETRY(Point, 4326),
  geofence GEOMETRY(Polygon, 4326),
  supports_bypass BOOLEAN DEFAULT FALSE,
  supported_programs TEXT[],
  static_hours TEXT,
  last_verified_at TIMESTAMP,
  ingested_at TIMESTAMP DEFAULT now(),
  raw_payload JSONB
);
CREATE INDEX idx_weigh_stations_geom ON weigh_stations USING GIST (geom);

CREATE TABLE weigh_station_status_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  weigh_station_id UUID REFERENCES weigh_stations(id),
  status TEXT NOT NULL, -- open, closed, active_inspection, unknown
  source_name TEXT NOT NULL,
  source_type TEXT NOT NULL,
  eligible_for_bypass BOOLEAN,
  instruction TEXT,
  reported_at TIMESTAMP NOT NULL,
  expires_at TIMESTAMP,
  confidence_score NUMERIC(4,2),
  ingested_at TIMESTAMP DEFAULT now(),
  raw_payload JSONB
);
CREATE INDEX idx_weigh_status_station_time
  ON weigh_station_status_events (weigh_station_id, reported_at DESC);

-- Road Intel locations, events, driver confirmations
CREATE TABLE road_intel_locations (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL, -- parking, safety_zone, weigh_station
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  highway TEXT,
  direction TEXT,
  state TEXT,
  source TEXT,
  source_location_id TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE road_intel_events (
  id UUID PRIMARY KEY,
  location_id UUID REFERENCES road_intel_locations(id),
  type TEXT NOT NULL, -- parking, safety, weigh_station
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL, -- info, warning, high
  confidence TEXT NOT NULL, -- low, medium, high
  source TEXT NOT NULL,
  source_timestamp TIMESTAMP,
  expires_at TIMESTAMP,
  payload JSONB,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE driver_confirmations (
  id UUID PRIMARY KEY,
  driver_id UUID,
  location_id UUID REFERENCES road_intel_locations(id),
  road_event_id UUID REFERENCES road_events(id),
  confirmation_type TEXT NOT NULL,
  status TEXT NOT NULL,
  latitude NUMERIC,
  longitude NUMERIC,
  heading NUMERIC,
  speed_mph NUMERIC,
  trust_weight NUMERIC DEFAULT 1.0,
  notes TEXT,
  submitted_at TIMESTAMP DEFAULT NOW()
);
```

### 7.3 Route corridor matching

```sql
-- Query active events intersecting a route corridor
SELECT e.*
FROM road_events e
JOIN road_event_geometries g ON g.road_event_id = e.id
WHERE e.status IN ('active', 'planned')
  AND e.expires_at > NOW()
  AND ST_DWithin(
    g.geom,
    ST_GeogFromText(:route_linestring),
    :buffer_meters
  );
```

Corridor widths:
- Urban route: 400–800 m
- Highway route: 1,600–4,800 m
- Long-haul: 8,000 m (early warning)

### 7.4 Confidence scoring

Starting scores by source:
- Official WZDx active event: +50
- Updated within expected refresh window: +20
- Device feed confirms active equipment nearby: +15
- Two or more driver confirmations within 30 min: +10
- HERE/secondary source also shows closure: +10
- Event past its end_time: -40
- No update after stale threshold: -20
- Drivers report road is open: -15
- Conflicting source says open: -10

Confidence labels: 90–100 Verified / 70–89 Likely / 50–69 Official unconfirmed / 30–49 Stale / 0–29 Do not use for rerouting

---

## 8. Road Intel Modules

### 8.1 ParkingAvailabilityProvider

Input: route polyline, corridor 25 miles, current driver location.  
Data source: TPIMS dynamic feed (1–5 min updates) + driver confirmations.

Status thresholds:
- 15+ spaces: good
- 5–14: limited
- 1–4: critical
- 0: full
- Data >10 min old: stale
- No official data: driver-only

Never say "guaranteed parking." Never say "parking will be available."

### 8.2 SafetyRiskProvider

Input: planned stop lat/lon list, 0.5 mile radius, 30-day lookback.  
Data source: CrimeoMeter Crime Stats API + driver safety reports.

Risk score = theft incidents + motor vehicle theft + violent incidents + driver unsafe reports + nighttime penalty.

Thresholds: 0–30 low / 31–60 medium (surface to driver) / 61–80 high / 81–100 severe.

Language rules: never use "dangerous," "gang area," "brothel area," "do not stop here." Use "Safety caution area," "Higher theft reports nearby," "Safer stop available ahead."

### 8.3 WeighStationProvider

Input: route polyline, 100-mile lookahead, current driver location.  
Data source: static weigh station locations + driver-reported delays (V1.0). Drivewyze/PrePass Phase 2 only.

V1.0 language: "Drivers report delay," "Drivers report open," "Last confirmed 18 minutes ago."

Never say "bypass approved," "skip this station," or "officially closed" without an official bypass partner.

Geofenced prompt after driver passes a station:
> "What happened at this weigh station? Closed/bypassed · No delay · 5–15 min · 15–30 min · 30+ min · Not sure"

---

## 9. Normalized Alert Format (API Contract)

```json
{
  "id": "uuid",
  "type": "parking | safety | weigh_station",
  "title": "string",
  "message": "string",
  "severity": "info | warning | high",
  "confidence": "low | medium | high",
  "source": "string",
  "source_timestamp": "ISO8601",
  "expires_at": "ISO8601",
  "location": {
    "id": "uuid",
    "name": "string",
    "lat": 0.0,
    "lon": 0.0,
    "highway": "string",
    "direction": "eastbound | westbound | northbound | southbound | unknown"
  },
  "driver_confirmation": {
    "confirmed_count": 0,
    "last_confirmed_at": "ISO8601",
    "status": "confirmed | disputed | no_recent_confirmation"
  },
  "actions": [
    { "label": "Show alternatives", "action": "show_alternatives" }
  ]
}
```

API endpoint: `POST /api/road-intel/route`  
Request fields: `driver_id`, `route_id`, `route_polyline` (HERE flexible polyline), `current_location`, `planned_stops[]`.

---

## 10. Routing Decision Rules

**Hard block** — full closure, all lanes closed, temporary restriction below truck dimensions, official winter road closed.  
Action: Request HERE reroute with avoid polygon/segment. Show: "Rerouted due to official closure."

**Delay penalty** — partial lane closure, active construction zone, crash with road passable.  
Action: Keep route. Add delay estimate. Compare with alternate. Show savings/cost impact.

**Warning only** — shoulder work, nearby emergency vehicle, tow truck, low-confidence driver report, stale official event.  
Action: Non-blocking alert. Do not reroute unless driver chooses.

Bridge clearance rule: always use the lowest trusted clearance value when sources conflict. Use `routing_clearance_ft ?? legal_clearance_ft ?? posted_clearance_ft ?? measured_clearance_ft`. Apply a 0.25 ft (3 inch) safety buffer above vehicle height. If clearance data is missing, block the route and set `manual_review_required = true`.

---

## 11. Cache & Refresh Rules

| Data type | TTL | Stale rule |
|---|---|---|
| WZDx registry metadata | 24 hours | Refetch daily |
| Active WZDx work-zone feeds | 5–15 min | Mark stale, reduce confidence |
| WZDx device feeds | 1–5 min | Mark stale if no update |
| 511 incidents/crashes | 2–5 min | Mark stale after threshold |
| 511 roadwork/construction | 5–15 min | Mark stale |
| TPIMS parking | 2–5 min | Mark stale after 10 min |
| Driver parking reports | immediate | Expire confidence after 30 min |
| CrimeoMeter incident data | 24 hours | Refresh daily |
| Driver safety reports | immediate | Reduce confidence after 7 days |
| Weigh station driver reports | 5–15 min | Mark stale after 30 min |
| Static weigh station locations | 30 days | Refresh monthly |
| Bridge clearance (state DOT) | 24 hours–7 days | Refresh per source interval |
| FHWA/NBI bridge baseline | 1 year | Refresh post June 15 annually |

Stale data must be labeled in the UI, never silently shown as current. Never delete stale data — keep it, mark it, reduce its confidence.

---

## 12. Driver Confirmation System

Two-checkmark system:
- No checkmark: event exists, low confidence or stale
- One checkmark: official source confirms event is active and fresh
- Two checkmarks: official + device confirmation, OR official + multiple recent driver confirmations, OR two independent official sources agree

Spam protection rules:
- Only accept confirmation if driver GPS is within event geofence
- Do not accept weigh station status confirmations at speed > 15 mph
- Weight confirmations by driver trust score (clean history = higher weight)
- Require multiple driver confirmations to downgrade an official DOT closure
- One driver cannot override official DOT data alone

Driver confirmation types: `parking_available`, `parking_limited`, `parking_full`, `safe_area`, `unsafe_area`, `weigh_station_open`, `weigh_station_closed`, `weigh_station_delay`, `still_closed`, `road_open`, `not_sure`.

---

## 13. iOS App Integration

### RoadIntelService (new)

Responsibilities:
1. After `HereRoutingService` returns a route in `PlanTripViewModel`, POST the polyline to `/api/road-intel/route`
2. Cache the `RoadIntelAlert[]` response in `TripModel` via `TripLocalDataSource`
3. Publish alerts via Combine so `MapSheetViewModel` can push the `roadIntel` sheet
4. Gate all live calls behind `ConnectivityService.isConnected`; serve cached alerts when offline

### RoadIntelCard (new SwiftUI component)

One reusable card for all three alert types. Fields: type icon, title, message, severity color strip, confidence badge, source label, last-updated timestamp, driver confirmation line, primary action button.

### State management

`RoadIntelViewModel` — `@Observable` class, feature-scoped to the active trip. Holds `[RoadIntelAlert]`, `DataState<[RoadIntelAlert]>` loading state, and driver confirmation submission logic.

---

## 14. Error Handling & Fallbacks

- If any single source (511NY, WZDx, CrimeoMeter) is unreachable, the Road Intel response still returns with results from remaining sources. Partial failure is not a total failure.
- If HERE returns a critical restriction notice, surface a hard warning — never silently accept the route.
- If bridge clearance data is missing for a route segment, mark it "not truck-verified" rather than claiming it is safe.
- If the confidence score drops to 0–29, do not use the event for rerouting. Show it only if contextually relevant.
- Offline: bridge restrictions remain active. If live weigh-station status expires offline, show "status unknown." Never continue showing stale "closed" as live. Offline reroute limited to pre-downloaded corridor.

---

## 15. Developer Acceptance Criteria

The feature is complete when all of the following can be demonstrated:

1. System pulls WZDx registry and stores active feeds in `data_sources`
2. System ingests at least one WZDx GeoJSON Work Zone Feed into `road_events`
3. System ingests at least one state 511 event feed
4. System requests a HERE truck route using all truck dimension parameters
5. System decodes the HERE polyline and creates a route corridor LineString
6. System detects active events intersecting the route corridor via ST_DWithin
7. System classifies event severity: hard_block, delay_penalty, warning_only
8. System marks stale alerts and reduces confidence score appropriately
9. System requests a HERE reroute when a hard_block event is detected on route
10. App displays clean driver-friendly messages (no raw DOT language)
11. Driver can submit a confirmation for parking, safety, and weigh station events
12. Confidence score changes after driver/device/source confirmation
13. App never shows "safe route" if HERE returns critical restriction notices

---

## 16. Build Phases

### Phase 1 — V1.0 (this document)

HERE truck route + WZDx registry + WZDx Work Zone Feed + State 511 (Iowa, NY, PA, Bay Area) + PostGIS corridor matching + confidence scoring + stale-data handling + TPIMS parking + CrimeoMeter safety + static weigh stations + driver confirmations + mobile UI (RoadIntelCard)

### Phase 2

WZDx Device Feed + Drivewyze/PrePass partnership + driver reputation scoring + multi-source agreement scoring + HERE route notice auditing + TomTom/Trimble route comparison for risky corridors

### Phase 3

HAAS Alert partnership + live emergency/tow/utility/construction vehicle alerts + roadside hazard overlay + fleet/enterprise data partnerships

---

## 17. Document Structure (HTML output)

The final deliverable is a self-contained single-page HTML/CSS/JS file with:

- Fixed left sidebar (260px) with anchor-link navigation, active section auto-highlight, search pill at bottom
- Full-width brand-navy header strip: title left, `v1.0` purple pill + "May 17, 2026" right
- Main content area: linear scroll, all sections in order per sidebar outline
- Color palette, typography, spacing, and component tokens from DESIGN.md (Notion system)
- Interactive implementation checklist at bottom: 8 color-coded groups, localStorage-persisted checkboxes, each item has a "How to test" line
- Client-side search: debounced 150ms, fades non-matching sections to 20% opacity, sidebar links to hidden sections are dimmed but clickable and clear search on click
- All code blocks in lavender-tint backgrounds, 13px monospace, 6px radius
- Callout boxes: mint for trucking background notes, peach for "do not build" warnings, rose for hard-block severity indicators

---

*Spec written 2026-05-17. Ready for implementation plan.*
