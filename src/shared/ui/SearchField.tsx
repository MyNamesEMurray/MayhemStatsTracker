import { useRef } from "react";
import { ClearIcon } from "./icons";

export default function SearchField({
  value,
  onChange,
  placeholder,
  width,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  // Fixed width in pixels - 192 is the 12rem the app's tables have always
  // used. Omit it and the field fills whatever it is given, which is what the
  // champion page's panel headers want.
  width?: number;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const clear = () => {
    onChange("");
    input.current?.focus({ preventScroll: true });
  };
  return (
    <div className={`relative ${width == null ? "w-full" : ""} ${className}`}>
      <input
        ref={input}
        type="text"
        aria-label={placeholder.replace(/\.{3}$/, "")}
        autoComplete="off"
        spellCheck={false}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value && !event.nativeEvent.isComposing) {
            event.stopPropagation();
            event.preventDefault();
            clear();
          }
        }}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`input ${width == null ? "w-full" : ""} pr-9`}
        style={width == null ? undefined : { width }}
      />
      {value !== "" && (
        <button
          type="button"
          onClick={clear}
          aria-label="Clear search"
          className="absolute right-px top-1/2 -translate-y-1/2 grid place-items-center size-8 text-lol-text hover:text-lol-text-bright transition-colors"
        >
          <ClearIcon className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
