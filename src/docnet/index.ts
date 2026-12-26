/**
 * Reads from Megapolis.DocNet. DocNet runs on the UnityBase platform; the module talks to it through ./unitybase and
 * exposes only what its callers need. It takes all its settings from the caller and reads no environment variables or
 * files.
 */
export {
  appealAttrs,
  appealEntity,
  citizenAttrs,
  citizenEntity,
  DocnetClient,
  type Appeal,
  type Citizen,
  type CitizenAppeal,
  type Option,
  type Provider,
  type CitizenAddress,
  type AppealQuery,
  type DocnetConfig,
  type Executor,
  type Question,
  type QuestionGroup,
  type OutgoingRequest,
  type Resolution,
  type ResolutionExecutor,
} from './appeals.js'
export {
  AccessDeniedError,
  IntegrityError,
  NotFoundError,
  UnityBaseError,
  verifyFile,
  type FileMeta,
} from './unitybase/index.js'
