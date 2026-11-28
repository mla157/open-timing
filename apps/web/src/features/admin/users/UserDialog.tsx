import { ROLES } from '@open-timing/shared';
import { useId, useState, type FormEvent } from 'react';
import {
  isApiError,
  useApi,
  type CreateUserInput,
  type PublicUser,
  type Role,
  type UpdateUserInput,
} from '../../../api';
import { Button } from '../../../components/Button';
import { Checkbox } from '../../../components/Checkbox';
import { Dialog } from '../../../components/Dialog';
import { ErrorSummary } from '../../../components/ErrorSummary';
import { Fieldset } from '../../../components/Fieldset';
import { TextField } from '../../../components/TextField';
import { describeError, useI18n } from '../../../i18n';
import { serverProblems, summaryItems, type FieldErrors } from '../lib/field-errors';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 256;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface UserDialogProps {
  /** The user to edit. Without it the dialog creates a user (Req 10.1). */
  user?: PublicUser;
  onClose: () => void;
  onSaved: (user: PublicUser) => void;
}

/** Create or edit a user: display name, roles, and a password (Req 10.1, 10.6). */
export function UserDialog({ user, onClose, onSaved }: UserDialogProps) {
  const { t } = useI18n();
  const api = useApi();
  const prefix = useId();
  const formId = `${prefix}-form`;
  const idOf = (field: string) => `${prefix}-${field}`;
  const creating = user === undefined;
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [roles, setRoles] = useState<Role[]>(user?.roles ?? ['organizer']);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [general, setGeneral] = useState<string[]>([]);
  const [attempts, setAttempts] = useState(0);
  const [busy, setBusy] = useState(false);

  const labels = {
    email: t('admin.users.form.email'),
    displayName: t('admin.users.form.displayName'),
    roles: t('admin.users.form.roles'),
    password: t(creating ? 'admin.users.form.password' : 'admin.users.form.passwordNew'),
  };

  const toggleRole = (role: Role, checked: boolean) => {
    setRoles((current) =>
      checked
        ? ROLES.filter((r) => r === role || current.includes(r))
        : current.filter((r) => r !== role),
    );
  };

  const validate = (): FieldErrors => {
    const found: Record<string, string> = {};
    const required = t('admin.common.fieldErrors.required');
    if (creating) {
      if (email.trim() === '') found['email'] = required;
      else if (!EMAIL.test(email.trim())) found['email'] = t('admin.common.fieldErrors.email');
    }
    if (displayName.trim() === '') found['displayName'] = required;
    else if (displayName.trim().length > 100) {
      found['displayName'] = t('admin.common.fieldErrors.tooLong', { max: 100 });
    }
    if (roles.length === 0) found['roles'] = t('admin.users.form.rolesRequired');
    if (password !== '') {
      if (password.length < PASSWORD_MIN_LENGTH) {
        found['password'] = t('admin.common.fieldErrors.tooShort', { min: PASSWORD_MIN_LENGTH });
      } else if (password.length > PASSWORD_MAX_LENGTH) {
        found['password'] = t('admin.common.fieldErrors.tooLong', { max: PASSWORD_MAX_LENGTH });
      }
    }
    return found;
  };

  const submit = async (submitted: FormEvent) => {
    submitted.preventDefault();
    setAttempts((n) => n + 1);
    const found = validate();
    if (Object.keys(found).length > 0) {
      setErrors(found);
      setGeneral([]);
      return;
    }
    setErrors({});
    setGeneral([]);
    setBusy(true);
    try {
      if (user === undefined) {
        const input: CreateUserInput = {
          email: email.trim(),
          displayName: displayName.trim(),
          roles,
          ...(password !== '' ? { password } : {}),
        };
        onSaved(await api.users.create(input));
      } else {
        const input: UpdateUserInput = {
          displayName: displayName.trim(),
          roles,
          ...(password !== '' ? { password } : {}),
        };
        onSaved(await api.users.update(user.id, input));
      }
    } catch (error) {
      if (isApiError(error) && error.code === 'email_taken') {
        setErrors({ email: describeError(t, error) });
      } else {
        const problems = serverProblems(t, error);
        setErrors(problems.fields);
        setGeneral(problems.general);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t(creating ? 'admin.users.form.createTitle' : 'admin.users.form.editTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={busy}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="stack"
        noValidate
        onSubmit={(submitted) => {
          void submit(submitted);
        }}
      >
        <ErrorSummary errors={summaryItems(errors, labels, idOf, general)} focusKey={attempts} />
        <p>{t('common.requiredLegend')}</p>
        {creating ? (
          <TextField
            id={idOf('email')}
            type="email"
            label={labels.email}
            required
            autoComplete="off"
            value={email}
            error={errors['email']}
            onChange={(changed) => {
              setEmail(changed.target.value);
            }}
          />
        ) : (
          <p>
            <strong>{labels.email}:</strong> {user.email}
          </p>
        )}
        <TextField
          id={idOf('displayName')}
          label={labels.displayName}
          required
          autoComplete="off"
          value={displayName}
          error={errors['displayName']}
          onChange={(changed) => {
            setDisplayName(changed.target.value);
          }}
        />
        <Fieldset legend={labels.roles} error={errors['roles']}>
          {ROLES.map((role, index) => (
            <Checkbox
              key={role}
              // The error summary links to the first checkbox of the group.
              {...(index === 0 ? { id: idOf('roles') } : {})}
              label={t(`enums.roles.${role}`)}
              checked={roles.includes(role)}
              onChange={(changed) => {
                toggleRole(role, changed.target.checked);
              }}
            />
          ))}
        </Fieldset>
        <TextField
          id={idOf('password')}
          type="password"
          label={labels.password}
          autoComplete="new-password"
          hint={t(
            creating ? 'admin.users.form.passwordHintCreate' : 'admin.users.form.passwordHintEdit',
            {
              min: PASSWORD_MIN_LENGTH,
            },
          )}
          value={password}
          error={errors['password']}
          onChange={(changed) => {
            setPassword(changed.target.value);
          }}
        />
      </form>
    </Dialog>
  );
}
