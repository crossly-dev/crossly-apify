{
  "actorSpecification": 1,
  "fields": {
    "type": "object",
    "properties": {
      "id": { "type": "string", "description": "Crossly id of the row." },
      "title": { "type": ["string", "null"], "description": "SCAFFOLD-TODO describe every field a row can carry." }
    },
    "required": ["id"]
  },
  "views": {
    "overview": {
      "title": "Rows",
      "description": "One row per item.",
      "transformation": { "fields": ["id", "title"] },
      "display": {
        "component": "table",
        "properties": { "id": { "label": "Id" }, "title": { "label": "Title" } }
      }
    }
  }
}
