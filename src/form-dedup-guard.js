// n8n Code node: "Dedup Guard"
const body = $json.body || {};
const key = String(body.record_id || body.file_id || "");
const WINDOW_MS = 30 * 60 * 1000; // 30 minutes
const now = Date.now();

const sd = $getWorkflowStaticData("global");
if (!sd.recentRecords) sd.recentRecords = {};
delete sd.recentFiles; // old file_id-based store, no longer used

// Clean entries older than the window
for (const k of Object.keys(sd.recentRecords)) {
  if (now - sd.recentRecords[k] > WINDOW_MS) delete sd.recentRecords[k];
}

// No key: let it through
if (!key) return $input.all();

// Duplicate within 30 min: skip, unless the caller sends force: true
if (!body.force && sd.recentRecords[key]) return [];

// Mark as processing
sd.recentRecords[key] = now;
return $input.all();

