"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  ValidationError,
  attachmentInput,
  eventInput,
  sanitizeFilename,
} = require("../src/lib/validation");

test("eventInput normalizes valid event data", () => {
  const input = eventInput({
    title: "  Serverless meetup ",
    description: "",
    location: "Maribor",
    startsAt: "2030-06-01T18:00:00.000Z",
    capacity: 40,
  });

  assert.equal(input.title, "Serverless meetup");
  assert.equal(input.description, "");
  assert.equal(input.capacity, 40);
  assert.equal(input.startsAt.toISOString(), "2030-06-01T18:00:00.000Z");
});

test("eventInput rejects a non-positive capacity", () => {
  assert.throws(
    () =>
      eventInput({
        title: "Meetup",
        location: "Maribor",
        startsAt: "2030-06-01T18:00:00.000Z",
        capacity: 0,
      }),
    ValidationError,
  );
});

test("sanitizeFilename removes unsafe characters", () => {
  assert.equal(sanitizeFilename("slika dogodka (1).png"), "slika_dogodka__1_.png");
});

test("attachmentInput accepts a small PNG attachment", () => {
  const input = attachmentInput({
    eventId: "event-1",
    filename: "poster.png",
    contentType: "image/png",
    contentBase64: Buffer.from("demo").toString("base64"),
  });

  assert.equal(input.filename, "poster.png");
  assert.equal(input.bytes.toString(), "demo");
});

test("attachmentInput rejects executable content", () => {
  assert.throws(
    () =>
      attachmentInput({
        eventId: "event-1",
        filename: "script.exe",
        contentType: "application/x-msdownload",
        contentBase64: Buffer.from("demo").toString("base64"),
      }),
    ValidationError,
  );
});

