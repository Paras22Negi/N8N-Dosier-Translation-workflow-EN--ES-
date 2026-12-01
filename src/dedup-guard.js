// n8n Code node: "Dedup Guard"
const fileId = $json.body.file_id || $json.body.record_id || "";
const now = Date.now();
const staticData = $getWorkflowStaticData("global");
if (!staticData.recentFiles) staticData.recentFiles = {};

  // Clean old entries (older than 10 min)
for (const key of Object.keys(staticData.recentFiles)) {
  if (now - staticData.recentFiles[key] > 1800000) delete staticData.recentFiles[key];
}

// Skip duplicate triggers
if (staticData.recentFiles[fileId]) return [];

// Mark as processing
staticData.recentFiles[fileId] = now;
return $input.all();

