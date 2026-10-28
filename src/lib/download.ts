export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  // Revoke after the click has been handled; immediate revoke breaks Safari.
  requestAnimationFrame(() => URL.revokeObjectURL(url));
}
