"use strict";

const {initializeApp, getApps} = require("firebase-admin/app");
const {getAuth} = require("firebase-admin/auth");
const {getFirestore, FieldValue, Timestamp} = require("firebase-admin/firestore");
const {getStorage} = require("firebase-admin/storage");
const {PubSub} = require("@google-cloud/pubsub");

if (getApps().length === 0) {
  initializeApp();
}

const projectId =
  process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || "demo-eventhub";

const db = getFirestore();
const auth = getAuth();
const pubsub = new PubSub({projectId});

function bucket() {
  return getStorage().bucket();
}

function serverTimestamp() {
  return FieldValue.serverTimestamp();
}

module.exports = {
  FieldValue,
  Timestamp,
  auth,
  bucket,
  db,
  projectId,
  pubsub,
  serverTimestamp,
};

