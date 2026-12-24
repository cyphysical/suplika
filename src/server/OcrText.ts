import { Entity, Fields } from 'remult'

/**
 * A file's text as an OCR model last read it, one per file and model; reading again replaces it. Server-only, like the
 * files themselves.
 */
@Entity<OcrText>('ocr_texts', { allowApiCrud: false, allowApiRead: false, id: { md5: true, model: true } })
export class OcrText {
  /** The hex MD5 of the file that was read. */
  @Fields.string()
  md5 = ''

  /** The model that read it. */
  @Fields.string()
  model = ''

  @Fields.string()
  text = ''

  @Fields.date({ dbName: 'recognized_at' })
  recognizedAt = new Date(0)

  /** A person's instructions for the reading, such as what to focus on or what form to give; null for none. */
  @Fields.string({ allowNull: true })
  instructions: string | null = null
}
