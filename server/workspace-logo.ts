export const MAX_LOGO_BYTES = 128 * 1024;

/** Only a PNG of a sensible size, which is what the settings page makes from any picture. */
export function isLogo(bytes: Buffer) {
  if (bytes.length < 45 || bytes.length > MAX_LOGO_BYTES) return false;
  if (!bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return false;
  if (bytes.readUInt32BE(8) !== 13 || bytes.toString("ascii", 12, 16) !== "IHDR") return false;
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  return width > 0 && height > 0 && width <= 1024 && height <= 1024 && bytes.toString("ascii", bytes.length - 8, bytes.length - 4) === "IEND";
}
