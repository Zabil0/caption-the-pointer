export function getVerifiedPdfRevisionUrl(
  lectureId: string,
  recordingRevisionHash: string | null | undefined,
  availableRevisionHash: string | null | undefined,
): string | null {
  if (!recordingRevisionHash || recordingRevisionHash !== availableRevisionHash) return null
  if (!/^[a-f0-9]{64}$/.test(recordingRevisionHash)) return null
  return `/api/lectures/${lectureId}/pdf/revisions/${recordingRevisionHash}`
}
