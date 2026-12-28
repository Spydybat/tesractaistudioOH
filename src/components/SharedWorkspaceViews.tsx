import { useEffect, useState, type FormEvent } from 'react';
import { Bell, Check, MessageSquarePlus, Send } from 'lucide-react';
import { formatDate } from '../lib/domain.ts';
import { authFetch } from '../lib/firebase.ts';
import { useAuth } from './AuthContext.tsx';
import { EmptyState, ErrorInline, PageHeader, StatusLabel, TableSkeleton } from './UiPrimitives.tsx';

interface NotificationRow {
  id: number;
  title: string;
  body: string;
  category: string;
  isRead: boolean;
  createdAt: string;
}

export function NotificationsView() {
  const { refreshProfile, showToast } = useAuth();
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/notifications');
      const data = await res.json();
      setItems(Array.isArray(data.notifications) ? data.notifications : []);
    } catch {
      showToast('error', 'Failed to load notifications.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  async function markAllRead() {
    await authFetch('/api/notifications/read-all', { method: 'POST' });
    await load();
    await refreshProfile();
    showToast('success', 'All notifications marked as read.');
  }

  async function markOne(id: number) {
    await authFetch(`/api/notifications/${id}/read`, { method: 'POST' });
    await load();
    await refreshProfile();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Inbox"
        title="Notifications"
        description="Campaign updates, seven-day verification alerts, and payout confirmations."
        actions={
          items.some((n) => !n.isRead) ? (
            <button
              type="button"
              onClick={markAllRead}
              className="px-4 py-2 text-xs ref-btn-outline whitespace-nowrap"
            >
              Mark all read
            </button>
          ) : undefined
        }
      />

      {loading ? (
        <TableSkeleton rows={4} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No notifications yet"
          description="Events across your campaigns, clips, and wallet will appear here."
        />
      ) : (
        <div className="ref-card divide-y divide-line-soft overflow-hidden">
          {items.map((n) => (
            <div
              key={n.id}
              className={`px-5 py-4 flex items-start justify-between gap-4 ${
                !n.isRead ? 'ts-row-highlight' : ''
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <Bell
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    !n.isRead ? 'text-accent-aqua' : 'text-ink-faint'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink">{n.title}</p>
                  <p className="text-sm text-ink-3 mt-0.5 leading-relaxed">{n.body}</p>
                  <p className="text-[11px] text-ink-4 mt-1.5 font-mono tabular-nums">
                    {n.category} · {formatDate(n.createdAt)}
                  </p>
                </div>
              </div>
              {!n.isRead && (
                <button
                  type="button"
                  onClick={() => markOne(n.id)}
                  className="text-xs font-medium text-accent-aqua hover:text-ink inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Check className="w-3.5 h-3.5" /> Read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function SettingsView() {
  const { profile, refreshProfile, showToast } = useAuth();
  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [city, setCity] = useState(profile?.city ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [companyName, setCompanyName] = useState(profile?.companyName ?? '');
  const [companyWebsite, setCompanyWebsite] = useState(profile?.companyWebsite ?? '');
  const [preferredCurrency, setPreferredCurrency] = useState<'INR' | 'USD'>(
    profile?.preferredCurrency ?? 'INR',
  );
  const [payoutMethod, setPayoutMethod] = useState<'upi' | 'bank_transfer'>(
    profile?.payoutMethod ?? 'upi',
  );
  const [upiId, setUpiId] = useState(profile?.upiId ?? '');
  const [bankAccountName, setBankAccountName] = useState(profile?.bankAccountName ?? '');
  const [bankAccountNumber, setBankAccountNumber] = useState(profile?.bankAccountNumber ?? '');
  const [bankIfsc, setBankIfsc] = useState(profile?.bankIfsc ?? '');
  const [bankName, setBankName] = useState(profile?.bankName ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.displayName);
    setCity(profile.city);
    setPhone(profile.phone);
    setBio(profile.bio);
    setCompanyName(profile.companyName);
    setCompanyWebsite(profile.companyWebsite);
    setPreferredCurrency(profile.preferredCurrency);
    setPayoutMethod(profile.payoutMethod);
    setUpiId(profile.upiId);
    setBankAccountName(profile.bankAccountName);
    setBankAccountNumber(profile.bankAccountNumber);
    setBankIfsc(profile.bankIfsc);
    setBankName(profile.bankName);
  }, [profile?.id]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const res = await authFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName,
          city,
          phone,
          bio,
          companyName,
          companyWebsite,
          preferredCurrency,
          payoutMethod,
          upiId,
          bankAccountName,
          bankAccountNumber,
          bankIfsc,
          bankName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to save settings.');
        return;
      }
      await refreshProfile();
      showToast('success', 'Settings saved.');
    } catch {
      setError('Failed to save settings.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="max-w-3xl space-y-6">
      <PageHeader
        eyebrow="Account"
        title="Settings"
        description={
          profile?.role === 'brand'
            ? 'Manage your identity and default settlement destination.'
            : 'Manage your identity, currency preference, and default settlement destination.'
        }
      />

      <section className="ref-card p-6 sm:p-8 space-y-5">
        <h3 className="text-sm font-medium text-ink">Profile</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-xs text-ink-3">Full Name</span>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="ts-input mt-1.5"
            />
          </label>
          <label className="block">
            <span className="text-xs text-ink-3">Email (Google Account)</span>
            <input
              type="text"
              disabled
              value={profile?.email ?? ''}
              className="ts-input mt-1.5"
            />
          </label>
          <label className="block">
            <span className="text-xs text-ink-3">City</span>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="ts-input mt-1.5"
            />
          </label>
          <label className="block">
            <span className="text-xs text-ink-3">Phone</span>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="ts-input mt-1.5"
            />
          </label>
          {profile?.role !== 'brand' && (
            <label className="block">
              <span className="text-xs text-ink-3">Preferred Currency</span>
              <select
                value={preferredCurrency}
                onChange={(e) => setPreferredCurrency(e.target.value as 'INR' | 'USD')}
                className="ts-input mt-1.5"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
              </select>
            </label>
          )}
          {profile?.role === 'brand' && (
            <label className="block">
              <span className="text-xs text-ink-3">Brand / Company Name</span>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="ts-input mt-1.5"
              />
            </label>
          )}
        </div>
        <label className="block">
          <span className="text-xs text-ink-3">Bio</span>
          <textarea
            rows={2}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            className="ts-input mt-1.5"
          />
        </label>
      </section>

      {(profile?.role === 'clipper' || profile?.role === 'admin') && (
        <section className="ref-card p-6 sm:p-8 space-y-5">
          <h3 className="text-sm font-medium text-ink">Saved Payout Destination</h3>
          <div className="inline-flex rounded-full ts-toggle-track p-1">
            <button
              type="button"
              onClick={() => setPayoutMethod('upi')}
              className={`px-4 py-1.5 text-xs font-medium rounded-full transition-colors ${
                payoutMethod === 'upi' ? 'ts-toggle-active' : 'text-ink-3 hover:text-ink'
              }`}
            >
              UPI
            </button>
            <button
              type="button"
              onClick={() => setPayoutMethod('bank_transfer')}
              className={`px-4 py-1.5 text-xs font-medium rounded-full transition-colors ${
                payoutMethod === 'bank_transfer'
                  ? 'ts-toggle-active'
                  : 'text-ink-3 hover:text-ink'
              }`}
            >
              Bank Transfer (IMPS/NEFT)
            </button>
          </div>
          {payoutMethod === 'upi' ? (
            <label className="block max-w-sm">
              <span className="text-xs text-ink-3">UPI ID</span>
              <input
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="name@okaxis"
                className="ts-input mt-1.5 font-mono"
              />
            </label>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="text-xs text-ink-3">Account Holder Name</span>
                <input
                  type="text"
                  value={bankAccountName}
                  onChange={(e) => setBankAccountName(e.target.value)}
                  className="ts-input mt-1.5"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-3">Bank Name</span>
                <input
                  type="text"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="ts-input mt-1.5"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-3">Account Number</span>
                <input
                  type="text"
                  value={bankAccountNumber}
                  onChange={(e) => setBankAccountNumber(e.target.value)}
                  className="ts-input mt-1.5 font-mono"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-3">IFSC Code</span>
                <input
                  type="text"
                  value={bankIfsc}
                  onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                  className="ts-input mt-1.5 font-mono"
                />
              </label>
            </div>
          )}
        </section>
      )}

      {error && <ErrorInline message={error} />}

      <button
        type="submit"
        disabled={saving}
        className="px-6 py-3 text-sm ref-btn-primary"
      >
        {saving ? 'Saving...' : 'Save Settings'}
      </button>
    </form>
  );
}

interface TicketRow {
  id: number;
  subject: string;
  category: string;
  priority: string;
  status: string;
  userName?: string;
  userEmail?: string;
  userRole?: string;
  createdAt: string;
  messages: { id: number; senderRole: string; message: string; createdAt: string }[];
}

export function SupportView({ isAdmin = false }: { isAdmin?: boolean }) {
  const { showToast } = useAuth();
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);

  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('general');
  const [priority, setPriority] = useState('normal');
  const [body, setBody] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replyStatus, setReplyStatus] = useState('open');

  const load = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/support/tickets');
      const data = await res.json();
      const list = Array.isArray(data.tickets) ? data.tickets : [];
      setTickets(list);
      if (list.length > 0 && !selectedId) {
        setSelectedId(list[0].id);
        setReplyStatus(list[0].status);
      }
    } catch {
      showToast('error', 'Failed to load support tickets.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const selected = tickets.find((t) => t.id === selectedId) ?? null;

  async function createTicket(e: FormEvent) {
    e.preventDefault();
    const res = await authFetch('/api/support/tickets', {
      method: 'POST',
      body: JSON.stringify({ subject, category, priority, message: body }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('error', data.error || 'Could not open ticket.');
      return;
    }
    setSubject('');
    setBody('');
    setCreating(false);
    await load();
    setSelectedId(data.ticket.id);
    showToast('success', 'Support ticket opened.');
  }

  async function sendReply(e: FormEvent) {
    e.preventDefault();
    if (!selected || !replyText.trim()) return;
    const res = await authFetch(`/api/support/tickets/${selected.id}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        message: replyText.trim(),
        ...(isAdmin ? { status: replyStatus } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('error', data.error || 'Failed to send reply.');
      return;
    }
    setReplyText('');
    await load();
    showToast('success', 'Reply sent.');
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations Helpdesk"
        title={isAdmin ? 'Support Queue' : 'Support'}
        description={
          isAdmin
            ? 'Respond to brand and clipper operational requests.'
            : 'Reach TESRACT operations regarding campaigns, verification, or payouts.'
        }
        actions={
          !isAdmin ? (
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="px-4 py-2 text-xs ref-btn-primary inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" /> New Ticket
            </button>
          ) : undefined
        }
      />

      {creating && (
        <form onSubmit={createTicket} className="ref-card p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Ticket subject"
              className="ts-input sm:col-span-2"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="ts-input"
            >
              <option value="general">General</option>
              <option value="campaign">Campaign</option>
              <option value="verification">7-Day Verification</option>
              <option value="payout">Payout / Wallet</option>
              <option value="technical">Technical</option>
            </select>
          </div>
          <textarea
            rows={3}
            required
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Describe your question or issue clearly..."
            className="ts-input"
          />
          <div className="flex items-center justify-between gap-3">
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              className="ts-input !w-auto text-xs text-ink-2"
            >
              <option value="low">Low Priority</option>
              <option value="normal">Normal Priority</option>
              <option value="high">High Priority</option>
            </select>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="px-4 py-2 text-xs text-ink-3 hover:text-ink transition-colors"
              >
                Cancel
              </button>
              <button type="submit" className="px-5 py-2 text-xs ref-btn-primary">
                Submit Ticket
              </button>
            </div>
          </div>
        </form>
      )}

      {loading ? (
        <TableSkeleton rows={4} />
      ) : tickets.length === 0 ? (
        <EmptyState
          title="No support tickets"
          description="Open a ticket if you need help with campaign rules, verification, or payout settlement."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 ref-card divide-y divide-line-soft overflow-hidden">
            {tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSelectedId(t.id);
                  setReplyStatus(t.status);
                }}
                className={`w-full px-5 py-4 text-left transition-colors ${
                  selectedId === t.id ? 'ts-row-selected' : 'hover:bg-subtle'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <StatusLabel status={t.status} />
                  <span className="text-[11px] text-ink-4 font-mono tabular-nums">#{t.id}</span>
                </div>
                <p className="mt-2 text-sm font-medium text-ink truncate">{t.subject}</p>
                <p className="mt-0.5 text-xs text-ink-4 truncate">
                  {t.category} · {isAdmin ? `${t.userName} (${t.userRole})` : formatDate(t.createdAt)}
                </p>
              </button>
            ))}
          </div>

          <div className="lg:col-span-7 ref-card p-6 space-y-5">
            {selected ? (
              <>
                <div className="pb-4 border-b border-line">
                  <p className="text-xs text-ink-4 font-mono">
                    Ticket #{selected.id} · {selected.category} · {selected.priority} priority
                  </p>
                  <h3 className="text-base font-medium text-ink mt-1">{selected.subject}</h3>
                </div>
                <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                  {selected.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-4 rounded-[14px] text-sm ${
                        m.senderRole === 'admin'
                          ? 'ts-callout-aqua text-ink'
                          : 'ts-inset-box text-ink-2'
                      }`}
                    >
                      <p className="text-[11px] font-medium text-ink-4 mb-1">
                        {m.senderRole === 'admin' ? 'TESRACT Ops' : m.senderRole} ·{' '}
                        {formatDate(m.createdAt)}
                      </p>
                      <p className="whitespace-pre-line leading-relaxed">{m.message}</p>
                    </div>
                  ))}
                </div>
                <form onSubmit={sendReply} className="pt-4 border-t border-line space-y-3">
                  <textarea
                    rows={2}
                    required
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Write a reply..."
                    className="ts-input"
                  />
                  <div className="flex items-center justify-between gap-3">
                    {isAdmin ? (
                      <select
                        value={replyStatus}
                        onChange={(e) => setReplyStatus(e.target.value)}
                        className="ts-input !w-auto text-xs text-ink-2"
                      >
                        <option value="open">Keep Open</option>
                        <option value="in_progress">Mark In Progress</option>
                        <option value="resolved">Mark Resolved</option>
                        <option value="closed">Close Ticket</option>
                      </select>
                    ) : (
                      <span />
                    )}
                    <button
                      type="submit"
                      className="px-5 py-2 text-xs ref-btn-primary inline-flex items-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" /> Send Reply
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <p className="text-sm text-ink-4">Select a ticket to view the conversation.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
