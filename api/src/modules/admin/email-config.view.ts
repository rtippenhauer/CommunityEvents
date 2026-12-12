import type { email_provider_config as EmailProviderConfig } from '@prisma/client';
import { EMAIL_PROVIDER_DEFAULTS } from '../../common/email/email-config-defaults';
import { quotaDayStart } from '../../common/email/quota-day';

/**
 * The email provider config as the admin screen is allowed to see it (v2-7).
 *
 * Every stored secret is replaced by a boolean saying whether one exists. They
 * are encrypted at rest now, and the Prisma extension hands services the
 * plaintext — which means the admin endpoint would otherwise decrypt an
 * operator's credentials and send them to a browser on every page load, undoing
 * at the last hop what the column encryption just achieved. A credential in a
 * response is a credential in an access log, a proxy buffer and a browser
 * cache.
 *
 * Nothing is lost: an admin who can set a key does not need to read it back,
 * and "is one configured" is the only thing the screen actually renders.
 *
 * **This is a deny-list over the row, so it is stated field by field rather
 * than by spreading `...rest`.** A spread was what this file used to do, and it
 * meant v2-9's webhook token — added to the same table months later — would have
 * been published to the browser by a file nobody thought to revisit. Adding a
 * secret column now requires deciding what the screen sees.
 *
 * The write direction is unchanged and needs no masking — a PATCH that omits a
 * key leaves it alone (the field is optional), and one that sends null clears
 * it.
 */
export type EmailConfigView = Omit<
  EmailProviderConfig,
  | 'brevoApiKey'
  | 'resendApiKey'
  | 'webhookSecret'
  | 'webhookSecretPrevious'
  | 'webhookId'
  | 'selftestNonce'
> & {
  readonly brevoApiKeySet: boolean;
  readonly resendApiKeySet: boolean;
  /** Whether Brevo currently holds a webhook pointing at this community. */
  readonly webhookRegistered: boolean;
  /**
   * Whether this community may send on the deployment's own provider account
   * when it has set no key of its own (v2-12).
   *
   * True for a community on a subdomain of this deployment, false for one on
   * its own domain. The screen needs it to say anything true about an empty
   * key field: for the first kind that field means "inheriting the
   * deployment's account", and for the second it means "this community cannot
   * send mail at all", which are opposite messages.
   */
  readonly mayUseDeploymentCredentials: boolean;
  /**
   * Whether this community has credentials that will never be used, because
   * the provider holding them is switched off (v2-65).
   *
   * **Derived here rather than computed in the browser**, so the screen and
   * anything else that reads this endpoint agree about what "configured but
   * off" means. The screen renders it as a warning beside the toggle: saving a
   * key leaves `brevoEnabled` exactly as it was, deliberately (Rob,
   * 2026-12-05 — enabling a provider stays a decision), and until this field
   * existed nothing said so. For an imported community, whose settings arrive
   * with the flag false on purpose, the natural sequence — paste the key, run
   * the setup check, send an invitation — ended with the invitation `blocked`
   * and no indication why.
   *
   * `mayUseDeploymentCredentials` is part of the question for Brevo: a
   * community on a subdomain of this deployment has working credentials with
   * an empty key field, so "off with credentials available" is true there too.
   * A community on its own domain with no key of its own has nothing to
   * warn about — it cannot send either way, which the screen says separately.
   */
  readonly brevoConfiguredButOff: boolean;
  /** The same question for the overflow provider. It has no env fallback. */
  readonly resendConfiguredButOff: boolean;
  /**
   * Whether Brevo is both switched on and holding credentials, i.e. whether
   * anything is carrying mail at all.
   *
   * The screen needs it to word the overflow provider's warning honestly. With
   * Brevo healthy, Resend being off costs nothing -- it is the overflow, and
   * overflow that never runs is the normal case. With Brevo down as well,
   * Resend being off is equally the reason mail is piling up, and a notice
   * that still reads "it will never be used" describes a harmless state while
   * the queue fills with `blocked`.
   *
   * Derived here rather than in the template because the Brevo half of it is
   * two fields and an env fallback, and the template already had one copy of
   * that reasoning too many.
   */
  readonly brevoWillSend: boolean;
};

/**
 * What a community that has never configured email looks like.
 *
 * Its settings are real even with no row: against these limits, having sent
 * nothing of its own, and — if it is on a subdomain of this deployment — on the
 * deployment's env credentials. A community on its own domain has no such
 * fallback as of v2-12 and genuinely cannot send until it sets a key, which is
 * what `mayUseDeploymentCredentials` exists to let the screen say.
 *
 * Returning this rather than `null` is not cosmetic — the admin screen renders
 * nothing at all without a config, so a community with no row got a permanent
 * spinner on the one screen that could have created it. The row is still
 * written on first save, not on read; a GET must not write.
 *
 * `id: 0` says "not persisted yet". Nothing keys off it, and a real row's id is
 * never 0.
 */
function unconfigured(tenantId: number, timeZone: string): EmailProviderConfig {
  return {
    id: 0,
    tenantId,
    ...EMAIL_PROVIDER_DEFAULTS,
    brevoApiKey: null,
    brevoFromEmail: null,
    brevoFromName: null,
    resendApiKey: null,
    resendFromEmail: null,
    resendFromName: null,
    tmplInvite: null,
    tmplSecurityAlert: null,
    tmplEventPublished: null,
    tmplRsvpConfirmation: null,
    tmplEventReminder: null,
    tmplAccountDeletion: null,
    tmplReengagement60: null,
    tmplReengagement90: null,
    tmplGuestRsvpConfirmation: null,
    tmplEmailVerification: null,
    tmplPasswordReset: null,
    tmplProviderDisconnected: null,
    tmplAccountDeleted: null,
    // The window it would be counting in, not the instant it was asked. A
    // community with no row has sent nothing all window, not since now.
    lastResetDate: quotaDayStart(new Date(), timeZone),
    // Both are `new Date()` because this row does not exist yet (`id: 0`) --
    // there is no moment it was created and none when it changed. Anything
    // reading them is reading a placeholder, and they are equal for the same
    // reason an unedited row's are.
    createdAt: new Date(),
    updatedAt: new Date(),
    webhookSecret: null,
    webhookSecretPrevious: null,
    webhookRotatedAt: null,
    webhookError: null,
    webhookId: null,
    brevoApiKeySetAt: null,
    resendApiKeySetAt: null,
    lastSuccessfulSendAt: null,
    // A community with no row has never run the mail-chain self-test, which is
    // exactly what `never_run` says (v2-48). None of these is a secret: the
    // nonce identifies a test rather than authorising anything, and the screen
    // needs the state, the address and the reason a run failed to say anything
    // useful at all.
    selftestState: 'never_run',
    selftestNonce: null,
    selftestEmail: null,
    selftestMessageId: null,
    selftestProvider: null,
    selftestSentAt: null,
    selftestDeliveredAt: null,
    selftestPassedAt: null,
    selftestLastReplyAt: null,
    selftestLastReplyStatus: null,
    selftestReplyCount: 0,
    selftestError: null,
  };
}

/**
 * The row as it is true *now*, with a lapsed sending window rolled forward.
 *
 * The stored counters are a ledger: they only advance when something sends,
 * because that is the only moment the deployment has reason to write them. So a
 * community that has sent nothing since yesterday still holds yesterday's
 * window and yesterday's count, and reading the row straight out reports both
 * as though they were current.
 *
 * That is not cosmetic. The date being wrong is merely confusing -- it showed a
 * window that opened two days ago -- but the count beside it is an allowance
 * reported as spent when the provider has since reset it, which is the opposite
 * of the error this whole counter exists to prevent.
 *
 * Derived rather than written, because **a GET must not write**: the rule this
 * screen already follows for creating the row, and for the same reason. The
 * dispatcher and `sendNow` still perform the real, persisted rollover when they
 * next act; until then nothing has been sent in this window, and reporting zero
 * is simply true.
 */
export function rollForwardWindow(
  config: EmailProviderConfig,
  timeZone: string,
): EmailProviderConfig {
  const windowStart = quotaDayStart(new Date(), timeZone);
  if (config.lastResetDate.getTime() >= windowStart.getTime()) return config;

  return {
    ...config,
    brevoSentToday: 0,
    resendSentToday: 0,
    lastResetDate: windowStart,
  };
}

/** This community's effective email settings, whether or not a row exists. */
export function effectiveEmailConfigView(
  config: EmailProviderConfig | null,
  tenantId: number,
  timeZone: string,
  mayUseDeploymentCredentials: boolean,
): EmailConfigView {
  return toEmailConfigView(
    config ? rollForwardWindow(config, timeZone) : unconfigured(tenantId, timeZone),
    mayUseDeploymentCredentials,
  );
}

export function toEmailConfigView(
  config: EmailProviderConfig,
  mayUseDeploymentCredentials: boolean,
): EmailConfigView {
  const {
    brevoApiKey,
    resendApiKey,
    // Pulled out of `rest` so they cannot reach a browser, and named with the
    // underscore the lint rule wants for a binding that exists only to be
    // discarded.
    webhookSecret: _webhookSecret,
    webhookSecretPrevious: _webhookSecretPrevious,
    webhookId,
    // Not a credential, and still not the browser's business (v2-48). It
    // identifies one community's self-test, and the screen renders the state
    // rather than the nonce -- so this file's rule applies: adding a column
    // means deciding what the screen sees, and the answer here is nothing.
    selftestNonce: _selftestNonce,
    ...rest
  } = config;
  const brevoCredentialsAvailable = Boolean(brevoApiKey) || mayUseDeploymentCredentials;
  return {
    ...rest,
    brevoApiKeySet: Boolean(brevoApiKey),
    resendApiKeySet: Boolean(resendApiKey),
    brevoConfiguredButOff: !config.brevoEnabled && brevoCredentialsAvailable,
    // No env fallback for the overflow provider on this side: `ResendService`
    // does fall back for a community on the deployment's domain, but a key it
    // has never been given is not something to warn an admin about owning.
    resendConfiguredButOff: !config.resendOverflowEnabled && Boolean(resendApiKey),
    brevoWillSend: config.brevoEnabled && brevoCredentialsAvailable,
    // The id is Brevo's, not a secret — it is left out because the screen has
    // no use for it, and "is it registered" is the question it asks.
    webhookRegistered: Boolean(webhookId),
    mayUseDeploymentCredentials,
  };
}

/**
 * The sending window, and what the provider itself says about it.
 *
 * Deliberately a separate response from the config above, fetched separately by
 * the screen. It makes an outbound call to Brevo, and a settings page must not
 * be held up -- or emptied -- by a provider that is slow or down.
 *
 * The two numbers are different kinds of thing and are shown as such: ours is
 * what this deployment recorded sending, theirs is what they will actually cut
 * off on. They agreeing is the point; them disagreeing is the thing worth
 * seeing.
 */
export interface EmailQuotaWindowView {
  /** IANA zone the daily allowance is counted in (`EMAIL_QUOTA_TIMEZONE`). */
  readonly timeZone: string;
  /** When the current window opened. */
  readonly windowStartedAt: string;
  /** When it closes and the counters go back to zero. */
  readonly windowEndsAt: string;
  /**
   * Brevo's own figure, or null when there is no key, the call failed, or the
   * account is on a plan whose credits are not a daily allowance.
   */
  readonly providerRemaining: number | null;
  /** Brevo's plan naming, for the cases where the number is not comparable. */
  readonly providerPlan: string | null;
  /**
   * Brevo's account id. The allowance belongs to the account, not to this
   * community, and two communities sending on the same key are spending the
   * same number -- which is worth being able to see rather than infer.
   */
  readonly providerAccountId: string | null;
  /** When the figure was read, since it is cached rather than live per call. */
  readonly providerCheckedAt: string | null;
}
