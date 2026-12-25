import React from "react";
import { create } from "zustand";

interface MessageExpansionState {
  expanded: Record<string, boolean>;
  setExpanded: (key: string, value: boolean) => void;
  clear: (key: string) => void;
  prune: (rowKeys: Set<string>) => void;
}

export const useMessageExpansionStore = create<MessageExpansionState>(
  (set) => ({
    expanded: {},
    setExpanded: (key, value) =>
      set((state) =>
        state.expanded[key] === value
          ? state
          : { expanded: { ...state.expanded, [key]: value } },
      ),
    clear: (key) =>
      set((state) => {
        if (!(key in state.expanded)) return state;
        const next = { ...state.expanded };
        delete next[key];
        return { expanded: next };
      }),
    prune: (rowKeys) =>
      set((state) => {
        const next: Record<string, boolean> = {};
        let changed = false;
        for (const [key, value] of Object.entries(state.expanded)) {
          if (rowKeys.has(expandedRowKey(key))) next[key] = value;
          else changed = true;
        }
        return changed ? { expanded: next } : state;
      }),
  }),
);

export const useExpansionStore = useMessageExpansionStore;

export const messageExpansionKey = (rowKey: string, controlKey: string) =>
  `${rowKey}::${controlKey}`;

export const expandedRowKey = (key: string): string => {
  const separator = key.indexOf("::");
  return separator === -1 ? key : key.slice(0, separator);
};

export function usePersistentExpansion(
  key: string | undefined,
  initiallyExpanded: boolean,
): readonly [boolean, () => void, (value: boolean) => void, () => void] {
  const [localExpanded, setLocalExpanded] = React.useState(initiallyExpanded);
  const stored = useMessageExpansionStore((state) =>
    key === undefined ? undefined : state.expanded[key],
  );
  const setStoredExpanded = useMessageExpansionStore(
    (state) => state.setExpanded,
  );
  const clearStoredExpanded = useMessageExpansionStore((state) => state.clear);

  const expanded =
    key === undefined ? localExpanded : (stored ?? initiallyExpanded);
  const setExpanded = React.useCallback(
    (value: boolean) => {
      if (key === undefined) {
        setLocalExpanded(value);
      } else {
        setStoredExpanded(key, value);
      }
    },
    [key, setStoredExpanded],
  );
  const clear = React.useCallback(() => {
    if (key === undefined) {
      setLocalExpanded(initiallyExpanded);
    } else {
      clearStoredExpanded(key);
    }
  }, [key, clearStoredExpanded, initiallyExpanded]);
  const toggle = React.useCallback(() => {
    setExpanded(!expanded);
  }, [expanded, setExpanded]);

  return [expanded, toggle, setExpanded, clear] as const;
}
