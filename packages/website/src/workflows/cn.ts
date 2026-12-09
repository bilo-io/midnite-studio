/** Joins class names, skipping falsy ones: the subset of clsx these components use. */
export const cn = (...inputs: Array<string | false | null | undefined>): string => inputs.filter(Boolean).join(' ');
