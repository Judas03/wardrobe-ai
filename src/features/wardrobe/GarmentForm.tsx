import { LIMITS, type Availability, type Category } from '../../domain/index.js';
import { CATEGORY_LABELS, GARMENT_CATEGORIES } from './tagUtils.js';

export type ManualAvailability = Exclude<Availability, 'WEARING'>;

export interface GarmentDraft {
  label: string;
  category: Category;
  colorsText: string;
  pattern: string;
  stylesText: string;
  occasionHintsText: string;
  availability: ManualAvailability | '';
  ownerApproved: boolean;
  tagOrigin: 'MANUAL' | 'AI_ASSISTED_REVIEW';
}

export interface GarmentFormProps {
  mode: 'create' | 'edit';
  draft: GarmentDraft;
  disabled: boolean;
  submitting: boolean;
  validationError: string | null;
  onChange: (next: GarmentDraft) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

export function GarmentForm({
  mode,
  draft,
  disabled,
  submitting,
  validationError,
  onChange,
  onSubmit,
  onCancel,
}: GarmentFormProps) {
  const update = <K extends keyof GarmentDraft>(key: K, value: GarmentDraft[K]) => {
    onChange({ ...draft, [key]: value, ownerApproved: key === 'ownerApproved' ? Boolean(value) : false });
  };

  return (
    <form
      className="garment-form"
      onSubmit={event => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div className="field-grid">
        <label className="field">
          <span>Label (required)</span>
          <input
            type="text"
            value={draft.label}
            maxLength={LIMITS.labelChars}
            disabled={disabled || submitting}
            placeholder="e.g., Navy linen shirt"
            onChange={event => update('label', event.target.value)}
            required
          />
        </label>

        <label className="field">
          <span>Category</span>
          <select
            value={draft.category}
            disabled={disabled || submitting}
            onChange={event => update('category', event.target.value as Category)}
          >
            {GARMENT_CATEGORIES.map(category => (
              <option key={category} value={category}>
                {CATEGORY_LABELS[category]}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Colors (comma-separated, up to 3)</span>
          <input
            type="text"
            value={draft.colorsText}
            disabled={disabled || submitting}
            placeholder="e.g., navy, white"
            onChange={event => update('colorsText', event.target.value)}
          />
        </label>

        <label className="field">
          <span>Pattern (optional)</span>
          <input
            type="text"
            value={draft.pattern}
            maxLength={LIMITS.tagChars}
            disabled={disabled || submitting}
            placeholder="e.g., solid, striped (leave blank if unknown)"
            onChange={event => update('pattern', event.target.value)}
          />
        </label>

        <label className="field">
          <span>Styles (comma-separated, up to 3)</span>
          <input
            type="text"
            value={draft.stylesText}
            disabled={disabled || submitting}
            placeholder="e.g., casual, smart-casual"
            onChange={event => update('stylesText', event.target.value)}
          />
        </label>

        <label className="field">
          <span>Occasion hints (comma-separated, up to 3)</span>
          <input
            type="text"
            value={draft.occasionHintsText}
            disabled={disabled || submitting}
            placeholder="e.g., office, weekend"
            onChange={event => update('occasionHintsText', event.target.value)}
          />
        </label>

        {mode === 'create' ? (
          <label className="field">
            <span>Initial availability</span>
            <select
              value={draft.availability}
              disabled={disabled || submitting}
              onChange={event => update('availability', event.target.value as ManualAvailability)}
              required
            >
              <option value="" disabled>Choose availability</option>
              <option value="AVAILABLE">Available</option>
              <option value="LAUNDRY">Laundry</option>
              <option value="UNAVAILABLE">Unavailable</option>
            </select>
          </label>
        ) : null}
      </div>

      <label className="approval-checkbox">
        <input
          type="checkbox"
          checked={draft.ownerApproved}
          disabled={disabled || submitting}
          onChange={event => update('ownerApproved', event.target.checked)}
        />
        <span>
          I reviewed these garment tags and approve saving them ({draft.tagOrigin === 'AI_ASSISTED_REVIEW' ? 'AI-assisted review' : 'manual entry'}).
        </span>
      </label>

      {validationError ? (
        <p className="banner banner-error" role="alert">
          {validationError}
        </p>
      ) : null}

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={disabled || submitting || !draft.ownerApproved || (mode === 'create' && !draft.availability)}>
          {submitting ? 'Saving...' : mode === 'create' ? 'Save reviewed garment' : 'Save changes'}
        </button>
        <button type="button" className="btn btn-secondary" disabled={submitting} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
