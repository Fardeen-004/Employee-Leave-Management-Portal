#!/usr/bin/env node
"use strict";

const { spawnSync } = require("child_process");
const path = require("path");

const converter = path.join(__dirname, "restricted_holidays_to_json.py");
const result = spawnSync("python3", [converter, ...process.argv.slice(2)], { stdio: "inherit" });

if (result.error) {
  console.error(`Could not start the Excel converter: ${result.error.message}`);
  process.exitCode = 1;
} else if (result.status !== 0) {
  process.exitCode = result.status || 1;
}
