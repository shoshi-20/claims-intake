// The upload types claims-service accepts, with the names shown to users. Adding a type here
// updates the file picker, the check and every message.
const ALLOWED_FILE_TYPES = new Map([
  ['application/pdf', 'PDF'],
  ['image/jpeg', 'JPEG'],
  ['image/png', 'PNG'],
]);

// For the file picker's `accept` attribute, so it shows only these files.
export const ACCEPTED_FILE_TYPES = [...ALLOWED_FILE_TYPES.keys()].join(',');

// "PDF, JPEG, or PNG"
export const FILE_TYPE_NAMES = new Intl.ListFormat('en', {type: 'disjunction'}).format([...ALLOWED_FILE_TYPES.values()]);

export const FILE_TYPE_ERROR = `Only ${FILE_TYPE_NAMES} files can be uploaded`;

export const isAllowedFile = (file: {type: string}): boolean => ALLOWED_FILE_TYPES.has(file.type);
