import React, {useEffect, useRef, useState} from 'react';
import {ACCEPTED_FILE_TYPES, FILE_TYPE_ERROR, FILE_TYPE_NAMES, isAllowedFile} from '../utils/files';

interface IFileInput {
  file: File | null;
  setFile: (file: File | null) => void;
}

const FileInput: React.FC<IFileInput> = ({file, setFile}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLDivElement>(null);
  const [isDragActive, setIsDragActive] = React.useState(false);
  const [error, setError] = useState('');

  // Every way of choosing a file (picker or drop) ends here, so the type check cannot be skipped.
  // The server checks the type again; this only saves the user a failed upload.
  const chooseFile = (candidate: File | null | undefined) => {
    if (!candidate) return;
    if (!isAllowedFile(candidate)) {
      setError(FILE_TYPE_ERROR);
      return;
    }
    setError('');
    setFile(candidate);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
    setIsDragActive(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragActive(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
    setIsDragActive(false);
    const items = Array.from(event.dataTransfer.items).filter((item) => item.kind === 'file');
    if (items.length === 0) return;
    if (items.length > 1) {
      setError('Please upload only one file');
      return;
    }
    const entry = items[0].webkitGetAsEntry();
    if (entry && entry.isDirectory) {
      setError('Folders are not allowed');
      return;
    }
    chooseFile(items[0].getAsFile());
  };

  useEffect(() => {
    const handleDrop = (event: DragEvent) => {
      if (!uploadRef.current?.contains(event.target as Node)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener('drop', handleDrop, true);
    return () => document.removeEventListener('drop', handleDrop, true);
  }, [file]);

  return (
    <div>
      <div
        className={`dropzone ${isDragActive ? 'dropzone-active' : ''} ${file ? 'dropzone-filled' : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        ref={uploadRef}
      >
        {!file ? (
          <button type='button' className='dropzone-trigger' onClick={() => inputRef.current?.click()}>
            <input
              type='file'
              accept={ACCEPTED_FILE_TYPES}
              onChange={(event) => {
                chooseFile(event.target.files?.[0]);
                // Clear the picker so choosing the same file again still triggers a change.
                event.target.value = '';
              }}
              hidden
              ref={inputRef}
            />
            Choose or drag a {FILE_TYPE_NAMES} document here
          </button>
        ) : (
          <div className='dropzone-file-row'>
            <p className='dropzone-filename'>{file.name}</p>
            <button type='button' className='dropzone-remove' onClick={() => setFile(null)}>
              Remove
            </button>
          </div>
        )}
      </div>
      {error ? (
        <p className='form-error' role='alert'>
          {error}
        </p>
      ) : null}
    </div>
  );
};

export default FileInput;
