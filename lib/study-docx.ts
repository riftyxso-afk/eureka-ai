import { strToU8, zipSync } from "fflate";
import type { PhrasingContent, RootContent, Table } from "mdast";
import { studyDocumentContent, studyDocumentReferences, studyTableWidths, studyText } from "./study-document-content";
import type { StudySource } from "./study-sources-types";

const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const word = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageRel = "http://schemas.openxmlformats.org/package/2006/relationships";
const contentTypes = "application/vnd.openxmlformats-officedocument.wordprocessingml";
const mimeType = contentTypes + ".document";
const pageWidth = 11906;
const margin = 1080;

function escapeXml(value: string) {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character] || character);
}

function run(value: string, properties = "") {
  return '<w:r>' + (properties ? '<w:rPr>' + properties + '</w:rPr>' : '') +
    value.split("\n").map(line => '<w:t xml:space="preserve">' + escapeXml(line) + '</w:t>').join('<w:br/>') + '</w:r>';
}

function inline(nodes: readonly PhrasingContent[], properties = ""): string {
  return nodes.map(node => {
    switch (node.type) {
      case "strong":
        return inline(node.children, properties + '<w:b/>');
      case "emphasis":
        return inline(node.children, properties + '<w:i/>');
      case "delete":
        return inline(node.children, properties + '<w:strike/>');
      case "inlineCode":
        return run(node.value, '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>' + properties);
      case "link":
      case "linkReference":
        return inline(node.children, properties);
      default:
        return run(studyText(node), properties);
    }
  }).join("");
}

function paragraph(runs: string, style = "Normal", properties = "") {
  return '<w:p><w:pPr><w:pStyle w:val="' + style + '"/>' + properties + '</w:pPr>' + runs + '</w:p>';
}

function indent(left: number) {
  return left ? '<w:ind w:left="' + left + '"/>' : '';
}

function renderTable(table: Table, left: number) {
  const width = pageWidth - 2 * margin - left;
  const widths = studyTableWidths(table, width).map(Math.round);
  if (!widths.length) return "";
  const rule = 'w:val="single" w:sz="4" w:color="000000"';
  const rows = table.children.map((row, index) => {
    const header = index === 0;
    const cells = widths.map((columnWidth, i) => {
      const alignment = table.align?.[i];
      const cell = row.children[i];
      const text = inline(cell?.children ?? []);
      return '<w:tc><w:tcPr><w:tcW w:w="' + columnWidth + '" w:type="dxa"/></w:tcPr>' +
        paragraph(text, header ? "TableHeader" : "TableText", alignment ? '<w:jc w:val="' + alignment + '"/>' : '') + '</w:tc>';
    });
    return '<w:tr>' + (header ? '<w:trPr><w:tblHeader/></w:trPr>' : '') + cells.join("") + '</w:tr>';
  });
  return '<w:tbl><w:tblPr><w:tblW w:w="' + width + '" w:type="dxa"/>' +
    '<w:tblInd w:w="' + left + '" w:type="dxa"/><w:tblBorders><w:bottom ' + rule + '/><w:insideH ' + rule + '/></w:tblBorders>' +
    '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="100" w:type="dxa"/><w:left w:w="120" w:type="dxa"/>' +
    '<w:bottom w:w="100" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' +
    widths.map(columnWidth => '<w:gridCol w:w="' + columnWidth + '"/>').join("") + '</w:tblGrid>' + rows.join("") + '</w:tbl>';
}

function documentBody(blocks: RootContent[], headingBase: number) {
  const lists: { start: number; ordered: boolean; left: number }[] = [];
  function render(node: RootContent, left = 0, listProperties = ""): string {
    switch (node.type) {
      case "heading":
        return paragraph(inline(node.children), "Heading" + Math.max(1, Math.min(3, 1 + node.depth - headingBase)), indent(left));
      case "paragraph":
        return paragraph(inline(node.children), listProperties ? "ListText" : "Normal", listProperties || indent(left));
      case "code":
        return paragraph(run(node.value), "Code", indent(left + 200));
      case "blockquote":
        return node.children.map(child => render(child, Math.min(2000, left + 300))).join("");
      case "table":
        return renderTable(node, left) + paragraph("", "TableGap");
      case "list": {
        const itemLeft = Math.min(2000, left + 400);
        const id = lists.push({ start: node.start ?? 1, ordered: !!node.ordered, left: itemLeft });
        const numbering = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="' + id + '"/></w:numPr>';
        return node.children.map((item, index) => {
          const [first, ...rest] = item.children;
          const lead = typeof item.checked === "boolean" && first?.type === "paragraph"
            ? paragraph(run(item.checked ? "[x] " : "[ ] ") + inline(first.children), "ListText", indent(itemLeft))
            : first?.type === "paragraph" ? render(first, itemLeft, numbering)
              : paragraph(run(node.ordered ? String((node.start ?? 1) + index) + "." : "•"), "ListText", indent(left)) +
                (first ? render(first, itemLeft) : "");
          return lead + rest.map(child => render(child, itemLeft)).join("");
        }).join("");
      }
      default:
        return "";
    }
  }
  const body = blocks.map(block => render(block)).join("");
  const numbering = '<w:numbering xmlns:w="' + word + '">' + lists.map(({ start, ordered, left }, index) =>
    '<w:abstractNum w:abstractNumId="' + index + '"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0">' +
    '<w:start w:val="' + start + '"/><w:numFmt w:val="' + (ordered ? "decimal" : "bullet") + '"/>' +
    '<w:lvlText w:val="' + (ordered ? "%1." : "•") + '"/><w:lvlJc w:val="left"/>' +
    '<w:pPr><w:tabs><w:tab w:val="num" w:pos="' + left + '"/></w:tabs><w:ind w:left="' + left + '" w:hanging="400"/></w:pPr>' +
    '</w:lvl></w:abstractNum>').join("") + lists.map((_, index) =>
    '<w:num w:numId="' + (index + 1) + '"><w:abstractNumId w:val="' + index + '"/></w:num>').join("") + '</w:numbering>';
  return { body, numbering };
}

const headingStyles = [32, 26, 22].map((size, index) =>
  '<w:style w:type="paragraph" w:styleId="Heading' + (index + 1) + '"><w:name w:val="heading ' + (index + 1) +
  '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:keepLines/>' +
  '<w:spacing w:before="' + (index === 0 ? 240 : 160) + '" w:after="100"/><w:outlineLvl w:val="' + index +
  '"/></w:pPr><w:rPr><w:b/><w:sz w:val="' + size + '"/></w:rPr></w:style>').join("");

const styles = '<w:styles xmlns:w="' + word + '">' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:widowControl/>' +
  '<w:spacing w:after="160" w:line="300" w:lineRule="auto"/></w:pPr>' +
  '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:color w:val="000000"/><w:sz w:val="22"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>' +
  '<w:pPr><w:keepNext/><w:keepLines/><w:spacing w:after="260"/></w:pPr><w:rPr><w:b/><w:sz w:val="52"/></w:rPr></w:style>' +
  headingStyles +
  '<w:style w:type="paragraph" w:styleId="ListText"><w:name w:val="List text"/><w:basedOn w:val="Normal"/>' +
  '<w:pPr><w:spacing w:after="100"/></w:pPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Table text"/><w:basedOn w:val="Normal"/>' +
  '<w:pPr><w:spacing w:after="0" w:line="268" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="19"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="TableHeader"><w:name w:val="Table header"/><w:basedOn w:val="TableText"/>' +
  '<w:rPr><w:b/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="TableGap"><w:name w:val="Table spacing"/><w:basedOn w:val="Normal"/>' +
  '<w:pPr><w:spacing w:after="0" w:line="160" w:lineRule="exact"/></w:pPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/>' +
  '<w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:sz w:val="18"/></w:rPr></w:style></w:styles>';

export function createStudyDocx(title: string, markdown: string, sources: StudySource[]) {
  const content = studyDocumentContent(title, markdown);
  const { body, numbering } = documentBody(content.blocks, content.headingBase);
  const references = studyDocumentReferences(sources);
  const sourceBody = references.length ? paragraph(run("Sumber rujukan"), "Heading1") + references.map(source =>
    paragraph('<w:hyperlink r:id="source' + source.number + '">' + run(source.number + ". " + source.title, '<w:u w:val="single"/>') + '</w:hyperlink>')).join("") : "";
  const parts = { document: mimeType + ".main+xml", styles: contentTypes + ".styles+xml", numbering: contentTypes + ".numbering+xml", footer1: contentTypes + ".footer+xml" };
  const files: Record<string, string> = {
    "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      Object.entries(parts).map(([part, type]) => '<Override PartName="/word/' + part + '.xml" ContentType="' + type + '"/>').join("") + '</Types>',
    "_rels/.rels": '<Relationships xmlns="' + packageRel + '"><Relationship Id="doc" Type="' + rel + '/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/_rels/document.xml.rels": '<Relationships xmlns="' + packageRel + '">' +
      '<Relationship Id="styles" Type="' + rel + '/styles" Target="styles.xml"/>' +
      '<Relationship Id="numbering" Type="' + rel + '/numbering" Target="numbering.xml"/>' +
      '<Relationship Id="footer" Type="' + rel + '/footer" Target="footer1.xml"/>' +
      references.map(source => '<Relationship Id="source' + source.number + '" Type="' + rel + '/hyperlink" Target="' + escapeXml(source.url) + '" TargetMode="External"/>').join("") + '</Relationships>',
    "word/document.xml": '<w:document xmlns:w="' + word + '" xmlns:r="' + rel + '"><w:body>' +
      paragraph(run(content.title), "Title") + body + sourceBody + '<w:sectPr><w:footerReference w:type="default" r:id="footer"/>' +
      '<w:pgSz w:w="' + pageWidth + '" w:h="16838"/><w:pgMar w:top="' + margin + '" w:right="' + margin + '" w:bottom="' + margin + '" w:left="' + margin +
      '" w:header="600" w:footer="520" w:gutter="0"/></w:sectPr></w:body></w:document>',
    "word/styles.xml": styles,
    "word/numbering.xml": numbering,
    "word/footer1.xml": '<w:ftr xmlns:w="' + word + '">' + paragraph('<w:fldSimple w:instr=" PAGE ">' + run("1", '<w:sz w:val="18"/>') +
      '</w:fldSimple>', "Normal", '<w:spacing w:after="0"/><w:jc w:val="right"/>') + '</w:ftr>',
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xmlHeader + xml)])));
}

export function downloadStudyDocx(title: string, markdown: string, sources: StudySource[]) {
  const data = createStudyDocx(title, markdown, sources);
  const bytes = new Uint8Array(data);
  const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = (title.replace(/[^\p{L}\p{N} -]/gu, "").trim().slice(0, 75) || "Dokumen Eureka") + ".docx";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
