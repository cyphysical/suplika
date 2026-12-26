/**
 * The window event the assistant sends when it recognized an appeal's document; its detail is the appeal's Suplika ID.
 * An open appeal page loads the new text.
 */
export const textRecognized = 'suplika:text-recognized'

/**
 * The window event the assistant sends when it changed an appeal's draft resolution; its detail is the appeal's
 * Suplika ID. An open appeal page loads the appeal and its resolutions again.
 */
export const draftChanged = 'suplika:draft-changed'

/** Which event each of the assistant's tools that change an appeal sends, by tool name. */
export const toolEvents: Record<string, string> = {
  recognize_appeal_document: textRecognized,
  save_resolution_draft: draftChanged,
  delete_resolution_draft: draftChanged,
}
