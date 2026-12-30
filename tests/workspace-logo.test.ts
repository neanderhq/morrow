import assert from "node:assert/strict";
import test from "node:test";
import { deflateSync } from "node:zlib";
import { isLogo, MAX_LOGO_BYTES } from "../server/workspace-logo.ts";

function chunk(type: string, data: Buffer) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  return Buffer.concat([head, data, Buffer.alloc(4)]);
}
function png(width: number, height: number, padding = 0) {
  const size = Buffer.alloc(13);
  size.writeUInt32BE(width, 0);
  size.writeUInt32BE(height, 4);
  size.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", size),
    chunk("tEXt", Buffer.alloc(padding)), chunk("IDAT", deflateSync(Buffer.alloc(8))), chunk("IEND", Buffer.alloc(0))]);
}

test("a logo is a small PNG and nothing else", () => {
  assert.equal(isLogo(png(200, 60)), true);
  assert.equal(isLogo(png(0, 60)), false);
  assert.equal(isLogo(png(9000, 60)), false);
  assert.equal(isLogo(png(200, 60, MAX_LOGO_BYTES)), false);
  assert.equal(isLogo(Buffer.concat([png(200, 60), Buffer.from("<script>")])), false);
  assert.equal(isLogo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'.padEnd(200))), false);
  assert.equal(isLogo(Buffer.alloc(0)), false);
});
