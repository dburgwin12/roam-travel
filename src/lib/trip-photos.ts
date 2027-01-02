import type { SupabaseClient } from '@supabase/supabase-js';

export const TRIP_PHOTOS_BUCKET = 'roam-trip-photos';
const types: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// Re-encode browser images to strip private EXIF metadata and reject malformed files.
export async function prepareTripPhoto(file: File): Promise<Blob> {
  if (!types[file.type]) throw new Error('Choose a JPG, PNG or WebP photo.');
  if (file.size > 20 * 1024 * 1024) throw new Error('Choose a photo smaller than 20 MB.');
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not prepare this image.');
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const result = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', .82));
    if (!result || result.size > 3 * 1024 * 1024) throw new Error('Could not compress this photo below 3 MB.');
    return result;
  } finally { image.close(); }
}

export async function uploadTripPhoto(client: SupabaseClient, tripId: string, userId: string, file: File): Promise<string> {
  const blob = await prepareTripPhoto(file);
  const path = [tripId,userId,crypto.randomUUID() + '.jpg'].join('/');
  const { error } = await client.storage.from(TRIP_PHOTOS_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}

export async function removeTripPhoto(client: SupabaseClient, imagePath: string) {
  const { error } = await client.storage.from(TRIP_PHOTOS_BUCKET).remove([imagePath]);
  if (error) throw error;
}
