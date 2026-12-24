import { FOCUS_RING } from './ui';

/** A page's section index: a sticky sidebar, or a sticky chip row when `narrow`. */
export function SectionNav({
  label,
  sections,
  current,
  onSelect,
  narrow,
}: {
  label: string;
  sections: readonly { id: string; label: string }[];
  current: string;
  onSelect: (id: string) => void;
  narrow: boolean;
}) {
  return (
    <nav
      aria-label={label}
      className={narrow ? 'sticky top-0 z-10 flex gap-1 overflow-x-auto bg-background/95 py-1' : 'sticky top-0 flex flex-col gap-0.5 self-start'}
    >
      {sections.map((section) => (
        <button
          key={section.id}
          type="button"
          aria-current={current === section.id ? 'true' : undefined}
          onClick={() => onSelect(section.id)}
          className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded px-2 py-1 text-left text-xs ${FOCUS_RING} ${
            current === section.id ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {section.label}
        </button>
      ))}
    </nav>
  );
}
