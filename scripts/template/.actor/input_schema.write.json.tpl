{
  "title": "__TITLE__ input",
  "description": "SCAFFOLD-TODO one or two sentences on what a run changes. A run is a dry run until you turn Dry run off and tick Confirm changes.",
  "type": "object",
  "schemaVersion": 1,
  "properties": {
    "crosslyToken": {
      "title": "Crossly token",
      "type": "string",
      "description": "A Crossly Personal Access Token (starts with crossly_pat_). Create one in Crossly under Settings > API & developers > Personal Access Tokens with the inventory:read and inventory:write scopes. Stored encrypted by Apify. Optional only in a dry run, which then checks the rows offline.",
      "editor": "textfield",
      "isSecret": true,
      "sectionCaption": "Crossly account"
    },
    "rows": {
      "title": "Rows",
      "type": "array",
      "description": "SCAFFOLD-TODO what one row holds. A JSON array of objects.",
      "editor": "json",
      "prefill": [
        { "id": "00000000-0000-4000-8000-000000000001", "notes": "Checked on Monday" }
      ],
      "sectionCaption": "What to change"
    },
    "dryRun": {
      "title": "Dry run",
      "type": "boolean",
      "description": "On (the default): report what would change, change nothing. Turn it off and tick Confirm changes to apply.",
      "editor": "checkbox",
      "default": true,
      "sectionCaption": "Safety"
    },
    "confirmChanges": {
      "title": "Confirm changes",
      "type": "boolean",
      "description": "Tick this, with Dry run off, to let the run change your Crossly data. Without it nothing is changed.",
      "editor": "checkbox",
      "default": false
    },
    "maxChanges": {
      "title": "Maximum changes",
      "type": "integer",
      "description": "The most changes one run may make. Rows beyond it are reported as skipped.",
      "editor": "number",
      "default": 25,
      "minimum": 1,
      "maximum": 1000
    }
  },
  "required": []
}
