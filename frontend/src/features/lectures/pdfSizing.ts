export function fitPageScale(
  pageWidth: number,
  pageHeight: number,
  availableWidth: number,
  availableHeight: number,
  maxScale: number,
): number {
  if (
    !Number.isFinite(pageWidth) || !Number.isFinite(pageHeight)
    || !Number.isFinite(availableWidth) || !Number.isFinite(availableHeight)
    || pageWidth <= 0 || pageHeight <= 0 || availableWidth <= 0 || availableHeight <= 0
  ) return 0

  return Math.min(availableWidth / pageWidth, availableHeight / pageHeight, maxScale)
}
