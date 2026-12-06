import { Component, computed, inject } from '@angular/core';
import { CONTACT_EMAIL, GOOGLE_CLIENT_ID } from '../core/config';
import { I18n } from '../core/i18n/i18n.service';
import { TPipe } from '../core/i18n/pipes';
import { SuggestAccess } from '../core/suggest-access';

/** The date of the last change of the text below; bump it with every change of its meaning. */
const UPDATED_ON = Date.UTC(2026, 11, 6);

/** Where Google lists the apps that have access to an account (ADR 007, section 7). */
const GOOGLE_PERMISSIONS_URL = 'https://myaccount.google.com/permissions';

/**
 * `/privacy` (ADR 007, section 7): what is kept, where, and how to take it or erase it. The account section
 * appears only in a build with sign-in, so the page never describes an account that cannot exist.
 * It names no site address ("this site"), so moving to a domain does not change it.
 */
@Component({
  imports: [TPipe],
  selector: 'app-privacy',
  styleUrl: './privacy.scss',
  templateUrl: './privacy.html',
})
export class Privacy {
  private readonly i18n = inject(I18n);

  protected readonly accountEnabled = inject(GOOGLE_CLIENT_ID) !== '';
  /** Only where the suggestion form exists (spec 3.9), so the page never describes a form nobody can open. */
  protected readonly suggestions = inject(SuggestAccess).available;
  protected readonly contactEmail = CONTACT_EMAIL;
  protected readonly googlePermissionsUrl = GOOGLE_PERMISSIONS_URL;

  /** A calendar date, so it is formatted in UTC: a local time zone must not move it to the day before. */
  protected readonly updated = computed(() =>
    new Intl.DateTimeFormat(this.i18n.language(), { dateStyle: 'long', timeZone: 'UTC' }).format(
      UPDATED_ON,
    ),
  );
}
