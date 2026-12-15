import mongoose from "mongoose";

export function connectDatabase(uri: string) {
  return mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
}

export async function isDatabaseReady(): Promise<boolean> {
  const { db, readyState } = mongoose.connection;
  if (readyState !== 1 || !db) return false;

  try {
    await db.command({ ping: 1 }, { timeoutMS: 1000 });
    return true;
  } catch {
    return false;
  }
}
