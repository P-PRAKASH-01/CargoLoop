import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { httpError } from "./httpError.js";

const MIME_TO_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
};

export const MAX_POD_PHOTO_BYTES = 5 * 1024 * 1024;
const DEFAULT_UPLOAD_DIR = fileURLToPath(new URL("../../uploads/pod", import.meta.url));

export function getPodUploadDir() {
  return process.env.POD_UPLOAD_DIR ? path.resolve(process.env.POD_UPLOAD_DIR) : DEFAULT_UPLOAD_DIR;
}

/**
 * Validates and persists a POD photo to local disk (or configured storage).
 */
export async function savePodPhoto({ buffer, mimeType, trackingNumber }) {
  const ext = MIME_TO_EXT[String(mimeType || "").toLowerCase()];
  if (!ext) {
    throw httpError(400, "INVALID_INPUT", "Photo must be a JPEG, PNG, or WebP image");
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw httpError(400, "INVALID_INPUT", "Photo payload must not be empty");
  }
  if (buffer.length > MAX_POD_PHOTO_BYTES) {
    throw httpError(413, "PAYLOAD_TOO_LARGE", "Photo must be 5 MB or smaller");
  }

  const safeTracking = String(trackingNumber || "POD").replace(/[^A-Za-z0-9_-]/g, "");
  const filename = `${safeTracking}-${randomBytes(6).toString("hex")}.${ext}`;
  const uploadDir = getPodUploadDir();

  await mkdir(uploadDir, { recursive: true });
  await writeFile(path.join(uploadDir, filename), buffer);

  return { photoUrl: `/uploads/pod/${filename}` };
}
