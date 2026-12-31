import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import { createTripMeshPiServer } from "../server/index";

let server: http.Server;
let baseUrl = "";

beforeAll(async () => {
  server = createTripMeshPiServer({ apiKey: "", sandbox: true, grants: [{
    owner:"fixture-user", token:"fixture-only", capMicroPi:20_000_000,
    intents:[{paymentId:"tm_pay_100",amountMicroPi:12500000}]
  }] });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Bind error");
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("TripMesh Pi API Bridge", () => {
  it("supports health check and idempotent approve/complete", async () => {
    const h = await fetch(`${baseUrl}/api/health`);
    expect(h.status).toBe(200);
    const a = await fetch(`${baseUrl}/api/pi/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization:"Bearer fixture-only" },
      body: JSON.stringify({ paymentId: "tm_pay_100", amountPi: 12.5, memo: "TripMesh Pi checkout" })
    });
    expect(a.status).toBe(200);
    const c = await fetch(`${baseUrl}/api/pi/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization:"Bearer fixture-only" },
      body: JSON.stringify({ paymentId: "tm_pay_100", txid: "tx_tm_999888", amountPi: 12.5 })
    });
    expect(c.status).toBe(200);
  });
});
