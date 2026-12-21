import type { OwnerRelativeRequest } from '@/src/services/customerRelativeRequests';

/**
 * The signed links of the request's identification images, each once. The
 * paths inside `payload` are raw storage paths that can't be opened.
 */
export function getIdentificationImageUrls(
  request: Pick<
    OwnerRelativeRequest,
    'national_id_image' | 'identification_images'
  >,
): string[] {
  const urls = [
    request.national_id_image,
    ...(request.identification_images ?? []),
  ].flatMap((file) => (file?.file_path ? [file.file_path] : []));

  return [...new Set(urls)];
}

/**
 * The file's extension in a link, with its dot (`.jpg`), or '' without one.
 * The preview recognises images and PDFs by their name, and downloads keep it.
 */
export function getFileExtension(url: string): string {
  try {
    return /\.[a-z0-9]{2,5}$/i.exec(new URL(url).pathname)?.[0].toLowerCase() ?? '';
  } catch {
    return '';
  }
}
