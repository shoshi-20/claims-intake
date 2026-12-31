import type {ComponentProps} from 'react';

type FormFieldProps = Omit<ComponentProps<'input'>, 'type'> & {label: string; type: string; error?: string};

const FormField = ({label, type, error, ...field}: FormFieldProps) => {
  const fieldId = `${label.toLowerCase().replace(/\s+/g, '-')}-field`;
  const shared = {id: fieldId, 'aria-invalid': Boolean(error), 'aria-describedby': error ? `${fieldId}-error` : undefined};

  return (
    <div className='form-field'>
      <label className='form-label' htmlFor={fieldId}>
        {label}
      </label>
      {type === 'textarea' ? (
        <textarea className='form-textarea' {...(field as ComponentProps<'textarea'>)} {...shared} />
      ) : (
        <input className='form-input' type={type} {...field} {...shared} />
      )}
      {error ? (
        <p className='field-error' id={`${fieldId}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
};

export default FormField;
