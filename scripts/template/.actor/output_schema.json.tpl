{
  "actorOutputSchemaVersion": 1,
  "title": "__TITLE__ output",
  "description": "The result rows of the run, plus a run summary.",
  "properties": {
    "results": {
      "type": "string",
      "title": "Results",
      "description": "One row per item.",
      "template": "{{links.apiDefaultDatasetUrl}}/items?view=overview"
    },
    "summary": {
      "type": "string",
      "title": "Run summary",
      "description": "Totals for the run.",
      "template": "{{links.apiDefaultKeyValueStoreUrl}}/records/SUMMARY"
    }
  }
}
