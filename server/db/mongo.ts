import { MongoClient } from "mongodb";
export function database(uri?: string) {
  const client = uri
    ? new MongoClient(uri, { serverSelectionTimeoutMS: 3000 })
    : null;
  return {
    async ping() {
      if (!client) throw new Error("Missing MONGODB_URI");
      await client.db().command({ ping: 1 });
    },
    close: async () => client?.close(),
  };
}
