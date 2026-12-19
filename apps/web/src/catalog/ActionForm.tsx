import { useState, type FormEvent } from 'react';
import { createComponentImplementation } from '@a2ui/react';
import { ActionFormApi, MitigationSubmissionSchema } from '@a2ui-ops/catalog';

export const ActionForm = createComponentImplementation(ActionFormApi, ({ props }) => {
  const [validationError, setValidationError] = useState<string | null>(null);

  const minReplicas = props.minReplicas ?? 1;
  const maxReplicas = props.maxReplicas ?? 20;
  const currentReplicas = props.replicas ?? minReplicas;
  const currentReason = props.reason ?? '';

  function handleSubmit(event: FormEvent) {
    event.preventDefault();

    // Client-side validation runs before triggering any A2UI action / network round-trip.
    const check = MitigationSubmissionSchema.safeParse({
      service: props.serviceName ?? '',
      replicas: currentReplicas,
      reason: currentReason,
    });

    if (!check.success) {
      setValidationError(check.error.issues.map((issue) => issue.message).join(' '));
      return;
    }

    if (currentReplicas < minReplicas || currentReplicas > maxReplicas) {
      setValidationError(`Replicas must be between ${minReplicas} and ${maxReplicas}.`);
      return;
    }

    setValidationError(null);
    props.onSubmit?.();
  }

  return (
    <form
      className="ops-action-form"
      data-component="ActionForm"
      onSubmit={handleSubmit}
      noValidate
    >
      <header className="ops-form-header">
        <h3>{props.title ?? 'Mitigation Action'}</h3>
        {props.statusText && <span className="ops-form-status">{props.statusText}</span>}
      </header>

      <div className="ops-form-grid">
        <label className="ops-field">
          <span>Target replicas ({minReplicas}-{maxReplicas})</span>
          <input
            type="number"
            name="replicas"
            min={minReplicas}
            max={maxReplicas}
            value={Number.isNaN(currentReplicas) ? '' : currentReplicas}
            onChange={(e) => {
              const next = e.target.value === '' ? Number.NaN : Number(e.target.value);
              props.setReplicas?.(next);
            }}
            aria-invalid={validationError ? 'true' : 'false'}
          />
        </label>

        <label className="ops-field ops-field-wide">
          <span>Mitigation reason</span>
          <input
            type="text"
            name="reason"
            value={currentReason}
            onChange={(e) => props.setReason?.(e.target.value)}
            placeholder="Describe why you are scaling this service..."
            aria-invalid={validationError ? 'true' : 'false'}
          />
        </label>
      </div>

      {validationError && (
        <div className="ops-form-error" role="alert">
          {validationError}
        </div>
      )}

      {props.resultMessage && (
        <div className="ops-form-success" role="status">
          {props.resultMessage}
        </div>
      )}

      <div className="ops-form-actions">
        <button type="submit" className="ops-submit-btn">
          {props.actionLabel ?? 'Apply Mitigation'}
        </button>
      </div>
    </form>
  );
});
