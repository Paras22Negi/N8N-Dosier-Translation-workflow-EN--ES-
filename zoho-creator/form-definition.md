# Creator form: `Document_Translation_En_Es`

| Field | Type | Filled by | Notes |
|---|---|---|---|
| `WorkDrive_Link` | Single line (required) | Requester | Any WorkDrive / Writer / external share link to an English `.docx` |
| `Destination_Folder_ID` | Single line (required) | Default value | WorkDrive folder for translated files; set your own as the initial value |
| `Translation_Status` | Single line | Deluge → n8n | `Processing` on submit, then `Completed` / `Failed` |
| `Submitted_At` | Time | Deluge | Set during validation |
| `Translated_Link` | Single line | n8n callback | Link to the Spanish file |
| `Translated_File_ID` | Single line | n8n callback | WorkDrive id of the Spanish file |
| `Completed_At` | Time | n8n callback | |
| `Error_Message` | Multi-line | n8n callback | Filled when a run fails |

Make the status/output fields read-only for requesters and expose a report on the form so users can track
their requests.

**Connection:** a Zoho WorkDrive connection named `workdrive_conn` with file read permissions, used by
[`validate-on-submit.deluge`](validate-on-submit.deluge).

**Scripts:**
1. `On Validate` → [`validate-on-submit.deluge`](validate-on-submit.deluge)
2. `On Success` → [`trigger-n8n-on-success.deluge`](trigger-n8n-on-success.deluge)

n8n writes the result back through the Creator REST API (`PATCH` on the report record). No custom
function is needed.
