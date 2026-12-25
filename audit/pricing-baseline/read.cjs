"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const manifest = require("./data/snapshot.json");

function readHistorical(name) {
  // The forecast is shared by both snapshots and verified against the original manifest.
  const directory = name === "forecast.json" ? "../../app/data" : "data";
  const bytes = readFileSync(path.join(__dirname, directory, name));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), manifest.sha256[name], name);
  return JSON.parse(bytes);
}

module.exports = { manifest, readHistorical };
