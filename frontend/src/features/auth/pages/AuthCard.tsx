import type {ComponentProps, ReactNode} from 'react';

interface AuthCardProps {
  subtitle: string;
  submitLabel: string;
  error: string;
  onSubmit: ComponentProps<'form'>['onSubmit'];
  fields: ReactNode;
  children?: ReactNode;
}

const AuthCard = ({subtitle, submitLabel, error, onSubmit, fields, children}: AuthCardProps) => (
  <main className='auth-page'>
    <form className='auth-card' onSubmit={onSubmit} noValidate>
      <h1 className='auth-title'>Claims Intake</h1>
      <p className='auth-subtitle'>{subtitle}</p>
      {fields}
      {error ? (
        <p className='form-error' role='alert'>
          {error}
        </p>
      ) : null}
      <button type='submit' className='btn btn-primary auth-action'>
        {submitLabel}
      </button>
      {children}
    </form>
  </main>
);

export default AuthCard;
