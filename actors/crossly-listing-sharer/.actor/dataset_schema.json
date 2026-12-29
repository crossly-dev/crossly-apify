{
  "actorSpecification": 1,
  "fields": {
    "type": "object",
    "properties": {
      "action": { "type": "string", "description": "What the row asked for." },
      "targetType": { "type": "string", "description": "The kind of thing changed." },
      "targetId": { "type": ["string", "null"], "description": "Crossly id of the thing changed." },
      "label": { "type": ["string", "null"], "description": "A human name for it (SKU or title)." },
      "before": { "description": "The value before the run, when known." },
      "after": { "description": "The value the row asked for." },
      "result": {
        "type": "string",
        "enum": ["changed", "would_change", "unchanged", "skipped", "failed"],
        "description": "changed: applied. would_change: a dry run, nothing applied. unchanged: already at that value. skipped: over the limit or not permitted. failed: invalid row or refused by Crossly."
      },
      "error": { "type": ["string", "null"], "description": "Why the row failed." },
      "note": { "type": ["string", "null"], "description": "Why the row was skipped, or other detail." }
    },
    "required": ["action", "result"]
  },
  "views": {
    "overview": {
      "title": "Changes",
      "description": "One row per attempted change.",
      "transformation": { "fields": ["result", "action", "label", "targetId", "before", "after", "error", "note"] },
      "display": {
        "component": "table",
        "properties": {
          "result": { "label": "Result" },
          "action": { "label": "Action" },
          "label": { "label": "Item" },
          "targetId": { "label": "Crossly id" },
          "before": { "label": "Before" },
          "after": { "label": "After" },
          "error": { "label": "Error" },
          "note": { "label": "Note" }
        }
      }
    }
  }
}
