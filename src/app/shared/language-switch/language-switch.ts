import { Component, computed, inject } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { LanguageId, languageNameKey } from '../../core/i18n/languages';
import { TPipe } from '../../core/i18n/pipes';

/** Short mark shown next to the flag (owner's call: "UA" with the Ukrainian flag, "EN" with the British one). */
const CODES: Record<LanguageId, string> = { uk: 'UA', en: 'EN' };

/**
 * The language switch of the header: a square-cornered button per language of the build, each a flag and a short
 * mark (the PRP-033 mock-up); the language on screen is pressed. The full name, in its own language, is
 * the accessible name. A single-language build shows nothing.
 */
@Component({
  imports: [TPipe],
  selector: 'app-language-switch',
  styleUrl: './language-switch.scss',
  templateUrl: './language-switch.html',
})
export class LanguageSwitch {
  private readonly i18n = inject(I18n);

  protected readonly options = computed(() => {
    const current = this.i18n.language();
    const languages = this.i18n.languages;
    return languages.length < 2
      ? []
      : languages.map((id) => ({
          id,
          code: CODES[id],
          name: languageNameKey(id),
          active: id === current,
        }));
  });

  protected select(id: LanguageId): void {
    if (id !== this.i18n.language()) {
      this.i18n.setLanguage(id);
    }
  }
}
