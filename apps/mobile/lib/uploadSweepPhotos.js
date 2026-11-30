import * as FileSystem from 'expo-file-system/legacy';

import { preparePhotoForSafetyScan } from './photoSafetyPreparation';
import { uploadSecureMedia } from './secureMediaUpload';

// A street sweep's photos, in order (1 is the start, the last is the finish), each through the same
// safety check as report photos. One at a time so progress reads "Checking photo 2 of 4".

const base64ToBytes = (base64) => {
  const binary = globalThis.atob ? globalThis.atob(base64) : Buffer.from(base64, 'base64').toString('binary');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

export async function uploadSweepPhotos(uris, sweepId, userId, onProgress = () => {}) {
  const paths = [];
  for (const [index, uri] of uris.entries()) {
    onProgress(`Checking photo ${index + 1} of ${uris.length}`);
    const prepared = await preparePhotoForSafetyScan(uri);
    const bytes = base64ToBytes(await FileSystem.readAsStringAsync(prepared.uri, { encoding: 'base64' }));
    if (bytes.byteLength > 5 * 1024 * 1024) throw new Error('Each photo must be 5 MB or smaller.');
    const extension = (prepared.uri.split('?')[0].split('.').pop() || 'jpg').toLowerCase();
    const mimeType = prepared.mimeType ?? `image/${['jpg', 'jpeg'].includes(extension) ? 'jpeg' : extension}`;
    paths.push(await uploadSecureMedia({ userId, kind: 'sweep', bytes, mimeType, subjectId: sweepId, position: index + 1 }));
  }
  return paths;
}
