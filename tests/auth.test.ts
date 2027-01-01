import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import { createServer } from "node:http";
import type { Collection, WithId } from "mongodb";
import { createAuthService } from "../server/services/auth";
import type { OtpChallengeRecord, UserRecord } from "../server/db/mongo";
import { authRoutes } from "../server/routes/auth";

function memoryCollection<T extends { _id: string }>(): Collection<T> {
  const documents = new Map<string, T>();
  const collection: Record<string, (...args: any[]) => any> = {
    async findOne(query: Record<string, unknown>) {
      const match = [...documents.values()].find((document) =>
        Object.entries(query).every(([key, value]) => {
          if (typeof value === "object" && value !== null) {
            const operators = value as Record<string, unknown>;
            if ("$exists" in operators) {
              return key in document === operators.$exists;
            }
            if ("$gt" in operators) {
              return (
                new Date(
                  document[key as keyof T] as unknown as string,
                ).getTime() > new Date(operators.$gt as Date).getTime()
              );
            }
            if ("$lt" in operators) {
              return Number(document[key as keyof T]) < Number(operators.$lt);
            }
          }
          return document[key as keyof T] === value;
        }),
      );
      return (match as WithId<T> | undefined) ?? null;
    },
    async insertOne(document: T) {
      documents.set(document._id, structuredClone(document));
      return { acknowledged: true, insertedId: document._id };
    },
    async updateMany(
      filter: Record<string, unknown>,
      update: { $set: Partial<T> },
    ) {
      let modifiedCount = 0;
      for (const document of documents.values()) {
        const matched = Object.entries(filter).every(([key, value]) => {
          if (
            typeof value === "object" &&
            value !== null &&
            "$exists" in value
          ) {
            return key in document === (value as { $exists: boolean }).$exists;
          }
          return document[key as keyof T] === value;
        });
        if (matched) {
          Object.assign(document, update.$set);
          modifiedCount++;
        }
      }
      return { acknowledged: true, modifiedCount, matchedCount: modifiedCount };
    },
    async updateOne(
      filter: Record<string, unknown>,
      update: { $set: Partial<T> },
    ) {
      const document = await this.findOne(filter);
      if (document) Object.assign(document, update.$set);
      return {
        acknowledged: true,
        modifiedCount: document ? 1 : 0,
        matchedCount: document ? 1 : 0,
      };
    },
    async findOneAndUpdate(
      filter: Record<string, unknown>,
      update: { $inc?: Record<string, number>; $set?: Partial<T> },
    ) {
      const document = await this.findOne(filter);
      if (!document) return null;
      const before = structuredClone(document);
      for (const [key, amount] of Object.entries(update.$inc ?? {})) {
        (document as Record<string, unknown>)[key] =
          Number((document as Record<string, unknown>)[key] ?? 0) + amount;
      }
      Object.assign(document, update.$set);
      return before;
    },
  };
  return collection as unknown as Collection<T>;
}

test("OTP verifies once, expires after ten minutes, and stops after five attempts", async () => {
  const users = memoryCollection<UserRecord>();
  const challenges = memoryCollection<OtpChallengeRecord>();
  const delivered: string[] = [];
  let now = new Date("2026-12-25T08:00:00Z");
  const auth = createAuthService(
    users,
    challenges,
    async (_email, code) => {
      delivered.push(code);
    },
    () => now,
  );

  const created = await auth.signup(
    " Candidate@Example.com ",
    "a long safe password",
  );
  assert.equal(created.email, "candidate@example.com");
  assert.equal(delivered.length, 1);
  assert.equal(
    (await users.findOne({ email: created.email }))?.passwordHash?.includes(
      "a long safe password",
    ),
    false,
  );

  const wrongCode = delivered[0] === "111111" ? "222222" : "111111";
  for (let attempt = 1; attempt <= 4; attempt++) {
    await assert.rejects(auth.verifyCode(created.email, wrongCode), {
      code: "INVALID_CODE",
    });
  }
  await assert.rejects(auth.verifyCode(created.email, wrongCode), {
    code: "TOO_MANY_ATTEMPTS",
  });
  await assert.rejects(auth.verifyCode(created.email, delivered[0]), {
    code: "TOO_MANY_ATTEMPTS",
  });

  await auth.resendCode(created.email);
  assert.equal(delivered.length, 2);
  const verified = await auth.verifyCode(created.email, delivered[1]);
  assert.equal(verified.email, created.email);
  await assert.rejects(auth.verifyCode(created.email, delivered[1]));
  assert.equal(
    (await auth.login(created.email, "a long safe password")).userId,
    created.userId,
  );
  await assert.rejects(auth.login(created.email, "wrong password"));

  const secondEmail = "expires@example.com";
  await auth.signup(secondEmail, "a long safe password");
  const expiringCode = delivered[2];
  now = new Date(now.getTime() + 10 * 60 * 1000);
  await assert.rejects(auth.verifyCode(secondEmail, expiringCode), {
    code: "INVALID_CODE",
  });
});

test("only the configured verified account is a platform admin", async () => {
  const users = memoryCollection<UserRecord>();
  const challenges = memoryCollection<OtpChallengeRecord>();
  const sendCode = async () => {};
  const admin = {
    _id: "admin-id",
    email: "admin@example.com",
    emailVerified: false,
    createdAt: new Date(),
  };
  await users.insertOne(admin);
  const auth = createAuthService(users, challenges, sendCode, undefined, admin._id);
  assert.equal(await auth.getUser(admin._id), null);

  await users.updateOne({ _id: admin._id }, { $set: { emailVerified: true } });
  assert.equal((await auth.getUser(admin._id))?.isPlatformAdmin, true);

  await users.insertOne({
    ...admin,
    _id: "other-id",
    email: "other@example.com",
    emailVerified: true,
  });
  assert.equal((await auth.getUser("other-id"))?.isPlatformAdmin, false);
  const disabled = createAuthService(users, challenges, sendCode, undefined, "");
  assert.equal((await disabled.getUser(admin._id))?.isPlatformAdmin, false);
});

test("auth routes set a session after verification and protect the profile", async (t) => {
  const users = memoryCollection<UserRecord>();
  const challenges = memoryCollection<OtpChallengeRecord>();
  let delivered = "";
  const auth = createAuthService(users, challenges, async (_email, code) => {
    delivered = code;
  });
  const secret = "a-test-signing-secret-with-more-than-thirty-two-characters";
  const server = createServer(
    express().use(express.json()).use("/api/auth", authRoutes(auth, secret)),
  );
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/api/auth`;

  const denied = await fetch(url + "/me");
  assert.equal(denied.status, 401);
  const signup = await fetch(url + "/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "interviewer@example.com",
      password: "a long safe password",
      role: "platform_admin",
      isPlatformAdmin: true,
    }),
  });
  assert.equal(signup.status, 201);
  const verify = await fetch(url + "/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "interviewer@example.com", code: delivered }),
  });
  assert.equal(verify.status, 200);
  const cookie = verify.headers.get("set-cookie");
  assert.match(cookie ?? "", /HttpOnly/i);
  assert.match(cookie ?? "", /SameSite=Lax/i);
  const me = await fetch(url + "/me", { headers: { Cookie: cookie ?? "" } });
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), {
    data: { email: "interviewer@example.com", isPlatformAdmin: false },
  });
});
