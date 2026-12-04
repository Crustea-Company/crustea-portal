import { describe, expect, it } from "vitest";
import { clientIp } from "@/lib/client-ip";

const hdr = (o: Record<string, string>) => new Headers(o);

// Audit S-25: alamat untuk batas percobaan kode tidak bisa dipilih pengunjung.
describe("clientIp", () => {
  it("CF-Connecting-IP diutamakan, X-Forwarded-For palsu diabaikan", () => {
    expect(clientIp(hdr({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.2.3.4, 203.0.113.7" }))).toBe(
      "203.0.113.7",
    );
  });

  it("tanpa Cloudflare: entri terakhir X-Forwarded-For (dari proxy), bukan entri pertama kiriman pengunjung", () => {
    expect(clientIp(hdr({ "x-forwarded-for": "8.8.8.8, 198.51.100.20" }))).toBe("198.51.100.20");
  });

  it("isian yang bukan alamat IP diabaikan", () => {
    expect(clientIp(hdr({ "cf-connecting-ip": "orang-lain", "x-real-ip": "2001:DB8::1" }))).toBe("2001:db8::1");
    expect(clientIp(hdr({ "x-forwarded-for": "<script>" }))).toBe("tanpa-ip");
  });

  it("tanpa header = tanpa-ip", () => {
    expect(clientIp(hdr({}))).toBe("tanpa-ip");
  });
});
