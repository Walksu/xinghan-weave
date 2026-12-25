import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const mergeTailwindClasses = extendTailwindMerge({
  extend: {
    theme: {
      radius: ["pill", "composer", "file-action"],
      text: ["2xs", "3xs"],
    },
    classGroups: {
      animate: ["animate-chat-status-pulse"],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return mergeTailwindClasses(clsx(inputs));
}
