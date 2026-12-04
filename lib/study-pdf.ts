import PDFDocument from "pdfkit";
import type { RootContent, Table } from "mdast";
import { studyDocumentContent, studyDocumentReferences, studyTableWidths, studyText } from "./study-document-content";
import type { StudySource } from "./study-sources-types";

const margin = 54;
const tablePadding = 6;
const tableLineHeight = 13;

function wrapCell(text: string, width: number, measure: (text: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.trim().split(/\s+/)) {
      const next = line ? line + " " + word : word;
      if (measure(next) <= width) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const character of word) {
        if (line && measure(line + character) > width) {
          lines.push(line);
          line = "";
        }
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}

export async function createStudyPdf(title: string, markdown: string, sources: StudySource[]): Promise<Buffer> {
  const content = studyDocumentContent(title, markdown);
  const doc = new PDFDocument({ size: "A4", margin, bufferPages: true, info: { Title: content.title, Author: "Eureka" } });
  const chunks: Buffer[] = [];
  const complete = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", chunk => chunks.push(Buffer.from(chunk)));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const width = doc.page.width - margin * 2;
  const bottom = doc.page.height - margin;
  const bodyFont = () => doc.font("Helvetica").fontSize(11);
  const keep = (height: number) => {
    if (doc.y + height > bottom && doc.y > margin) doc.addPage();
  };

  function paragraph(value: string, inset = 0, options: PDFKit.Mixins.TextOptions = {}) {
    if (!value.trim()) return;
    const style = { width: width - inset, lineGap: 3, ...options };
    keep(Math.min(31, doc.heightOfString(value, style)));
    doc.text(value, margin + inset, doc.y, style);
    doc.y += 8;
  }

  function heading(value: string, level: number) {
    if (!value.trim()) return;
    doc.font("Helvetica-Bold").fontSize(level === 0 ? 16 : level === 1 ? 13 : 11);
    const spaceBefore = level === 0 ? 12 : 8;
    const style = { width, lineGap: 2 };
    keep(spaceBefore + doc.heightOfString(value, style) + 31);
    if (doc.y > margin) doc.y += spaceBefore;
    doc.text(value, margin, doc.y, style);
    doc.y += 6;
  }

  function table(node: Table, inset: number) {
    const widths = studyTableWidths(node, width - inset);
    if (!widths.length) return;
    const left = margin + inset;
    const rows = node.children.map((row, index) => {
      doc.font(index === 0 ? "Helvetica-Bold" : "Helvetica").fontSize(9.5);
      return widths.map((columnWidth, i) => wrapCell(
        row.children[i] ? studyText(row.children[i]) : "",
        Math.max(8, columnWidth - 2 * tablePadding),
        value => doc.widthOfString(value),
      ));
    });
    const rowLines = (row: string[][]) => Math.max(...row.map(column => column.length));
    const rowHeight = (lines: number) => lines * tableLineHeight + 2 * tablePadding;
    const pageCapacity = bottom - margin;
    const [header, ...body] = rows;
    const headerLines = rowLines(header);
    const repeatedHeader = body.length > 0 && rowHeight(headerLines) < pageCapacity / 3;

    function drawRow(row: string[][], offset: number, count: number, isHeader: boolean) {
      const top = doc.y;
      let x = left;
      doc.font(isHeader ? "Helvetica-Bold" : "Helvetica").fontSize(9.5);
      widths.forEach((columnWidth, i) => {
        const align = node.align?.[i] ?? "left";
        row[i].slice(offset, offset + count).forEach((line, j) => {
          const available = Math.max(0, columnWidth - 2 * tablePadding - doc.widthOfString(line));
          const shift = align === "right" ? available : align === "center" ? available / 2 : 0;
          doc.text(line, x + tablePadding + shift, top + tablePadding + j * tableLineHeight, { lineBreak: false });
        });
        x += columnWidth;
      });
      doc.y = top + rowHeight(count);
      doc.lineWidth(isHeader ? 0.7 : 0.35).strokeColor("black").moveTo(left, doc.y).lineTo(left + width - inset, doc.y).stroke();
    }

    if (repeatedHeader) {
      const firstHeight = rowHeight(headerLines) + rowHeight(rowLines(body[0]));
      keep(firstHeight <= pageCapacity ? firstHeight : rowHeight(headerLines) + rowHeight(1));
    }
    for (const [index, row] of rows.entries()) {
      const isHeader = index === 0;
      const count = rowLines(row);
      const headerHeight = isHeader || !repeatedHeader ? 0 : rowHeight(headerLines);
      const nextPage = () => {
        doc.addPage();
        if (headerHeight) drawRow(header, 0, headerLines, true);
      };
      if (doc.y + rowHeight(count) > bottom && rowHeight(count) <= pageCapacity - headerHeight) nextPage();
      for (let offset = 0; offset < count;) {
        if (doc.y + rowHeight(1) > bottom) nextPage();
        const fit = Math.min(count - offset, Math.floor((bottom - doc.y - 2 * tablePadding) / tableLineHeight));
        drawRow(row, offset, fit, isHeader);
        offset += fit;
      }
    }
    doc.y += 12;
  }

  function render(node: RootContent, inset = 0) {
    switch (node.type) {
      case "heading":
        heading(studyText(node), Math.max(0, node.depth - content.headingBase));
        break;
      case "table":
        table(node, inset);
        break;
      case "paragraph":
        bodyFont();
        paragraph(studyText(node), inset);
        break;
      case "code":
        doc.font("Courier").fontSize(9);
        paragraph(node.value, inset + 12);
        break;
      case "blockquote":
        node.children.forEach(child => render(child, Math.min(inset + 15, 90)));
        break;
      case "list":
        node.children.forEach((item, index) => {
          const marker = typeof item.checked === "boolean" ? (item.checked ? "[x]" : "[ ]")
            : node.ordered ? String((node.start ?? 1) + index) + "." : "•";
          const textInset = Math.min(inset + 23, 100);
          bodyFont();
          keep(31);
          const top = doc.y;
          doc.text(marker, margin + textInset - 23, top, { lineBreak: false });
          doc.y = top;
          item.children.forEach(child => render(child, textInset));
        });
        break;
    }
  }

  try {
    doc.fillColor("black").font("Helvetica-Bold").fontSize(26).text(content.title, margin, margin, { width, lineGap: 3 });
    doc.y += 13;
    content.blocks.forEach(block => render(block));
    const references = studyDocumentReferences(sources);
    if (references.length) {
      heading("Sumber rujukan", 0);
      for (const source of references) {
        bodyFont().fontSize(10);
        paragraph(String(source.number) + ". " + source.title, 0, { link: source.url, underline: true });
      }
    }
    const range = doc.bufferedPageRange();
    for (let index = 0; index < range.count; index++) {
      doc.switchToPage(range.start + index);
      doc.font("Helvetica").fontSize(9).fillColor("black");
      const number = String(index + 1);
      doc.text(number, margin + width - doc.widthOfString(number), doc.page.height - 32, { lineBreak: false });
    }
    doc.end();
  } catch (error) {
    doc.destroy(error instanceof Error ? error : new Error("PDF gagal dibuat"));
  }
  return complete;
}
