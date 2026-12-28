import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";
import { config } from "./middleware";

const runs = (url: string) => unstable_doesMiddlewareMatch({ config, url });

describe("middleware matcher (audit P-18)", () => {
  it("file publik tanpa login dilewati", () => {
    for (const url of [
      "/_next/static/chunks/main.js",
      "/_next/image?url=%2Fbrand%2Fcrustea-logo.png&w=64&q=75",
      "/manifest.webmanifest",
      "/sw.js",
      "/offline.html",
      "/favicon.ico",
      "/brand/crustea-logo.png",
      "/brand/kop-surat.png",
      "/icons/icon-192.png",
    ]) {
      expect(runs(url), url).toBe(false);
    }
  });

  it("alamat aplikasi berakhiran gambar tetap dicek sesi", () => {
    for (const url of [
      "/pengajuan/abc.png",
      "/tugas.png",
      "/admin/x.svg",
      "/prosedur/gambar/app-01.png",
      "/brand/sub/x.png",
      "/icons/x.svg",
      "/sw.js.map",
      "/offline.html/x",
    ]) {
      expect(runs(url), url).toBe(true);
    }
  });

  it("halaman biasa tetap dicek sesi", () => {
    for (const url of [
      "/",
      "/tugas",
      "/prosedur/gambar/app-01",
      "/investor",
      "/review-gaji",
      "/vendor-tiket/abc123",
      "/api/vendor-tiket/abc123",
      "/api/vendor-tiket/abc123/file/00000000-0000-0000-0000-000000000001",
      "/api/cron/notifikasi",
      "/api/cron/tugas-berulang",
    ]) {
      expect(runs(url), url).toBe(true);
    }
  });
});
