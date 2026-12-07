import { z } from 'zod';

/** The browser's local date as `YYYY-MM-DD`, the value a date input uses. */
export function localIsoDate(now: Date = new Date()): string {
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().split('T')[0];
}

export const createComplaintSchema = z.object({
  customerName: z.string().optional(),
  customerCode: z.string().optional(),
  mobileNumber: z.string().optional(),
  unitNumber: z.string().optional(),
  projectName: z.string().optional(),
  details: z.string().min(1, 'Details are required'),
  department_id: z.string().optional(),
  type_id: z.string().min(1, 'Complaint type is required'),
  status_id: z.string().min(1, 'Status is required'),
  contact_channel_id: z.string().min(1, 'Contact channel is required'),
  // `YYYY-MM-DD` strings compare correctly as text; "today" is read at
  // submit time, so a page left open past midnight still checks the right day.
  complain_date: z
    .string()
    .min(1, 'Complaint date is required')
    .refine((value) => value <= localIsoDate(), {
      message: 'Complaint date cannot be in the future',
    }),
});

export type CreateComplaintFormData = z.infer<typeof createComplaintSchema>;
