"use strict";

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

function applyCors(req, res) {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");

  if (req.method === "OPTIONS") {
    res.status(204).send("");
    return true;
  }

  return false;
}

function requireMethod(req, methods) {
  if (!methods.includes(req.method)) {
    throw new HttpError(405, `Dovoljena metoda: ${methods.join(", ")}`);
  }
}

function jsonBody(req) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new HttpError(400, "Telo zahteve mora biti JSON objekt.");
  }

  return req.body;
}

function sendJson(res, status, body) {
  res.status(status).json(body);
}

function sendError(res, error, logger) {
  if (error instanceof HttpError) {
    sendJson(res, error.status, {error: error.message});
    return;
  }

  logger.error("Unhandled function error", error);
  sendJson(res, 500, {error: "Prišlo je do notranje napake."});
}

module.exports = {
  HttpError,
  applyCors,
  jsonBody,
  requireMethod,
  sendError,
  sendJson,
};

