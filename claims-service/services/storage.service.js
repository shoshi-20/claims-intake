import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {GetObjectCommand, PutObjectCommand, S3Client} from '@aws-sdk/client-s3';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';

// The one list of accepted uploads: content type → the name shown to users in error messages.
// Adding a type here updates both the check and the message.
const ALLOWED_CONTENT_TYPES = new Map([
  ['application/pdf', 'PDF'],
  ['image/jpeg', 'JPEG'],
  ['image/png', 'PNG'],
]);

export const ALLOWED_FILE_TYPE_NAMES = Object.freeze([...ALLOWED_CONTENT_TYPES.values()]);
const MAX_FILE_NAME_LENGTH = 100;
// Presigned URLs are short-lived: the browser uses the upload URL right away, and a download
// link that leaks stops working after five minutes.
const URL_LIFETIME_SECONDS = 300;

let s3;

// Created on first use, so the region comes from the environment at call time, not import time.
const getS3 = () => {
  s3 ??= new S3Client({region: process.env.AWS_REGION});
  return s3;
};

export const isAllowedContentType = (type) => ALLOWED_CONTENT_TYPES.has(type);

// Turns any user-supplied file name into one safe path segment: the base name only (so
// "../../x" and "C:\fakepath\x" lose their folders), with every character outside
// [A-Za-z0-9._-] replaced by "_", capped at 100 characters with the extension kept.
const sanitizeFileName = (fileName) => {
  const baseName = path.posix.basename(fileName.replaceAll('\\', '/'));
  const safe = baseName.replace(/[^A-Za-z0-9._-]/g, '_') || 'file';
  if (safe.length <= MAX_FILE_NAME_LENGTH) return safe;

  const extension = path.extname(safe);
  return extension.length < MAX_FILE_NAME_LENGTH
    ? safe.slice(0, MAX_FILE_NAME_LENGTH - extension.length) + extension
    : safe.slice(0, MAX_FILE_NAME_LENGTH);
};

// claims/{userId}/{uuid}-{name}: every file lives under its owner's prefix, and the UUID keeps
// two uploads with the same name from overwriting each other.
export const buildObjectKey = (userId, fileName) => `claims/${userId}/${randomUUID()}-${sanitizeFileName(fileName)}`;

export const createUploadUrl = async ({userId, fileName, fileType}) => {
  const key = buildObjectKey(userId, fileName);
  const command = new PutObjectCommand({Bucket: process.env.AWS_BUCKET_NAME, Key: key, ContentType: fileType});
  // Content-Type is part of the signature, so the URL accepts only the type that was checked:
  // a URL asked for as image/png cannot be used to upload an HTML page.
  const uploadUrl = await getSignedUrl(getS3(), command, {
    expiresIn: URL_LIFETIME_SECONDS,
    signableHeaders: new Set(['content-type']),
  });
  return {uploadUrl, key};
};

export const createDownloadUrl = (key) =>
  getSignedUrl(getS3(), new GetObjectCommand({Bucket: process.env.AWS_BUCKET_NAME, Key: key}), {expiresIn: URL_LIFETIME_SECONDS});
