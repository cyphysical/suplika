import { generateText, type FilePart, type LanguageModel } from 'ai'
import { pdfPages } from './pdfPages.js'

/** A document to read: its content and content type, such as application/pdf or image/jpeg. */
export interface OcrInput {
  contentType: string
  content: Buffer
}

/**
 * Reads a document's text. An implementation may be a multimodal model, such as Gemini in development, or a model
 * deployed inside the regulator's infrastructure; model names it, so stored text can tell which one read it.
 */
export interface Ocr {
  readonly model: string
  /**
   * Reads the whole text, or with instructions, what a person asks for: a part to focus on, or a form to give it in.
   */
  recognize(doc: OcrInput, options?: { instructions?: string; signal?: AbortSignal }): Promise<string>
}

const instructions = `Розпізнай увесь текст документа, сторінку за сторінкою, як він написаний: мовою оригіналу, без перекладу, без пояснень і без власних коментарів.
Зберігай абзаци й переноси рядків. Таблиці подавай рядками, розділяючи клітинки « | ».
Нерозбірливе слово познач [нерозбірливо]. Підписи, печатки й штампи познач коротко в квадратних дужках, як-от [підпис], [печатка].
Між сторінками став рядок «--- сторінка N ---».`

/** Pixels on a page image's longer side: enough for small print and handwriting, at a few hundred KB a page. */
const pageLongSide = 2000

/**
 * OCR by any AI SDK language model that reads images: Gemini through Google's API, or Gemma behind an OpenAI-compatible
 * API (vLLM, OpenRouter). name is the model's name as stored with the text. With pdfAsImages, a PDF is sent as an
 * image per page, for models that cannot read PDFs themselves: vLLM refuses them, and OpenRouter would have another
 * model turn them into text first.
 */
export function modelOcr(model: LanguageModel, name: string, { pdfAsImages }: { pdfAsImages: boolean }): Ocr {
  return {
    model: name,
    async recognize(doc, { instructions: asked, signal } = {}) {
      const files: FilePart[] =
        pdfAsImages && doc.contentType === 'application/pdf'
          ? (await pdfPages(doc.content, pageLongSide)).map((page) => ({
              type: 'file',
              data: page,
              mediaType: 'image/jpeg',
            }))
          : [{ type: 'file', data: doc.content, mediaType: doc.contentType }]
      const { text } = await generateText({
        model,
        messages: [
          {
            role: 'user',
            content: [
              ...files,
              {
                type: 'text',
                text: asked
                  ? `${instructions}\n\nДодаткові вказівки користувача, які мають перевагу над наведеними вище:\n${asked}`
                  : instructions,
              },
            ],
          },
        ],
        abortSignal: signal,
      })
      return text.trim()
    },
  }
}
