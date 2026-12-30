import { inflateRawSync } from "node:zlib";

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;
export const PDF_CONTENT_TYPE = "application/pdf";
export const DOCX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export type ResumeValidation = { ok: true; type: "pdf" | "docx" } | { ok: false; error: string };

type ZipEntry = { name: string; method: number; checksum: number; compressedSize: number; uncompressedSize: number; offset: number };

function crc32(bytes: Buffer) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipEntries(bytes: Buffer): Map<string, ZipEntry> | null {
  const minimum = Math.max(0, bytes.length - 65557);
  let eocd = -1;
  for (let offset = bytes.length - 22; offset >= minimum; offset -= 1) {
    if (bytes.readUInt32LE(offset) === 0x06054b50) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) return null;

  const diskNumber = bytes.readUInt16LE(eocd + 4);
  const centralDisk = bytes.readUInt16LE(eocd + 6);
  const diskEntries = bytes.readUInt16LE(eocd + 8);
  const totalEntries = bytes.readUInt16LE(eocd + 10);
  const centralSize = bytes.readUInt32LE(eocd + 12);
  const centralOffset = bytes.readUInt32LE(eocd + 16);
  const commentSize = bytes.readUInt16LE(eocd + 20);
  if (diskNumber || centralDisk || diskEntries !== totalEntries || totalEntries > 2048 || centralSize > bytes.length || centralOffset + centralSize > eocd || eocd + 22 + commentSize > bytes.length) return null;

  const entries = new Map<string, ZipEntry>();
  let offset = centralOffset;
  for (let index = 0; index < totalEntries; index += 1) {
    if (offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== 0x02014b50) return null;
    const flags = bytes.readUInt16LE(offset + 8);
    const method = bytes.readUInt16LE(offset + 10);
    const checksum = bytes.readUInt32LE(offset + 16);
    const compressedSize = bytes.readUInt32LE(offset + 20);
    const uncompressedSize = bytes.readUInt32LE(offset + 24);
    const nameSize = bytes.readUInt16LE(offset + 28);
    const extraSize = bytes.readUInt16LE(offset + 30);
    const entryCommentSize = bytes.readUInt16LE(offset + 32);
    const localOffset = bytes.readUInt32LE(offset + 42);
    const end = offset + 46 + nameSize + extraSize + entryCommentSize;
    if (end > bytes.length || (flags & 1) !== 0 || (method !== 0 && method !== 8) || compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) return null;
    const name = bytes.toString("utf8", offset + 46, offset + 46 + nameSize);
    if (!name || name.includes("..") || name.startsWith("/") || entries.has(name)) return null;
    entries.set(name, { name, method, checksum, compressedSize, uncompressedSize, offset: localOffset });
    offset = end;
  }
  return offset === centralOffset + centralSize ? entries : null;
}

function readZipEntry(bytes: Buffer, entry: ZipEntry): Buffer | null {
  const offset = entry.offset;
  if (offset + 30 > bytes.length || bytes.readUInt32LE(offset) !== 0x04034b50) return null;
  const flags = bytes.readUInt16LE(offset + 6);
  const method = bytes.readUInt16LE(offset + 8);
  const nameSize = bytes.readUInt16LE(offset + 26);
  const extraSize = bytes.readUInt16LE(offset + 28);
  if ((flags & 1) !== 0 || method !== entry.method) return null;
  const dataStart = offset + 30 + nameSize + extraSize;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > bytes.length || bytes.toString("utf8", offset + 30, offset + 30 + nameSize) !== entry.name) return null;
  const compressed = bytes.subarray(dataStart, dataEnd);
  try {
    const content = entry.method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed, { maxOutputLength: 10 * 1024 * 1024 });
    return content.length === entry.uncompressedSize && crc32(content) === entry.checksum ? content : null;
  } catch {
    return null;
  }
}

function isDocx(bytes: Buffer) {
  const entries = zipEntries(bytes);
  if (!entries) return false;
  const typesEntry = entries.get("[Content_Types].xml");
  const relsEntry = entries.get("_rels/.rels");
  const documentEntry = entries.get("word/document.xml");
  if (!typesEntry || !relsEntry || !documentEntry) return false;
  if (typesEntry.uncompressedSize > 256 * 1024 || relsEntry.uncompressedSize > 256 * 1024 || documentEntry.uncompressedSize > 10 * 1024 * 1024) return false;
  const types = readZipEntry(bytes, typesEntry)?.toString("utf8");
  const rels = readZipEntry(bytes, relsEntry)?.toString("utf8");
  const document = readZipEntry(bytes, documentEntry)?.toString("utf8");
  return Boolean(types && rels && document
    && /<Types(?:\s|>)/.test(types)
    && /PartName=["']\/word\/document\.xml["']/.test(types)
    && /ContentType=["']application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document\.main\+xml["']/.test(types)
    && /<Relationships(?:\s|>)/.test(rels)
    && /relationships\/officeDocument/.test(rels)
    && /Target=["']\/?word\/document\.xml["']/.test(rels)
    && /<w:document(?:\s|>)/.test(document)
    && /<w:body(?:\s|>)/.test(document)
    && /<\/w:body>/.test(document)
    && /<\/w:document>/.test(document));
}

// PDF readers look for the end mark in the last 1,024 bytes, so programs may leave a few bytes behind it.
const PDF_TAIL_BYTES = 1024;

/** The last "number generation obj", because a file that was saved again repeats a changed object. */
function pdfObject(source: string, number: string, generation: string) {
  let start = -1;
  for (const match of source.matchAll(new RegExp(`(?:^|\\s)${number}\\s+${generation}\\s+obj\\b`, "g"))) start = match.index;
  const end = start < 0 ? -1 : source.indexOf("endobj", start);
  return end < 0 ? "" : source.slice(start, end);
}

/** A compressed object table, used by newer programs. The catalog may then be packed inside another object. */
function hasPdfTableStream(source: string) {
  const lastEnd = source.lastIndexOf("endobj");
  for (const { index } of source.matchAll(/\/Type\s*\/XRef\b/g)) {
    // The dictionary is short. Looking only nearby keeps a file full of these marks quick to check.
    const near = source.slice(Math.max(0, index - 4096), index + 4096);
    const mark = Math.min(index, 4096);
    const start = near.lastIndexOf(" obj", mark);
    const stream = near.indexOf("stream", mark);
    if (index > lastEnd || start < 0 || stream < 0) continue;
    const dictionary = near.slice(start, stream);
    if (/\/Root\s+\d+\s+\d+\s+R\b/.test(dictionary) && /\/W\s*\[/.test(dictionary)) return true;
  }
  return false;
}

/**
 * Accepts what PDF readers open. The table of positions is not compared entry by entry: ordinary programs leave
 * unused entries in it, and saving a file again adds a second table.
 */
function isPdf(bytes: Buffer) {
  if (!/^%PDF-(?:1\.[0-7]|2\.0)/.test(bytes.toString("ascii", 0, 9))) return false;
  const source = bytes.toString("latin1");
  const end = source.lastIndexOf("%%EOF");
  if (end < 0 || source.slice(end + 5).trimEnd().length > PDF_TAIL_BYTES) return false;
  const table = /startxref\s+(\d+)\s*$/.exec(source.slice(Math.max(0, end - 64), end));
  if (!table || Number(table[1]) < 9 || Number(table[1]) >= end) return false;
  // Never store a file that asks the reader to run a script or start a program.
  if (/\/S\s*\/(?:JavaScript|Launch)\b/.test(source)) return false;
  const roots = new Set([...source.matchAll(/\/Root\s+(\d+)\s+(\d+)\s+R\b/g)].map((match) => `${match[1]} ${match[2]}`));
  for (const root of [...roots].slice(-8)) {
    const [number, generation] = root.split(" ");
    if (/\/Type\s*\/Catalog\b/.test(pdfObject(source, number, generation))) return true;
  }
  return hasPdfTableStream(source);
}

export function validateResumeBytes(bytes: Buffer): ResumeValidation {
  if (bytes.length === 0) return { ok: false, error: "This file is empty. Choose your résumé again." };
  if (bytes.length > MAX_RESUME_BYTES) return { ok: false, error: "Your résumé must be 5 MB or smaller." };
  if (isPdf(bytes)) return { ok: true, type: "pdf" };
  if (isDocx(bytes)) return { ok: true, type: "docx" };
  return { ok: false, error: "We could not open this file. Save your résumé as a PDF or Word (DOCX) file and choose it again." };
}

export function resumeContentType(type: string | null) {
  return type === "docx" ? DOCX_CONTENT_TYPE : PDF_CONTENT_TYPE;
}

/** The real name as the person sent it, without folders and control characters, with the ending of the checked file. */
export function safeResumeFilename(filename: string, type: string | null) {
  const last = filename.toWellFormed().split(/[\\/]/).at(-1)!.replace(/\p{Cc}/gu, "_");
  // Whole characters, so a long name is never cut in the middle of one.
  const base = Array.from(last.replace(/\.[^.]*$/, "")).slice(0, 180).join("").trim();
  return `${base || "resume"}${type === "docx" ? ".docx" : ".pdf"}`;
}

/** Tells the browser to save the file under its real name. A header takes plain letters only, so very old programs get those. */
export function resumeDisposition(filename: string, type: string | null) {
  const name = safeResumeFilename(filename, type), dot = name.lastIndexOf(".");
  const plain = name.slice(0, dot).normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9 ._()-]/gu, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${/[A-Za-z0-9]/.test(plain) ? plain : "resume"}${name.slice(dot)}"; filename*=UTF-8''${encoded}`;
}
