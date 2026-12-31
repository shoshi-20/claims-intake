import {useState, type ReactNode} from 'react';
import {useForm} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';
import {getErrorMessage} from '../../../shared/api/http';
import FormField from '../../../shared/ui/FormField';
import type {Credentials, loginSchema} from '../schemas';
import AuthCard from './AuthCard';

interface CredentialsFormProps {
  schema: typeof loginSchema;
  subtitle: string;
  submitLabel: string;
  failureMessage: string;
  onValid: (values: Credentials) => Promise<void>;
  children?: ReactNode;
}

const CredentialsForm = ({schema, subtitle, submitLabel, failureMessage, onValid, children}: CredentialsFormProps) => {
  const [error, setError] = useState('');
  const {register, handleSubmit, formState} = useForm({resolver: zodResolver(schema), defaultValues: {email: '', password: ''}});

  const submit = handleSubmit(async (values) => {
    setError('');
    try {
      await onValid(values);
    } catch (err) {
      setError(getErrorMessage(err, failureMessage));
    }
  });

  return (
    <AuthCard
      subtitle={subtitle}
      submitLabel={submitLabel}
      error={error}
      onSubmit={submit}
      fields={
        <>
          <FormField label='Email' type='email' error={formState.errors.email?.message} {...register('email')} />
          <FormField label='Password' type='password' error={formState.errors.password?.message} {...register('password')} />
        </>
      }
    >
      {children}
    </AuthCard>
  );
};

export default CredentialsForm;
