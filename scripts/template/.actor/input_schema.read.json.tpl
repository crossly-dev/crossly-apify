{
  "title": "__TITLE__ input",
  "description": "SCAFFOLD-TODO one or two sentences on what a run does. Without a token the run writes sample rows, so you can see the output first.",
  "type": "object",
  "schemaVersion": 1,
  "properties": {
    "crosslyToken": {
      "title": "Crossly token",
      "type": "string",
      "description": "A Crossly Personal Access Token (starts with crossly_pat_). Create one in Crossly under Settings > API & developers > Personal Access Tokens with the inventory:read scope. Stored encrypted by Apify. Leave it empty to see a demo run with sample data.",
      "editor": "textfield",
      "isSecret": true,
      "sectionCaption": "Crossly account"
    },
    "maxItems": {
      "title": "Maximum rows",
      "type": "integer",
      "description": "Stop after this many rows. 0 means no limit.",
      "editor": "number",
      "default": 1000,
      "minimum": 0,
      "sectionCaption": "Options"
    }
  },
  "required": []
}
