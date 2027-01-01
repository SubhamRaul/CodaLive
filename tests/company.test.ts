import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import {
  database,
  type CompanyRecord,
  type MembershipRecord,
} from "../server/db/mongo";

async function setupDatabase(t: TestContext) {
  const mongo = await MongoMemoryServer.create({
    binary: { version: "8.3.16" },
    instance: { launchTimeout: 60000 },
  });
  const db = database(mongo.getUri());
  t.after(async () => {
    await db.close();
    await mongo.stop();
  });

  return db.connect();
}

test("a pending company can be saved and read by ID", async (t) => {
  const { companies } = await setupDatabase(t);
  const now = new Date();
  const company: CompanyRecord = {
    _id: randomUUID(),
    name: "Example Labs",
    website: "https://example.com",
    requesterId: randomUUID(),
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };

  await companies.insertOne(company);
  const saved = await companies.findOne({ _id: company._id });
  assert.deepEqual(saved, company);
});

test("membership is unique per company, user and role", async (t) => {
  const { memberships } = await setupDatabase(t);
  const now = new Date();
  const membership: MembershipRecord = {
    _id: randomUUID(),
    companyId: randomUUID(),
    userId: randomUUID(),
    role: "interviewer",
    status: "pending",
    designation: "Senior Engineer",
    department: "Engineering",
    createdAt: now,
    updatedAt: now,
  };
  await memberships.insertOne(membership);
  assert.deepEqual(await memberships.findOne({ _id: membership._id }), membership);

  // A fresh document ID must not bypass the membership index.
  await assert.rejects(
    memberships.insertOne({ ...membership, _id: randomUUID() }),
    { code: 11000 },
  );

  await memberships.insertMany([
    { ...membership, _id: randomUUID(), companyId: randomUUID() },
    { ...membership, _id: randomUUID(), userId: randomUUID() },
    { ...membership, _id: randomUUID(), role: "company_admin" },
  ]);
  assert.equal(await memberships.countDocuments(), 4);
});
