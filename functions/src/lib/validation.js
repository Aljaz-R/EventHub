"use strict";

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ALLOWED_ATTACHMENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "application/pdf",
]);

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
}

function text(value, field, {maxLength = 200, optional = false} = {}) {
  if (optional && (value === undefined || value === null || value === "")) {
    return "";
  }

  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError(`Polje '${field}' je obvezno.`);
  }

  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new ValidationError(
      `Polje '${field}' je lahko dolgo največ ${maxLength} znakov.`,
    );
  }

  return normalized;
}

function positiveInteger(value, field) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new ValidationError(`Polje '${field}' mora biti pozitivno celo število.`);
  }

  return value;
}

function isoDate(value, field) {
  const normalized = text(value, field, {maxLength: 40});
  const date = new Date(normalized);

  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(`Polje '${field}' mora vsebovati veljaven datum.`);
  }

  return date;
}

function eventInput(body) {
  return {
    title: text(body.title, "title", {maxLength: 120}),
    description: text(body.description, "description", {
      maxLength: 1000,
      optional: true,
    }),
    location: text(body.location, "location", {maxLength: 160}),
    startsAt: isoDate(body.startsAt, "startsAt"),
    capacity: positiveInteger(body.capacity, "capacity"),
  };
}

function profileInput(body) {
  return {
    displayName: text(body.displayName, "displayName", {maxLength: 100}),
  };
}

function bookingInput(body) {
  return {
    eventId: text(body.eventId, "eventId", {maxLength: 150}),
  };
}

function sanitizeFilename(filename) {
  const normalized = text(filename, "filename", {maxLength: 180});
  return normalized.replace(/[^a-zA-Z0-9._-]/g, "_");
}

function attachmentInput(body) {
  const contentType = text(body.contentType, "contentType", {maxLength: 100});
  if (!ALLOWED_ATTACHMENT_TYPES.has(contentType)) {
    throw new ValidationError("Dovoljeni tipi priponk so JPEG, PNG in PDF.");
  }

  const contentBase64 = text(body.contentBase64, "contentBase64", {
    maxLength: Math.ceil(MAX_ATTACHMENT_BYTES * 1.4),
  });
  const bytes = Buffer.from(contentBase64, "base64");

  if (!bytes.length || bytes.length > MAX_ATTACHMENT_BYTES) {
    throw new ValidationError("Priponka mora biti velika med 1 B in 5 MB.");
  }

  return {
    eventId: text(body.eventId, "eventId", {maxLength: 150}),
    filename: sanitizeFilename(body.filename),
    contentType,
    bytes,
  };
}

module.exports = {
  ALLOWED_ATTACHMENT_TYPES,
  MAX_ATTACHMENT_BYTES,
  ValidationError,
  attachmentInput,
  bookingInput,
  eventInput,
  positiveInteger,
  profileInput,
  sanitizeFilename,
  text,
};

