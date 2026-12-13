import { useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Clock,
  Download,
  FileArchive,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { DownloadLog, Order } from '../types/marketplace';
import { formatINR } from '../lib/marketplaceLogic';
import { requestSecureDownload } from '../lib/api';
import { GoogleBadgeIcon } from './AuthAdminModal';

interface Props {
  isAuthenticated: boolean;
  isGoogleSignedIn: boolean;
  customerEmail?: string | null;
  authToken?: string | null;
  orders: Order[];
  downloads: DownloadLog[];
  loading: boolean;
  googleBusy: boolean;
  onRefresh: () => void;
  onGoogleSignIn: () => void;
  onSignOut: () => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, message?: string) => void;
}

export function CustomerPortal({
  isAuthenticated,
  isGoogleSignedIn,
  customerEmail,
  authToken,
  orders,
  downloads,
  loading,
  googleBusy,
  onRefresh,
  onGoogleSignIn,
  onSignOut,
  onNotify,
}: Props) {
  const [downloadingOrderId, setDownloadingOrderId] = useState<string | null>(null);
  const [activeLinks, setActiveLinks] = useState<
    Record<string, { url: string; expiresAt: string; fileName: string }>
  >({});

  const handleSecureDownload = async (order: Order) => {
    setDownloadingOrderId(order.id);
    try {
      const result = await requestSecureDownload(order.id, authToken, order);
      setActiveLinks((prev) => ({
        ...prev,
        [order.id]: {
          url: result.downloadUrl,
          expiresAt: result.expiresAt,
          fileName: result.fileName,
        },
      }));

      // Trigger authenticated file download via hidden anchor without using window.open
      const anchor = document.createElement('a');
      anchor.href = result.downloadUrl;
      anchor.download = result.fileName;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);

      onNotify(
        'success',
        'Secure download started',
        `Short-lived link generated (${result.ttlSeconds}s TTL) for ${result.fileName}.`
      );
      setTimeout(() => onRefresh(), 800);
    } catch (err) {
      onNotify(
        'error',
        'Download blocked',
        err instanceof Error ? err.message : 'Unable to generate download link.'
      );
    } finally {
      setDownloadingOrderId(null);
    }
  };

  return (
    <section
      id="orders"
      aria-labelledby="orders-heading"
      className="max-w-[1300px] mx-auto px-5 pb-14"
    >
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <p className="text-[11px] font-extrabold tracking-[2px] text-[#c45cff] uppercase">
            CLOUD-SYNCED CUSTOMER LIBRARY
          </p>
          <h2
            id="orders-heading"
            className="font-display text-2xl sm:text-3xl font-bold mt-1.5 flex items-center gap-2.5 text-white"
          >
            <FileArchive className="text-[#ff496f]" size={24} />
            Your Orders & Downloads
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {customerEmail && (
            <span className="text-xs text-[#a99db8] hidden sm:inline">
              Signed in as <strong className="text-[#e6d9f7]">{customerEmail}</strong>
            </span>
          )}
          {isAuthenticated ? (
            <>
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="ff-secondary-btn px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                Refresh
              </button>
              {isGoogleSignedIn && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="px-3.5 py-2 rounded-xl border border-[#4b3268] bg-[#140d21] hover:border-[#ff496f] text-xs font-bold text-[#e2d6f0] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <LogOut size={14} />
                  Sign Out
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              disabled={googleBusy}
              onClick={onGoogleSignIn}
              className="ff-primary-btn px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
            >
              <GoogleBadgeIcon />
              {googleBusy ? 'Signing in...' : 'Sign In with Google'}
            </button>
          )}
        </div>
      </div>

      {!isAuthenticated && orders.length === 0 ? (
        <div className="ff-panel rounded-2xl p-8 text-center">
          <Lock size={28} className="mx-auto text-[#c45cff] mb-3" />
          <h3 className="font-display text-lg font-bold text-white">
            Sign in with Google to save & restore your orders anytime
          </h3>
          <p className="text-xs text-[#a99db8] max-w-md mx-auto mt-1.5 leading-relaxed">
            Your orders, payment statuses, and download history are permanently backed up in Cloud Firestore. Even if you sign out or switch to mobile, signing back in with Google restores everything.
          </p>
          <button
            type="button"
            disabled={googleBusy}
            onClick={onGoogleSignIn}
            className="ff-primary-btn mt-5 px-5 py-3 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <GoogleBadgeIcon />
            {googleBusy ? 'Connecting to Google...' : 'Continue with Google'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Orders List */}
          <div className="lg:col-span-7 ff-panel rounded-2xl p-5 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold text-white">Order History</h3>
              <span className="text-xs font-mono-tabular text-[#9f93ad]">
                {orders.length} {orders.length === 1 ? 'order' : 'orders'}
              </span>
            </div>

            {orders.length === 0 ? (
              <div className="py-10 text-center text-sm text-[#9f93ad]">
                No orders yet. Select a digital product above and submit your UPI payment details to get started.
              </div>
            ) : (
              <div className="space-y-3">
                {orders.map((order) => {
                  const isPaid = order.status === 'PAID';
                  const isPending = order.status === 'PENDING_VERIFICATION';
                  const isRevoked = order.downloadRevoked;
                  const linkInfo = activeLinks[order.id];

                  return (
                    <article
                      key={order.id}
                      data-testid={`customer-order-${order.id}`}
                      className="rounded-xl bg-[#100c18] border border-[#3e2b50] p-4 flex flex-col gap-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="font-semibold text-sm text-white truncate">
                            {order.productName}
                          </h4>
                          <p className="text-xs text-[#9f93ad] mt-0.5 font-mono-tabular">
                            Order {order.id} · UTR {order.utr}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-mono-tabular text-base font-bold text-[#e68aff] block">
                            {formatINR(order.amount)}
                          </span>
                          <span className="text-[11px] text-[#8d7fa0]">
                            {new Date(order.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-[#2a1d39]">
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          {isRevoked ? (
                            <>
                              <Ban size={15} className="text-[#ff496f]" />
                              <span className="text-[#ff6b86]">
                                Download Revoked
                                {order.revokedReason ? ` — ${order.revokedReason}` : ''}
                              </span>
                            </>
                          ) : isPaid ? (
                            <>
                              <CheckCircle2 size={15} className="text-emerald-400" />
                              <span className="text-emerald-300">PAID · Verified by Admin</span>
                            </>
                          ) : isPending ? (
                            <>
                              <Clock size={15} className="text-amber-400" />
                              <span className="text-amber-300">
                                Pending Manual Admin Verification
                              </span>
                            </>
                          ) : (
                            <>
                              <XCircle size={15} className="text-[#ff496f]" />
                              <span className="text-[#ff6b86]">
                                Rejected
                                {order.rejectionReason ? ` — ${order.rejectionReason}` : ''}
                              </span>
                            </>
                          )}
                        </div>

                        {isPaid && !isRevoked && (
                          <button
                            type="button"
                            disabled={downloadingOrderId === order.id}
                            onClick={() => handleSecureDownload(order)}
                            className="ff-buy-btn px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Download size={14} />
                            {downloadingOrderId === order.id
                              ? 'Generating Link...'
                              : `Secure Download ${order.productName}`}
                          </button>
                        )}
                      </div>

                      {linkInfo && isPaid && !isRevoked && (
                        <div className="rounded-lg bg-[#191129] border border-[#5a3582] px-3 py-2 text-[11px] text-[#d6c2ee] flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5">
                            <ShieldCheck size={13} className="text-emerald-400" />
                            Signed link ready for <strong>{linkInfo.fileName}</strong> (expires{' '}
                            {new Date(linkInfo.expiresAt).toLocaleTimeString()})
                          </span>
                          <a
                            href={linkInfo.url}
                            download={linkInfo.fileName}
                            className="text-[#e68aff] underline font-semibold hover:text-white"
                          >
                            Download again
                          </a>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Download History */}
          <div className="lg:col-span-5 ff-panel rounded-2xl p-5 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold text-white">Download History</h3>
              <span className="text-xs font-mono-tabular text-[#9f93ad]">
                {downloads.length} {downloads.length === 1 ? 'event' : 'events'}
              </span>
            </div>

            {downloads.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#9f93ad] leading-relaxed">
                Your verified file downloads will be logged here in Cloud Firestore with timestamps for security and cross-device history.
              </div>
            ) : (
              <div className="space-y-2.5">
                {downloads.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl bg-[#100c18] border border-[#34214b] px-3.5 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">
                        {log.productName}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-[#a99db8] truncate">
                        {log.fileName}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono-tabular text-[#8d7fa0] shrink-0">
                      {new Date(log.downloadedAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
