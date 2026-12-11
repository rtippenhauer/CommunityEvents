import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma/prisma.service';
import { requireTenantId } from '../../common/tenant/tenant-store';
import { TenantResolutionService } from '../../common/tenant/tenant-resolution.service';
import { EMAIL_SEND_TIMEOUT_MS } from './email.constants';
import type { EmailAttachment } from './brevo.service';

export interface ResendSendPayload {
  toEmail: string;
  toName?: string | null;
  subject: string;
  htmlBody?: string | null;
  textBody?: string | null;
  /**
   * Carried for the same reason Brevo's payload carries them (v2-56).
   *
   * Until the immediate-send path honoured `brevoEnabled`, nothing that
   * attached a file could ever reach Resend -- only the dispatcher did, and
   * `queue()` drops attachments (see `v2-50`). Now that an invite or a
   * self-test send falls through to Resend when Brevo is switched off, a
   * provider that silently ignored the `.ics` would turn "we used the overflow
   * provider" into "the calendar entry never arrived", which is a far worse
   * failure than the one the fallback is there to prevent.
   */
  attachments?: EmailAttachment[];
}

@Injectable()
export class ResendService {
  private readonly logger = new Logger(ResendService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly tenantResolution: TenantResolutionService,
  ) {}

  private async getEffectiveConfig(): Promise<{ apiKey: string; fromEmail: string; fromName: string }> {
    // Per-community as of v2-9, and gated on whose domain the community is on
    // as of v2-12 -- see BrevoService.getEffectiveConfig for both. The overflow
    // provider follows the primary one exactly: a community that may not send
    // on the deployment's Brevo account may not overflow onto its Resend
    // account either, or the rule would hold only until the first busy day.
    const db = await this.prisma.email_provider_config.findFirst();

    const tenantId = requireTenantId('resolving this community for overflow email sending');
    const mayFallBack = await this.tenantResolution.isOnDeploymentDomain(tenantId);
    const env = mayFallBack
      ? {
          apiKey: this.config.get<string>('RESEND_API_KEY', ''),
          fromEmail: this.config.get<string>('RESEND_FROM_EMAIL', 'noreply@communityeventsproject.com'),
          fromName: this.config.get<string>('RESEND_FROM_NAME', 'CommunityEvents'),
        }
      : { apiKey: '', fromEmail: '', fromName: '' };

    return {
      apiKey: db?.resendApiKey || env.apiKey,
      fromEmail: db?.resendFromEmail || env.fromEmail,
      fromName: db?.resendFromName || env.fromName,
    };
  }

  async isConfigured(): Promise<boolean> {
    const { apiKey, fromEmail } = await this.getEffectiveConfig();
    // Both required, as in BrevoService.isConfigured -- see the note there.
    return apiKey.length > 0 && fromEmail.length > 0;
  }

  async send(payload: ResendSendPayload): Promise<void> {
    const { apiKey, fromEmail, fromName } = await this.getEffectiveConfig();

    if (!apiKey) {
      this.logger.warn(`Resend not configured — skipping email to ${payload.toEmail}`);
      return;
    }

    const to = payload.toName
      ? `${payload.toName} <${payload.toEmail}>`
      : payload.toEmail;

    const body: Record<string, unknown> = {
      from: `${fromName} <${fromEmail}>`,
      to: [to],
      subject: payload.subject,
    };

    if (payload.htmlBody) body['html'] = payload.htmlBody;
    if (payload.textBody) body['text'] = payload.textBody;

    // Base64 at the edge, exactly as BrevoService does it: `content` on an
    // EmailAttachment is utf-8 text (an `.ics` body, in every present caller),
    // and both providers want it encoded. `content_type` is snake_case here
    // and absent from Brevo's payload -- the two APIs differ, which is why
    // this is spelled out per provider rather than shared.
    if (payload.attachments?.length) {
      body['attachments'] = payload.attachments.map((a) => ({
        filename: a.name,
        content: Buffer.from(a.content, 'utf-8').toString('base64'),
        ...(a.contentType ? { content_type: a.contentType } : {}),
      }));
    }

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      // Bounded for the same reason as the Brevo send: the dispatcher holds a
      // claim on the row for as long as this call runs, and the stale-claim
      // sweep's cutoff is only safe if that duration has a ceiling. See
      // EMAIL_SEND_TIMEOUT_MS in email.constants.ts.
      signal: AbortSignal.timeout(EMAIL_SEND_TIMEOUT_MS),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Resend API error ${response.status}: ${text}`);
    }
  }
}
