import {useEffect, useId, useRef, type ReactNode} from 'react';

interface ConfirmDialogProps {
  title: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}

const ConfirmDialog = ({title, confirmLabel, onConfirm, onClose, children}: ConfirmDialogProps) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
  }, []);

  const close = () => dialogRef.current?.close();

  return (
    <dialog ref={dialogRef} className='confirm-dialog' aria-labelledby={titleId} onClose={onClose}>
      <h2 id={titleId}>{title}</h2>
      <p>{children}</p>
      <div className='confirm-dialog-actions'>
        {/* First, so it gets the initial focus and a stray Enter cancels. */}
        <button type='button' className='btn btn-secondary' onClick={close}>
          Cancel
        </button>
        <button
          type='button'
          className='btn btn-primary'
          onClick={() => {
            close();
            onConfirm();
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
};

export default ConfirmDialog;
