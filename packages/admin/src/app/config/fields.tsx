'use client';

import { CONFIG_UPLOAD_MAX_BYTES, CONFIG_UPLOAD_TYPES } from '@midnite/studio-shared/admin-config';
import { useEffect, useState, useTransition } from 'react';

import { uploadImageAction } from './actions';
import { isoToUtcInput, utcInputToIso } from './editor-model';
import { FieldError } from './field-error';

/** A date-time picked in UTC, with the owner's local time shown beside it. */
export function UtcDateTime({ label, value, onChange, error }: { label: string; value: string; onChange: (iso: string) => void; error?: string }) {
  const [raw, setRaw] = useState(() => isoToUtcInput(value));
  const [bad, setBad] = useState(false);
  // Follow the value when it moves from outside (Discard, a save or a roll back), not while typing.
  useEffect(() => {
    setRaw((current) => (utcInputToIso(current) === value ? current : isoToUtcInput(value)));
    setBad(false);
  }, [value]);
  const local = Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
  return (
    <label>
      {label} (UTC)
      <input
        type="datetime-local"
        value={raw}
        onChange={(e) => {
          setRaw(e.target.value);
          const iso = utcInputToIso(e.target.value);
          setBad(iso === null);
          if (iso) onChange(iso);
        }}
      />
      <span className="muted small">Your time: {local}</span>
      <FieldError message={bad ? 'Not a date and time' : error} />
    </label>
  );
}

/** An image URL field with an upload button: the file goes to the server, which stores it in Blob. */
export function ImageField({ label, value, onChange, error, nullable }: { label: string; value: string | null; onChange: (url: string | null) => void; error?: string; nullable: boolean }) {
  const [pending, start] = useTransition();
  const [uploadError, setUploadError] = useState<string | null>(null);
  return (
    <div className="stack tight">
      <label>
        {label}
        <input value={value ?? ''} placeholder="Upload, or paste a URL on the server origin" onChange={(e) => onChange(e.target.value === '' && nullable ? null : e.target.value)} />
      </label>
      <div className="row">
        <input
          type="file"
          accept={CONFIG_UPLOAD_TYPES.join(',')}
          disabled={pending}
          aria-label={`Upload ${label}`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            if (file.size > CONFIG_UPLOAD_MAX_BYTES) return setUploadError('Images may be at most 512 KB');
            const form = new FormData();
            form.set('file', file);
            start(async () => {
              const result = await uploadImageAction(form);
              if (result.ok) {
                setUploadError(null);
                onChange(result.url);
              } else setUploadError(result.message);
            });
          }}
        />
        <span className="muted small">PNG, JPEG or WebP, at most 512 KB{pending ? ' · uploading…' : ''}</span>
      </div>
      <FieldError message={uploadError ?? error} />
    </div>
  );
}
