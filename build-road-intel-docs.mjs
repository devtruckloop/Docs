import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const sourcePath = path.join(root, "Truckloop Implimentation.md");
const outputPath = path.join(root, "docs", "road-intel-developer.html");
const indexPath = path.join(root, "docs", "index.html");

const sourceMarkdown = await readFile(sourcePath, "utf8");

const escapeHtml = (value) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const stripMd = (value) =>
  value
    .replace(/\\([_\[\]().#+*|{}-])/g, "$1")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();

const slugify = (value) =>
  stripMd(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

const inlineMarkdown = (value) => {
  let text = escapeHtml(value.replace(/\\([_\[\]().#+*|{}-])/g, "$1").trim());
  text = text.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/`([^`]+)`/g, "<code>$1</code>");
  text = text.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g,
    '<a href="$2" target="_blank" rel="noreferrer">$1</a>',
  );
  return text;
};

const renderMarkdown = (markdown) => {
  const lines = markdown.split(/\r?\n/);
  const html = [];
  const headingCounts = new Map();
  let paragraph = [];
  let listType = null;
  let tableRows = [];
  let codeRows = [];

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    html.push(`<p>${inlineMarkdown(paragraph.join(" "))}</p>`);
    paragraph = [];
  };

  const flushList = () => {
    if (!listType) return;
    html.push(`</${listType}>`);
    listType = null;
  };

  const flushTable = () => {
    if (tableRows.length === 0) return;
    const [header, ...body] = tableRows;
    html.push("<div class=\"table-wrap\"><table>");
    html.push(`<thead><tr>${header.map((cell) => `<th>${inlineMarkdown(cell)}</th>`).join("")}</tr></thead>`);
    if (body.length > 0) {
      html.push("<tbody>");
      body.forEach((row) => {
        html.push(`<tr>${row.map((cell) => `<td>${inlineMarkdown(cell)}</td>`).join("")}</tr>`);
      });
      html.push("</tbody>");
    }
    html.push("</table></div>");
    tableRows = [];
  };

  const flushCode = () => {
    if (codeRows.length === 0) return;
    html.push(`<pre><code>${escapeHtml(codeRows.join("\n"))}</code></pre>`);
    codeRows = [];
  };

  const flushAll = () => {
    flushParagraph();
    flushList();
    flushTable();
    flushCode();
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/g, "");
    const trimmed = line.trim();

    if (!trimmed) {
      flushParagraph();
      flushList();
      flushTable();
      flushCode();
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushAll();
      const level = Math.min(6, heading[1].length + 1);
      const title = stripMd(heading[2]);
      const baseSlug = slugify(title) || "section";
      const count = headingCounts.get(baseSlug) ?? 0;
      headingCounts.set(baseSlug, count + 1);
      const id = count === 0 ? baseSlug : `${baseSlug}-${count + 1}`;
      html.push(`<h${level} id="${id}">${escapeHtml(title)}</h${level}>`);
      continue;
    }

    if (/^\|.*\|$/.test(trimmed)) {
      flushParagraph();
      flushList();
      flushCode();
      const cells = trimmed
        .slice(1, -1)
        .split("|")
        .map((cell) => cell.trim());
      if (!cells.every((cell) => /^:?-{3,}:?$/.test(cell))) {
        tableRows.push(cells);
      }
      continue;
    }

    const bullet = trimmed.match(/^[-*]\s+(.*)$/);
    if (bullet) {
      flushParagraph();
      flushTable();
      flushCode();
      if (listType !== "ul") {
        flushList();
        html.push("<ul>");
        listType = "ul";
      }
      html.push(`<li>${inlineMarkdown(bullet[1])}</li>`);
      continue;
    }

    const numbered = trimmed.match(/^(\d+)\\?\.\s+(.*)$/);
    if (numbered) {
      flushParagraph();
      flushTable();
      flushCode();
      if (listType !== "ol") {
        flushList();
        html.push("<ol>");
        listType = "ol";
      }
      html.push(`<li>${inlineMarkdown(numbered[2])}</li>`);
      continue;
    }

    const codeish =
      /^\s{2,}/.test(line) ||
      /^(CREATE|SELECT|GET|POST|IF|THEN|ELSE|AND|OR|function|interface|const|return|\{|\}|\[|\])\b/.test(trimmed) ||
      /^[}"\]]/.test(trimmed);
    if (codeish && trimmed.length < 180) {
      flushParagraph();
      flushList();
      flushTable();
      codeRows.push(stripMd(trimmed));
      continue;
    }

    flushList();
    flushTable();
    flushCode();
    paragraph.push(trimmed);
  }

  flushAll();
  return html.join("\n");
};

const sourceHtml = renderMarkdown(sourceMarkdown);

const today = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "long",
  day: "numeric",
}).format(new Date());

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>TruckLoop Road Intel Developer Docs</title>
  <style>
    :root {
      color-scheme: light;
      --ink: #15201c;
      --muted: #65726d;
      --soft: #f6f8f5;
      --surface: #ffffff;
      --line: #dbe2dc;
      --line-strong: #bbc9c0;
      --nav: #10231d;
      --accent: #1f7a5a;
      --accent-deep: #11563e;
      --warn: #a45b18;
      --danger: #a5362e;
      --info: #2b657a;
      --code: #10231d;
    }

    * { box-sizing: border-box; }

    html { scroll-behavior: smooth; }

    body {
      margin: 0;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: var(--ink);
      background: var(--surface);
      line-height: 1.58;
    }

    a { color: var(--accent-deep); }

    .layout {
      display: grid;
      grid-template-columns: 290px minmax(0, 1fr);
      min-height: 100vh;
    }

    .sidebar {
      position: sticky;
      top: 0;
      height: 100vh;
      padding: 28px 20px;
      background: var(--nav);
      color: #e7f0eb;
      overflow: auto;
    }

    .brand {
      display: grid;
      gap: 8px;
      padding-bottom: 22px;
      border-bottom: 1px solid rgba(255,255,255,0.14);
    }

    .brand strong {
      font-size: 18px;
      letter-spacing: 0;
    }

    .brand span {
      color: #b7c8c0;
      font-size: 13px;
    }

    .nav {
      display: grid;
      gap: 4px;
      margin-top: 22px;
    }

    .nav a {
      color: #d6e5de;
      text-decoration: none;
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 14px;
    }

    .nav a:hover,
    .nav a:focus {
      background: rgba(255,255,255,0.1);
      outline: none;
    }

    main {
      min-width: 0;
    }

    .hero {
      background: #eef5f0;
      border-bottom: 1px solid var(--line);
    }

    .hero-inner,
    .content {
      width: min(1120px, calc(100% - 56px));
      margin: 0 auto;
    }

    .hero-inner {
      padding: 52px 0 42px;
      display: grid;
      gap: 24px;
    }

    .eyebrow {
      margin: 0;
      color: var(--accent-deep);
      font-size: 13px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: .08em;
    }

    h1 {
      margin: 0;
      max-width: 900px;
      font-size: clamp(38px, 6vw, 72px);
      line-height: 1.02;
      letter-spacing: 0;
    }

    .hero p {
      max-width: 820px;
      margin: 0;
      color: #3f514a;
      font-size: 18px;
    }

    .hero-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }

    .button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 42px;
      border-radius: 8px;
      padding: 10px 16px;
      font-weight: 700;
      text-decoration: none;
      border: 1px solid var(--accent);
    }

    .button.primary {
      color: #fff;
      background: var(--accent);
    }

    .button.secondary {
      color: var(--accent-deep);
      background: #fff;
    }

    .meta-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 12px;
      margin-top: 8px;
    }

    .meta-item {
      min-height: 102px;
      padding: 16px;
      background: #fff;
      border: 1px solid var(--line);
      border-radius: 8px;
    }

    .meta-item span {
      display: block;
      color: var(--muted);
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: .06em;
    }

    .meta-item strong {
      display: block;
      margin-top: 8px;
      font-size: 18px;
      line-height: 1.2;
    }

    .content {
      padding: 44px 0 80px;
    }

    section {
      padding: 34px 0;
      border-bottom: 1px solid var(--line);
    }

    section:first-child { padding-top: 0; }

    h2 {
      margin: 0 0 18px;
      font-size: clamp(27px, 3vw, 38px);
      line-height: 1.16;
      letter-spacing: 0;
    }

    h3 {
      margin: 26px 0 12px;
      font-size: 22px;
      line-height: 1.25;
      letter-spacing: 0;
    }

    h4 {
      margin: 22px 0 10px;
      font-size: 17px;
      letter-spacing: 0;
    }

    p { margin: 0 0 14px; }

    .lead {
      max-width: 850px;
      color: #3f514a;
      font-size: 18px;
    }

    .cards {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 14px;
      margin-top: 18px;
    }

    .card {
      padding: 18px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--surface);
    }

    .card h3 {
      margin-top: 0;
      font-size: 19px;
    }

    .card p:last-child { margin-bottom: 0; }

    .tag-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 16px 0 4px;
    }

    .tag {
      display: inline-flex;
      align-items: center;
      min-height: 28px;
      border-radius: 999px;
      padding: 5px 10px;
      background: var(--soft);
      border: 1px solid var(--line);
      color: #34443e;
      font-size: 13px;
      font-weight: 700;
    }

    .callout {
      margin: 18px 0;
      padding: 18px;
      border-left: 5px solid var(--accent);
      border-radius: 8px;
      background: #f1f7f3;
    }

    .callout.warn {
      border-left-color: var(--warn);
      background: #fff7ec;
    }

    .callout.danger {
      border-left-color: var(--danger);
      background: #fff2ef;
    }

    .flow {
      display: grid;
      gap: 8px;
      margin: 18px 0;
    }

    .flow div {
      display: grid;
      grid-template-columns: 38px 1fr;
      gap: 12px;
      align-items: center;
      padding: 12px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: #fff;
    }

    .flow span {
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: var(--accent);
      color: #fff;
      font-weight: 800;
      font-size: 13px;
    }

    pre {
      overflow: auto;
      margin: 16px 0;
      padding: 16px;
      border-radius: 8px;
      background: var(--code);
      color: #e5f2ec;
      font-size: 13px;
      line-height: 1.5;
    }

    code {
      font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
      font-size: .92em;
    }

    p code,
    li code,
    td code {
      padding: 2px 5px;
      border-radius: 5px;
      background: #edf3ef;
      color: #143a2b;
    }

    .table-wrap {
      overflow-x: auto;
      margin: 16px 0;
      border: 1px solid var(--line);
      border-radius: 8px;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      min-width: 680px;
      background: #fff;
    }

    th,
    td {
      padding: 12px 13px;
      border-bottom: 1px solid var(--line);
      text-align: left;
      vertical-align: top;
      font-size: 14px;
    }

    th {
      background: var(--soft);
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: .06em;
      color: #42524c;
    }

    tr:last-child td { border-bottom: 0; }

    ul,
    ol {
      padding-left: 22px;
      margin: 0 0 16px;
    }

    li { margin: 6px 0; }

    .source-guide {
      display: grid;
      gap: 10px;
    }

    details {
      border: 1px solid var(--line);
      border-radius: 8px;
      background: #fff;
    }

    summary {
      cursor: pointer;
      padding: 16px 18px;
      font-weight: 800;
      color: var(--accent-deep);
    }

    .appendix-body {
      padding: 0 18px 24px;
      border-top: 1px solid var(--line);
    }

    .appendix-body h2,
    .appendix-body h3 {
      scroll-margin-top: 18px;
    }

    .footer-note {
      color: var(--muted);
      font-size: 13px;
    }

    @media (max-width: 980px) {
      .layout { grid-template-columns: 1fr; }
      .sidebar {
        position: static;
        height: auto;
      }
      .nav {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .meta-grid,
      .cards {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 640px) {
      .hero-inner,
      .content {
        width: min(100% - 32px, 1120px);
      }
      .nav,
      .meta-grid,
      .cards {
        grid-template-columns: 1fr;
      }
      .hero-inner {
        padding-top: 36px;
      }
    }
  </style>
</head>
<body>
  <div class="layout">
    <aside class="sidebar">
      <div class="brand">
        <strong>TruckLoop Road Intel</strong>
        <span>Developer implementation docs generated from <code>Truckloop Implimentation.md</code>.</span>
      </div>
      <nav class="nav" aria-label="Page sections">
        <a href="#scope">Approved Scope</a>
        <a href="#architecture">Architecture</a>
        <a href="#providers">Providers</a>
        <a href="#api-contract">API Contract</a>
        <a href="#data-model">Data Model</a>
        <a href="#confidence">Confidence</a>
        <a href="#mobile-ui">Mobile UI</a>
        <a href="#implementation-plan">Implementation Plan</a>
        <a href="#acceptance">Acceptance</a>
        <a href="#source-guide">Source Guide</a>
      </nav>
    </aside>
    <main>
      <header class="hero">
        <div class="hero-inner">
          <p class="eyebrow">Developer Docs</p>
          <h1>Build TruckLoop Road Intel as a route-based alert system.</h1>
          <p>Use HERE for the route. Layer parking availability, stop safety signals, and weigh station reports near that route. Return one clean alert feed to the mobile app with source, freshness, confidence, and driver-friendly copy.</p>
          <div class="hero-actions">
            <a class="button primary" href="#implementation-plan">Start implementation</a>
            <a class="button secondary" href="#source-guide">Open full guide</a>
          </div>
          <div class="meta-grid" aria-label="Document metadata">
            <div class="meta-item"><span>Source</span><strong>Implementation guide</strong></div>
            <div class="meta-item"><span>Generated</span><strong>${today}</strong></div>
            <div class="meta-item"><span>Primary endpoint</span><strong><code>POST /api/road-intel/route</code></strong></div>
            <div class="meta-item"><span>Launch scope</span><strong>Parking, safety, weigh stations</strong></div>
          </div>
        </div>
      </header>

      <div class="content">
        <section id="scope">
          <h2>Approved Scope</h2>
          <p class="lead">The final approved Road Intel launch scope is intentionally smaller than the larger research guide. For the first build, do not rebuild navigation, fuel, live road closures, bridge clearance routing, or legal bypass workflows.</p>
          <div class="cards">
            <article class="card">
              <h3>Parking availability</h3>
              <p>Show whether truck parking is likely available near the HERE route using TPIMS where available and driver confirmation where official data is missing.</p>
            </article>
            <article class="card">
              <h3>Safety risk alerts</h3>
              <p>Warn about higher-risk areas near planned stops using neutral language, CrimeoMeter risk signals, and TruckLoop driver feedback.</p>
            </article>
            <article class="card">
              <h3>Weigh station reports</h3>
              <p>Show weigh stations ahead and recent driver-reported delays. Do not provide bypass approval unless a future legal provider integration gives that instruction.</p>
            </article>
          </div>
          <div class="callout danger">
            <strong>Do not claim certainty.</strong> Avoid phrases like guaranteed parking, officially closed, bypass approved, 100% safe route, or safe neighborhood. Every alert needs source, timestamp, confidence, and fallback behavior.
          </div>
        </section>

        <section id="architecture">
          <h2>Architecture</h2>
          <p class="lead">TruckLoop already uses HERE. Road Intel sits beside the navigation stack as a backend intelligence layer that checks what matters along the route and returns a normalized alert list.</p>
          <div class="flow">
            <div><span>1</span><strong>Driver creates route in HERE</strong></div>
            <div><span>2</span><strong>Backend receives HERE flexible polyline and current location</strong></div>
            <div><span>3</span><strong>Backend builds search corridors around the route and planned stops</strong></div>
            <div><span>4</span><strong>Providers query parking, safety, and weigh station data</strong></div>
            <div><span>5</span><strong>Alerts are normalized, scored, deduped, and returned to the mobile app</strong></div>
          </div>
          <pre><code>POST /api/road-intel/route
  -> ParkingAvailabilityProvider
  -> SafetyRiskProvider
  -> WeighStationProvider
  -> RoadIntelAlert[]</code></pre>
        </section>

        <section id="providers">
          <h2>Providers</h2>
          <div class="cards">
            <article class="card">
              <h3>ParkingAvailabilityProvider</h3>
              <p><strong>Input:</strong> HERE route polyline, corridor miles, current driver location.</p>
              <p><strong>Data:</strong> TPIMS dynamic/static feeds where supported, plus driver confirmations.</p>
              <p><strong>Rules:</strong> 15+ spaces good, 5-14 limited, 1-4 critical, 0 full, older than 10 minutes stale.</p>
            </article>
            <article class="card">
              <h3>SafetyRiskProvider</h3>
              <p><strong>Input:</strong> planned stops, radius, lookback window.</p>
              <p><strong>Data:</strong> CrimeoMeter incident/stats APIs and driver safety reports.</p>
              <p><strong>Rules:</strong> use neutral product language and show only meaningful medium/high risk near stops.</p>
            </article>
            <article class="card">
              <h3>WeighStationProvider</h3>
              <p><strong>Input:</strong> HERE route polyline, 100-mile lookahead, current location.</p>
              <p><strong>Data:</strong> static station locations and driver-reported open/closed/delay status.</p>
              <p><strong>Rules:</strong> show delays and reminders, but never tell a driver to bypass without official enrolled-provider instruction.</p>
            </article>
          </div>
          <div class="tag-row" aria-label="Provider output limits">
            <span class="tag">Parking: next 3 useful options</span>
            <span class="tag">Safety: medium/high near stops</span>
            <span class="tag">Weigh stations: next 1-3 ahead</span>
          </div>
        </section>

        <section id="api-contract">
          <h2>API Contract</h2>
          <p>Build one route-level endpoint. The mobile app should not care whether an alert came from TPIMS, CrimeoMeter, a static station table, or a driver report.</p>
          <pre><code>{
  "driver_id": "uuid",
  "route_id": "uuid",
  "route_polyline": "HERE flexible polyline",
  "current_location": {
    "lat": 0,
    "lon": 0
  },
  "planned_stops": [
    {
      "name": "Truck Stop Name",
      "lat": 0,
      "lon": 0
    }
  ]
}</code></pre>
          <pre><code>{
  "route_id": "uuid",
  "generated_at": "2026-05-15T12:30:00Z",
  "alerts": [
    {
      "id": "uuid",
      "type": "parking | safety | weigh_station",
      "title": "Parking available ahead",
      "message": "8 spaces reported available. Updated 5 minutes ago.",
      "severity": "info | warning | high",
      "confidence": "low | medium | high",
      "source": "TPIMS",
      "source_timestamp": "2026-05-15T12:25:00Z",
      "expires_at": "2026-05-15T12:35:00Z"
    }
  ]
}</code></pre>
        </section>

        <section id="data-model">
          <h2>Data Model</h2>
          <p class="lead">Use a small normalized Road Intel model for launch. The larger bridge, closure, and safety-overlay schemas from the implementation guide are preserved in the appendix for later phases.</p>
          <pre><code>CREATE TABLE road_intel_locations (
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
  confirmation_type TEXT NOT NULL,
  status TEXT NOT NULL,
  notes TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);</code></pre>
        </section>

        <section id="confidence">
          <h2>Confidence And Cache Rules</h2>
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>Module</th><th>Cache duration</th><th>Stale rule</th></tr>
              </thead>
              <tbody>
                <tr><td>TPIMS parking</td><td>2-5 minutes</td><td>Mark stale after 10 minutes</td></tr>
                <tr><td>Driver parking reports</td><td>Immediate</td><td>Expire confidence after 30 minutes</td></tr>
                <tr><td>CrimeoMeter incident data</td><td>24 hours</td><td>Refresh daily or when route is created</td></tr>
                <tr><td>Driver safety reports</td><td>Immediate</td><td>Reduce confidence after 7 days</td></tr>
                <tr><td>Weigh station driver reports</td><td>5-15 minutes</td><td>Mark stale after 30 minutes</td></tr>
                <tr><td>Static weigh station locations</td><td>30 days</td><td>Refresh monthly</td></tr>
              </tbody>
            </table>
          </div>
          <div class="callout">
            <strong>High confidence</strong> means fresh official/provider data and/or multiple recent driver confirmations. <strong>Medium</strong> means useful but incomplete. <strong>Low</strong> means old, conflicting, or single-report data.
          </div>
        </section>

        <section id="mobile-ui">
          <h2>Mobile UI</h2>
          <p>Build one reusable <code>RoadIntelCard</code> with type, title, message, severity, confidence, source, last updated, driver confirmation, and actions.</p>
          <div class="cards">
            <article class="card">
              <h3>Parking Ahead</h3>
              <p>8 spaces available. Official feed updated 5 minutes ago. Confirmed by 2 drivers.</p>
            </article>
            <article class="card">
              <h3>Safety Note</h3>
              <p>Higher theft reports near this stop. Drivers recommend caution overnight. Safer stop available 12 miles ahead.</p>
            </article>
            <article class="card">
              <h3>Weigh Station Ahead</h3>
              <p>12 miles ahead on I-80 Eastbound. Drivers report a 15-30 minute delay. Last confirmed 18 minutes ago.</p>
            </article>
          </div>
          <div class="callout warn">
            <strong>Language rule:</strong> advise without accusing or scaring. Use “Safety caution area,” “Higher theft reports nearby,” and “Use caution overnight.” Avoid inflammatory place labels.
          </div>
        </section>

        <section id="implementation-plan">
          <h2>Implementation Plan</h2>
          <ol>
            <li><strong>Mock data first:</strong> make the backend contract and reusable card work before connecting paid or fragmented APIs.</li>
            <li><strong>HERE route corridor:</strong> decode/process the HERE flexible polyline and query only near the route or planned stops.</li>
            <li><strong>Static locations:</strong> load parking areas, rest areas, and weigh stations so the app can find relevant locations.</li>
            <li><strong>Driver confirmations:</strong> collect parking availability, safety feedback, and weigh station delay reports with timestamps.</li>
            <li><strong>TPIMS parking:</strong> add official parking feeds where supported and mark stale data clearly.</li>
            <li><strong>Safety API:</strong> add CrimeoMeter risk scoring for planned stops and nearby parking options.</li>
            <li><strong>Weigh station prompts:</strong> ask after passing a geofence, not while driving.</li>
          </ol>
        </section>

        <section id="acceptance">
          <h2>Acceptance Criteria</h2>
          <ul>
            <li>Backend exposes <code>POST /api/road-intel/route</code> and returns one normalized alert list.</li>
            <li>Route corridor logic limits search to relevant parking, safety, and weigh station data.</li>
            <li>Parking alerts distinguish official TPIMS freshness from driver-only reports.</li>
            <li>Safety alerts use neutral copy and only appear for meaningful planned-stop risk.</li>
            <li>Weigh station alerts never claim legal bypass approval without an official provider integration.</li>
            <li>Each alert includes severity, confidence, source, source timestamp, expiration, and driver confirmation state.</li>
            <li>Mobile renders all alert types through one <code>RoadIntelCard</code>.</li>
          </ul>
        </section>

        <section id="source-guide" class="source-guide">
          <h2>Full Source Guide</h2>
          <p class="lead">This appendix preserves the implementation guide content so a developer can inspect the broader research, schemas, routing logic, and future-phase ideas from the same HTML page.</p>
          <details open>
            <summary>Implementation guide appendix</summary>
            <div class="appendix-body">
              ${sourceHtml}
            </div>
          </details>
          <p class="footer-note">Generated from ${escapeHtml(path.basename(sourcePath))}. Rebuild with <code>node docs/build-road-intel-docs.mjs</code>.</p>
        </section>
      </div>
    </main>
  </div>
</body>
</html>`;

const indexHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="refresh" content="0; url=road-intel-developer.html">
  <title>TruckLoop Docs</title>
</head>
<body>
  <p><a href="road-intel-developer.html">Open TruckLoop Road Intel Developer Docs</a></p>
</body>
</html>`;

await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, html);
await writeFile(indexPath, indexHtml);

console.log(`Wrote ${outputPath}`);
console.log(`Wrote ${indexPath}`);
