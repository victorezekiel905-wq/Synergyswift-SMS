/**
 * Live sessions on the server: the camera code phones type (6 characters without look-alikes,
 * kept only as a hash), each phone's secret token (kept only as a hash), and the checks on what
 * a phone may send. Server only.
 */
import { createHash, randomBytes, randomInt } from "crypto";
import { z } from "zod";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;
/** Wrong codes allowed per network in 15 minutes. */
export const MAX_WRONG_CODES = 10;
/** A phone not heard from for this long is shown as disconnected. */
export const CAMERA_STALE_MS = 15_000;
/** Messages between phone and console are deleted after this long. */
export const SIGNAL_TTL_MS = 5 * 60_000;

export function newCameraCode(): string {
  return Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
}
export const normalizeCameraCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const isCameraCodeShape = (s: string) => new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`).test(normalizeCameraCode(s));
export const hashCameraCode = (s: string) => createHash("sha256").update(`studio-code:${normalizeCameraCode(s)}`).digest("hex");

export const newCameraToken = () => randomBytes(32).toString("base64url");
export const isTokenShape = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);
export const hashCameraToken = (s: string) => createHash("sha256").update(`studio-token:${s}`).digest("hex");

/** WebRTC messages. Sizes are capped; SDP and candidates are plain text. */
export const SignalSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("offer"), body: z.object({ type: z.literal("offer"), sdp: z.string().max(16000) }) }),
  z.object({ kind: z.literal("answer"), body: z.object({ type: z.literal("answer"), sdp: z.string().max(16000) }) }),
  z.object({ kind: z.literal("ice"), body: z.object({ candidate: z.string().max(1000), sdpMid: z.string().max(64).nullish(), sdpMLineIndex: z.number().int().min(0).max(64).nullish() }) }),
  z.object({ kind: z.literal("bye"), body: z.object({}).passthrough().default({}) })
]);

/** What the operator may ask a phone to do. */
export const CommandSchema = z.object({
  facing: z.enum(["front", "back"]).optional(),
  quality: z.enum(["low", "medium", "high"]).optional(),
  torch: z.boolean().optional(),
  mute: z.boolean().optional(),
  message: z.string().max(140).optional(),
  reconnect: z.boolean().optional()
}).strict();

/** Camera status as the console shows it. */
export function cameraState(c: { status: string; last_seen: string }, now = Date.now()): "waiting" | "live" | "lost" | "refused" | "left" {
  if (c.status === "refused" || c.status === "left") return c.status;
  if (now - Date.parse(c.last_seen) > CAMERA_STALE_MS) return "lost";
  return c.status === "approved" ? "live" : "waiting";
}
