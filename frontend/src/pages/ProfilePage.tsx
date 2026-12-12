import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, api } from '../api/client';
import type { NotificationSettings, Taxonomy, TelegramLink, User } from '../api/types';
import { Avatar } from '../components/Avatar';
import { ErrorNotice } from '../components/ErrorNotice';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDate, levelLabel } from '../lib/format';

const MAX_AVATAR_BYTES = 8 * 1024 * 1024;
const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

export function ProfilePage() {
  const { user, setUser } = useAuth();
  const { notify } = useToast();
  const [taxonomy, setTaxonomy] = useState<Taxonomy | null>(null);
  const [form, setForm] = useState({
    fullName: user?.fullName ?? '',
    schoolId: user?.schoolId ? String(user.schoolId) : '',
    departmentId: user?.departmentId ? String(user.departmentId) : '',
    level: user?.level ?? '',
    matricNo: user?.matricNo ?? '',
    bio: user?.bio ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [notifications, setNotifications] = useState<NotificationSettings | null>(null);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const [notificationsReload, setNotificationsReload] = useState(0);
  const [notificationsSaving, setNotificationsSaving] = useState(false);
  const [telegramLink, setTelegramLink] = useState<string | null>(null);
  const [telegramBusy, setTelegramBusy] = useState(false);

  useEffect(() => {
    api.get<Taxonomy>('/taxonomy').then(setTaxonomy).catch(() => undefined);
  }, []);

  useEffect(() => {
    setNotificationsError(null);
    api
      .get<NotificationSettings>('/notifications/settings')
      .then(setNotifications)
      .catch(() => setNotificationsError('Could not load your notification settings.'));
  }, [notificationsReload]);

  // After the user opens the Telegram link, poll until the bot webhook links
  // the chat. Stop as soon as it is connected or the page is left.
  useEffect(() => {
    if (!telegramLink || notifications?.telegramConnected) return;
    let active = true;
    const timer = window.setInterval(() => {
      api
        .get<NotificationSettings>('/notifications/settings')
        .then((data) => {
          if (!active) return;
          setNotifications(data);
          if (data.telegramConnected) {
            setTelegramLink(null);
            notify('Telegram connected.');
          }
        })
        .catch(() => undefined);
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [telegramLink, notifications?.telegramConnected, notify]);

  useEffect(() => {
    if (!user) return;
    setForm({
      fullName: user.fullName,
      schoolId: user.schoolId ? String(user.schoolId) : '',
      departmentId: user.departmentId ? String(user.departmentId) : '',
      level: user.level ?? '',
      matricNo: user.matricNo ?? '',
      bio: user.bio ?? '',
    });
  }, [user]);

  if (!user) return null;

  const school = taxonomy?.schools.find((item) => String(item.id) === form.schoolId);
  const departments = school?.departments ?? [];

  const set = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    if (
      form.schoolId &&
      form.departmentId &&
      !departments.some((department) => String(department.id) === form.departmentId)
    ) {
      setError('Pick a department in the selected school.');
      setSaving(false);
      return;
    }
    try {
      const data = await api.patch<{ user: User }>('/auth/me', {
        fullName: form.fullName.trim(),
        schoolId: form.schoolId ? Number(form.schoolId) : null,
        departmentId: form.departmentId ? Number(form.departmentId) : null,
        level: form.level || null,
        matricNo: form.matricNo.trim() || null,
        bio: form.bio.trim() || null,
      });
      setUser(data.user);
      notify('Profile updated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update your profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Clear the input so choosing the same file again still fires `change`.
    event.target.value = '';
    if (!file) return;

    if (!AVATAR_TYPES.includes(file.type)) {
      setError('Choose a JPG, PNG, WEBP, GIF or AVIF image.');
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setError('That picture is larger than 8 MB. Choose a smaller image.');
      return;
    }

    setAvatarBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.append('avatar', file);
      const data = await api.post<{ user: User }>('/auth/me/avatar', body);
      setUser(data.user);
      notify('Profile picture updated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not upload your picture.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleAvatarRemove = async () => {
    setAvatarBusy(true);
    setError(null);
    try {
      const data = await api.delete<{ user: User }>('/auth/me/avatar');
      setUser(data.user);
      notify('Profile picture removed.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove your picture.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const updateNotifications = async (patch: { emailEnabled?: boolean; telegramEnabled?: boolean }) => {
    setNotificationsSaving(true);
    setNotificationsError(null);
    try {
      const data = await api.patch<NotificationSettings>('/notifications/settings', patch);
      setNotifications(data);
    } catch (err) {
      setNotificationsError(err instanceof ApiError ? err.message : 'Could not save your notification settings.');
    } finally {
      setNotificationsSaving(false);
    }
  };

  const handleTelegramConnect = async () => {
    setTelegramBusy(true);
    setNotificationsError(null);
    try {
      const data = await api.post<TelegramLink>('/notifications/telegram/link');
      setTelegramLink(data.url);
      window.open(data.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setNotificationsError(err instanceof ApiError ? err.message : 'Could not create a Telegram link.');
    } finally {
      setTelegramBusy(false);
    }
  };

  const handleTelegramDisconnect = async () => {
    setTelegramBusy(true);
    setNotificationsError(null);
    try {
      const data = await api.delete<NotificationSettings>('/notifications/telegram');
      setNotifications(data);
      setTelegramLink(null);
      notify('Telegram disconnected.');
    } catch (err) {
      setNotificationsError(err instanceof ApiError ? err.message : 'Could not disconnect Telegram.');
    } finally {
      setTelegramBusy(false);
    }
  };

  return (
    <section className="container page-section">
      <div className="page-head page-head--split">
        <div>
          <span className="eyebrow">Account</span>
          <h1>Your profile</h1>
          <p>These details are attached to every note you publish, so keep them accurate.</p>
        </div>
        <a href="#notifications" className="btn btn--soft btn--sm">
          🔔 Notification settings
        </a>
      </div>

      <div className="profile-layout">
        <aside className="profile-card">
          <div className="avatar-editor">
            <Avatar name={user.fullName} size="lg" src={user.avatarPath} />
            <div className="avatar-editor__actions">
              <button
                type="button"
                className="btn btn--soft btn--sm"
                onClick={() => avatarInputRef.current?.click()}
                disabled={avatarBusy}
              >
                {avatarBusy ? 'Uploading…' : user.avatarPath ? 'Change photo' : 'Add photo'}
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                onChange={handleAvatarChange}
                disabled={avatarBusy}
                className="visually-hidden"
                tabIndex={-1}
              />
              {user.avatarPath ? (
                <button
                  type="button"
                  className="avatar-editor__remove"
                  onClick={handleAvatarRemove}
                  disabled={avatarBusy}
                >
                  Remove
                </button>
              ) : null}
            </div>
            <span className="avatar-editor__hint">JPG, PNG, WEBP, GIF or AVIF · up to 8 MB</span>
          </div>
          <h2>{user.fullName}</h2>
          <p>{user.email}</p>
          <span className={`role-pill role-pill--${user.role}`}>{user.role}</span>
          <dl>
            <div>
              <dt>School</dt>
              <dd>{user.schoolName ?? 'Not set'}</dd>
            </div>
            <div>
              <dt>Department</dt>
              <dd>{user.departmentName ?? 'Not set'}</dd>
            </div>
            <div>
              <dt>Level</dt>
              <dd>{levelLabel(user.level) || 'Not set'}</dd>
            </div>
            <div>
              <dt>Matric no.</dt>
              <dd>{user.matricNo ?? 'Not set'}</dd>
            </div>
            <div>
              <dt>Joined</dt>
              <dd>{formatDate(user.createdAt)}</dd>
            </div>
          </dl>
          <Link to="/dashboard" className="btn btn--soft btn--sm btn--block">
            Go to dashboard
          </Link>
        </aside>

        <div className="profile-main">
          <div className="panel">
          <div className="panel__head">
            <span className="step">✎</span>
            <div>
              <h2>Edit details</h2>
              <p>Changing your department does not move notes you already published.</p>
            </div>
          </div>

          {error ? <ErrorNotice message={error} /> : null}

          <form className="form" onSubmit={handleSubmit}>
            <label className="field">
              <span className="field__label">Full name</span>
              <input value={form.fullName} onChange={(event) => set('fullName', event.target.value)} required />
            </label>

            <div className="form-grid">
              <label className="field">
                <span className="field__label">School / faculty</span>
                <select
                  value={form.schoolId}
                  onChange={(event) => {
                    set('schoolId', event.target.value);
                    set('departmentId', '');
                  }}
                >
                  <option value="">Select a school</option>
                  {taxonomy?.schools.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span className="field__label">Department</span>
                <select value={form.departmentId} onChange={(event) => set('departmentId', event.target.value)} disabled={!form.schoolId}>
                  <option value="">{form.schoolId ? 'Select a department' : 'Select your school first'}</option>
                  {departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span className="field__label">Level</span>
                <select value={form.level} onChange={(event) => set('level', event.target.value)}>
                  <option value="">Select a level</option>
                  {taxonomy?.levels.map((level) => (
                    <option key={level} value={level}>
                      {levelLabel(level)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span className="field__label">Matric / student ID</span>
                <input value={form.matricNo} onChange={(event) => set('matricNo', event.target.value)} />
                <span className="field__hint">Only visible to you and admins — never shown to other students.</span>
              </label>
            </div>

            <label className="field">
              <span className="field__label">Short bio (optional)</span>
              <textarea
                value={form.bio}
                onChange={(event) => set('bio', event.target.value)}
                rows={3}
                maxLength={280}
                placeholder="What do you study? What kind of notes do you share?"
              />
              <span className="field__hint">{form.bio.length}/280</span>
            </label>

            <div className="post-actions">
              <Link to="/dashboard" className="btn btn--ghost">
                Cancel
              </Link>
              <button type="submit" className="btn btn--primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save profile'}
              </button>
            </div>
          </form>
          </div>

          <div className="panel" id="notifications">
            <div className="panel__head">
              <span className="step">🔔</span>
              <div>
                <h2>Notifications</h2>
                <p>Get an email or Telegram message when a new note or announcement is published.</p>
              </div>
            </div>

            {notificationsError ? (
              <div className="notification-error">
                <ErrorNotice message={notificationsError} />
                <button
                  type="button"
                  className="btn btn--soft btn--sm"
                  onClick={() => setNotificationsReload((count) => count + 1)}
                >
                  Try again
                </button>
              </div>
            ) : null}

            {notifications ? (
              <div className="notification-settings">
                <label className="notification-row">
                  <span className="notification-row__copy">
                    <strong>Email</strong>
                    <small>{user.email}</small>
                  </span>
                  <input
                    type="checkbox"
                    className="notification-switch"
                    checked={notifications.emailEnabled}
                    disabled={notificationsSaving}
                    onChange={(event) => void updateNotifications({ emailEnabled: event.target.checked })}
                  />
                </label>

                <div className="notification-row">
                  <span className="notification-row__copy">
                    <strong>Telegram</strong>
                    <small>
                      {notifications.telegramConnected
                        ? `Connected${notifications.telegramUsername ? ` as @${notifications.telegramUsername}` : ''}`
                        : 'Connect your Telegram account for instant alerts.'}
                    </small>
                  </span>
                  <input
                    type="checkbox"
                    className="notification-switch"
                    checked={notifications.telegramEnabled}
                    disabled={notificationsSaving || !notifications.telegramConnected}
                    onChange={(event) => void updateNotifications({ telegramEnabled: event.target.checked })}
                  />
                </div>

                <div className="notification-telegram">
                  {notifications.telegramConnected ? (
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => void handleTelegramDisconnect()}
                      disabled={telegramBusy}
                    >
                      {telegramBusy ? 'Disconnecting…' : 'Disconnect Telegram'}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        onClick={() => void handleTelegramConnect()}
                        disabled={telegramBusy}
                      >
                        {telegramBusy ? 'Opening…' : 'Connect Telegram'}
                      </button>
                      {telegramLink ? (
                        <a className="text-link" href={telegramLink} target="_blank" rel="noreferrer">
                          Open the Telegram bot
                        </a>
                      ) : null}
                      <p className="field__hint">
                        Open the bot, press Start, then come back here. This page checks automatically.
                      </p>
                    </>
                  )}
                  {!notifications.telegramBotUsername ? (
                    <p className="field__hint">Telegram is not configured on this server yet.</p>
                  ) : null}
                </div>
              </div>
            ) : notificationsError ? null : (
              <p className="muted">Loading notification settings…</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
