import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { promises as fs } from 'fs';
import { join } from 'path';
import { marked } from 'marked';
// Default import, not `import * as`: sanitize-html is a CommonJS module whose
// export IS the function. A namespace object is not callable under ESM, so
// `import * as` only worked because tsc emitted CommonJS — it throws
// "is not a function" the moment the file is loaded as a real ES module,
// which is how Vitest loads it.
import sanitizeHtml from 'sanitize-html';
import { PrismaService } from '../../database/prisma/prisma.service';
import { runWithTenant } from '../../common/tenant/tenant-store';
import {
  automationAccountEmail,
  AUTOMATION_ACCOUNT_NAME,
} from '../../common/utils/service-account.util';
import { ALLOWED_HTML } from './releases.service';

const DRAFT_FILE = '_draft.md';
const DRAFT_VERSION = 'Upcoming';
const DRAFT_TITLE = "What's New (In Progress)";

/**
 * Why a union rather than `number | null`: there are two reasons the author
 * lookup can come up empty -- no root tenant at all, and a root tenant without
 * an automation account -- and they call for different fixes. Collapsing both
 * into `null` meant an unbootstrapped deployment logged "No root tenant" and
 * then "Automation account not found", the second of which cannot be true when
 * the first is: there is no tenant for an account to be missing from.
 */
type AutomationAuthor = { authorId: number } | { authorId: null; reason: string };

// Shared release notes (see docs/RELEASE_NOTE_PIPELINE_SPEC.md) ship inside the
// Docker image — one markdown file per finalized version under release-notes/,
// plus release-notes/_draft.md which is docs/NEXT_RELEASE.md copied in at build
// time (see Dockerfile). This runs on every boot and upserts them into this
// instance's own `releases` table, keyed by version, so:
//   - a note only ever appears once THIS instance is actually running the code
//     it describes — no cross-instance calls, no version-skew leaks
//   - the in-progress draft only ever surfaces on stage (IS_STAGE=true), never
//     prod, and disappears again once /release finalizes it (the shipped
//     _draft.md goes back to the empty template)
// Cutting a release IS the publish approval for shared notes (a scoped, Rob-
// approved exception to "Claude never publishes" — see CLAUDE.md /release and
// feedback_branching_workflow memory) — finalized entries always import as
// published. Instance-specific notes authored by hand in /admin/releases/new
// are completely untouched by this — still manual create + manual publish.
@Injectable()
export class ReleaseNotesImporterService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ReleaseNotesImporterService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.importAll();
  }

  async importAll(): Promise<void> {
    const dir = this.config.get<string>('RELEASE_NOTES_DIR', join(process.cwd(), 'release-notes'));

    let files: string[];
    try {
      files = await fs.readdir(dir);
    } catch {
      this.logger.log(`No release-notes directory at ${dir} — skipping import`);
      return;
    }

    const lookup = await this.getAutomationAuthor();
    if (lookup.authorId === null) {
      this.logger.warn(`${lookup.reason} — skipping release notes import`);
      return;
    }
    const authorId = lookup.authorId;

    // Sorted by version, not left in readdir order: readdir promises no order
    // at all, and even alphabetical stops being right at 1.6.10.md, which sorts
    // before 1.6.2.md. Insertion order is what decides the id, and the id is
    // what breaks the published_at tie when several notes import in one boot.
    const finalized = files
      .filter((f) => f.endsWith('.md') && f !== DRAFT_FILE)
      .sort(compareNoteFiles);
    for (const file of finalized) {
      await this.importFinalized(dir, file, authorId);
    }

    const isStage = this.config.get<string>('IS_STAGE') === 'true';
    if (files.includes(DRAFT_FILE)) {
      await this.importDraft(dir, isStage, authorId);
    }
  }

  private async getAutomationAuthor(): Promise<AutomationAuthor> {
    // This runs from onApplicationBootstrap — no request, therefore no tenant
    // context — while `users` is tenant-scoped (REQ-TENANT-01.5), so the lookup
    // has to say which tenant it means or the extension throws and takes the
    // whole boot down with it.
    //
    // It means the root tenant, explicitly, rather than runUnscoped: the
    // automation account is created by bootstrap.ts alongside the root tenant,
    // and email uniqueness is per-tenant now, so an unscoped findFirst would
    // return whichever tenant's automation account the engine happened to reach
    // first. `releases` itself is deployment-global (see
    // tenant-scoped-models.ts) — it is only the author lookup that needs a
    // tenant.
    const rootTenant = await this.prisma.tenants.findFirst({
      where: { isRoot: true },
      // The slug too: the automation account's address names its community
      // since v2-29, so attributing a note means knowing which one this is.
      select: { id: true, slug: true },
    });
    if (!rootTenant) {
      // Migrated and seeded but never bootstrapped. Skipping is right: without
      // a root tenant there is no automation account to attribute notes to, and
      // the next boot after bootstrap.js runs will import them.
      return {
        authorId: null,
        reason: 'This deployment has no root tenant yet (bootstrap.js has not run)',
      };
    }

    // Matched by name + email, not role — the account's role is mutable
    // (Rob's admin role-picker can temporarily elevate it to member/
    // moderator/admin for testing, same pattern users.service.ts's
    // isAutomationAccount flag relies on), so filtering on role too would
    // make this silently stop finding the account whenever it's elevated at
    // boot time, even though the account otherwise still exists. Name is
    // included alongside the (already-unique) email as a belt-and-suspenders
    // check that this is specifically the seeded Claude Automation account.
    //
    // Awaited *inside* the callback on purpose: Prisma promises are lazy, so
    // returning the promise would build the query in the tenant context and run
    // it outside (see runWithTenant's docs).
    const user = await runWithTenant(rootTenant.id, async () =>
      await this.prisma.users.findFirst({
        where: {
          email: automationAccountEmail(rootTenant.slug),
          fullName: AUTOMATION_ACCOUNT_NAME,
        },
      }),
    );
    if (!user) {
      return {
        authorId: null,
        reason: 'The root tenant has no automation account',
      };
    }
    return { authorId: user.id };
  }

  private parseNote(raw: string): { title: string; body: string } {
    const lines = raw.replace(/^﻿/, '').split('\n');
    let title = '';
    let bodyStart = 0;
    if (lines[0]?.startsWith('# ')) {
      title = lines[0].slice(2).trim();
      bodyStart = 1;
    }
    const bodyMarkdown = lines.slice(bodyStart).join('\n').trim();
    const body = sanitizeHtml(marked.parse(bodyMarkdown, { async: false }) as string, ALLOWED_HTML);
    return { title, body };
  }

  private async importFinalized(dir: string, file: string, authorId: number): Promise<void> {
    const version = file.slice(0, -'.md'.length);
    const raw = await fs.readFile(join(dir, file), 'utf-8');
    const { title, body } = this.parseNote(raw);
    if (!title || !body) {
      this.logger.warn(`Skipping ${file}: missing title or body`);
      return;
    }

    // Left as raw SQL: ON DUPLICATE KEY UPDATE deliberately refreshes only
    // title and body, leaving published_at at its original value. An upsert
    // would have to name every column and would rewrite the publish date.
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO releases (version, title, body, published_at, created_by)
       VALUES (?, ?, ?, UTC_TIMESTAMP(), ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), body = VALUES(body)`,
      version,
      title,
      body,
      authorId,
    );
  }

  private async importDraft(dir: string, isStage: boolean, authorId: number): Promise<void> {
    if (!isStage) {
      await this.prisma.releases.deleteMany({ where: { version: DRAFT_VERSION } });
      return;
    }

    const raw = await fs.readFile(join(dir, DRAFT_FILE), 'utf-8');
    const headingMatch = raw.match(/^##\s.*$/m);
    if (!headingMatch) {
      // The reset/empty template — no real draft content yet.
      await this.prisma.releases.deleteMany({ where: { version: DRAFT_VERSION } });
      return;
    }

    const bodyMarkdown = raw.slice(raw.indexOf(headingMatch[0]));
    const body = sanitizeHtml(marked.parse(bodyMarkdown, { async: false }) as string, ALLOWED_HTML);

    await this.prisma.$executeRawUnsafe(
      `INSERT INTO releases (version, title, body, published_at, created_by)
       VALUES (?, ?, ?, UTC_TIMESTAMP(), ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), body = VALUES(body)`,
      DRAFT_VERSION,
      DRAFT_TITLE,
      body,
      authorId,
    );
  }
}

/**
 * Orders release-note files by version: numeric segments compare as numbers
 * (1.6.2 < 1.6.10), and anything that is not purely dotted digits falls back
 * to a plain string compare so an oddly named file still sorts deterministically.
 */
export function compareNoteFiles(a: string, b: string): number {
  const va = a.replace(/\.md$/, '');
  const vb = b.replace(/\.md$/, '');
  const numeric = /^\d+(\.\d+)*$/;
  if (!numeric.test(va) || !numeric.test(vb)) return va < vb ? -1 : va > vb ? 1 : 0;
  const pa = va.split('.').map(Number);
  const pb = vb.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
