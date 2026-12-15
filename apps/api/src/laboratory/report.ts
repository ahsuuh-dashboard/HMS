import { createRequire } from "node:module";
import PDFDocument from "pdfkit";
import { openSync } from "fontkit";
import { HttpError } from "../http-error.js";
import type { Order } from "./models.js";

const require = createRequire(import.meta.url);
const font =
  require.resolve("@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff");
const coverage = openSync(font);

export function generateReport(
  row: Order & { hospitalName: string },
): Promise<Buffer> {
  const lines = [
    ["Hospital", row.hospitalName],
    ["Report ID", String(row._id)],
    ["Patient", row.patientName],
    ["Patient number", row.patientNumber],
    ["Test", row.test.name + " (" + row.test.code + ")"],
    ["Specimen", row.test.specimen],
    ["Specimen accession", row.accession],
    ["Collected (UTC)", row.collectedAt?.toISOString()],
    ["Result", row.result],
    ["Units", row.test.unit],
    ["Reference range", row.test.referenceRange],
    ["Verified (UTC)", row.verifiedAt?.toISOString()],
    ["Finalized (UTC)", row.finalizedAt?.toISOString()],
  ] as const;
  if (
    !("hasGlyphForCodePoint" in coverage) ||
    lines.some(([, value]) =>
      Array.from(value ?? "").some(
        (char) =>
          !/[\n\r]/u.test(char) &&
          !coverage.hasGlyphForCodePoint(char.codePointAt(0) ?? 0),
      ),
    )
  )
    throw new HttpError(
      422,
      "LAB_PDF_UNSUPPORTED_TEXT",
      "The PDF font does not cover all report characters. Read the complete finalized result in Laboratory.",
    );
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: "A4",
      margin: 54,
      info: {
        Title: "Finalized laboratory report",
        CreationDate: row.finalizedAt ?? row.requestedAt,
      },
    });
    const chunks: Buffer[] = [];
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.on("error", reject);
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf
      .font(font)
      .fillColor("#14283b")
      .fontSize(20)
      .text("Finalized laboratory report");
    pdf.moveDown();
    for (const [label, value] of lines) {
      pdf
        .fontSize(10)
        .fillColor("#405968")
        .text(label ?? "")
        .fontSize(12)
        .fillColor("#14283b")
        .text(value || "—")
        .moveDown(0.6);
    }
    pdf.end();
  });
}
