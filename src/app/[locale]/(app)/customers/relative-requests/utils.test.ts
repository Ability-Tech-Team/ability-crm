import { describe, expect, it } from 'vitest';
import { getFileExtension, getIdentificationImageUrls } from './utils';

const signed = (key: string) =>
  `https://bucket.s3.eu-west-1.amazonaws.com/${key}?X-Amz-Expires=600&X-Amz-Signature=abc.def`;

describe('getIdentificationImageUrls', () => {
  it('uses the signed links, never the raw paths in the payload', () => {
    // As `GET /customers/owner-relative-requests` answers (the backend's
    // libs/domain/src/customers/customer-shared.service.ts).
    const request = {
      payload: {
        national_id_image: 'castello-dev/relative-requests/id.jpg',
        identification_images: [
          'castello-dev/relative-requests/id.jpg',
          'castello-dev/relative-requests/back.png',
        ],
      },
      national_id_image: { file_path: signed('id.jpg') },
      identification_images: [
        { file_path: signed('id.jpg') },
        { file_path: signed('back.png') },
      ],
    };

    expect(getIdentificationImageUrls(request)).toEqual([
      signed('id.jpg'),
      signed('back.png'),
    ]);
  });

  it('is empty for a request without files', () => {
    expect(getIdentificationImageUrls({})).toEqual([]);
    expect(
      getIdentificationImageUrls({
        national_id_image: null,
        identification_images: [{ file_path: null }, { file_path: '' }],
      }),
    ).toEqual([]);
  });
});

describe('getFileExtension', () => {
  it.each([
    [signed('a/id.JPG'), '.jpg'],
    [signed('a/id.webp'), '.webp'],
    [signed('a/id'), ''],
    [signed('v1.2/id'), ''],
    ['castello-dev/id.jpg', ''],
  ])('reads %s', (url, extension) => {
    expect(getFileExtension(url)).toBe(extension);
  });
});
