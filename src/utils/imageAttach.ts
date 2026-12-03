// Checks shared by every place a member attaches an image for the media API's
// mb-images collection: the boards, events and lists.

/** Matches MAX_FILE_SIZE in backend_server/routes/messageImages.js */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** Why a file cannot be attached, or null when it can. Deliberately looser than
 *  the server's allow-list: some platforms report an empty or odd MIME type
 *  (HEIC especially), and the server is the gate. */
export function imageFileProblem(file: File): string | null {
  if (!file.type.startsWith('image/')) return 'Only image files can be attached.';
  if (file.size > MAX_IMAGE_BYTES) return 'Image must be under 8 MB.';
  return null;
}

/** The first image on the clipboard, for a paste handler to take over. */
export function imageFromClipboard(data: DataTransfer | null): File | null {
  for (const item of Array.from(data?.items ?? [])) {
    if (item.type.startsWith('image/')) return item.getAsFile();
  }
  return null;
}
