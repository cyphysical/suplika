/**
 * A client for servers built on the UnityBase platform, such as Megapolis.DocNet. It takes all its settings from the
 * caller and reads no environment variables or files.
 */
export { Conn, type ConnConfig, type RunResult } from './conn.js'
export { getDocument, parseFileMeta, setDocument, verifyFile, type DocumentRef, type FileMeta } from './document.js'
export { AccessDeniedError, IntegrityError, NotFoundError, UnityBaseError } from './errors.js'
export { Repository, type Condition, type Row } from './repository.js'
