import { useCallback, useEffect, useState } from 'react';
import {
  clearNetlifyToken,
  fetchHostingStatus,
  fetchLeadFinderSettings,
  fetchOwnerProfile,
  fetchPhoneSettings,
  generatePairingCode,
  revokePairedDevice,
  saveNetlifyToken,
  setPhoneConnectionEnabled,
  updateLeadFinderSettings,
  updateOwnerProfile,
} from '../../data/apiClient';
import { clearDeviceToken } from '../../data/deviceAuthStorage';
import type {
  CurrencyCode,
  HostingStatus,
  LeadFinderSettings,
  OwnerProfile,
  PairingCodeResponse,
  PhoneSettingsResponse,
  SessionInfo,
  ThemeMode,
} from '../../data/types';
import { formatDateTime } from '../../logic/outreachFormatters';
import { CURRENCIES } from '../../logic/proposalFormatters';
import { QrCodeSvg } from '../components/QrCodeSvg';
import { SurfaceCard } from '../components/SurfaceCard';
import { ThemeSwitch } from '../components/ThemeSwitch';

export interface SettingsPageProps {
  theme: ThemeMode;
  onThemeChange: (next: ThemeMode) => void;
  session: SessionInfo;
  onDisconnectedPhone: () => void;
}

function formatCountdown(expiresAt: string, nowMs: number): string {
  const remainingSec = Math.max(0, Math.ceil((Date.parse(expiresAt) - nowMs) / 1000));
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatDisplayCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

export function SettingsPage({
  theme,
  onThemeChange,
  session,
  onDisconnectedPhone,
}: SettingsPageProps) {
  const isLocal = session.mode === 'local';
  const [phoneState, setPhoneState] = useState<PhoneSettingsResponse | null>(null);
  const [loading, setLoading] = useState(isLocal);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<PairingCodeResponse | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [hostingStatus, setHostingStatus] = useState<HostingStatus | null>(null);
  const [netlifyTokenInput, setNetlifyTokenInput] = useState('');
  const [hostingBusy, setHostingBusy] = useState(false);
  const [hostingNotice, setHostingNotice] = useState<string | null>(null);
  const [hostingError, setHostingError] = useState<string | null>(null);

  const [profile, setProfile] = useState<OwnerProfile | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [finderSettings, setFinderSettings] = useState<LeadFinderSettings | null>(null);
  const [countryCodeInput, setCountryCodeInput] = useState('91');
  const [finderBusy, setFinderBusy] = useState(false);
  const [finderNotice, setFinderNotice] = useState<string | null>(null);
  const [finderError, setFinderError] = useState<string | null>(null);

  const loadFinderSettings = useCallback(async (signal?: AbortSignal) => {
    try {
      const cfg = await fetchLeadFinderSettings(signal);
      setFinderSettings(cfg);
      setCountryCodeInput(cfg.defaultCountryCode);
    } catch {
      // Handled when user interacts.
    }
  }, []);

  const handleUpdateFinderSettings = async (patch: {
    defaultCountryCode?: string;
    googleMapsEnabled?: boolean;
    googleMapsHeadless?: boolean;
  }, successText: string) => {
    setFinderBusy(true);
    setFinderError(null);
    setFinderNotice(null);
    try {
      const updated = await updateLeadFinderSettings(patch);
      setFinderSettings(updated);
      setCountryCodeInput(updated.defaultCountryCode);
      setFinderNotice(successText);
    } catch (err: unknown) {
      setFinderError(err instanceof Error ? err.message : 'Could not update Lead Finder settings.');
    } finally {
      setFinderBusy(false);
    }
  };

  const loadOwnerProfile = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await fetchOwnerProfile(signal);
      setProfile(data);
    } catch {
      // Optional load error handled silently unless user edits.
    }
  }, []);

  const handleSaveProfile = async () => {
    if (!profile) return;
    setProfileBusy(true);
    setProfileError(null);
    setProfileNotice(null);
    try {
      const updated = await updateOwnerProfile({
        ownerName: profile.ownerName,
        businessName: profile.businessName,
        phone: profile.phone,
        email: profile.email,
        defaultCurrency: profile.defaultCurrency,
      });
      setProfile(updated);
      setProfileNotice('Owner profile and currency saved.');
    } catch (err: unknown) {
      setProfileError(err instanceof Error ? err.message : 'Could not save owner profile.');
    } finally {
      setProfileBusy(false);
    }
  };

  const loadHostingStatus = useCallback(async (signal?: AbortSignal) => {
    if (!isLocal) return;
    try {
      const status = await fetchHostingStatus(signal);
      setHostingStatus(status);
    } catch (err: unknown) {
      if (signal?.aborted) return;
      setHostingError(err instanceof Error ? err.message : 'Could not load hosting status.');
    }
  }, [isLocal]);

  const handleSaveNetlifyToken = async () => {
    if (!netlifyTokenInput.trim()) {
      setHostingError('Paste your Netlify personal access token first.');
      return;
    }
    setHostingBusy(true);
    setHostingError(null);
    setHostingNotice(null);
    try {
      const status = await saveNetlifyToken(netlifyTokenInput);
      setHostingStatus(status);
      setNetlifyTokenInput('');
      setHostingNotice(`Saved Netlify token ending in ${status.tokenLastFour ?? '****'}.`);
    } catch (err: unknown) {
      setHostingError(err instanceof Error ? err.message : 'Could not save Netlify token.');
    } finally {
      setHostingBusy(false);
    }
  };

  const handleClearNetlifyToken = async () => {
    setHostingBusy(true);
    setHostingError(null);
    setHostingNotice(null);
    try {
      const status = await clearNetlifyToken();
      setHostingStatus(status);
      setNetlifyTokenInput('');
      setHostingNotice('Removed Netlify token from local config.');
    } catch (err: unknown) {
      setHostingError(err instanceof Error ? err.message : 'Could not remove Netlify token.');
    } finally {
      setHostingBusy(false);
    }
  };

  const loadPhoneSettings = useCallback(async (signal?: AbortSignal) => {
    if (!isLocal) return;
    setError(null);
    try {
      const res = await fetchPhoneSettings(signal);
      setPhoneState(res);
    } catch (err: unknown) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : 'Could not load phone connection settings.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [isLocal]);

  useEffect(() => {
    const controller = new AbortController();
    void loadOwnerProfile(controller.signal);
    void loadFinderSettings(controller.signal);
    if (!isLocal) return () => controller.abort();
    void loadPhoneSettings(controller.signal);
    void loadHostingStatus(controller.signal);
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadPhoneSettings();
      }
    }, 5000);
    return () => {
      controller.abort();
      clearInterval(poll);
    };
  }, [isLocal, loadPhoneSettings, loadHostingStatus, loadOwnerProfile]);

  useEffect(() => {
    if (!pairingCode) return;
    const tick = setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (Date.parse(pairingCode.expiresAt) <= current) {
        setPairingCode(null);
      }
    }, 1000);
    return () => clearInterval(tick);
  }, [pairingCode]);

  const handleToggleEnabled = async () => {
    if (!phoneState) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const nextEnabled = !phoneState.settings.enabled;
    try {
      const res = await setPhoneConnectionEnabled(nextEnabled);
      setPhoneState(res);
      if (!nextEnabled) {
        setPairingCode(null);
        setNotice('Phone connection turned off. All paired phones were disconnected.');
      } else {
        setNotice(
          res.lan.running
            ? 'Phone connection is on for your local Wi-Fi network.'
            : res.lan.error ?? 'Could not start local network listener.',
        );
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update phone connection.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateCode = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await generatePairingCode();
      setNowMs(Date.now());
      setPairingCode(created);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not generate pairing code.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (id: string, name: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await revokePairedDevice(id);
      setPhoneState((prev) => (prev ? { ...prev, devices: res.devices } : prev));
      setNotice(`Revoked "${name}". It can no longer access Groot.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not revoke device.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      setError('Could not copy address.');
    }
  };

  const primaryUrl = phoneState?.lan.urls[0] ?? null;

  return (
    <div className="settings-stack">
      <SurfaceCard>
        <div className="settings-row">
          <div className="settings-label-group">
            <span className="settings-label">Theme</span>
            <span className="settings-hint">
              {theme === 'light' ? 'Light theme active' : 'Dark theme active'}
            </span>
          </div>

          <ThemeSwitch
            theme={theme}
            onChange={onThemeChange}
            variant="full"
            ariaLabel="Theme preference"
          />
        </div>
      </SurfaceCard>

      {isLocal ? (
        <SurfaceCard className="phone-settings-card">
          <div className="settings-row">
            <div className="settings-label-group">
              <span className="settings-label">Phone connection</span>
              <span className="settings-hint">
                {phoneState?.settings.enabled
                  ? 'Listening on your local Wi-Fi network.'
                  : 'Off by default. Only this laptop can reach Groot.'}
              </span>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={Boolean(phoneState?.settings.enabled)}
              className={
                phoneState?.settings.enabled
                  ? 'forest-button tactile-press'
                  : 'secondary-button tactile-press'
              }
              onClick={() => void handleToggleEnabled()}
              disabled={loading || busy || !phoneState}
            >
              {phoneState?.settings.enabled ? 'Turn off' : 'Turn on'}
            </button>
          </div>

          <div className="inline-banner inline-banner--info">
            When turned on, Windows may ask to allow Node.js through the firewall. Choose Private networks only. Do not expose Groot to the internet.
          </div>

          {notice ? (
            <div className="inline-banner inline-banner--info" role="status">
              {notice}
            </div>
          ) : null}

          {error ? (
            <div className="inline-banner inline-banner--error" role="alert">
              {error}
            </div>
          ) : null}

          {phoneState?.lan.error ? (
            <div className="inline-banner inline-banner--error" role="alert">
              {phoneState.lan.error}
            </div>
          ) : null}

          {phoneState?.settings.enabled && primaryUrl ? (
            <div className="phone-connect-grid">
              <QrCodeSvg value={primaryUrl} size={172} />

              <div className="phone-connect-details">
                <div className="form-field">
                  <span className="form-label form-label--subtle">Open on your phone (same Wi-Fi)</span>
                  <div className="phone-url-row">
                    <code className="phone-url-code tabular-nums">{primaryUrl}</code>
                    <button
                      type="button"
                      className="secondary-button secondary-button--compact tactile-press"
                      onClick={() => void handleCopyUrl(primaryUrl)}
                    >
                      {copiedUrl ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                <div className="pairing-box">
                  <div className="pairing-box-header">
                    <span className="form-label">One-time pairing code</span>
                    <button
                      type="button"
                      className="forest-button secondary-button--compact tactile-press"
                      onClick={() => void handleGenerateCode()}
                      disabled={busy}
                    >
                      {pairingCode ? 'New code' : 'Generate code'}
                    </button>
                  </div>

                  {pairingCode ? (
                    <div className="pairing-code-display">
                      <span className="pairing-code-digits tabular-nums">
                        {formatDisplayCode(pairingCode.code)}
                      </span>
                      <span className="pairing-code-expiry tabular-nums">
                        Expires in {formatCountdown(pairingCode.expiresAt, nowMs)} (single use)
                      </span>
                    </div>
                  ) : (
                    <p className="detail-empty">
                      Generate a 6-digit code that works once and expires after 2 minutes.
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : null}

          {phoneState ? (
            <div className="detail-section">
              <h2 className="detail-section-heading">
                Paired devices ({phoneState.devices.length})
              </h2>
              {phoneState.devices.length === 0 ? (
                <p className="detail-empty">No phones are currently paired.</p>
              ) : (
                <div className="paired-devices-list">
                  {phoneState.devices.map((device) => (
                    <div key={device.id} className="paired-device-row">
                      <div className="paired-device-main">
                        <span className="paired-device-name">{device.name}</span>
                        <span className="lead-subline tabular-nums">
                          <span>Paired {formatDateTime(device.pairedAt)}</span>
                          <span>Last seen {formatDateTime(device.lastSeenAt)}</span>
                        </span>
                      </div>
                      <button
                        type="button"
                        className="secondary-button secondary-button--compact tactile-press"
                        onClick={() => void handleRevoke(device.id, device.name)}
                        disabled={busy}
                      >
                        Revoke
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </SurfaceCard>
      ) : (
        <SurfaceCard>
          <div className="settings-row">
            <div className="settings-label-group">
              <span className="settings-label">Paired phone</span>
              <span className="settings-hint">
                Connected as {session.deviceName ?? 'Android phone'}.
              </span>
            </div>
            <button
              type="button"
              className="secondary-button tactile-press"
              onClick={() => {
                clearDeviceToken();
                onDisconnectedPhone();
              }}
            >
              Disconnect
            </button>
          </div>
        </SurfaceCard>
      )}
      <SurfaceCard className="phone-settings-card">
        <div className="settings-row">
          <div className="settings-label-group">
            <span className="settings-label">Lead Finder and phone settings</span>
            <span className="settings-hint">
              Default country code is used to clean and classify saved phone numbers.
            </span>
          </div>
        </div>

        {finderNotice ? (
          <div className="inline-banner inline-banner--info" role="status">
            {finderNotice}
          </div>
        ) : null}
        {finderError ? (
          <div className="inline-banner inline-banner--error" role="alert">
            {finderError}
          </div>
        ) : null}

        <div className="hosting-form-row">
          <div className="form-field" style={{ maxWidth: 180 }}>
            <label className="form-label form-label--subtle" htmlFor="default-country-code">
              Default country code
            </label>
            <input
              id="default-country-code"
              type="text"
              className="text-input tabular-nums"
              value={countryCodeInput}
              disabled={!isLocal || finderBusy}
              onChange={(e) => setCountryCodeInput(e.target.value)}
              placeholder="91"
            />
          </div>
          {isLocal ? (
            <button
              type="button"
              className="forest-button tactile-press"
              disabled={finderBusy}
              onClick={() =>
                void handleUpdateFinderSettings(
                  { defaultCountryCode: countryCodeInput },
                  'Default country code saved and existing phone numbers reclassified.',
                )
              }
            >
              Save code
            </button>
          ) : null}
        </div>

        {finderSettings ? (
          <div className="detail-section">
            <div className="settings-row">
              <div className="settings-label-group">
                <span className="settings-label">Google Maps (unofficial)</span>
                <span className="settings-hint">
                  {finderSettings.googleMapsEnabled
                    ? 'On. Uses Chrome on this laptop slowly (max 30 leads per search, 24h cache).'
                    : 'Off by default. OpenStreetMap stays the default source.'}
                </span>
              </div>
              {isLocal ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={finderSettings.googleMapsEnabled}
                  className={
                    finderSettings.googleMapsEnabled
                      ? 'forest-button tactile-press'
                      : 'secondary-button tactile-press'
                  }
                  disabled={finderBusy}
                  onClick={() =>
                    void handleUpdateFinderSettings(
                      { googleMapsEnabled: !finderSettings.googleMapsEnabled },
                      !finderSettings.googleMapsEnabled
                        ? 'Google Maps (unofficial) turned on. Use small searches.'
                        : 'Google Maps (unofficial) turned off.',
                    )
                  }
                >
                  {finderSettings.googleMapsEnabled ? 'Turn off' : 'Turn on'}
                </button>
              ) : null}
            </div>

            <div className="inline-banner inline-banner--warn">
              Notice: this source is unofficial, Google's terms do not allow automated collection, it can stop working at any time, and Google may temporarily block this network. Use small searches.
            </div>

            <div className="settings-row" style={{ marginTop: 10 }}>
              <div className="settings-label-group">
                <span className="settings-label">Headless browser</span>
                <span className="settings-hint">
                  {finderSettings.googleMapsHeadless
                    ? 'Chrome runs hidden during Google Maps searches.'
                    : 'Off by default so Chrome runs visibly like a person.'}
                </span>
              </div>
              {isLocal ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={finderSettings.googleMapsHeadless}
                  className={
                    finderSettings.googleMapsHeadless
                      ? 'forest-button tactile-press'
                      : 'secondary-button tactile-press'
                  }
                  disabled={finderBusy}
                  onClick={() =>
                    void handleUpdateFinderSettings(
                      { googleMapsHeadless: !finderSettings.googleMapsHeadless },
                      !finderSettings.googleMapsHeadless
                        ? 'Headless mode turned on for Google Maps.'
                        : 'Chrome will now run visibly for Google Maps.',
                    )
                  }
                >
                  {finderSettings.googleMapsHeadless ? 'Headless on' : 'Visible'}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </SurfaceCard>

      <SurfaceCard className="phone-settings-card">
        <div className="settings-row">
          <div className="settings-label-group">
            <span className="settings-label">Owner profile and currency</span>
            <span className="settings-hint">
              Shown on every proposal document and PDF.
            </span>
          </div>
          {isLocal ? (
            <button
              type="button"
              className="forest-button tactile-press"
              disabled={profileBusy || !profile}
              onClick={() => void handleSaveProfile()}
            >
              {profileBusy ? 'Saving...' : 'Save profile'}
            </button>
          ) : null}
        </div>

        {profileNotice ? (
          <div className="inline-banner inline-banner--info" role="status">
            {profileNotice}
          </div>
        ) : null}
        {profileError ? (
          <div className="inline-banner inline-banner--error" role="alert">
            {profileError}
          </div>
        ) : null}

        {profile ? (
          <div className="proposal-two-col">
            <div className="form-field">
              <label className="form-label form-label--subtle" htmlFor="owner-name">Your name</label>
              <input
                id="owner-name"
                type="text"
                className="text-input"
                value={profile.ownerName}
                disabled={!isLocal || profileBusy}
                onChange={(e) => setProfile({ ...profile, ownerName: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label form-label--subtle" htmlFor="owner-business">Business name</label>
              <input
                id="owner-business"
                type="text"
                className="text-input"
                value={profile.businessName}
                disabled={!isLocal || profileBusy}
                onChange={(e) => setProfile({ ...profile, businessName: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label form-label--subtle" htmlFor="owner-phone">Phone</label>
              <input
                id="owner-phone"
                type="text"
                className="text-input tabular-nums"
                value={profile.phone}
                disabled={!isLocal || profileBusy}
                onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label form-label--subtle" htmlFor="owner-email">Email</label>
              <input
                id="owner-email"
                type="email"
                className="text-input"
                value={profile.email}
                disabled={!isLocal || profileBusy}
                onChange={(e) => setProfile({ ...profile, email: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label className="form-label form-label--subtle" htmlFor="owner-currency">Default proposal currency</label>
              <select
                id="owner-currency"
                className="select-input"
                value={profile.defaultCurrency}
                disabled={!isLocal || profileBusy}
                onChange={(e) =>
                  setProfile({ ...profile, defaultCurrency: e.target.value as CurrencyCode })
                }
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>{c.label}</option>
                ))}
              </select>
            </div>
          </div>
        ) : null}
      </SurfaceCard>

      {isLocal ? (
        <SurfaceCard className="phone-settings-card">
          <div className="settings-row">
            <div className="settings-label-group">
              <span className="settings-label">Netlify hosting</span>
              <span className="settings-hint">
                {hostingStatus?.configured
                  ? `Connected. Token ending in ...${hostingStatus.tokenLastFour ?? '****'}.`
                  : 'Optional. Used only when you click Publish preview on a prototype.'}
              </span>
            </div>
            {hostingStatus?.configured ? (
              <button
                type="button"
                className="secondary-button tactile-press"
                disabled={hostingBusy}
                onClick={() => void handleClearNetlifyToken()}
              >
                Remove token
              </button>
            ) : null}
          </div>

          <div className="inline-banner inline-banner--info">
            Your token is stored only in a local gitignored file (data/hosting.config.json). It is never written to SQLite, logs, or error messages.
          </div>

          <div className="inline-banner inline-banner--info">
            Netlify Free plan uses 300 credits per month (no card required; sites pause if credits run out). Each deploy uses 15 credits, plus bandwidth and requests. Exporting a prototype as .zip always works offline with zero credits.
          </div>

          {hostingNotice ? (
            <div className="inline-banner inline-banner--info" role="status">
              {hostingNotice}
            </div>
          ) : null}
          {hostingError ? (
            <div className="inline-banner inline-banner--error" role="alert">
              {hostingError}
            </div>
          ) : null}

          <div className="hosting-form-row">
            <div className="form-field hosting-token-input">
              <label className="form-label form-label--subtle" htmlFor="netlify-pat">
                {hostingStatus?.configured ? 'Replace personal access token' : 'Personal access token'}
              </label>
              <input
                id="netlify-pat"
                type="password"
                autoComplete="off"
                className="text-input"
                placeholder="Paste your Netlify personal access token"
                value={netlifyTokenInput}
                onChange={(event) => setNetlifyTokenInput(event.target.value)}
                disabled={hostingBusy}
              />
            </div>
            <button
              type="button"
              className="forest-button tactile-press"
              disabled={hostingBusy || !netlifyTokenInput.trim()}
              onClick={() => void handleSaveNetlifyToken()}
            >
              {hostingBusy ? 'Saving...' : 'Save token'}
            </button>
          </div>
        </SurfaceCard>
      ) : null}
    </div>
  );
}
