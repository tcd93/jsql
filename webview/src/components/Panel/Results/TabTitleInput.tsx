import React, { useEffect, useRef } from "react";
import styles from "./QueryTabList.module.css";

interface TabTitleInputProps {
  title: string;
  /** Called with the old title when cancelled or left empty */
  onDone: (title: string) => void;
}

/** Saves on Enter or when it loses the focus, Escape cancels */
export const TabTitleInput: React.FC<TabTitleInputProps> = ({
  title,
  onDone,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <input
      ref={inputRef}
      className={styles.titleInput}
      defaultValue={title}
      aria-label="Tab name"
      onBlur={(e) => onDone(e.target.value.trim() || title)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          e.currentTarget.value = title;
        }
        if (e.key === "Escape" || e.key === "Enter") {
          e.currentTarget.blur();
        }
      }}
    />
  );
};
