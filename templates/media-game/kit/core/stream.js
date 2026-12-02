// @ts-check
/**
 * Midnite game kit — section streaming (Phase 144 Theme I; engine-free).
 *
 * A level with `midnite.streamRadius` builds each section while the player is near it and disposes of it once the
 * player is well away. A section is near when the player stands within `radius` metres of its bounds (0 inside);
 * it is far once the player is more than `radius + hysteresis` away, so a player pacing along the edge does not
 * make a section build and dispose on every step. Between the two it stays as it was. Pure: the engine's work is
 * the `load` and `unload` callbacks.
 */

/**
 * @typedef {{ minX: number, minZ: number, maxX: number, maxZ: number }} StreamBounds
 */

/**
 * Distance in metres from a point to a rectangle on XZ; 0 when inside.
 * @param {StreamBounds} bounds
 * @param {number} x
 * @param {number} z
 */
export function distanceToBounds(bounds, x, z) {
  const dx = Math.max(bounds.minX - x, 0, x - bounds.maxX);
  const dz = Math.max(bounds.minZ - z, 0, z - bounds.maxZ);
  return Math.hypot(dx, dz);
}

/** The default hysteresis: a quarter of the radius, at least one metre. @param {number} radius */
export const defaultHysteresis = (radius) => Math.max(1, radius * 0.25);

/**
 * @template T
 * @param {{
 *   sections: { name: string, bounds: StreamBounds | null, data: T }[],
 *   radius: number,
 *   hysteresis?: number,
 *   load: (section: { name: string, data: T }) => void | Promise<void>,
 *   unload: (section: { name: string, data: T }) => void,
 * }} options
 */
export function createSectionStreamer(options) {
  const { sections, radius, load, unload } = options;
  const hysteresis = typeof options.hysteresis === 'number' && options.hysteresis >= 0 ? options.hysteresis : defaultHysteresis(radius);
  /** @type {Set<number>} */
  const loaded = new Set();
  /** @type {Set<number>} */
  const loading = new Set();
  /** @type {Set<number>} */
  const cancelled = new Set();
  /** Sections whose load threw: not retried until the player has left their range. @type {Set<number>} */
  const failed = new Set();
  return {
    /**
     * Move the player. Loads each section now within `radius` and unloads each now beyond `radius + hysteresis`.
     * Resolves once the loads it started are done.
     * @param {number} x
     * @param {number} z
     * @returns {Promise<{ loaded: string[], unloaded: string[] }>}
     */
    async update(x, z) {
      /** @type {string[]} */
      const didLoad = [];
      /** @type {string[]} */
      const didUnload = [];
      /** @type {Promise<void>[]} */
      const pending = [];
      sections.forEach((section, i) => {
        if (!section.bounds) return;
        const d = distanceToBounds(section.bounds, x, z);
        if (d <= radius) {
          cancelled.delete(i);
          if (loaded.has(i) || loading.has(i) || failed.has(i)) return;
          loading.add(i);
          didLoad.push(section.name);
          pending.push(
            (async () => load(section))().then(
              () => {
                loading.delete(i);
                if (cancelled.delete(i)) unload(section);
                else loaded.add(i);
              },
              (error) => {
                // A half-built section is taken back out; the failure is reported once, not on every frame.
                loading.delete(i);
                cancelled.delete(i);
                failed.add(i);
                unload(section);
                console.warn(`[midnite] section "${section.name}" failed to load`, error);
              },
            ),
          );
        } else if (d > radius + hysteresis) {
          failed.delete(i);
          if (loading.has(i)) cancelled.add(i);
          if (!loaded.has(i)) return;
          loaded.delete(i);
          didUnload.push(section.name);
          unload(section);
        }
      });
      await Promise.all(pending);
      return { loaded: didLoad, unloaded: didUnload };
    },
    /** Names of the sections built right now. */
    loadedNames: () => sections.filter((_, i) => loaded.has(i)).map((s) => s.name),
    /** Dispose of every built section (the scene is going away). */
    dispose() {
      for (const i of [...loaded]) unload(sections[i]);
      loaded.clear();
      for (const i of loading) cancelled.add(i);
    },
  };
}
