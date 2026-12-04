import { describe, expect, it } from "vitest";
import { isPushEndpoint } from "./push-endpoint";

describe("isPushEndpoint (audit P-19)", () => {
  it("menerima alamat layanan push resmi", () => {
    for (const url of [
      "https://fcm.googleapis.com/fcm/send/abc:APA91b",
      "https://fcm.googleapis.com/wp/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
      "https://wns2-sg2p.notify.windows.com/w/?token=BQYAAA",
      "https://web.push.apple.com/QGuQyavXut",
      "https://FCM.googleapis.com/fcm/send/x",
    ]) {
      expect(isPushEndpoint(url), url).toBe(true);
    }
  });

  it("menolak alamat lain", () => {
    for (const url of [
      "https://example.com/push",
      "http://fcm.googleapis.com/fcm/send/x",
      "https://fcm.googleapis.com:8443/fcm/send/x",
      "https://fcm.googleapis.com@evil.example/x",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evilfcm.googleapis.com.example/x",
      "https://notfcm-googleapis.com/x",
      "https://evil.example/fcm.googleapis.com/",
      "https://evil.example\\@fcm.googleapis.com/x",
      "https://169.254.169.254/latest/meta-data/",
      "https://localhost/x",
      "https://fcm.googleapis.com",
      `https://fcm.googleapis.com/${"a".repeat(1000)}`,
      "",
      null,
      42,
    ]) {
      expect(isPushEndpoint(url), String(url)).toBe(false);
    }
  });
});
