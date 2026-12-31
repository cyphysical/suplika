import { createCanvas } from '@napi-rs/canvas'
import { getDocument, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'

/** The canvas pdf.js's render takes; in Node it draws on @napi-rs/canvas, which its types do not describe. */
type RenderCanvas = Parameters<PDFPageProxy['render']>[0]['canvas']

/**
 * Renders each page of a PDF as a JPEG, longSide pixels on its longer side, for models that read images but not PDFs,
 * such as Gemma served by vLLM.
 */
export async function pdfPages(pdf: Buffer, longSide: number): Promise<Buffer[]> {
  const task = getDocument({ data: new Uint8Array(pdf) })
  try {
    const doc = await task.promise
    const pages: Buffer[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: longSide / Math.max(base.width, base.height) })
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
      await page.render({ canvas: canvas as unknown as RenderCanvas, viewport, background: 'white' }).promise
      pages.push(await canvas.encode('jpeg', 85))
      page.cleanup()
    }
    return pages
  } finally {
    await task.destroy()
  }
}
