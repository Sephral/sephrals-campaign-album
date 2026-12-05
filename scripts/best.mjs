/**
 * "The best of the evening": at the end of a session the GM picks up to five photos of it. They are marked on the
 * session page as a section of their own and can be shown to everyone as a slideshow. The next recap prefers them.
 * The picker starts with a suggestion (crits, fallen bosses, level ups, then the newest) or with the choice the page
 * already remembers.
 */

const {ApplicationV2, HandlebarsApplicationMixin} = foundry.applications.api;

import {MODULE_ID, TEMPLATES, setting, t} from "./config.mjs";
import {albumJournal, bestOf, photoMeta, photosOf, sessionPages, sessionState, setBest} from "./album.mjs";
import {startRecap, visibleToAll} from "./recap.mjs";
import {BEST_MAX, suggestBest, toggleBest, validBest} from "./rules.mjs";
import {countFeature} from "./usage.mjs";
import {tipUsed} from "./tips.mjs";

/**
 * The session the picker opens for: the shown session of the album, else the one running now, else the latest with photos.
 * @param {string} [shown]   A page id the album shows, or "all"
 * @returns {JournalEntryPage|null}
 */
export function bestSession(shown) {
  const pages = sessionPages();
  const asked = (shown && (shown !== "all")) ? pages.find(p => p.id === shown) : null;
  if ( asked ) return asked;
  const current = pages.find(p => p.id === sessionState().pageId);
  if ( current && photosOf(current).length ) return current;
  return pages.filter(p => photosOf(p).length).at(-1) ?? current ?? pages.at(-1) ?? null;
}

/**
 * Open the picker of "The best of the evening" (GM).
 * @param {object} [options]
 * @param {string} [options.pageId]   The session page; left out, see bestSession
 * @returns {Promise<BestPicker|null>}
 */
export async function openBest({pageId}={}) {
  if ( !game.user.isGM ) return null;
  const page = pageId ? albumJournal()?.pages.get(pageId) : bestSession();
  const existing = foundry.applications.instances.get(BestPicker.DEFAULT_OPTIONS.id);
  const app = (existing && (existing.pageId === page?.id)) ? existing : new BestPicker({pageId: page?.id ?? null});
  if ( existing && (existing !== app) ) await existing.close();
  await app.render({force: true});
  app.bringToFront?.();
  return app;
}

/**
 * "3 of 5".
 * @param {number} count
 * @param {number} [max]
 * @returns {string}
 */
export function bestCount(count, max=BEST_MAX) {
  return t("SCA.Best.count", {count, max});
}

/* -------------------------------------------- */

export class BestPicker extends HandlebarsApplicationMixin(ApplicationV2) {

  constructor(options={}) {
    super(options);
    this.pageId = options.pageId ?? null;
  }

  /** @override */
  static DEFAULT_OPTIONS = {
    id: "sca-best",
    classes: ["sca-best-picker"],
    window: {title: "SCA.Best.title", icon: "fa-solid fa-star", resizable: true},
    position: {width: 760, height: 640},
    actions: {
      toggle: BestPicker.#onToggle,
      suggest: BestPicker.#onSuggest,
      clear: BestPicker.#onClear,
      save: BestPicker.#onSave,
      show: BestPicker.#onShow
    }
  };

  /** @override */
  static PARTS = {
    main: {template: `${TEMPLATES}/best.hbs`, scrollable: [".sca-best-scroll"]}
  };

  /** The photo ids chosen so far, or null until the first draw. */
  selected = null;

  /** @override */
  get title() {
    return t("SCA.Best.title");
  }

  /**
   * The session page. Sample windows answer with a made-up one.
   * @returns {JournalEntryPage|undefined}
   */
  _page() {
    return albumJournal()?.pages.get(this.pageId);
  }

  /**
   * Is the session readable for the players, so it can be shown to them?
   * @param {JournalEntryPage} page
   * @returns {boolean}
   */
  _shareable(page) {
    return visibleToAll(page);
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const page = this._page();
    const photos = page ? photosOf(page) : [];
    context.hasPage = !!page;
    context.empty = !photos.length;
    context.session = page?.name ?? "";
    if ( !page || !photos.length ) return context;
    const saved = bestOf(page);
    // A new draw starts with the choice the page remembers, else with the suggestion
    this.selected = validBest(photos, this.selected ?? (saved.length ? saved : suggestBest(photos)));
    const full = this.selected.length >= BEST_MAX;
    context.photos = photos.map(photo => {
      const chosen = this.selected.includes(photo.id);
      return {...photo, chosen, locked: full && !chosen, label: photo.caption || t(`SCA.Kind.${photo.kind}`),
        kindLabel: t(`SCA.Kind.${photo.kind}`), meta: photoMeta(photo), order: chosen ? this.selected.indexOf(photo.id) + 1 : 0};
    });
    context.count = bestCount(this.selected.length);
    context.full = full;
    context.none = !this.selected.length;
    context.remembered = saved.length > 0;
    context.unshareable = !this._shareable(page);
    return context;
  }

  /**
   * The photos in the order of the picker, for the slideshow.
   * @returns {string[]}
   */
  #chosen() {
    const page = this._page();
    return validBest(page ? photosOf(page) : [], this.selected);
  }

  /** @this {BestPicker} */
  static #onToggle(event, target) {
    const id = target.closest("[data-photo-id]")?.dataset.photoId;
    if ( !id ) return;
    this.selected = toggleBest(this.selected ?? [], id);
    this.render();
  }

  /** @this {BestPicker} */
  static #onSuggest() {
    const page = this._page();
    this.selected = suggestBest(page ? photosOf(page) : []);
    this.render();
  }

  /** @this {BestPicker} */
  static #onClear() {
    this.selected = [];
    this.render();
  }

  /**
   * Write the choice to the session page.
   * @returns {Promise<string[]|null>}   the saved ids, or null when it failed
   */
  async _saveChoice() {
    try {
      const ids = await setBest(this.pageId, this.#chosen());
      if ( !this.isSample ) {
        countFeature(MODULE_ID, "bestPicked");
        tipUsed(MODULE_ID, "bestPicked");
      }
      return ids;
    } catch(err) {
      const key = String(err?.message ?? "");
      ui.notifications.warn(key.startsWith("SCA.") ? t(key) : t("SCA.Error.write"));
      if ( !key.startsWith("SCA.") ) console.error(`${MODULE_ID} |`, err);
      return null;
    }
  }

  /** @this {BestPicker} */
  static async #onSave() {
    const ids = await this._saveChoice();
    if ( !ids ) return;
    ui.notifications.info(ids.length ? t("SCA.Best.saved", {count: bestCount(ids.length)}) : t("SCA.Best.cleared"));
    this.close();
  }

  /** @this {BestPicker} */
  static async #onShow() {
    const ids = await this._saveChoice();
    if ( !ids?.length ) return;
    if ( !(await startRecap(this.pageId, {photoIds: ids})) ) return this.render();
    this.close();
  }
}
