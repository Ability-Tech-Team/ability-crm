'use client';

import { useEffect, useRef } from 'react';
import type { z } from 'zod';
import { useTranslations } from 'next-intl';
import Form, { type FieldConfig } from '@/src/components/Form';

type UnitFormModalProps<T extends z.ZodType> = {
  open: boolean;
  title: string;
  description?: string;
  fields: FieldConfig[];
  schema: T;
  initialValues: z.infer<T>;
  /** Shows its own errors (the form only logs a thrown one) and closes the modal on success. */
  onSubmit: (values: z.infer<T>) => Promise<void>;
  onCancel: () => void;
};

/** A unit form (edit the unit, set its debt) over the unit's page. */
export default function UnitFormModal<T extends z.ZodType>({
  open,
  title,
  description,
  fields,
  schema,
  initialValues,
  onSubmit,
  onCancel,
}: UnitFormModalProps<T>) {
  const tForm = useTranslations('form');
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', handleKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.style.overflow = '';
    };
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === overlayRef.current) onCancel();
      }}
    >
      <Form
        title={title}
        headerContent={
          description ? (
            <p className="text-sm text-slate-600">{description}</p>
          ) : undefined
        }
        className="max-h-[90vh] w-full max-w-3xl overflow-y-auto"
        fields={fields}
        initialValues={initialValues}
        validationSchema={schema}
        onSubmit={onSubmit}
        buttonsClassName="flex flex-wrap justify-end gap-3"
        buttons={[
          {
            label: tForm('cancel'),
            type: 'button',
            variant: 'secondary',
            onClick: onCancel,
            fullWidth: false,
          },
          {
            label: tForm('save'),
            loadingLabel: tForm('saving'),
            type: 'submit',
            fullWidth: false,
          },
        ]}
      />
    </div>
  );
}
