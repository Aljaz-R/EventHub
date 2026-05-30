"use strict";

const {createHash, randomUUID} = require("node:crypto");
const {onRequest} = require("firebase-functions/v2/https");
const {
  onDocumentCreated,
  onDocumentUpdated,
} = require("firebase-functions/v2/firestore");
const {
  onObjectDeleted,
  onObjectFinalized,
} = require("firebase-functions/v2/storage");
const {onMessagePublished} = require("firebase-functions/v2/pubsub");
const {onSchedule} = require("firebase-functions/v2/scheduler");
const {logger, setGlobalOptions} = require("firebase-functions/v2");
const {
  FieldValue,
  Timestamp,
  auth,
  bucket,
  db,
  pubsub,
  serverTimestamp,
} = require("./lib/firebase");
const {
  HttpError,
  applyCors,
  jsonBody,
  requireMethod,
  sendError,
  sendJson,
} = require("./lib/http");
const {
  ValidationError,
  attachmentInput,
  bookingInput,
  eventInput,
  profileInput,
  text,
} = require("./lib/validation");

setGlobalOptions({region: "europe-west1", maxInstances: 10});

const NOTIFICATION_TOPIC = "eventhub-notifications";

function asHttpError(error) {
  if (error instanceof ValidationError) {
    return new HttpError(400, error.message);
  }
  return error;
}

async function authenticatedUser(req) {
  const authorization = req.get("authorization") || "";
  const match = authorization.match(/^Bearer (.+)$/i);

  if (!match) {
    throw new HttpError(401, "Manjka Bearer žeton za avtentikacijo.");
  }

  try {
    const user = await auth.verifyIdToken(match[1]);
    await ensureProfile(user);
    return user;
  } catch (error) {
    logger.warn("Authentication failed", {message: error.message});
    throw new HttpError(401, "Žeton ni veljaven.");
  }
}

async function ensureProfile(user) {
  const ref = db.collection("profiles").doc(user.uid);
  const snapshot = await ref.get();

  if (!snapshot.exists) {
    await ref.set({
      email: user.email || "",
      displayName: user.name || user.email || "Uporabnik",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
}

function http(handler, {publicAccess = false} = {}) {
  return onRequest(async (req, res) => {
    if (applyCors(req, res)) return;

    try {
      const user = publicAccess ? null : await authenticatedUser(req);
      await handler(req, res, user);
    } catch (error) {
      sendError(res, asHttpError(error), logger);
    }
  });
}

function timestampJson(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate().toISOString();
  return new Date(value).toISOString();
}

function documentJson(snapshot) {
  const data = snapshot.data();
  return {
    id: snapshot.id,
    ...data,
    createdAt: timestampJson(data.createdAt),
    updatedAt: timestampJson(data.updatedAt),
    startsAt: timestampJson(data.startsAt),
  };
}

async function recordAudit(type, details = {}) {
  await db.collection("auditLogs").add({
    type,
    ...details,
    createdAt: serverTimestamp(),
  });
}

async function publishNotification(message) {
  await pubsub.topic(NOTIFICATION_TOPIC).publishMessage({json: message});
}

async function ownedEvent(eventId, userId) {
  const ref = db.collection("events").doc(eventId);
  const snapshot = await ref.get();

  if (!snapshot.exists) {
    throw new HttpError(404, "Dogodek ne obstaja.");
  }
  if (snapshot.data().organizerId !== userId) {
    throw new HttpError(403, "Dogodek lahko spremeni samo organizator.");
  }

  return {ref, snapshot};
}

exports.health = http(
  async (req, res) => {
    requireMethod(req, ["GET"]);
    sendJson(res, 200, {
      service: "eventhub-functions",
      status: "ok",
      timestamp: new Date().toISOString(),
    });
  },
  {publicAccess: true},
);

exports.getMyProfile = http(async (req, res, user) => {
  requireMethod(req, ["GET"]);
  const profile = await db.collection("profiles").doc(user.uid).get();
  sendJson(res, 200, documentJson(profile));
});

exports.updateMyProfile = http(async (req, res, user) => {
  requireMethod(req, ["POST"]);
  const input = profileInput(jsonBody(req));
  const ref = db.collection("profiles").doc(user.uid);

  await ref.set({...input, email: user.email || "", updatedAt: serverTimestamp()}, {
    merge: true,
  });
  sendJson(res, 200, documentJson(await ref.get()));
});

exports.createEvent = http(async (req, res, user) => {
  requireMethod(req, ["POST"]);
  const input = eventInput(jsonBody(req));
  const ref = db.collection("events").doc();

  await ref.set({
    ...input,
    startsAt: Timestamp.fromDate(input.startsAt),
    organizerId: user.uid,
    bookedSeats: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  sendJson(res, 201, documentJson(await ref.get()));
});

exports.listEvents = http(async (req, res) => {
  requireMethod(req, ["GET"]);
  const snapshot = await db.collection("events").orderBy("startsAt", "asc").limit(50).get();
  sendJson(res, 200, {items: snapshot.docs.map(documentJson)});
});

exports.updateEvent = http(async (req, res, user) => {
  requireMethod(req, ["POST"]);
  const body = jsonBody(req);
  const eventId = text(body.eventId, "eventId", {maxLength: 150});
  const input = eventInput(body);
  const {ref, snapshot} = await ownedEvent(eventId, user.uid);

  if (input.capacity < (snapshot.data().bookedSeats || 0)) {
    throw new HttpError(409, "Kapaciteta ne sme biti manjša od števila prijav.");
  }

  await ref.update({
    ...input,
    startsAt: Timestamp.fromDate(input.startsAt),
    updatedAt: serverTimestamp(),
  });
  sendJson(res, 200, documentJson(await ref.get()));
});

exports.createBooking = http(async (req, res, user) => {
  requireMethod(req, ["POST"]);
  const {eventId} = bookingInput(jsonBody(req));
  const eventRef = db.collection("events").doc(eventId);
  const bookingRef = db.collection("bookings").doc(`${eventId}_${user.uid}`);

  await db.runTransaction(async (transaction) => {
    const [eventSnapshot, bookingSnapshot] = await Promise.all([
      transaction.get(eventRef),
      transaction.get(bookingRef),
    ]);

    if (!eventSnapshot.exists) {
      throw new HttpError(404, "Dogodek ne obstaja.");
    }

    const event = eventSnapshot.data();
    if (event.startsAt.toDate() <= new Date()) {
      throw new HttpError(409, "Prijava na pretekli dogodek ni mogoča.");
    }
    if (bookingSnapshot.exists && bookingSnapshot.data().status === "confirmed") {
      throw new HttpError(409, "Na ta dogodek ste že prijavljeni.");
    }
    if ((event.bookedSeats || 0) >= event.capacity) {
      throw new HttpError(409, "Dogodek je zapolnjen.");
    }

    transaction.update(eventRef, {
      bookedSeats: FieldValue.increment(1),
      updatedAt: serverTimestamp(),
    });
    transaction.set(bookingRef, {
      eventId,
      eventTitle: event.title,
      userId: user.uid,
      email: user.email || "",
      status: "confirmed",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  sendJson(res, 201, documentJson(await bookingRef.get()));
});

exports.cancelBooking = http(async (req, res, user) => {
  requireMethod(req, ["POST"]);
  const body = jsonBody(req);
  const bookingId = text(body.bookingId, "bookingId", {maxLength: 300});
  const bookingRef = db.collection("bookings").doc(bookingId);

  await db.runTransaction(async (transaction) => {
    const bookingSnapshot = await transaction.get(bookingRef);
    if (!bookingSnapshot.exists) {
      throw new HttpError(404, "Prijava ne obstaja.");
    }

    const booking = bookingSnapshot.data();
    if (booking.userId !== user.uid) {
      throw new HttpError(403, "Prijavo lahko prekliče samo njen lastnik.");
    }
    if (booking.status === "cancelled") {
      throw new HttpError(409, "Prijava je že preklicana.");
    }

    const eventRef = db.collection("events").doc(booking.eventId);
    const eventSnapshot = await transaction.get(eventRef);
    if (eventSnapshot.exists) {
      transaction.update(eventRef, {
        bookedSeats: Math.max(0, (eventSnapshot.data().bookedSeats || 0) - 1),
        updatedAt: serverTimestamp(),
      });
    }

    transaction.update(bookingRef, {
      status: "cancelled",
      updatedAt: serverTimestamp(),
    });
  });

  sendJson(res, 200, documentJson(await bookingRef.get()));
});

exports.listMyBookings = http(async (req, res, user) => {
  requireMethod(req, ["GET"]);
  const snapshot = await db.collection("bookings").where("userId", "==", user.uid).limit(50).get();
  sendJson(res, 200, {items: snapshot.docs.map(documentJson)});
});

exports.uploadAttachment = http(async (req, res, user) => {
  requireMethod(req, ["POST"]);
  const input = attachmentInput(jsonBody(req));
  await ownedEvent(input.eventId, user.uid);

  const objectName = `event-attachments/${input.eventId}/${randomUUID()}-${input.filename}`;
  await bucket().file(objectName).save(input.bytes, {
    contentType: input.contentType,
    metadata: {
      metadata: {
        eventId: input.eventId,
        originalName: input.filename,
        userId: user.uid,
      },
    },
  });

  sendJson(res, 201, {objectName, message: "Priponka je bila naložena."});
});

exports.deleteAttachment = http(async (req, res, user) => {
  requireMethod(req, ["DELETE"]);
  const attachmentId = text(jsonBody(req).attachmentId, "attachmentId", {
    maxLength: 100,
  });
  const ref = db.collection("attachments").doc(attachmentId);
  const snapshot = await ref.get();

  if (!snapshot.exists) {
    throw new HttpError(404, "Priponka ne obstaja.");
  }

  const attachment = snapshot.data();
  await ownedEvent(attachment.eventId, user.uid);
  await bucket().file(attachment.objectName).delete({ignoreNotFound: true});
  await ref.delete();

  sendJson(res, 200, {message: "Priponka je bila izbrisana."});
});

exports.listMyNotifications = http(async (req, res, user) => {
  requireMethod(req, ["GET"]);
  const snapshot = await db.collection("notifications").where("userId", "==", user.uid).limit(50).get();
  const items = snapshot.docs
    .map(documentJson)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  sendJson(res, 200, {items});
});

exports.onEventCreated = onDocumentCreated("events/{eventId}", async (event) => {
  const data = event.data.data();
  await recordAudit("event.created", {
    eventId: event.params.eventId,
    userId: data.organizerId,
  });
  await publishNotification({
    type: "event-created",
    eventId: event.params.eventId,
    userId: data.organizerId,
    message: `Dogodek '${data.title}' je bil ustvarjen.`,
  });
});

exports.onBookingCreated = onDocumentCreated("bookings/{bookingId}", async (event) => {
  const data = event.data.data();
  await recordAudit("booking.created", {
    bookingId: event.params.bookingId,
    eventId: data.eventId,
    userId: data.userId,
  });
  await publishNotification({
    type: "booking-confirmed",
    bookingId: event.params.bookingId,
    eventId: data.eventId,
    userId: data.userId,
    message: `Prijava na dogodek '${data.eventTitle}' je potrjena.`,
  });
});

exports.onBookingUpdated = onDocumentUpdated("bookings/{bookingId}", async (event) => {
  const before = event.data.before.data();
  const after = event.data.after.data();
  if (before.status === after.status) return;

  await recordAudit("booking.status-changed", {
    bookingId: event.params.bookingId,
    eventId: after.eventId,
    userId: after.userId,
    status: after.status,
  });

  if (after.status === "cancelled") {
    await publishNotification({
      type: "booking-cancelled",
      bookingId: event.params.bookingId,
      eventId: after.eventId,
      userId: after.userId,
      message: `Prijava na dogodek '${after.eventTitle}' je preklicana.`,
    });
  }
});

function attachmentId(objectName) {
  return createHash("sha256").update(objectName).digest("hex").slice(0, 32);
}

exports.onAttachmentUploaded = onObjectFinalized(async (event) => {
  const object = event.data;
  if (!object.name || !object.name.startsWith("event-attachments/")) return;

  const metadata = object.metadata || {};
  const id = attachmentId(object.name);
  await db.collection("attachments").doc(id).set({
    objectName: object.name,
    eventId: metadata.eventId || object.name.split("/")[1],
    originalName: metadata.originalName || object.name.split("/").at(-1),
    uploadedBy: metadata.userId || "",
    contentType: object.contentType || "application/octet-stream",
    size: Number(object.size || 0),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await recordAudit("attachment.uploaded", {attachmentId: id, objectName: object.name});
});

exports.onAttachmentDeleted = onObjectDeleted(async (event) => {
  const object = event.data;
  if (!object.name || !object.name.startsWith("event-attachments/")) return;

  const id = attachmentId(object.name);
  await db.collection("attachments").doc(id).delete();
  await recordAudit("attachment.deleted", {attachmentId: id, objectName: object.name});
});

exports.deliverNotification = onMessagePublished(NOTIFICATION_TOPIC, async (event) => {
  const message = event.data.message.json;
  if (!message || !message.userId) {
    logger.warn("Notification ignored because userId is missing", {message});
    return;
  }

  await db.collection("notifications").add({
    ...message,
    read: false,
    createdAt: serverTimestamp(),
  });
  logger.info("Notification delivered", {type: message.type, userId: message.userId});
});

exports.sendEventReminders = onSchedule("every day 08:00", async () => {
  const now = Timestamp.now();
  const inTwentyFourHours = Timestamp.fromMillis(now.toMillis() + 24 * 60 * 60 * 1000);
  const events = await db
    .collection("events")
    .where("startsAt", ">=", now)
    .where("startsAt", "<=", inTwentyFourHours)
    .get();

  let sent = 0;
  for (const eventSnapshot of events.docs) {
    const bookings = await db
      .collection("bookings")
      .where("eventId", "==", eventSnapshot.id)
      .where("status", "==", "confirmed")
      .get();

    for (const bookingSnapshot of bookings.docs) {
      const booking = bookingSnapshot.data();
      await publishNotification({
        type: "event-reminder",
        bookingId: bookingSnapshot.id,
        eventId: eventSnapshot.id,
        userId: booking.userId,
        message: `Opomnik: dogodek '${eventSnapshot.data().title}' bo v naslednjih 24 urah.`,
      });
      sent += 1;
    }
  }

  logger.info("Scheduled reminders published", {sent});
});

