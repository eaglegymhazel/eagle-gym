/** Explicit empty responses are not medical alerts. Match the whole value so
 * notes such as "No penicillin" or "None currently; carries an inhaler" remain visible.
 */
export function hasMeaningfulMedicalValue(value: string | null | undefined): boolean {
  const normalized = (value ?? '').trim().toLowerCase().replace(/[.!]+$/, '').trim();
  return normalized !== '' && !['none', 'no', 'n/a', 'na', 'nil', 'not provided'].includes(normalized);
}
