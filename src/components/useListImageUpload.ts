import { useState, type ClipboardEvent } from 'react';
import { boardImageUrl, uploadBoardImage } from '../api/media';
import { imageFileProblem, imageFromClipboard } from '../utils/imageAttach';

type AttachMethod = 'picker' | 'drop' | 'paste';

/** Uploads an entry's image and hands back the URL it is served at. Held by the
 *  form rather than the field so a paste anywhere in the entry lands here. */
export function useListImageUpload(onUploaded: (url: string) => void) {
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const attach = async (file: File, method: AttachMethod) => {
    if (uploading) return;
    const problem = imageFileProblem(file);
    if (problem) {
      setNote(problem.toLowerCase());
      return;
    }
    setNote(null);
    setUploading(true);
    try {
      const imageId = await uploadBoardImage(file);
      // The lists API takes only an http(s) address for an image.
      onUploaded(new URL(boardImageUrl(imageId), window.location.href).href);
      window.umami?.track('list-image-attach', { method });
    } catch (err) {
      setNote(((err as Error).message || 'image upload failed.').toLowerCase());
    } finally {
      setUploading(false);
    }
  };

  const onPaste = (e: ClipboardEvent) => {
    const file = imageFromClipboard(e.clipboardData);
    if (!file) return;
    e.preventDefault();
    attach(file, 'paste');
  };

  return { uploading, note, attach, onPaste, clearNote: () => setNote(null) };
}

export type ListImageUpload = ReturnType<typeof useListImageUpload>;
