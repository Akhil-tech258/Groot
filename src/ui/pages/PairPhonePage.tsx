import { useState, type FormEvent } from 'react';
import { pairPhoneDevice } from '../../data/apiClient';
import { writeDeviceToken } from '../../data/deviceAuthStorage';
import type { ThemeMode } from '../../data/types';
import { ActionButton } from '../components/ActionButton';
import { SurfaceCard } from '../components/SurfaceCard';
import { ThemeSwitch } from '../components/ThemeSwitch';
import { GrootMark } from '../icons/Icons';

export interface PairPhonePageProps {
  theme: ThemeMode;
  onThemeChange: (next: ThemeMode) => void;
  initialMessage?: string | null;
  phoneConnectionEnabled: boolean;
  onPaired: (deviceName: string) => void;
}

export function PairPhonePage({
  theme,
  onThemeChange,
  initialMessage = null,
  phoneConnectionEnabled,
  onPaired,
}: PairPhonePageProps) {
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState('Android phone');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(initialMessage);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const cleaned = code.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setError('Enter the 6-digit pairing code shown on your laptop.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await pairPhoneDevice({
        code: cleaned,
        deviceName: deviceName.trim() || 'Android phone',
      });
      writeDeviceToken(result.token, result.device.name);
      onPaired(result.device.name);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not pair this device.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pair-shell">
      <header className="topbar pair-topbar">
        <span className="topbar-brand" aria-label="Groot">
          <span className="brand-mark">
            <GrootMark size={17} />
          </span>
          <span className="brand-name pair-brand-name">Groot</span>
        </span>
        <ThemeSwitch theme={theme} onChange={onThemeChange} variant="compact" ariaLabel="Theme toggle" />
      </header>

      <main className="pair-main">
        <SurfaceCard className="pair-card">
          <h1 className="leads-section-title">Pair this phone</h1>
          <p className="leads-section-copy">
            Enter the one-time 6-digit code shown in Settings on your Windows laptop.
          </p>

          {!phoneConnectionEnabled ? (
            <div className="inline-banner inline-banner--warn" role="alert">
              Phone connection is turned off on the laptop. Turn it on in Settings first.
            </div>
          ) : null}

          {error ? (
            <div className="inline-banner inline-banner--error" role="alert">
              {error}
            </div>
          ) : null}

          <form className="template-editor-form" onSubmit={(e) => void handleSubmit(e)}>
            <div className="form-field">
              <label htmlFor="pair-code" className="form-label">6-digit pairing code</label>
              <input
                id="pair-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                className="text-input pair-code-input tabular-nums"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="482 910"
                disabled={submitting || !phoneConnectionEnabled}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="pair-device-name" className="form-label">Device name</label>
              <input
                id="pair-device-name"
                type="text"
                className="text-input"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="Android phone"
                maxLength={60}
                disabled={submitting || !phoneConnectionEnabled}
              />
            </div>

            <ActionButton
              type="submit"
              label={submitting ? 'Pairing...' : 'Pair device'}
              disabled={submitting || !phoneConnectionEnabled}
              className="pair-submit-btn"
            />
          </form>
        </SurfaceCard>
      </main>
    </div>
  );
}
