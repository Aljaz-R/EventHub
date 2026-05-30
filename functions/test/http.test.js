"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {HttpError, jsonBody, requireMethod} = require("../src/lib/http");

test("requireMethod accepts an allowed HTTP method", () => {
  assert.doesNotThrow(() => requireMethod({method: "POST"}, ["POST"]));
});

test("requireMethod rejects unsupported HTTP methods", () => {
  assert.throws(() => requireMethod({method: "PUT"}, ["POST"]), HttpError);
});

test("jsonBody returns a JSON object", () => {
  assert.deepEqual(jsonBody({body: {name: "Ada"}}), {name: "Ada"});
});

test("jsonBody rejects arrays", () => {
  assert.throws(() => jsonBody({body: []}), HttpError);
});

