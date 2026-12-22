import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { httpError } from "./httpError.js";

const MIME_TO_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
};

const EXT_TO_MIME = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp"
};

export const MAX_POD_PHOTO_BYTES = 5 * 1024 * 1024;
const DEFAULT_UPLOAD_DIR = fileURLToPath(new URL("../../uploads/pod", import.meta.url));
const SAFE_POD_FILENAME = /^[A-Za-z0-9_-]+-[a-f0-9]{12}\.(jpg|png|webp)$/;

export function getPodUploadDir() {
  return process.env.POD_UPLOAD_DIR ? path.resolve(process.env.POD_UPLOAD_DIR) : DEFAULT_UPLOAD_DIR;
}

export function hasValidImageMagicBytes(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer)) return false;
  const type = String(mimeType || "").toLowerCase();
  if (type === "image/jpeg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (type === "image/png") {
    return (
      buffer.length >= 8
      && buffer[0] === 0x89
      && buffer[1] === 0x50
      && buffer[2] === 0x4e
      && buffer[3] === 0x47
      && buffer[4] === 0x0d
      && buffer[5] === 0x0a
      && buffer[6] === 0x1a
      && buffer[7] === 0x0a
    );
  }
  if (type === "image/webp") {
    return (
      buffer.length >= 12
      && buffer.subarray(0, 4).toString("ascii") === "RIFF"
      && buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

/**
 * Validates file type via both MIME header and magic bytes, then persists
 * the POD photo to the configured local upload directory.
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
  if (!hasValidImageMagicBytes(buffer, mimeType)) {
    throw httpError(400, "INVALID_INPUT", "Uploaded file content does not match the declared image format");
  }

  const safeTracking = String(trackingNumber || "POD").replace(/[^A-Za-z0-9_-]/g, "") || "POD";
  const filename = `${safeTracking}-${randomBytes(6).toString("hex")}.${ext}`;
  const uploadDir = getPodUploadDir();

  await mkdir(uploadDir, { recursive: true });
  await writeFile(path.join(uploadDir, filename), buffer);

  return { photoUrl: `/uploads/pod/${filename}` };
}

/**
 * Reads a stored POD photo safely after verifying filename format and directory containment.
 */
export async function readPodPhoto(photoUrl) {
  if (typeof photoUrl !== "string" || !photoUrl.startsWith("/uploads/pod/")) {
    throw httpError(404, "POD_PHOTO_NOT_FOUND", "POD photo not found");
  }
  const filename = path.posix.basename(photoUrl);
  if (!SAFE_POD_FILENAME.test(filename) || photoUrl !== `/uploads/pod/${filename}`) {
    throw httpError(400, "INVALID_INPUT", "Invalid POD photo path");
  }

  const uploadDir = getPodUploadDir();
  const resolvedPath = path.resolve(uploadDir, filename);
  if (!resolvedPath.startsWith(`${uploadDir}${path.sep}`)) {
    throw httpError(400, "INVALID_INPUT", "Invalid POD photo path");
  }

  const ext = path.extname(filename).slice(1).toLowerCase();
  try {
    const buffer = await readFile(resolvedPath);
    return { buffer, mimeType: EXT_TO_MIME[ext] || "application/octet-stream" };
  } catch {
    throw httpError(404, "POD_PHOTO_NOT_FOUND", "POD photo not found");
  }
}
