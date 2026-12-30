import assert from "node:assert/strict";
import test from "node:test";
import { MAX_RESUME_BYTES, resumeDisposition, safeResumeFilename, validateResumeBytes } from "../server/resume-validation.ts";

function crc32(data: Buffer) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeDocx(target = "word/document.xml") {
  const files = [
    ["[Content_Types].xml", "<Types><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>"],
    ["_rels/.rels", `<Relationships><Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="${target}"/></Relationships>`],
    ["word/document.xml", "<w:document><w:body><w:p/></w:body></w:document>"],
  ] as const;
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let localOffset = 0;
  for (const [name, text] of files) {
    const nameBytes = Buffer.from(name);
    const content = Buffer.from(text);
    const checksum = crc32(content);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(content.length, 18);
    local.writeUInt32LE(content.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    localParts.push(local, nameBytes, content);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(content.length, 20);
    central.writeUInt32LE(content.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(localOffset, 42);
    centralParts.push(central, nameBytes);
    localOffset += local.length + nameBytes.length + content.length;
  }
  const central = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localParts, central, end]);
}

function makePdf() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [] /Count 0 >>",
  ];
  let document = "%PDF-1.7\n";
  const offsets = [0];
  for (const [index, body] of objects.entries()) {
    offsets.push(Buffer.byteLength(document));
    document += `${index + 1} 0 obj\n${body}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(document);
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) document += `${String(offset).padStart(10, "0")} 00000 n \n`;
  document += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(document);
}

test("resume validation checks empty, actual PDF signature, and size boundaries", () => {
  assert.deepEqual(validateResumeBytes(Buffer.alloc(0)), { ok: false, error: "This file is empty. Choose your résumé again." });
  assert.deepEqual(validateResumeBytes(makePdf()), { ok: true, type: "pdf" });
  assert.equal(validateResumeBytes(Buffer.from("%PDF-1.7\njust a text file")).ok, false);
  assert.equal(validateResumeBytes(Buffer.from("%PDF-1.7\ntrailer << /Root 1 0 R >>\nstartxref\n0\n%%EOF\n")).ok, false);
  assert.equal(validateResumeBytes(Buffer.from("%PDF-1.7\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 1 /Root 0 0 R >>\nstartxref\n9\n%%EOF\n")).ok, false);
  assert.equal(validateResumeBytes(Buffer.from("resume.pdf but not a PDF")).ok, false);
  const pdf = makePdf();
  const atLimit = Buffer.concat([pdf, Buffer.alloc(MAX_RESUME_BYTES - pdf.length, 0x20)]);
  assert.deepEqual(validateResumeBytes(atLimit), { ok: true, type: "pdf" });
  assert.equal(validateResumeBytes(Buffer.alloc(MAX_RESUME_BYTES + 1)).ok, false);
});

/** Builds a PDF from numbered objects, so each test can bend one part of it. */
function pdf({ objects, entries = (offsets) => offsets, trailer = "", tail = "" }: {
  objects: string[]; entries?: (offsets: string[]) => string[]; trailer?: string; tail?: string;
}) {
  let document = "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n";
  const offsets = ["0000000000 65535 f "];
  objects.forEach((body, index) => {
    offsets.push(`${String(document.length).padStart(10, "0")} 00000 n `);
    document += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const table = entries(offsets);
  const start = document.length;
  document += `xref\n0 ${table.length}\n${table.join("\n")}\ntrailer\n<< /Size ${table.length} /Root 1 0 R ${trailer}>>\nstartxref\n${start}\n%%EOF\n${tail}`;
  return document;
}
const page = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>"];
const check = (document: string) => validateResumeBytes(Buffer.from(document, "latin1")).ok;

test("PDFs that ordinary programs write are accepted", () => {
  assert.equal(check(pdf({ objects: page })), true);
  // macOS leaves entries in use that point at nothing.
  assert.equal(check(pdf({ objects: page, entries: (offsets) => [...offsets, "0000000000 00000 n "] })), true, "an unused entry");
  // A few programs add bytes after the end mark.
  assert.equal(check(pdf({ objects: page, tail: "\0\0\0appended" })), true, "bytes after the end");
  // Saving again appends changed objects and a second table that names the first.
  const first = pdf({ objects: page });
  const changed = `${first}3 0 obj\n<< /Type /Page /Parent 2 0 R /Rotate 90 >>\nendobj\n`;
  const again = `${changed}xref\n3 1\n${String(first.length).padStart(10, "0")} 00000 n \ntrailer\n<< /Size 4 /Root 1 0 R /Prev ${first.indexOf("xref\n0")} >>\nstartxref\n${changed.length}\n%%EOF\n`;
  assert.equal(check(again), true, "saved again");
  // Newer programs pack the catalog and the table.
  const packed = "%PDF-1.7\n1 0 obj\n<< /Type /ObjStm /N 2 /First 8 /Length 4 >>\nstream\nabcd\nendstream\nendobj\n";
  assert.equal(check(`${packed}2 0 obj\n<< /Type /XRef /Size 3 /W [1 2 1] /Root 5 0 R /Length 4 >>\nstream\nabcd\nendstream\nendobj\nstartxref\n${packed.length}\n%%EOF\n`), true, "packed table");
});

test("fake, broken and running PDFs are refused", () => {
  const whole = pdf({ objects: page });
  assert.equal(check(whole.slice(0, whole.length / 2)), false, "cut off");
  assert.equal(check(`<script>alert(1)</script>${whole}`), false, "a web page in front");
  assert.equal(check(whole + "x".repeat(2000)), false, "another file behind");
  assert.equal(check(pdf({ objects: ["<< /Type /Pages >>", ...page.slice(1)] })), false, "no catalog");
  assert.equal(check(pdf({ objects: [page[0].replace(">>", "/OpenAction 4 0 R >>"), page[1], page[2], "<< /S /JavaScript /JS (app.alert(1)) >>"] })), false, "a script");
  assert.equal(check(pdf({ objects: [page[0].replace(">>", "/OpenAction 4 0 R >>"), page[1], page[2], "<< /Type /Action /S/Launch /F (cmd.exe) >>"] })), false, "a program");
  assert.equal(check("%PDF-1.7\n<html></html>\nstartxref\n10\n%%EOF\n"), false, "only the marks of a PDF");
});

test("checking a large file with many repeated marks stays quick", () => {
  const started = performance.now();
  const noise = "/Type /XRef obj /Root 1 0 R ".repeat(Math.floor(MAX_RESUME_BYTES / 30));
  assert.equal(check(`%PDF-1.7\n${noise}\nstartxref\n10\n%%EOF\n`), false);
  assert.ok(performance.now() - started < 3000);
});

test("DOCX validation requires a ZIP with Word document structure", () => {
  assert.deepEqual(validateResumeBytes(makeDocx()), { ok: true, type: "docx" });
  assert.deepEqual(validateResumeBytes(makeDocx("/word/document.xml")), { ok: true, type: "docx" });
  assert.equal(validateResumeBytes(makeDocx("other/file.xml")).ok, false);
  assert.equal(validateResumeBytes(Buffer.from("PK but not a valid archive")).ok, false);
});

test("a résumé can be sent under any file name", () => {
  const plainNames: [string, string][] = [
    ["cv.pdf", "cv.pdf"], ["Zoë Müller.pdf", "Zoe Muller.pdf"], ["Re\u0301sume\u0301.pdf", "Resume.pdf"], ["履歴書.pdf", "resume.pdf"], ["резюме.pdf", "resume.pdf"],
    ["cv “final”.pdf", "cv _final_.pdf"], ["my–cv.pdf", "my_cv.pdf"], ["cv 😀.pdf", "cv _.pdf"], ["“–”.pdf", "resume.pdf"], ["cv '(1)'* 100%;.pdf", "cv _(1)__ 100__.pdf"], ["a\"b.pdf", "a_b.pdf"],
  ];
  for (const [name, plain] of plainNames) {
    // Headers refuses a value that a real answer could not carry.
    const value = new Headers({ "Content-Disposition": resumeDisposition(name, "pdf") }).get("Content-Disposition")!;
    const [, old, real] = /^attachment; filename="([^"]*)"; filename\*=UTF-8''([\w.!~%-]+)$/.exec(value)!;
    assert.equal(old, plain);
    assert.equal(decodeURIComponent(real), name);
  }
});

test("a file name cannot add to the answer's headers", () => {
  const value = resumeDisposition("a\r\nSet-Cookie: x=1\r\n\u0085\"; filename=\"b.exe", "pdf");
  assert.doesNotMatch(value, /[^\x20-\x7e]/);
  assert.equal(value.match(/"/g)?.length, 2);
  assert.equal(new Headers({ "Content-Disposition": value }).get("Set-Cookie"), null);
});

test("a long or broken file name stays whole characters and keeps the checked ending", () => {
  assert.equal(safeResumeFilename("a".repeat(179) + "😀😀.pdf", "pdf"), "a".repeat(179) + "😀.pdf");
  assert.equal(safeResumeFilename("C:\\docs\\cv.exe", "docx"), "cv.docx");
  assert.equal(safeResumeFilename("", null), "resume.pdf");
  assert.equal(safeResumeFilename(".pdf", "pdf"), "resume.pdf");
  assert.doesNotThrow(() => new Headers({ "Content-Disposition": resumeDisposition("cv \ud83d.pdf", "pdf") }));
});
