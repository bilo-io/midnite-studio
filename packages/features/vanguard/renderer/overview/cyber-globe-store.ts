/**
 * Persisted Zustand store for user-authored per-country analyst notes on the
 * Global Cyberattack Map (`midnite-guardian.cyber-globe-notes`).
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Iso2Code } from '@midnite/studio-shared';

export const CYBER_GLOBE_NOTES_KEY = 'midnite-guardian.cyber-globe-notes';
export const MAX_USER_NOTES = 100;
export const MAX_NOTE_LENGTH = 240;

export type UserGlobeNote = {
  id: string;
  countryIso2: Iso2Code;
  text: string;
  updatedAt: number;
};

export type CyberGlobeNotesState = {
  notes: UserGlobeNote[];
  addNote: (countryIso2: Iso2Code, text: string) => void;
  updateNote: (id: string, text: string) => void;
  deleteNote: (id: string) => void;
  clearNotes: () => void;
};

function cleanNoteText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE_LENGTH);
}

export const useCyberGlobeNotesStore = create<CyberGlobeNotesState>()(
  persist(
    (set) => ({
      notes: [],
      addNote: (countryIso2, rawText) => {
        const text = cleanNoteText(rawText);
        if (!text) return;
        const now = Date.now();
        const note: UserGlobeNote = {
          id: `note:${countryIso2}:${now}:${Math.random().toString(36).slice(2, 7)}`,
          countryIso2,
          text,
          updatedAt: now,
        };
        set((state) => ({
          notes: [note, ...state.notes].slice(0, MAX_USER_NOTES),
        }));
      },
      updateNote: (id, rawText) => {
        const text = cleanNoteText(rawText);
        if (!text) return;
        set((state) => ({
          notes: state.notes.map((n) =>
            n.id === id ? { ...n, text, updatedAt: Date.now() } : n,
          ),
        }));
      },
      deleteNote: (id) =>
        set((state) => ({
          notes: state.notes.filter((n) => n.id !== id),
        })),
      clearNotes: () => set({ notes: [] }),
    }),
    {
      name: CYBER_GLOBE_NOTES_KEY,
      partialize: ({ notes }) => ({ notes }),
    },
  ),
);
