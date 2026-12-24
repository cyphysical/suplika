/**
 * Ukrainian names of DocNet's workflow states (mi_wfState), as DocNet shows them. A state missing here is shown as
 * DocNet's code for it.
 */
const stateNames: Record<string, string> = {}

/** The state's Ukrainian name, or its code when Suplika has none. */
export function stateName(code: string): string {
  return stateNames[code] ?? code
}
