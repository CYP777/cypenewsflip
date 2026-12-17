import mongoose from "mongoose";

let connecting;

export async function connectDb() {
  if (!connecting) {
    connecting = mongoose.connect(process.env.MONGODB_URI, {
      dbName: process.env.MONGODB_DB,
    });
  }
  return connecting;
}