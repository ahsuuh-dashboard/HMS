import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { createConnection } from "node:net";
import { Types } from "mongoose";
import type { ClinicalAttachmentType } from "@medaxis/validation";
import {
  auditTenant,
  writeTenant,
  type TenantOperation,
} from "../auth/tenant-operation.js";
import { HttpError } from "../http-error.js";
import { ClinicalAttachment } from "./models.js";
import { attachment, requireVisit } from "./service.js";

export const attachmentLimit = 2 * 1024 * 1024;
export type AttachmentServices = {
  key?: Buffer;
  active?: { id: string; keys: ReadonlyMap<string, Buffer> };
  requireActiveKey?: boolean;
  scan?: (bytes: Buffer) => Promise<boolean>;
};
const unavailable = () =>
  new HttpError(
    503,
    "ATTACHMENTS_UNAVAILABLE",
    "Clinical attachment storage or scanning is unavailable.",
  );
const unavailableFile = () =>
  new HttpError(404, "ATTACHMENT_NOT_FOUND", "The attachment was not found.");
const types: Record<
  Exclude<ClinicalAttachmentType, "text/plain">,
  { extension: RegExp; signature: Buffer }
> = {
  "application/pdf": { extension: /\.pdf$/i, signature: Buffer.from("%PDF-") },
  "image/png": {
    extension: /\.png$/i,
    signature: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  },
  "image/jpeg": {
    extension: /\.jpe?g$/i,
    signature: Buffer.from([255, 216, 255]),
  },
};
function validContent(
  name: string,
  mediaType: ClinicalAttachmentType,
  bytes: Buffer,
) {
  if (mediaType === "text/plain") {
    if (!/\.txt$/i.test(name)) return false;
    try {
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      for (const character of decoded) {
        const code = character.charCodeAt(0);
        if (
          code === 127 ||
          (code < 32 && code !== 9 && code !== 10 && code !== 13)
        )
          return false;
      }
      return true;
    } catch {
      return false;
    }
  }
  const { extension, signature } = types[mediaType];
  return (
    extension.test(name) &&
    bytes.subarray(0, signature.length).equals(signature)
  );
}
const associatedData = (
  hospitalId: Types.ObjectId,
  encounterId: Types.ObjectId,
  id: Types.ObjectId,
  keyId?: string | null,
) =>
  Buffer.from(
    [hospitalId, encounterId, id, ...(keyId ? [keyId] : [])]
      .map(String)
      .join(":"),
  );

let activeScans = 0;
async function scanAttachment(
  scan: NonNullable<AttachmentServices["scan"]>,
  bytes: Buffer,
) {
  if (activeScans >= 4) throw unavailable();
  activeScans++;
  try {
    return await scan(bytes);
  } catch {
    throw unavailable();
  } finally {
    activeScans--;
  }
}

export function localClamd(port: number) {
  return (bytes: Buffer) =>
    new Promise<boolean>((resolve, reject) => {
      const socket = createConnection({ host: "127.0.0.1", port });
      let reply = "";
      const deadline = setTimeout(() => finish(), 10_000);
      function finish(result?: boolean) {
        clearTimeout(deadline);
        socket.destroy();
        if (result === undefined) reject(unavailable());
        else resolve(result);
      }
      socket.once("connect", () => {
        const size = Buffer.alloc(4);
        size.writeUInt32BE(bytes.length);
        socket.write(
          Buffer.concat([
            Buffer.from("zINSTREAM\0"),
            size,
            bytes,
            Buffer.alloc(4),
          ]),
        );
      });
      socket.on("data", (chunk: Buffer) => {
        reply += chunk.toString("utf8");
        if (reply.length > 2048) {
          finish();
          return;
        }
        const end = reply.indexOf("\0");
        if (end < 0) return;
        const result = reply.slice(0, end);
        if (result === "stream: OK") finish(true);
        else if (/^stream: .+ FOUND$/.test(result)) finish(false);
        else finish();
      });
      socket.once("error", () => finish());
      socket.once("end", () => finish());
    });
}

export async function uploadAttachment(
  access: TenantOperation,
  visitId: Types.ObjectId,
  name: string,
  mediaType: ClinicalAttachmentType,
  bytes: Buffer,
  services?: AttachmentServices,
) {
  await requireVisit(access, visitId);
  if (!services?.scan) throw unavailable();
  if (
    !bytes.length ||
    bytes.length > attachmentLimit ||
    !validContent(name, mediaType, bytes)
  ) {
    throw new HttpError(
      422,
      "INVALID_ATTACHMENT",
      "The file type, extension, or contents are invalid.",
    );
  }
  const keyId = services.active?.id;
  if (services.requireActiveKey && !keyId) throw unavailable();
  const key = keyId ? services.active?.keys.get(keyId) : services.key;
  if (!key) throw unavailable();
  const clean = await scanAttachment(services.scan, bytes);
  if (!clean) {
    await auditTenant(
      access,
      visitId,
      "CLINICAL_ATTACHMENT_REJECTED",
      undefined,
      "DENIED",
    );
    throw new HttpError(
      422,
      "ATTACHMENT_REJECTED",
      "The file did not pass the attachment scan.",
    );
  }
  const id = new Types.ObjectId();
  const hospitalId = access.tenant.hospitalId;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(associatedData(hospitalId, visitId, id, keyId));
  const payload = Buffer.concat([cipher.update(bytes), cipher.final()]);
  const tag = cipher.getAuthTag();
  return writeTenant(access, async (session) => {
    await requireVisit(access, visitId, session);
    const row = await new ClinicalAttachment({
      _id: id,
      hospitalId,
      encounterId: visitId,
      ownerId: access.tenant.userId,
      name,
      mediaType,
      size: bytes.length,
      uploadedAt: new Date(),
      payload,
      ...(keyId ? { keyId } : {}),
      iv,
      tag,
    }).save({ session });
    await auditTenant(access, id, "CLINICAL_ATTACHMENT_UPLOADED", session);
    return attachment(row);
  });
}
export async function downloadAttachment(
  access: TenantOperation,
  visitId: Types.ObjectId,
  id: Types.ObjectId,
  services?: AttachmentServices,
) {
  await requireVisit(access, visitId);
  const hospitalId = access.tenant.hospitalId;
  const row = await ClinicalAttachment.findOne({
    _id: id,
    hospitalId,
    encounterId: visitId,
  }).select("+payload +iv +tag");
  if (!row) throw unavailableFile();
  const key = row.keyId ? services?.active?.keys.get(row.keyId) : services?.key;
  if (!key) throw unavailable();
  const cipher = createDecipheriv("aes-256-gcm", key, row.iv);
  cipher.setAAD(associatedData(hospitalId, visitId, id, row.keyId));
  cipher.setAuthTag(row.tag);
  const bytes = Buffer.concat([cipher.update(row.payload), cipher.final()]);
  await auditTenant(access, id, "CLINICAL_ATTACHMENT_DOWNLOADED");
  return { name: row.name, mediaType: row.mediaType, bytes };
}
