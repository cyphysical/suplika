import express from 'express'
import PDFDocument from 'pdfkit'
import type { RequestLetter } from '../shared/ProvidersController.js'

/** Font files for letters: Tinos, which has Times New Roman's metrics, as the department's letters use Times. */
export interface LetterFonts {
  regular: string
  bold: string
}

/** The department's letterhead, as on its letters (2026-12-26), without the emblem. */
const letterhead = {
  name: [
    'НАЦІОНАЛЬНА КОМІСІЯ,',
    'ЩО ЗДІЙСНЮЄ ДЕРЖАВНЕ РЕГУЛЮВАННЯ У СФЕРАХ',
    'ЕЛЕКТРОННИХ КОМУНІКАЦІЙ, РАДІОЧАСТОТНОГО СПЕКТРА ТА',
    'НАДАННЯ ПОСЛУГ ПОШТОВОГО ЗВ’ЯЗКУ',
  ],
  details: [
    'вул. Солом’янська, 3,  м. Київ, 03110  тел. (044) 202-00-10, (044) 202-00-22,',
    'E-mail: office@nkek.gov.ua, сайт: https://nkek.gov.ua',
    'код згідно з ЄДРПОУ  37994258',
  ],
  numbers: ['від __________ 20__ р. № _______', 'На № _________ від __________ 20__ р.'],
}

const mm = 72 / 25.4

/** Renders a request to a provider as an A4 PDF in the department's form. DocNet adds the registration mark. */
export function renderRequest(letter: RequestLetter, fonts: LetterFonts): Promise<Buffer> {
  const left = 25 * mm
  const right = 15 * mm
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 20 * mm, bottom: 15 * mm, left, right },
    info: { Title: `Запит: ${letter.addressee}`, Creator: 'Супліка' },
  })
  doc.registerFont('regular', fonts.regular)
  doc.registerFont('bold', fonts.bold)
  const width = doc.page.width - left - right
  const chunks: Buffer[] = []
  doc.on('data', (c: Buffer) => chunks.push(c))
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })

  // Letterhead.
  doc.font('bold').fontSize(14)
  for (const line of letterhead.name) doc.text(line, { align: 'center', lineGap: -1 })
  doc.font('regular').fontSize(10)
  for (const line of letterhead.details) doc.text(line, { align: 'center' })
  doc.moveDown(0.3)
  doc
    .moveTo(left, doc.y)
    .lineTo(left + width, doc.y)
    .lineWidth(0.5)
    .stroke()
  doc.moveDown(1)
  const numbersY = doc.y
  doc.text(letterhead.numbers[0]!, left + 15 * mm, numbersY, { lineBreak: false })
  doc.text(letterhead.numbers[1]!, left + width / 2 + 10 * mm, numbersY, { lineBreak: false })

  // Addressee, on the right.
  doc.font('bold').fontSize(14)
  doc.text(letter.addressee || ' ', left + width * 0.55, numbersY + 18 * mm, { width: width * 0.45 })
  doc.moveDown(2)

  // Body: justified paragraphs with an indented first line.
  doc.font('regular').fontSize(14)
  const paragraphs = letter.body
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
  for (const p of paragraphs) {
    doc.text(p, left, doc.y, { width, align: 'justify', indent: 12.5 * mm, lineGap: 0 })
  }

  if (letter.annex.trim()) {
    doc.moveDown(1)
    doc.text(letter.annex.trim(), left, doc.y, { width })
  }

  // Signer: the position on the left, the name level with its last line.
  doc.moveDown(2.5)
  const position = letter.signerPosition.split('\n').filter((l) => l.trim())
  let lastY = doc.y
  for (const line of position) {
    lastY = doc.y
    doc.text(line.trim(), left, doc.y, { width: width * 0.6 })
  }
  if (letter.signerName.trim()) {
    doc.text(letter.signerName.trim(), left + width * 0.62, lastY, { width: width * 0.38, lineBreak: false })
  }

  // The executor, small, near the foot of the page.
  if (letter.executor.trim()) {
    doc.font('regular').fontSize(9)
    doc.text(letter.executor.trim(), left, doc.page.height - 45 * mm, { width, lineBreak: false })
  }

  doc.end()
  return done
}

/** The longest text a letter's part may have, so a request cannot make the server render a book. */
const maxPart = 20_000

/**
 * Serves POST /letters/request.pdf: the request to a provider in the body, as RequestLetter's JSON, rendered as a PDF to
 * show or save. It stores nothing.
 */
export function letterRoutes(fonts: LetterFonts): express.Router {
  const router = express.Router()
  router.post('/letters/request.pdf', express.json({ limit: '200kb' }), async (req, res, next) => {
    const b = (req.body ?? {}) as Record<string, unknown>
    const part = (k: keyof RequestLetter) => (typeof b[k] === 'string' ? (b[k] as string).slice(0, maxPart) : '')
    try {
      const pdf = await renderRequest(
        {
          addressee: part('addressee'),
          body: part('body'),
          annex: part('annex'),
          signerPosition: part('signerPosition'),
          signerName: part('signerName'),
          executor: part('executor'),
        },
        fonts,
      )
      res.type('application/pdf').send(pdf)
    } catch (err) {
      next(err)
    }
  })
  return router
}
