// PDF.js 6.1.200 omits the root declaration referenced by the legacy build.
declare module "pdfjs-dist/legacy/build/pdf.mjs" {
  export { getDocument } from "pdfjs-dist/types/src/display/api";
  export type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist/types/src/display/api";
  export { GlobalWorkerOptions } from "pdfjs-dist/types/src/display/worker_options";
}
