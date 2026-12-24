import { Entity, Fields } from 'remult'

/**
 * A file's text as a person corrected it in Suplika, stored once per file whichever model read it. Server-only, like
 * the files. The model's own reading stays in ocr_texts, so the correction can be undone.
 */
@Entity<CorrectedText>('corrected_texts', { allowApiCrud: false, allowApiRead: false, id: { md5: true } })
export class CorrectedText {
  /** The hex MD5 of the file whose text this is. */
  @Fields.string()
  md5 = ''

  @Fields.string()
  text = ''

  @Fields.date({ dbName: 'corrected_at' })
  correctedAt = new Date(0)
}
