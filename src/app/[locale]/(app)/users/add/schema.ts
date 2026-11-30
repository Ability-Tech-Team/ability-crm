import { z } from 'zod';
import type { FieldConfig } from '@/src/components/Form';
import type { SelectOption } from '@/src/components/ui/Select';

const requiredNumericSelect = (requiredMessage: string) =>
  z
    .string()
    .min(1, requiredMessage)
    .refine((value) => Number.isInteger(Number(value)), {
      message: 'Invalid value',
    });

const optionalSelectString = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().optional(),
);

const isEmail = (value: string) => /.+@.+\..+/.test(value);

/** The person's fields, the same in every project they work in. */
const personShape = {
  user_name: z.string().trim().min(1, 'Username is required'),
  full_name: z.string().trim().min(1, 'Full name is required'),
  email: z
    .string()
    .trim()
    .optional()
    .refine((value) => !value || isEmail(value), {
      message: 'Invalid email',
    }),
  phone_number: z
    .string()
    .trim()
    .min(1, 'Phone number is required')
    .min(7, 'Phone number must be between 7 and 11 characters')
    .max(11, 'Phone number must be between 7 and 11 characters'),
  is_male: requiredNumericSelect('Gender is required'),
};

/**
 * `POST /employees` requires an email (it also links one person's projects)
 * and an 11-digit phone number; an edit keeps the looser rules.
 */
const createPersonShape = {
  ...personShape,
  email: z
    .string()
    .trim()
    .min(1, 'Email is required')
    .refine(isEmail, { message: 'Invalid email' }),
  phone_number: z
    .string()
    .trim()
    .min(1, 'Phone number is required')
    .length(11, 'Phone number must be 11 digits'),
};

/** The fields that belong to one project. */
const projectShape = {
  position_id: requiredNumericSelect('Position is required'),
  role_id: z.string().min(1, 'Role is required'),
  department_id: requiredNumericSelect('Department is required'),
  // Optional since the SAP removal; employees who don't collect have no safe.
  safe_id: optionalSelectString,
  employee_type_id: requiredNumericSelect('Employee type is required'),
  manager_id: optionalSelectString,
  // Shown to the Super Admin when editing: the user's project, which stays.
  project_id: optionalSelectString,
};

/** Editing a user, or anyone but the Super Admin creating one in their project. */
export const editUserSchema = z.object({ ...personShape, ...projectShape });
export const createUserSchema = z.object({
  ...createPersonShape,
  ...projectShape,
});

/** The Super Admin's create form: the person here, each project's fields beside it. */
export const multiProjectPersonSchema = z.object(createPersonShape);

export type UserFormData = z.infer<typeof editUserSchema>;
export type MultiProjectPersonData = z.infer<typeof multiProjectPersonSchema>;

type Translate = (key: string) => string;

export function personFields(
  tForm: Translate,
  options: {
    genderOptions: SelectOption[];
    isEditMode: boolean;
    /** Once the person exists in a project, their details are kept. */
    locked?: boolean;
  },
): FieldConfig[] {
  const { genderOptions, isEditMode, locked = false } = options;
  return [
    {
      name: 'user_name',
      label: tForm('username'),
      placeholder: tForm('username'),
      type: 'text',
      // The API can't change a username (POST /employees/update/:id has no
      // user_name and refuses one), so it is set when the user is created.
      disabled: isEditMode || locked,
    },
    {
      name: 'full_name',
      label: tForm('fullName'),
      placeholder: tForm('fullName'),
      type: 'text',
      disabled: locked,
    },
    {
      name: 'phone_number',
      label: tForm('phoneNumber'),
      placeholder: tForm('phoneNumber'),
      type: 'tel',
      maxLength: 11,
      onlyNumbers: true,
      disabled: locked,
    },
    {
      name: 'email',
      label: tForm('email'),
      placeholder: tForm('email'),
      type: 'email',
      autoComplete: 'email',
      disabled: locked,
    },
    {
      name: 'is_male',
      label: tForm('gender'),
      placeholder: tForm('gender'),
      fieldType: 'select',
      options: genderOptions,
      disabled: locked,
    },
  ];
}

export function projectFields(
  tForm: Translate,
  options: {
    positions: SelectOption[];
    departments: SelectOption[];
    employeeTypes: SelectOption[];
    safes: SelectOption[];
    managers: SelectOption[];
    roles: SelectOption[];
    /** The Super Admin's edit shows the user's project, which can't change. */
    projectSelect?: SelectOption[];
  },
): FieldConfig[] {
  return [
    {
      name: 'position_id',
      label: tForm('position'),
      placeholder: tForm('position'),
      fieldType: 'select',
      options: options.positions,
    },
    {
      name: 'department_id',
      label: tForm('department'),
      placeholder: tForm('department'),
      fieldType: 'select',
      options: options.departments,
    },
    {
      name: 'employee_type_id',
      label: tForm('employeeType'),
      placeholder: tForm('employeeType'),
      fieldType: 'select',
      options: options.employeeTypes,
    },
    {
      name: 'safe_id',
      label: tForm('safe'),
      placeholder: tForm('safe'),
      fieldType: 'select',
      options: options.safes,
    },
    {
      name: 'manager_id',
      label: tForm('manager'),
      placeholder: tForm('manager'),
      fieldType: 'select',
      options: options.managers,
    },
    ...(options.projectSelect
      ? [
          {
            name: 'project_id',
            label: tForm('project'),
            placeholder: tForm('project'),
            fieldType: 'select' as const,
            options: options.projectSelect,
            disabled: true,
          },
        ]
      : []),
    {
      name: 'role_id',
      label: tForm('role'),
      placeholder: tForm('role'),
      fieldType: 'select',
      options: options.roles,
    },
  ];
}
