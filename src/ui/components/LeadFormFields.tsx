import type { LeadDraftInput, SocialLinks, WebsiteStatus } from '../../data/types';
import { SOCIAL_FIELDS, WEBSITE_STATUS_OPTIONS } from '../../logic/leadFormatters';

export interface LeadFormFieldsProps {
  value: LeadDraftInput;
  onChange: (next: LeadDraftInput) => void;
  idPrefix: string;
  suggestedCategories?: string[];
  disabled?: boolean;
}

export function createEmptyLeadDraft(): LeadDraftInput {
  return {
    name: '',
    ownerName: '',
    category: '',
    address: '',
    area: '',
    phone: '',
    whatsapp: '',
    email: '',
    website: '',
    websiteStatus: 'not_verified',
    socialLinks: {},
    notes: '',
  };
}

export function LeadFormFields({
  value,
  onChange,
  idPrefix,
  suggestedCategories = [],
  disabled = false,
}: LeadFormFieldsProps) {
  const setField = <K extends keyof LeadDraftInput>(key: K, fieldValue: LeadDraftInput[K]) => {
    onChange({
      ...value,
      [key]: fieldValue,
    });
  };

  const setSocial = (key: keyof SocialLinks, raw: string) => {
    onChange({
      ...value,
      socialLinks: {
        ...value.socialLinks,
        [key]: raw,
      },
    });
  };

  const categoryListId = `${idPrefix}-category-options`;

  return (
    <div className="lead-form-grid">
      <div className="form-field">
        <label htmlFor={`${idPrefix}-name`} className="form-label">
          Business name <span className="form-required">*</span>
        </label>
        <input
          id={`${idPrefix}-name`}
          type="text"
          className="text-input"
          value={value.name}
          onChange={(e) => setField('name', e.target.value)}
          placeholder="Banyan Kitchen"
          required
          disabled={disabled}
        />
      </div>

      <div className="form-field">
        <label htmlFor={`${idPrefix}-owner-name`} className="form-label">
          Owner name
        </label>
        <input
          id={`${idPrefix}-owner-name`}
          type="text"
          className="text-input"
          value={value.ownerName ?? ''}
          onChange={(e) => setField('ownerName', e.target.value)}
          placeholder="Optional contact name"
          disabled={disabled}
        />
      </div>

      <div className="form-field">
        <label htmlFor={`${idPrefix}-category`} className="form-label">
          Category <span className="form-required">*</span>
        </label>
        <input
          id={`${idPrefix}-category`}
          type="text"
          list={suggestedCategories.length > 0 ? categoryListId : undefined}
          className="text-input"
          value={value.category}
          onChange={(e) => setField('category', e.target.value)}
          placeholder="Restaurant"
          required
          disabled={disabled}
        />
        {suggestedCategories.length > 0 ? (
          <datalist id={categoryListId}>
            {suggestedCategories.map((cat) => (
              <option key={cat} value={cat} />
            ))}
          </datalist>
        ) : null}
      </div>

      <div className="form-field">
        <label htmlFor={`${idPrefix}-website-status`} className="form-label">
          Website status
        </label>
        <select
          id={`${idPrefix}-website-status`}
          className="select-input"
          value={value.websiteStatus}
          onChange={(e) => setField('websiteStatus', e.target.value as WebsiteStatus)}
          disabled={disabled}
        >
          {WEBSITE_STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <div className="form-field">
        <label htmlFor={`${idPrefix}-area`} className="form-label">
          Area / City
        </label>
        <input
          id={`${idPrefix}-area`}
          type="text"
          className="text-input"
          value={value.area ?? ''}
          onChange={(e) => setField('area', e.target.value)}
          placeholder="Mysuru"
          disabled={disabled}
        />
      </div>

      <div className="form-field">
        <label htmlFor={`${idPrefix}-address`} className="form-label">
          Address
        </label>
        <input
          id={`${idPrefix}-address`}
          type="text"
          className="text-input"
          value={value.address ?? ''}
          onChange={(e) => setField('address', e.target.value)}
          placeholder="12 MG Road"
          disabled={disabled}
        />
      </div>

      <div className="form-field">
        <label htmlFor={`${idPrefix}-phone`} className="form-label">
          Phone
        </label>
        <input
          id={`${idPrefix}-phone`}
          type="tel"
          className="text-input tabular-nums"
          value={value.phone ?? ''}
          onChange={(e) => setField('phone', e.target.value)}
          placeholder="+91 98765 43210"
          disabled={disabled}
        />
      </div>

      <div className="form-field">
        <label htmlFor={`${idPrefix}-whatsapp`} className="form-label">
          WhatsApp
        </label>
        <input
          id={`${idPrefix}-whatsapp`}
          type="tel"
          className="text-input tabular-nums"
          value={value.whatsapp ?? ''}
          onChange={(e) => setField('whatsapp', e.target.value)}
          placeholder="+91 98765 43210"
          disabled={disabled}
        />
      </div>

      <div className="form-field">
        <label htmlFor={`${idPrefix}-email`} className="form-label">
          Email
        </label>
        <input
          id={`${idPrefix}-email`}
          type="email"
          className="text-input"
          value={value.email ?? ''}
          onChange={(e) => setField('email', e.target.value)}
          placeholder="hello@business.example"
          disabled={disabled}
        />
      </div>

      <div className="form-field">
        <label htmlFor={`${idPrefix}-website`} className="form-label">
          Website
        </label>
        <input
          id={`${idPrefix}-website`}
          type="text"
          className="text-input"
          value={value.website ?? ''}
          onChange={(e) => setField('website', e.target.value)}
          placeholder="https://example.com"
          disabled={disabled}
        />
      </div>

      <div className="form-field form-field--span-2">
        <div className="form-section-label">Social links</div>
        <div className="social-fields-grid">
          {SOCIAL_FIELDS.map((field) => (
            <div className="form-field" key={field.key}>
              <label htmlFor={`${idPrefix}-social-${field.key}`} className="form-label form-label--subtle">
                {field.label}
              </label>
              <input
                id={`${idPrefix}-social-${field.key}`}
                type="text"
                className="text-input"
                value={value.socialLinks[field.key] ?? ''}
                onChange={(e) => setSocial(field.key, e.target.value)}
                placeholder={`https://${field.key === 'twitter' ? 'x.com' : `${field.key}.com`}/...`}
                disabled={disabled}
              />
            </div>
          ))}
        </div>
      </div>

      <div className="form-field form-field--span-2">
        <label htmlFor={`${idPrefix}-notes`} className="form-label">
          Notes
        </label>
        <textarea
          id={`${idPrefix}-notes`}
          className="textarea-input"
          rows={3}
          value={value.notes ?? ''}
          onChange={(e) => setField('notes', e.target.value)}
          placeholder="Optional observations before outreach."
          disabled={disabled}
        />
      </div>
    </div>
  );
}
