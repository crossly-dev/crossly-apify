{
  "name": "__NAME__",
  "version": "1.0.0",
  "description": "__TITLE__, an Apify Actor for Crossly.",
  "type": "module",
  "private": true,
  "license": "MIT",
  "author": "Crossly <support@crossly.net> (https://crossly.net)",
  "homepage": "https://crossly.net/docs",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/crossly-dev/crossly-apify.git",
    "directory": "actors/__NAME__"
  },
  "engines": {
    "node": ">=22.15.0"
  },
  "crossly": {
    "mode": "__MODE__"
  },
  "scripts": {
    "start": "node src/main.js",
    "test": "node --test"
  },
  "dependencies": {
    "apify": "^4.0.0"
  }
}
