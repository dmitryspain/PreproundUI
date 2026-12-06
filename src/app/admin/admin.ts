import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { ApiService, errorText } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { CatalogService } from '../core/catalog.service';
import { formatDateTime } from '../core/format';
import { moderationErrorKey } from '../core/i18n/errors';
import { I18n } from '../core/i18n/i18n.service';
import { TPipe } from '../core/i18n/pipes';
import { MessageKey, translate } from '../core/i18n/translate';
import {
  AdminSuggestion,
  ApiError,
  RejectReason,
  SuggestionStatus,
  SuggestionTransition,
} from '../core/models';

/** The tabs, in the order a suggestion moves through them (ADR 009, section 6). */
export const STATUSES: readonly SuggestionStatus[] = [
  'pending',
  'approved',
  'rejected',
  'published',
];

/** The reasons of `reject` (spec 5.9), in the order of the select. */
export const REJECT_REASONS: readonly RejectReason[] = [
  'duplicate',
  'incorrect',
  'unclear',
  'off-topic',
  'other',
];

/** The longest note of `reject` (spec 5.9). */
export const NOTE_MAX = 500;

/** A piece of a suggested text: plain, or inline code that was in backticks (ADR 002). */
export interface TextPart {
  text: string;
  code: boolean;
}

/** The form open under one card; one at a time. */
type OpenForm = { id: string; kind: 'reject' | 'publish' };

/** The list of one tab. */
type ListState =
  | { kind: 'loading' }
  | { kind: 'failed'; message: string }
  | { kind: 'loaded'; suggestions: AdminSuggestion[] };

/**
 * `/admin` (spec 3.10, ADR 009): suggested questions by status, and the moderation actions on them.
 * Open to an admin only ({@link SuggestAccess.adminAllowed}). The texts were typed by people, so they are shown
 * as text only: interpolation escapes them, and backticks become `<code>` elements; no HTML string is ever bound.
 */
@Component({
  imports: [NgTemplateOutlet, TPipe],
  selector: 'app-admin',
  styleUrl: './admin.scss',
  templateUrl: './admin.html',
})
export class Admin {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly catalogs = inject(CatalogService);
  private readonly i18n = inject(I18n);

  protected readonly statuses = STATUSES;
  protected readonly reasons = REJECT_REASONS;
  protected readonly noteMax = NOTE_MAX;

  protected readonly status = signal<SuggestionStatus>('pending');
  protected readonly list = signal<ListState>({ kind: 'loading' });
  protected readonly form = signal<OpenForm | null>(null);
  protected readonly reason = signal<RejectReason | ''>('');
  protected readonly note = signal('');
  protected readonly questionId = signal('');
  /** The form was sent once with a problem: its hints are due. */
  protected readonly tried = signal(false);
  /** The card whose request is in flight. */
  protected readonly busyId = signal<string | null>(null);
  /** The error of a card's last action, by its id. */
  protected readonly errors = signal<ReadonlyMap<string, string>>(new Map());
  /** A notice above the list: a change saved without its letter. */
  protected readonly notice = signal<string | null>(null);

  protected readonly noteLength = computed(() => this.note().trim().length);
  protected readonly reasonProblem = computed(() => this.reason() === '');
  protected readonly noteProblem = computed(() => this.noteLength() > NOTE_MAX);
  protected readonly questionIdProblem = computed(() => this.questionId().trim() === '');

  /** One request per tab switch; an answer for a tab left meanwhile is dropped. */
  private loads = 0;

  constructor() {
    this.catalogs.use();
    void this.load();
  }

  /** Opens a tab; the tab on screen loads again, which is the way to refresh the list. */
  protected select(status: SuggestionStatus): void {
    this.status.set(status);
    this.closeForm();
    this.errors.set(new Map());
    this.notice.set(null);
    void this.load();
  }

  /** In the language on screen; a topic the catalog no longer has shows its id. */
  protected topicTitle(id: string): string {
    const fields = this.catalogs.catalog()?.fields ?? [];
    return fields.flatMap((field) => field.topics).find((topic) => topic.id === id)?.title ?? id;
  }

  protected levelTitle(id: string): string {
    const fields = this.catalogs.catalog()?.fields ?? [];
    return fields.flatMap((field) => field.levels).find((level) => level.id === id)?.title ?? id;
  }

  protected languageTitle(id: string): string {
    return id === 'uk' || id === 'en' ? translate(`language.${id}`) : id;
  }

  protected date(iso: string): string {
    return formatDateTime(Date.parse(iso), this.i18n.language());
  }

  protected statusKey(status: SuggestionStatus): MessageKey {
    return `admin.status.${status}`;
  }

  protected reasonKey(reason: RejectReason): MessageKey {
    return `admin.reason.${reason}`;
  }

  /** The address of a source as a link only when it is `https://`; anything else stays text. */
  protected safeUrl(url: string | null): string | null {
    if (url === null) {
      return null;
    }
    try {
      return new URL(url).protocol === 'https:' ? url : null;
    } catch {
      return null;
    }
  }

  protected parts(text: string | null): TextPart[] {
    return textParts(text ?? '');
  }

  protected error(id: string): string | null {
    return this.errors().get(id) ?? null;
  }

  protected isOpen(id: string, kind: OpenForm['kind']): boolean {
    const form = this.form();
    return form !== null && form.id === id && form.kind === kind;
  }

  protected openForm(id: string, kind: OpenForm['kind']): void {
    this.form.set({ id, kind });
    this.reason.set('');
    this.note.set('');
    this.questionId.set('');
    this.tried.set(false);
  }

  protected closeForm(): void {
    this.form.set(null);
    this.tried.set(false);
  }

  protected setReason(value: string): void {
    this.reason.set(REJECT_REASONS.find((reason) => reason === value) ?? '');
  }

  protected approve(suggestion: AdminSuggestion): Promise<void> {
    return this.act(suggestion, () => this.api.approveSuggestion(suggestion.id));
  }

  protected reject(suggestion: AdminSuggestion): Promise<void> {
    const reason = this.reason();
    if (reason === '' || this.noteProblem()) {
      this.tried.set(true);
      return Promise.resolve();
    }
    const note = this.note().trim() || null;
    return this.act(suggestion, () => this.api.rejectSuggestion(suggestion.id, reason, note));
  }

  protected publish(suggestion: AdminSuggestion): Promise<void> {
    const questionId = this.questionId().trim();
    if (questionId === '') {
      this.tried.set(true);
      return Promise.resolve();
    }
    return this.act(suggestion, () => this.api.publishSuggestion(suggestion.id, questionId));
  }

  /** Retries the owed letter; the card stays in its tab, without the mark once the letter is sent. */
  protected async notify(suggestion: AdminSuggestion): Promise<void> {
    const transition = await this.request(suggestion.id, () =>
      this.api.notifySuggestion(suggestion.id),
    );
    if (transition === null) {
      return;
    }
    if (transition.mailSent) {
      this.update((suggestions) =>
        suggestions.map((item) =>
          item.id === suggestion.id ? { ...item, mailPending: null } : item,
        ),
      );
    } else {
      this.setError(suggestion.id, translate('admin.mailStillNotSent'));
    }
  }

  /** A change of status: the card leaves its tab, and a letter left unsent is said above the list. */
  private async act(
    suggestion: AdminSuggestion,
    action: () => Observable<SuggestionTransition>,
  ): Promise<void> {
    const transition = await this.request(suggestion.id, action);
    if (transition === null) {
      return;
    }
    this.closeForm();
    this.update((suggestions) => suggestions.filter((item) => item.id !== suggestion.id));
    this.notice.set(
      transition.mailSent
        ? null
        : translate('admin.mailNotSent', {
            status: translate(this.statusKey(transition.status)),
          }),
    );
  }

  /** `null` after a failure, which is shown on the card; a `401` signs the device out, as everywhere. */
  private async request(
    id: string,
    action: () => Observable<SuggestionTransition>,
  ): Promise<SuggestionTransition | null> {
    if (this.busyId() !== null) {
      return null;
    }
    this.busyId.set(id);
    this.setError(id, null);
    try {
      return await firstValueFrom(action());
    } catch (error) {
      this.setError(id, this.failure(error));
      return null;
    } finally {
      this.busyId.set(null);
    }
  }

  private async load(): Promise<void> {
    const load = ++this.loads;
    this.list.set({ kind: 'loading' });
    try {
      const suggestions = await firstValueFrom(this.api.adminSuggestions(this.status()));
      if (load === this.loads) {
        this.list.set({ kind: 'loaded', suggestions });
      }
    } catch (error) {
      if (load === this.loads) {
        this.list.set({ kind: 'failed', message: this.failure(error) });
      }
    }
  }

  /** Worded by status and code (spec 5.9); `429`, `5xx` and no answer keep the general texts. */
  private failure(error: unknown): string {
    if (!(error instanceof ApiError)) {
      return errorText(error);
    }
    if (error.unauthorized) {
      this.auth.endSession();
    }
    const key = moderationErrorKey(error.status, error.code);
    return key === null ? error.message : translate(key);
  }

  private update(change: (suggestions: AdminSuggestion[]) => AdminSuggestion[]): void {
    const list = this.list();
    if (list.kind === 'loaded') {
      this.list.set({ kind: 'loaded', suggestions: change(list.suggestions) });
    }
  }

  private setError(id: string, message: string | null): void {
    this.errors.update((errors) => {
      const next = new Map(errors);
      if (message === null) {
        next.delete(id);
      } else {
        next.set(id, message);
      }
      return next;
    });
  }
}

/** Splits a text at inline code in backticks, as the content pipe does, but into parts for plain interpolation. */
export function textParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  const pattern = /`([^`\n]+)`/g;
  let from = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > from) {
      parts.push({ text: text.slice(from, match.index), code: false });
    }
    parts.push({ text: match[1], code: true });
    from = match.index + match[0].length;
  }
  if (from < text.length) {
    parts.push({ text: text.slice(from), code: false });
  }
  return parts;
}
