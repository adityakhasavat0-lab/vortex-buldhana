import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const downloadUrl = process.argv[2];
if (!downloadUrl || !/^http:\/\/(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./.test(downloadUrl)) {
  throw new Error("The APK QR must point to a private Wi-Fi address.");
}

mkdirSync(resolve(root, "data"), { recursive: true });
await QRCode.toFile(resolve(root, "data", "vortex-app-qr.png"), downloadUrl, {
  errorCorrectionLevel: "M",
  margin: 3,
  width: 480,
  color: { dark: "#090612", light: "#ffffff" }
});
console.log(`Generated an Android update QR for ${downloadUrl}.`);
