/**
 * File-backed store for checkout sessions + processed webhook event ids.
 * Swap for Redis/DB in production; the shape is what matters.
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, ".data");
const SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");
const EVENTS_FILE = path.join(DATA_DIR, "processed-events.json");

function ensure() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(SESSIONS_FILE)) fs.writeFileSync(SESSIONS_FILE, "{}");
  if (!fs.existsSync(EVENTS_FILE)) fs.writeFileSync(EVENTS_FILE, "{}");
}

function readJson(file) {
  ensure();
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, data) {
  ensure();
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

export function saveSession(session) {
  const all = readJson(SESSIONS_FILE);
  all[session.id] = session;
  if (session.paymentIntentId) {
    all[`pi:${session.paymentIntentId}`] = session.id;
  }
  writeJson(SESSIONS_FILE, all);
  return session;
}

export function getSession(id) {
  const all = readJson(SESSIONS_FILE);
  return all[id] || null;
}

export function getSessionByPaymentIntentId(paymentIntentId) {
  const all = readJson(SESSIONS_FILE);
  const sessionId = all[`pi:${paymentIntentId}`];
  if (!sessionId) return null;
  return all[sessionId] || null;
}

export function updateSession(id, patch) {
  const session = getSession(id);
  if (!session) return null;
  const next = { ...session, ...patch, updatedAt: new Date().toISOString() };
  return saveSession(next);
}

/** Returns true if this event id was already processed (duplicate webhook). */
export function markEventProcessed(eventId) {
  if (!eventId) return false;
  const all = readJson(EVENTS_FILE);
  if (all[eventId]) return true;
  all[eventId] = { at: new Date().toISOString() };
  const ids = Object.keys(all);
  if (ids.length > 500) {
    ids.slice(0, ids.length - 500).forEach((id) => delete all[id]);
  }
  writeJson(EVENTS_FILE, all);
  return false;
}
