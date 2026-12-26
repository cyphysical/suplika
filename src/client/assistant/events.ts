/**
 * The window event the assistant sends when it recognized an appeal's document; its detail is the appeal's Suplika ID.
 * An open appeal page loads the new text.
 */
export const textRecognized = 'suplika:text-recognized'

/**
 * The window event the assistant sends when it changed an appeal in DocNet and Suplika read it back; its detail is the
 * appeal's Suplika ID. An open appeal page loads the appeal and its resolutions again.
 */
export const appealChanged = 'suplika:appeal-changed'

/** The window event the assistant sends to open a page; its detail is the page's path. */
export const openPage = 'suplika:open-page'

/** Which event each of the assistant's tools that change an appeal sends once it ran, by tool name. */
export const toolEvents: Record<string, string> = {
  recognize_appeal_document: textRecognized,
  create_resolution_in_docnet: appealChanged,
  set_appeal_classification_in_docnet: appealChanged,
  set_appeal_citizen_in_docnet: appealChanged,
  register_appeal_in_docnet: appealChanged,
  create_provider_request_in_docnet: appealChanged,
}
