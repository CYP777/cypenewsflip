import { MongoClient } from "mongodb";

let client;

export async function getDB() {
  if (!client) {
    client = new MongoClient(process.env.MONGODB_URI);
    await client.connect();
  }
  return client.db(process.env.MONGODB_DB || undefined);
}

export async function closeDB() {
  await client?.close();
  client = undefined;
}

export async function ensureIndexes(db) {
  await db.collection("issues").createIndex({ issueDate: 1 }, { unique: true });
  await db.collection("issues").createIndex({ status: 1, publishAt: -1 });
  await db.collection("jobs").createIndex({ type: 1, startedAt: -1 });
  await db.collection("auditLogs").createIndex({ targetType: 1, targetId: 1, at: -1 });
  await db.collection("uploads").createIndex({ status: 1, issueDate: 1 });
}