import mongoose from "mongoose";

let connecting;

export async function connectDB() {
  if (!connecting) {
    connecting = mongoose.connect(process.env.MONGODB_URI, {
      dbName: process.env.MONGODB_DB || undefined,
    });
  }
  return connecting;
}

export async function getDB() {
  await connectDB();
  return mongoose.connection.db;
}