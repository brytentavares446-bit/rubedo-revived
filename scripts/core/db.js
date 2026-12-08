import { world } from "@minecraft/server";

/**
 * A tiny key/value table on top of world dynamic properties.
 * Replaces Smelly API's scoreboard database. Each row is its own property
 * ("rubedo:<table>:<key>"), so tables aren't limited by the 32 KB string cap.
 */
export class Table {
  /** @param {string} name */
  constructor(name) {
    this.prefix = `rubedo:${name}:`;
  }

  /** @param {string} key */
  get(key) {
    const raw = world.getDynamicProperty(this.prefix + key);
    if (typeof raw !== "string") return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }

  /** @param {string} key @param {any} value */
  set(key, value) {
    world.setDynamicProperty(this.prefix + key, JSON.stringify(value));
  }

  /** @param {string} key */
  delete(key) {
    const had = world.getDynamicProperty(this.prefix + key) !== undefined;
    world.setDynamicProperty(this.prefix + key, undefined);
    return had;
  }

  /** Delete every row. */
  clear() {
    const keys = this.keys();
    for (const k of keys) world.setDynamicProperty(this.prefix + k, undefined);
    return keys.length;
  }

  keys() {
    return world
      .getDynamicPropertyIds()
      .filter((id) => id.startsWith(this.prefix))
      .map((id) => id.slice(this.prefix.length));
  }

  /** @returns {any[]} */
  values() {
    return this.keys()
      .map((k) => this.get(k))
      .filter((v) => v !== undefined);
  }
}

export const db_bans = new Table("bans");
export const db_mutes = new Table("mutes");
export const db_freezes = new Table("freezes");
export const db_regions = new Table("regions");
export const db_settings = new Table("settings");
export const db_reports = new Table("reports");

/** Tables reachable from -database (like SA.tables in Smelly API) */
export const TABLES = { bans: db_bans, mutes: db_mutes, freezes: db_freezes, regions: db_regions, settings: db_settings, reports: db_reports, items: new Table("items") };
